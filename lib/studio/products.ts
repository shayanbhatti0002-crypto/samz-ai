"use client";
/**
 * Parametric 3D generators for every Studio product. Each one turns a ProductSpec into real Three.js geometry with PBR materials
 * (no flat pictures). Wearables are returned as `mounts`: pieces expressed in the local space of named skeleton joints (SAMZ_Body,
 * SAMZ_ShoulderL, SAMZ_KneeR ...), so the same garment can be hung on the live robot rig or on the display "ghost" body and it
 * moves with the skeleton.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { capParts, clothFrontZ, pantsParts, sneakerParts, topParts, topShape, type Part } from "./garments";
import { type MaterialId, type ProductSpec } from "./spec";
import { bumpMap, patternMap, textDecal } from "./textures";

export interface Assets {
  logo?: THREE.Texture | null;
  /** AI-generated pattern picture used instead of the built-in pattern. */
  aiTexture?: THREE.Texture | null;
}
export interface Mount { node: string; object: THREE.Object3D; hide?: string[] }
export interface Product { spec: ProductSpec; mounts: Mount[]; dispose(): void }

type Role = "primary" | "secondary" | "accent" | "trim" | "foam" | "hardware";
interface Ctx { spec: ProductSpec; assets: Assets; mats: THREE.Material[]; texs: THREE.Texture[]; made: Map<string, THREE.Material> }

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const P = (spec: ProductSpec, id: string) => spec.params[id] ?? 0.5;

// ---------------------------------------------------------------------------------------------
// materials
// ---------------------------------------------------------------------------------------------
function surface(ctx: Ctx, color: string, id: MaterialId, withPattern: boolean): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color, side: THREE.DoubleSide });
  switch (id) {
    case "glossy": m.roughness = 0.16; m.metalness = 0.05; m.clearcoat = 1; m.clearcoatRoughness = 0.05; break;
    case "leather": m.envMapIntensity = 0.6; m.roughness = 0.48; m.clearcoat = 0.35; m.clearcoatRoughness = 0.3; m.bumpMap = bumpMap("leather"); m.bumpScale = 1.4; break;
    case "suede": m.roughness = 0.95; m.sheen = 1; m.sheenRoughness = 0.6; m.sheenColor = new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.35); m.bumpMap = bumpMap("suede"); m.bumpScale = 0.8; break;
    case "fabric": m.roughness = 0.82; m.sheen = 0.3; m.sheenRoughness = 0.7; m.envMapIntensity = 0.45; m.sheenColor = new THREE.Color(color).lerp(new THREE.Color("#ffffff"), 0.12); m.bumpMap = bumpMap("fabric"); m.bumpScale = 0.9; break;
    case "metallic": m.metalness = 1; m.roughness = 0.2; m.envMapIntensity = 1.3; break;
    case "glass": m.roughness = 0.04; m.metalness = 0; m.transparent = true; m.opacity = 0.38; m.clearcoat = 1; m.ior = 1.5; m.envMapIntensity = 1.6; m.depthWrite = false; break;
    case "rubber": m.roughness = 0.82; m.metalness = 0; break;
    case "carbon": m.metalness = 0.55; m.roughness = 0.28; m.clearcoat = 1; m.clearcoatRoughness = 0.08; m.bumpMap = bumpMap("carbon"); m.bumpScale = 1.2; break;
    case "neon": m.roughness = 0.3; m.emissive = new THREE.Color(color); m.emissiveIntensity = 1.25; break;
  }
  if (withPattern) {
    const t = ctx.assets.aiTexture ?? patternMap(ctx.spec.pattern, ctx.spec.colors.primary, ctx.spec.colors.secondary, ctx.spec.patternScale);
    if (t) { m.map = t; m.color.set("#ffffff"); }
    else if (id === "carbon") { m.map = patternMap("carbon", "#0c0f16", "#1b2130", 1); m.color.set("#ffffff"); }
  }
  return m;
}

function mat(ctx: Ctx, role: Role): THREE.Material {
  const hit = ctx.made.get(role);
  if (hit) return hit;
  const { colors, material } = ctx.spec;
  let m: THREE.Material;
  switch (role) {
    case "primary": m = surface(ctx, colors.primary, material, true); break;
    case "secondary": m = surface(ctx, colors.secondary, material, false); break;
    case "accent": m = surface(ctx, colors.accent, "glossy", false); break;
    case "trim": m = material === "fabric" ? surface(ctx, colors.trim, material, false) : new THREE.MeshPhysicalMaterial({ color: colors.trim, roughness: 0.7, metalness: 0.05, side: THREE.DoubleSide }); break;
    case "foam": m = new THREE.MeshPhysicalMaterial({ color: colors.primary, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.4 }); break;
    case "hardware": m = new THREE.MeshStandardMaterial({ color: "#cfd8ea", metalness: 1, roughness: 0.22 }); break;
  }
  ctx.mats.push(m);
  ctx.made.set(role, m);
  return m;
}
const glowMat = (ctx: Ctx) => {
  const hit = ctx.made.get("glow");
  if (hit) return hit;
  const m = new THREE.MeshBasicMaterial({ color: ctx.spec.colors.accent, toneMapped: false });
  ctx.mats.push(m);
  ctx.made.set("glow", m);
  return m;
};

const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, name?: string) => {
  const o = new THREE.Mesh(geo, m);
  if (name) o.name = name;
  return o;
};
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => { o.position.set(x, y, z); return o; };

// ---------------------------------------------------------------------------------------------
// geometry helpers
// ---------------------------------------------------------------------------------------------
/** Surface through rings of points: ringAt(i) returns `segs` [x,y,z] points. Open at both ends. */
function ringSurface(rings: number, segs: number, ringAt: (i: number, k: number) => [number, number, number]): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    for (let k = 0; k <= segs; k++) {
      const p = ringAt(i, k % segs);
      pos.push(p[0], p[1], p[2]);
      uv.push(k / segs, i / rings);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < segs; k++) {
      const a = i * (segs + 1) + k;
      const b = a + segs + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function curveTube(points: Array<[number, number, number]>, radius: number, closed = false, segs = 64) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed);
  return new THREE.TubeGeometry(c, segs, radius, 8, closed);
}

/** Lofts a closed solid through sections along Z (used for the shoe upper). */
function loft(secs: Array<{ z: number; hw: number; base: number; h: number }>, n: number, ring = 26): THREE.BufferGeometry {
  return ringSurface(secs.length - 1, ring, (i, k) => {
    const s = secs[i];
    const th = (k / ring) * Math.PI; // top half superellipse, then straight back along the base
    if (k >= ring) return [s.hw, s.base, s.z];
    const c = Math.cos(th);
    const sn = Math.sin(th);
    return [s.hw * Math.sign(c) * Math.pow(Math.abs(c), 2 / n), s.base + s.h * Math.pow(Math.abs(sn), 2 / n), s.z];
  });
}

// ---------------------------------------------------------------------------------------------
// decals (logo + text)
// ---------------------------------------------------------------------------------------------
interface Anchor { pos: [number, number, number]; rot?: [number, number, number]; w: number }
function decals(ctx: Ctx, parent: THREE.Object3D, anchors: { logo?: Anchor; text?: Anchor }) {
  const { spec, assets } = ctx;
  const mk = (t: THREE.Texture, a: Anchor, aspect: number, name: string) => {
    const m = new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.55, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -4, depthWrite: false, side: THREE.DoubleSide });
    ctx.mats.push(m);
    const o = mesh(new THREE.PlaneGeometry(a.w, a.w * aspect), m, name);
    o.position.set(...a.pos);
    if (a.rot) o.rotation.set(...a.rot);
    o.renderOrder = 4;
    parent.add(o);
  };
  if (anchors.logo && spec.logo.show && assets.logo) {
    const im = assets.logo.image as { width?: number; height?: number } | undefined;
    const aspect = im?.width && im?.height ? im.height / im.width : 1;
    const a = { ...anchors.logo, w: anchors.logo.w * spec.logo.scale };
    if (aspect > 1) a.w = a.w / aspect; // keep tall logos inside the same box
    mk(assets.logo, a, aspect, "decal-logo");
  }
  if (anchors.text && spec.text.content.trim()) {
    const t = textDecal(spec.text.content, spec.text.color, spec.text.font);
    if (t) { ctx.texs.push(t); mk(t, anchors.text, 0.25, "decal-text"); }
  }
}

// ---------------------------------------------------------------------------------------------
// SNEAKER
// ---------------------------------------------------------------------------------------------
const FOOT_L = 0.8;
const FOOT_W = 0.31;
const footHalfWidth = (t: number) => FOOT_W * Math.pow(Math.sin(Math.PI * Math.min(0.999, Math.max(0.001, t))), 0.45) * (1 - 0.1 * Math.exp(-(((t - 0.4) / 0.12) ** 2))) * (1 + 0.04 * sstep(0.5, 0.75, t));

function buildSneaker(ctx: Ctx): Mount[] {
  const { spec } = ctx;
  const sole = P(spec, "sole"), toe = P(spec, "toe"), lace = P(spec, "laces");
  const style = spec.style;
  if (style === "samz") return clothing(ctx, sneakerParts(spec));
  const soleH = 0.07 + 0.1 * sole;
  const footBottom = -0.13;
  const baseY = footBottom + soleH;
  const g = new THREE.Group();
  g.name = "sneaker";
  const zAt = (t: number) => -FOOT_L / 2 + t * FOOT_L;

  // soles: outsole (trim) + midsole (foam), extruded from the foot outline
  const outline = new THREE.Shape();
  const N = 40;
  for (let i = 0; i <= N; i++) { const t = i / N; const p = [footHalfWidth(t), t * FOOT_L]; i === 0 ? outline.moveTo(p[0], p[1]) : outline.lineTo(p[0], p[1]); }
  for (let i = N; i >= 0; i--) { const t = i / N; outline.lineTo(-footHalfWidth(t), t * FOOT_L); }
  const sole3d = (depth: number, y0: number, grow: number) => {
    const geo = new THREE.ExtrudeGeometry(outline, { depth, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.014 + grow, bevelSegments: 3, curveSegments: 4 });
    geo.rotateX(Math.PI / 2); // shape y (length) -> +z, extrusion -> downward
    geo.translate(0, y0, -FOOT_L / 2);
    return geo;
  };
  const outH = soleH * 0.34;
  g.add(mesh(sole3d(outH, footBottom + outH, 0.002), mat(ctx, "trim"), "outsole"));
  g.add(mesh(sole3d(soleH - outH, baseY, 0.006), mat(ctx, "foam"), "midsole"));

  // upper: lofted shell, collar height by style
  const collarH = { low: 0.3, high: 0.52, runner: 0.34, boot: 0.6 }[style] ?? 0.3;
  const toeH = 0.1 + 0.08 * toe;
  const hTop = (t: number) => {
    const body = lerp(toeH, collarH, sstep(0.62, 0.16, t));
    return body * Math.min(1, Math.sqrt(t / 0.07 + 1e-6)) * (t > 0.93 ? Math.sqrt(Math.max(0, (1 - t) / 0.07)) : 1);
  };
  const secs: Array<{ z: number; hw: number; base: number; h: number }> = [];
  const S = 30;
  for (let i = 0; i <= S; i++) { const t = i / S; secs.push({ z: zAt(t), hw: Math.max(0.001, footHalfWidth(t) * 0.97), base: baseY - 0.01, h: Math.max(0.001, hTop(t)) }); }
  const n = style === "runner" ? 3 : 2.5;
  const upper = mesh(loft(secs, n), mat(ctx, "primary"), "upper");
  g.add(upper);
  const part = (t0: number, t1: number, grow: number, role: Role, name: string) => {
    const sub = secs.filter((_, i) => i / S >= t0 && i / S <= t1).map((s) => ({ ...s, hw: s.hw + grow, h: s.h + grow, base: s.base - 0.002 }));
    g.add(mesh(loft(sub, n), mat(ctx, role), name));
  };
  part(0.74, 0.985, 0.012, "secondary", "toecap");
  part(0.0, 0.2, 0.012, "secondary", "heel-counter");
  // collar opening + tongue
  const t0 = 0.17;
  const ring = mesh(new THREE.TorusGeometry(1, 0.1, 10, 28), mat(ctx, "trim"), "collar");
  ring.scale.set(0.12 + 0.02 * (style === "boot" ? 1 : 0), 0.19, 0.12);
  ring.rotation.x = Math.PI / 2;
  at(ring, 0, baseY + hTop(t0) - 0.004, zAt(t0 + 0.02));
  g.add(ring);
  const hole = mesh(new THREE.CircleGeometry(0.115, 24), new THREE.MeshBasicMaterial({ color: "#05070f" }), "collar-hole");
  hole.scale.set(1, 1.6, 1);
  hole.rotation.x = -Math.PI / 2;
  at(hole, 0, baseY + hTop(t0) + 0.006, zAt(t0 + 0.02));
  g.add(hole);
  ctx.mats.push(hole.material as THREE.Material);
  const tongue = mesh(new THREE.BoxGeometry(0.2, 0.03, 0.3), mat(ctx, "secondary"), "tongue");
  at(tongue, 0, baseY + hTop(0.45) + 0.01 + 0.02, zAt(0.4));
  tongue.rotation.x = 0.55 + collarH * 0.4;
  g.add(tongue);
  const tab = mesh(new RoundedBoxGeometry(0.16, 0.12, 0.04, 2, 0.015), mat(ctx, "secondary"), "heel-tab");
  at(tab, 0, baseY + hTop(0.03) - 0.02, zAt(0.0) - 0.005);
  g.add(tab);

  // laces
  const laceCount = style === "boot" || style === "high" ? 7 : 5;
  const accent = mat(ctx, "accent");
  for (let i = 0; i < laceCount; i++) {
    const t = lerp(0.3, 0.6, i / (laceCount - 1));
    const y = baseY + hTop(t) + 0.012 + 0.012 * lace;
    const w = Math.max(0.08, (footHalfWidth(t) * 0.9) * (0.9 - 0.25 * lace));
    const lc = mesh(new THREE.CapsuleGeometry(0.014, w * 2 - 0.03, 4, 8), mat(ctx, i % 2 ? "primary" : "secondary"), "lace");
    lc.rotation.z = Math.PI / 2;
    lc.rotation.y = 0.12;
    lc.rotation.x = 0.0;
    at(lc, 0, y, zAt(t));
    lc.rotation.order = "ZYX";
    g.add(lc);
  }
  const bow = mesh(new THREE.TorusGeometry(0.035, 0.011, 6, 14), accent, "lace-bow");
  at(bow, 0.045, baseY + hTop(0.3) + 0.04, zAt(0.3));
  bow.rotation.y = 0.8;
  g.add(bow);
  const bow2 = bow.clone();
  bow2.position.x = -0.045;
  bow2.rotation.y = -0.8;
  g.add(bow2);

  // side swoosh panels + neon edge line
  const sidePts = (sd: number): Array<[number, number, number]> => {
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 8; i++) {
      const t = lerp(0.2, 0.74, i / 8);
      const yf = 0.18 + 0.55 * Math.sin((i / 8) * Math.PI * 0.9) * (i < 6 ? 1 : 0.55) + 0.04 * i * 0.2;
      const h = hTop(t);
      const hw = footHalfWidth(t) * 0.97;
      pts.push([sd * (hw * Math.pow(Math.max(0, 1 - Math.pow(Math.min(0.97, yf), n)), 1 / n) + 0.016), baseY + h * Math.min(0.97, yf), zAt(t)]);
    }
    return pts;
  };
  for (const sd of [-1, 1]) g.add(mesh(curveTube(sidePts(sd), 0.026, false, 48), mat(ctx, "secondary"), "swoosh"));
  if (spec.glow) {
    // walk the outline once: heel(t=0) -> toe(t=1) on +x, back on -x
    const pts: Array<[number, number, number]> = [];
    const M = 34;
    for (let i = 0; i <= M; i++) { const t = i / M; pts.push([footHalfWidth(t) + 0.018, baseY - 0.004, zAt(t)]); }
    for (let i = M - 1; i >= 1; i--) { const t = i / M; pts.push([-(footHalfWidth(t) + 0.018), baseY - 0.004, zAt(t)]); }
    const glow = mesh(curveTube(pts, 0.009, true, 140), glowMat(ctx), "neon-edge");
    glow.userData.glow = true;
    g.add(glow);
  }

  // decals on the outer sides
  const t1 = 0.5;
  const sideX = footHalfWidth(t1) * 0.97 * Math.pow(1 - Math.pow(0.5, n), 1 / n) + 0.014;
  decals(ctx, g, {
    logo: { pos: [sideX, baseY + hTop(t1) * 0.5, zAt(t1)], rot: [0, Math.PI / 2, 0], w: 0.2 },
    text: { pos: [-sideX, baseY + hTop(t1) * 0.5, zAt(t1)], rot: [0, -Math.PI / 2, 0], w: 0.3 },
  });
  // a touch larger than the foot, so the shoe reads clearly below the trousers
  g.position.set(0, -0.53, 0.11);
  g.scale.set(spec.size.w * 1.08, spec.size.h * 1.16, spec.size.d * 1.24);
  const m: Mount[] = [];
  for (const sd of ["L", "R"]) {
    const o = sd === "L" ? g : g.clone(true);
    m.push({ node: `SAMZ_Knee${sd}`, object: o, hide: ["SAMZ_Boot"] });
  }
  return m;
}

// ---------------------------------------------------------------------------------------------
// APPAREL (shapes live in garments.ts)
// ---------------------------------------------------------------------------------------------
function clothing(ctx: Ctx, parts: Part[]): Mount[] {
  const groups = new Map<string, Mount>();
  for (const p of parts) {
    let m = groups.get(p.node);
    if (!m) {
      const object = new THREE.Group();
      object.name = `${ctx.spec.category}-${p.node}`;
      m = { node: p.node, object, hide: [] };
      groups.set(p.node, m);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(p.pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(p.uv, 2));
    geo.setIndex(p.idx);
    geo.computeVertexNormals();
    const o = mesh(geo, p.role === "glow" ? glowMat(ctx) : mat(ctx, p.role), p.name);
    if (p.role === "glow") o.userData.glow = true;
    m.object.add(o);
    m.hide!.push(...(p.hide ?? []));
  }
  return [...groups.values()];
}

function buildTop(ctx: Ctx): Mount[] {
  const { spec } = ctx;
  const mounts = clothing(ctx, topParts(spec));
  const s = topShape(spec);
  const body = mounts.find((m) => m.node === "SAMZ_Body")!.object;
  decals(ctx, body, {
    logo: { pos: [-0.3, -0.5, clothFrontZ(s, -0.5, 0.04)], w: 0.3 },
    text: { pos: [0, -0.92, clothFrontZ(s, -0.92, 0.04)], w: 0.56 },
  });
  return mounts;
}

function buildPants(ctx: Ctx): Mount[] {
  const mounts = clothing(ctx, pantsParts(ctx.spec));
  decals(ctx, mounts.find((m) => m.node === "SAMZ_Body")!.object, { logo: { pos: [-0.3, -2.02, 0.5], w: 0.2 } });
  return mounts;
}

export function buildProduct(spec: ProductSpec, assets: Assets = {}): Product {
  const ctx: Ctx = { spec, assets, mats: [], texs: [], made: new Map() };
  let mounts: Mount[] = [];
  switch (spec.category) {
    case "sneaker": mounts = buildSneaker(ctx); break;
    case "hoodie": case "jacket": case "tshirt": mounts = buildTop(ctx); break;
    case "pants": mounts = buildPants(ctx); break;
    case "cap": mounts = clothing(ctx, capParts(spec)); break;
  }
  const roots = mounts.map((m) => m.object);
  return {
    spec,
    mounts,
    dispose() {
      const seen = new Set<THREE.BufferGeometry>();
      for (const r of roots) r.traverse((o) => { const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined; if (g && !seen.has(g)) { seen.add(g); g.dispose(); } });
      for (const m of ctx.mats) m.dispose();
      for (const t of ctx.texs) t.dispose();
    },
  };
}
