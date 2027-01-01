/**
 * Procedural 3D rig of the SAMZ robot, modelled on the reference picture: rounded glossy white helmet, large rounded
 * black visor with glowing "^ ^" eyes, big blue headphones with neon rings, tapered white torso with a black belly and
 * black ball joints, relaxed 3/4 stance, and hands with real fingers. Built from Three.js primitives (reshaped into
 * "squircle" forms) so the project works with NO external 3D asset. A real GLB can replace it via lib/robot/glb.ts.
 *
 * The rig only reads the brain's Pose - it never decides what to animate.
 */
import * as THREE from "three";
import type { RobotState } from "./brain";
import type { DanceFrame } from "./dance";
import { FINGERS, FINGER_R, THUMB, bone, palm as palmShape, type Shape } from "./hand";
import type { Pose } from "./pose";
import { drawEyes, eyeKey, EYE_CANVAS_H, EYE_CANVAS_W } from "./eyes";
import { heartbeat, heartbeatHz, moodStrength, resolveTones, type Tones } from "./palette";

export interface RobotRig {
  root: THREE.Object3D;
  update(pose: Pose, state: RobotState, t: number, dt: number, dance?: { weight: number; frame: DanceFrame }): void;
  dispose(): void;
}

// ---------------------------------------------------------------------------------------------
// Tunable proportions (head radius = 1). Tweak these to match the reference more closely.
// ---------------------------------------------------------------------------------------------
export const HEAD = { sx: 1.12, sy: 0.96, sz: 1.02, cy: 0.9, boxy: 2.5, chinTaper: 0.1 }; // boxy: 2 = sphere, higher = rounder-square helmet
const VISOR = { phiHalf: 1.2, thetaHalf: 0.62, thetaCenter: Math.PI / 2 + 0.2, n: 3.4 }; // n: squareness of the rounded rectangle
export const TORSO = { sx: 1.02, sy: 1.04, sz: 0.68, cy: -1.02, boxy: 3.2, taper: 0.4 }; // broad V-shaped athletic torso
export const SHOULDER = { x: 1.2, y: -0.3, z: 0.02 };
export const UPPER_ARM = { len: 0.3, r: 0.23 }; // capsule: total length = len + 2r = 0.5
export const FOREARM = { len: 0.26, r: 0.19 }; // total 0.43
const COLORS = { white: 0xf1f5ff, black: 0x080c18, blue: 0x2a66ff, navy: 0x0a1230, cyan: 0x4af0ff };
/** Relaxed 3/4 stance (like the reference): body turned slightly, head turned back toward the viewer and tilted. */
const BASE = { bodyYaw: -0.12, headYaw: 0.1, headRoll: 0.03, bodyLean: 0.0 };
export const HEAD_SCALE = 0.76; // adult proportions: head is well under a third of the body height

/**
 * Arm joint presets: a = shoulder pitch (negative = forward/up), b = shoulder outward swing, e = elbow bend.
 * Solved numerically so the hand lands where each gesture needs it (chin, beside the head for a wave ...).
 */
interface ArmAngles {
  a: number;
  b: number;
  e: number;
  /** Shoulder twist (inward rotation): lets a forearm cross toward the chest. */
  t: number;
}
const ARM_REST_L: ArmAngles = { a: 0.04, b: 0.08, e: -0.22, t: 0 }; // viewer's-left arm rests forward across the front, like the reference
const ARM_REST_R: ArmAngles = { a: 0.04, b: 0.08, e: -0.22, t: 0 }; // viewer's-right arm relaxed, hand near the hip
const ARM_CHIN: ArmAngles = { a: -1.49, b: -0.53, e: -0.97, t: 0 };
const ARM_THUMB: ArmAngles = { a: -1.02, b: 0.15, e: -1.52, t: 0 };
const ARM_TALK: ArmAngles = { a: -0.5, b: -0.14, e: -1.5, t: 0 }; // forearm raised in FRONT of the body (never swung behind it)
const ARM_WAVE: ArmAngles = { a: -2.02, b: 0.45, e: -0.77, t: 0 };
const ARM_CHEER: ArmAngles = { a: -2.08, b: 0.42, e: -0.84, t: 0 };
// SoulTalk gestures. Solved with forward kinematics of this very rig (hand position checked against the torso surface).
const ARM_HEART: ArmAngles = { a: -0.2, b: 0.1, e: -1.15, t: 0.8 }; // hand over the chest core (affection)
const ARM_OPEN: ArmAngles = { a: -0.45, b: 0.6, e: -0.35, t: 0 }; // arms gently out and forward (welcoming)
const ARM_FRONT: ArmAngles = { a: -0.05, b: 0.02, e: -1.0, t: 0.7 }; // forearms drawn in across the belly (shy)
const ARM_FIRM: ArmAngles = { a: 0, b: -0.06, e: -0.3, t: 0 }; // straight, close to the body (serious)
const ARM_DROOP: ArmAngles = { a: 0.05, b: 0.1, e: -0.02, t: 0 }; // limp at the sides (sad)

/** Hand shape presets: finger curl (0 open .. 1.5 fist) and finger / thumb spread. */
interface HandShape {
  curl: number;
  spread: number;
  thumbSpread: number;
  thumbCurl: number;
}
const HAND_REST: HandShape = { curl: 0.32, spread: 0.1, thumbSpread: 0.4, thumbCurl: 0.3 };
const HAND_CHIN: HandShape = { curl: 0.85, spread: 0.1, thumbSpread: 0.35, thumbCurl: 0.3 };
const HAND_TALK: HandShape = { curl: 0.35, spread: 0.3, thumbSpread: 0.6, thumbCurl: 0.15 };
const HAND_THUMB: HandShape = { curl: 1.45, spread: 0, thumbSpread: 0.02, thumbCurl: 0 }; // fist, thumb straight up
const HAND_WAVE: HandShape = { curl: 0.03, spread: 1.0, thumbSpread: 0.95, thumbCurl: 0 };
const HAND_OPEN: HandShape = { curl: 0.3, spread: 0.5, thumbSpread: 0.55, thumbCurl: 0.1 }; // relaxed open palm
const HAND_SOFT: HandShape = { curl: 0.28, spread: 0.1, thumbSpread: 0.3, thumbCurl: 0.1 }; // flat, gentle hand
const HAND_FIST: HandShape = { curl: 1.4, spread: 0, thumbSpread: 0.15, thumbCurl: 0.9 }; // closed fist, thumb folded
const HAND_LIMP: HandShape = { curl: 0.55, spread: 0.04, thumbSpread: 0.35, thumbCurl: 0.3 };

// ---------------------------------------------------------------------------------------------
// shape helpers
// ---------------------------------------------------------------------------------------------

type V3 = [number, number, number];

/** Unit direction -> point on a rounded-square ("superellipsoid") helmet, slightly narrower toward the chin. */
export function headPoint(dx: number, dy: number, dz: number): V3 {
  const n = HEAD.boxy;
  const k = Math.pow(Math.pow(Math.abs(dx), n) + Math.pow(Math.abs(dy), n) + Math.pow(Math.abs(dz), n), 1 / n) || 1;
  const x = dx / k;
  const y = dy / k;
  const z = dz / k;
  const taper = 1 - HEAD.chinTaper * Math.max(0, -y);
  return [HEAD.sx * x * taper, HEAD.sy * y, HEAD.sz * z * taper];
}

/** Unit direction -> point on the tapered torso (wide shoulders, narrower belly). */
export function torsoPoint(dx: number, dy: number, dz: number): V3 {
  const n = TORSO.boxy;
  const k = Math.pow(Math.pow(Math.abs(dx), n) + Math.pow(Math.abs(dy), n) + Math.pow(Math.abs(dz), n), 1 / n) || 1;
  const x = dx / k;
  const y = dy / k;
  const z = dz / k;
  const f = 1 - TORSO.taper * (1 - (y + 1) / 2); // 1 at the shoulders, narrower toward the bottom
  return [TORSO.sx * x * f, TORSO.sy * y, TORSO.sz * z * f];
}

/** Re-shape a (unit) sphere geometry with a point function, then recompute smooth normals. */
function reshape(geo: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => V3, scale = 1): THREE.BufferGeometry {
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const l = Math.hypot(x, y, z) || 1;
    const p = fn(x / l, y / l, z / l);
    pos.setXYZ(i, p[0] * scale, p[1] * scale, p[2] * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * A rounded-rectangle patch lying on the head surface, pushed `offset` outward. (u,v) in [-1,1]^2 maps to
 * longitude/latitude, the outline is a superellipse, and UVs span the full patch so the eye canvas covers the visor.
 */
function visorGeometry(phiHalf: number, thetaHalf: number, offset: number): THREE.BufferGeometry {
  const rings = 12;
  const segs = 80;
  const e = 2 / VISOR.n;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const rr = r / rings;
    for (let k = 0; k <= segs; k++) {
      const t = (k / segs) * Math.PI * 2;
      const c = Math.cos(t);
      const s = Math.sin(t);
      const u = Math.sign(c) * Math.pow(Math.abs(c), e) * rr;
      const v = Math.sign(s) * Math.pow(Math.abs(s), e) * rr;
      const phi = Math.PI / 2 + u * phiHalf;
      const theta = VISOR.thetaCenter - v * thetaHalf;
      const x = -Math.cos(phi) * Math.sin(theta);
      const y = Math.cos(theta);
      const z = Math.sin(phi) * Math.sin(theta);
      const p = headPoint(x, y, z);
      pos.push(p[0], p[1] + HEAD.cy, p[2]);
      uv.push((u + 1) / 2, (v + 1) / 2);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r < rings; r++) {
    for (let k = 0; k < segs; k++) {
      const a = r * stride + k;
      const b = (r + 1) * stride + k;
      const c = (r + 1) * stride + k + 1;
      const d = r * stride + k + 1;
      idx.push(a, b, c, a, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // push outward along the smooth normals so the visor sits just proud of the shell
  const P = g.getAttribute("position") as THREE.BufferAttribute;
  const N = g.getAttribute("normal") as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) + N.getX(i) * offset, P.getY(i) + N.getY(i) * offset, P.getZ(i) + N.getZ(i) * offset);
  return g;
}

// ---------------------------------------------------------------------------------------------

/** Canvas texture that holds the animated eyes (drawn only when the expression actually changed). */
class EyeTexture {
  readonly canvas: HTMLCanvasElement;
  readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private key = "";

  constructor() {
    this.canvas = document.createElement("canvas");
    this.canvas.width = EYE_CANVAS_W;
    this.canvas.height = EYE_CANVAS_H;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("2D canvas unavailable");
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
  }

  update(p: Pose, t: number): void {
    const k = eyeKey(p, t);
    if (k === this.key) return;
    this.key = k;
    drawEyes(this.ctx, this.canvas.width, this.canvas.height, p, t);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

function radialTexture(stops: Array<[number, string]>, size = 128): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface FingerRig {
  base: THREE.Group;
  tip: THREE.Group;
  end: THREE.Group;
  x: number;
}
interface HandRig {
  fingers: FingerRig[];
  thumbBase: THREE.Group;
  thumbTip: THREE.Group;
}
interface ArmWeightsIn {
  chin: number;
  talk: number;
  thumb: number;
  wave: number;
  cheer: number;
  heart: number;
  open: number;
  front: number;
  firm: number;
  droop: number;
}
interface ArmRig {
  side: 1 | -1;
  rest: ArmAngles;
  shoulder: THREE.Group;
  elbow: THREE.Group;
  hand: HandRig;
}

export function createProceduralRig(): RobotRig {
  const root = new THREE.Group();
  root.name = "SAMZ_Robot";

  const armor = new THREE.MeshPhysicalMaterial({ color: COLORS.white, roughness: 0.2, metalness: 0.04, clearcoat: 1, clearcoatRoughness: 0.06 });
  const joint = new THREE.MeshStandardMaterial({ color: COLORS.black, roughness: 0.28, metalness: 0.65 });
  const blackShell = new THREE.MeshPhysicalMaterial({ color: 0x070a16, roughness: 0.22, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.08 });
  const blue = new THREE.MeshPhysicalMaterial({ color: COLORS.blue, roughness: 0.18, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
  const navy = new THREE.MeshStandardMaterial({ color: COLORS.navy, roughness: 0.25, metalness: 0.7 });
  const neon = new THREE.MeshBasicMaterial({ color: COLORS.cyan, toneMapped: false });
  const eyeTex = new EyeTexture();
  // deep black glass: dielectric + clearcoat gives crisp reflections without turning grey
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x010206,
    roughness: 0.1,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 0.55,
    emissive: 0xffffff,
    emissiveMap: eyeTex.texture,
    emissiveIntensity: 1.5,
  });
  const bezelMat = new THREE.MeshStandardMaterial({ color: 0x0b1433, roughness: 0.22, metalness: 0.8 });
  // white gradient: the aura's colour comes from auraMat.color, so a feeling can tint it (red for anger, rose for love ...)
  const auraTex = radialTexture([
    [0, "rgba(255,255,255,0.55)"],
    [0.5, "rgba(255,255,255,0.18)"],
    [1, "rgba(255,255,255,0)"],
  ]);
  const dotTex = radialTexture(
    [
      [0, "rgba(255,255,255,1)"],
      [0.25, "rgba(255,255,255,0.45)"],
      [1, "rgba(255,255,255,0)"],
    ],
    64,
  );
  const auraMat = new THREE.MeshBasicMaterial({ map: auraTex, color: new THREE.Color().setRGB(70 / 255, 150 / 255, 1, THREE.SRGBColorSpace), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  // soft additive halos around the neon parts (cheap stand-in for bloom, which is too heavy for phones)
  const haloMat = new THREE.SpriteMaterial({ map: dotTex, color: COLORS.cyan, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const halo = (parent: THREE.Object3D, x: number, y: number, z: number, size: number) => {
    const sp = new THREE.Sprite(haloMat);
    sp.position.set(x, y, z);
    sp.scale.set(size, size, 1);
    parent.add(sp);
    return sp;
  };

  const sphere = (r: number, mat: THREE.Material, sx = 1, sy = 1, sz = 1, w = 32, h = 22) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, w, h), mat);
    m.scale.set(sx, sy, sz);
    return m;
  };
  /** Capsule hanging down from its pivot (top of the capsule sits at y = 0). */
  const limb = (len: number, r: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 8, 20), mat);
    m.position.y = -(len / 2 + r);
    return m;
  };
  /** Thin dark seam ring (panel line) around a part. */
  const seam = (parent: THREE.Object3D, r: number, y: number, tube = 0.018, mat: THREE.Material = joint) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 36), mat);
    m.rotation.x = Math.PI / 2;
    m.position.y = y;
    parent.add(m);
    return m;
  };

  // ---- aura (soft blue halo behind the character) ----
  const aura = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), auraMat);
  aura.position.set(0, 0.1, -1.6);
  aura.scale.setScalar(4.2);
  aura.renderOrder = -1;
  root.add(aura);

  // ---- body ----
  const body = new THREE.Group();
  body.name = "SAMZ_Body"; // names below let the Studio mount outfits on the skeleton; they change nothing visually
  root.add(body);

  const torso = new THREE.Mesh(reshape(new THREE.SphereGeometry(1, 48, 36), torsoPoint), armor);
  torso.name = "SAMZ_Torso";
  torso.position.y = TORSO.cy;
  body.add(torso);
  // panel seams across the chest and at the neck/belt
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.08, 14, 40), joint);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = -0.04;
  body.add(collar);

  // chest core: dark ring with a glowing centre and halo
  const corePos = new THREE.Vector3(0, TORSO.cy + 0.36, TORSO.sz * 0.97);
  const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.04, 10, 32), joint);
  coreRing.position.copy(corePos);
  coreRing.name = "SAMZ_ChestGear";
  body.add(coreRing);
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), neon);
  core.position.copy(corePos);
  core.position.z += 0.005;
  core.name = "SAMZ_ChestGear";
  body.add(core);
  const coreHalo = halo(body, corePos.x, corePos.y, corePos.z + 0.06, 0.85);
  coreHalo.name = "SAMZ_ChestGear";
  // clean chest: navy emblem plate behind the glowing core
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.05, 40), navy);
  plate.rotation.x = Math.PI / 2;
  plate.position.set(0, corePos.y, TORSO.sz * 0.93);
  plate.name = "SAMZ_ChestGear";
  body.add(plate);
  const plateRing = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.017, 8, 48), neon);
  plateRing.position.set(0, corePos.y, TORSO.sz * 0.955);
  plateRing.name = "SAMZ_ChestGear";
  body.add(plateRing);

  // hero styling: neon side stripes (no belt, no ab lines)
  for (const sd of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.55, 4, 10), neon);
    stripe.position.set(sd * 0.7, TORSO.cy + 0.05, 0.38);
    stripe.rotation.z = -sd * 0.12;
    stripe.rotation.y = sd * 0.5;
    stripe.name = "SAMZ_ChestGear";
    body.add(stripe);
  }

  // waist joint + athletic legs (white armour, black joints) — no "briefs"
  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.52, 0.22, 32), joint);
  waist.position.y = TORSO.cy - TORSO.sy + 0.04;
  waist.name = "SAMZ_Waist";
  body.add(waist);
  const legs: Array<{ hip: THREE.Group; knee: THREE.Group }> = []; // [viewer-left (-x), viewer-right (+x)]
  for (const sd of [-1, 1]) {
    const x = sd * 0.37;
    const guard = sphere(1, armor, 0.2, 0.26, 0.3, 24, 16);
    guard.position.set(sd * 0.56, -1.86, 0.02);
    guard.name = "SAMZ_HipGuard";
    body.add(guard);
    const guardLine = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 8, 28), neon);
    guardLine.rotation.y = Math.PI / 2;
    guardLine.position.set(sd * 0.64, -1.86, 0.02);
    guardLine.scale.set(1, 1.2, 1);
    guardLine.name = "SAMZ_HipGuard";
    body.add(guardLine);
    // each leg hangs from a hip pivot so the dance can swing it (thigh at the hip, shin at the knee)
    const legPivot = new THREE.Group();
    legPivot.name = sd === 1 ? "SAMZ_HipR" : "SAMZ_HipL";
    legPivot.position.set(x, -2.02, 0.02);
    body.add(legPivot);
    legPivot.add(sphere(0.25, joint, 1, 1, 1, 24, 16));
    const thigh = limb(0.14, 0.25, armor);
    thigh.position.set(0, -0.18, 0);
    legPivot.add(thigh);
    const kneeG = new THREE.Group();
    kneeG.name = sd === 1 ? "SAMZ_KneeR" : "SAMZ_KneeL";
    kneeG.position.set(0, -0.53, 0.03);
    legPivot.add(kneeG);
    kneeG.add(sphere(0.22, joint, 1, 1, 1, 24, 16));
    const shin = limb(0.12, 0.22, armor);
    shin.position.set(0, -0.16, -0.02);
    kneeG.add(shin);
    const shinStripe = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.014, 8, 32), neon);
    shinStripe.rotation.x = Math.PI / 2;
    shinStripe.position.set(0, -0.17, -0.02);
    kneeG.add(shinStripe);
    const boot = sphere(1, armor, 0.31, 0.13, 0.4, 24, 16);
    boot.name = "SAMZ_Boot";
    boot.position.set(0, -0.55, 0.05);
    kneeG.add(boot);
    legs.push({ hip: legPivot, knee: kneeG });
  }

  // ---- neck + head (pivot at the neck base) ----
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.3, 24), joint);
  neck.position.y = 0.02;
  body.add(neck);

  const head = new THREE.Group();
  head.name = "SAMZ_HeadPivot";
  head.rotation.order = "YXZ";
  head.scale.setScalar(HEAD_SCALE);
  head.position.y = 0.06;
  body.add(head);

  const skull = new THREE.Mesh(reshape(new THREE.SphereGeometry(1, 64, 48), headPoint), armor);
  skull.position.y = HEAD.cy;
  head.add(skull);

  // visor: a rounded-rectangle glass panel inset into the helmet, with a dark-blue bezel around it
  head.add(new THREE.Mesh(visorGeometry(VISOR.phiHalf * 1.06, VISOR.thetaHalf * 1.1, 0.008), bezelMat));
  head.add(new THREE.Mesh(visorGeometry(VISOR.phiHalf, VISOR.thetaHalf, 0.018), visorMat));

  // headphones
  const phones = new THREE.Group();
  phones.name = "SAMZ_Headphones";
  phones.position.y = HEAD.cy;
  head.add(phones);

  const bandR = 1.27;
  const band = new THREE.Mesh(new THREE.TorusGeometry(bandR, 0.08, 14, 72, Math.PI), blue);
  band.scale.set(1, 0.8, 1);
  band.name = "SAMZ_Headband";
  phones.add(band);
  const bandGlow = new THREE.Mesh(new THREE.TorusGeometry(bandR, 0.02, 8, 72, Math.PI), neon);
  bandGlow.scale.set(1, 0.8, 1);
  bandGlow.position.z = 0.075;
  bandGlow.name = "SAMZ_Headband";
  phones.add(bandGlow);

  const cups: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const cup = new THREE.Group();
    cup.position.set(s * (bandR - 0.02), -0.04, 0);
    const inner = new THREE.Group();
    cup.add(inner);
    // rounded shell
    inner.add(sphere(1, blue, 0.27, 0.52, 0.5, 40, 28));
    // white outer rim ring facing outward
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.05, 12, 56), armor);
    rim.rotation.y = Math.PI / 2;
    rim.position.x = s * 0.2;
    inner.add(rim);
    // dark face plate + neon rings + glowing halo
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.05, 48), navy);
    plate.rotation.z = Math.PI / 2;
    plate.position.x = s * 0.235;
    inner.add(plate);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.29, 0.042, 12, 56), neon);
    ring.rotation.y = Math.PI / 2;
    ring.position.x = s * 0.265;
    inner.add(ring);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.025, 10, 40), neon);
    ring2.rotation.y = Math.PI / 2;
    ring2.position.x = s * 0.265;
    inner.add(ring2);
    halo(inner, s * 0.32, 0, 0, 1.25);
    // black cushion on the head side
    const cushion = sphere(1, joint, 0.15, 0.4, 0.4, 24, 16);
    cushion.position.x = -s * 0.2;
    inner.add(cushion);
    phones.add(cup);
    cups.push(inner);
  }

  // ---- arms + hands ----
  const makeHand = (side: 1 | -1, parent: THREE.Group): HandRig => {
    const hand = new THREE.Group();
    hand.name = side === 1 ? "SAMZ_HandR" : "SAMZ_HandL";
    hand.scale.setScalar(1.2);
    hand.position.y = -(FOREARM.len + FOREARM.r * 2) - 0.14 * 1.3;

    const shaped = (shape: Shape) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(shape.pos, 3));
      geo.setIndex(shape.idx);
      geo.computeVertexNormals();
      return new THREE.Mesh(geo, armor);
    };
    parent.add(hand);

    // white glove collar with a blue ribbed cuff
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.152, 0.146, 0.1, 28), armor);
    collar.position.y = 0.19;
    hand.add(collar);
    const cuffMat = new THREE.MeshStandardMaterial({ color: "#0a52f8", roughness: 0.55, metalness: 0.05 });
    [0.245, 0.215, 0.185].forEach((y) => {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.019, 10, 40), cuffMat);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = y;
      hand.add(rib);
    });

    // palm faces local -z (toward the body when the arm hangs)
    hand.add(shaped(palmShape()));
    // the muscle pad under the thumb
    const pad = sphere(1, armor, 0.09, 0.12, 0.08, 24, 16);
    pad.position.set(-side * 0.085, 0.005, -0.035);
    hand.add(pad);

    // four fingers of three bones each; rounded ends make the knuckles
    const fingers: FingerRig[] = FINGERS.map((spec, i) => {
      const k = side === 1 ? spec : FINGERS[FINGERS.length - 1 - i]; // mirrored, so the little finger is always outside
      const x = spec.x;
      const [l1, l2, l3] = k.len;
      const base = new THREE.Group();
      base.position.set(x, k.drop, 0);
      base.add(shaped(bone(l1, ...FINGER_R[0])));
      const tip = new THREE.Group();
      tip.position.y = -l1;
      tip.add(shaped(bone(l2, ...FINGER_R[1])));
      base.add(tip);
      const end = new THREE.Group();
      end.position.y = -l2;
      end.add(shaped(bone(l3, ...FINGER_R[2])));
      tip.add(end);
      hand.add(base);
      return { base, tip, end, x };
    });

    // thumb on the inner side
    const thumbBase = new THREE.Group();
    thumbBase.position.set(-side * 0.152, 0.02, -0.02);
    thumbBase.add(shaped(bone(THUMB.len[0], ...THUMB.r[0])));
    const thumbTip = new THREE.Group();
    thumbTip.position.y = -THUMB.len[0];
    thumbTip.add(shaped(bone(THUMB.len[1], ...THUMB.r[1])));
    thumbBase.add(thumbTip);
    hand.add(thumbBase);
    return { fingers, thumbBase, thumbTip };
  };

  const makeArm = (side: 1 | -1, rest: ArmAngles): ArmRig => {
    const shoulder = new THREE.Group();
    shoulder.name = side === 1 ? "SAMZ_ShoulderR" : "SAMZ_ShoulderL";
    shoulder.position.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z);
    body.add(shoulder);
    shoulder.add(sphere(0.3, joint, 1, 1, 1, 28, 20));
    // deltoid cap, biceps / triceps volume under the armour
    const delt = sphere(0.34, armor, 1, 0.9, 1, 32, 22);
    delt.position.set(side * 0.04, 0.03, 0);
    delt.name = "SAMZ_ArmBulge";
    shoulder.add(delt);
    shoulder.add(limb(UPPER_ARM.len, UPPER_ARM.r, armor));
    const bicep = sphere(1, armor, 0.31, 0.34, 0.3, 28, 20);
    bicep.position.set(0, -0.3, 0.05);
    bicep.name = "SAMZ_ArmBulge";
    shoulder.add(bicep);
    const tricep = sphere(1, armor, 0.28, 0.32, 0.25, 24, 16);
    tricep.position.set(0, -0.3, -0.07);
    tricep.name = "SAMZ_ArmBulge";
    shoulder.add(tricep);
    seam(shoulder, UPPER_ARM.r + 0.004, -0.55, 0.02);
    seam(shoulder, 0.27, -0.14, 0.014).name = "SAMZ_ArmBulge";

    const elbow = new THREE.Group();
    elbow.name = side === 1 ? "SAMZ_ElbowR" : "SAMZ_ElbowL";
    elbow.position.y = -(UPPER_ARM.len + UPPER_ARM.r * 2);
    shoulder.add(elbow);
    elbow.add(sphere(0.23, joint, 1, 1, 1, 28, 20));
    elbow.add(limb(FOREARM.len, FOREARM.r, armor));
    const fbulge = sphere(1, armor, 0.25, 0.32, 0.24, 24, 16);
    fbulge.position.set(0, -0.2, 0.01);
    fbulge.name = "SAMZ_ForeBulge";
    elbow.add(fbulge);
    seam(elbow, FOREARM.r + 0.004, -0.4, 0.018);
    return { side, rest, shoulder, elbow, hand: makeHand(side, elbow) };
  };
  const armR = makeArm(1, ARM_REST_R); // viewer's right (the waving arm, like the reference)
  const armL = makeArm(-1, ARM_REST_L); // viewer's left (rests across the front)

  // ---- per-frame ----
  const mixArm = (target: ArmAngles, w: number, rest: ArmAngles, acc: ArmAngles) => {
    acc.a += (target.a - rest.a) * w;
    acc.b += (target.b - rest.b) * w;
    acc.e += (target.e - rest.e) * w;
    acc.t += (target.t - rest.t) * w;
  };
  const mixHand = (target: HandShape, w: number, acc: HandShape) => {
    acc.curl += (target.curl - HAND_REST.curl) * w;
    acc.spread += (target.spread - HAND_REST.spread) * w;
    acc.thumbSpread += (target.thumbSpread - HAND_REST.thumbSpread) * w;
    acc.thumbCurl += (target.thumbCurl - HAND_REST.thumbCurl) * w;
  };
  const acc: ArmAngles = { a: 0, b: 0, e: 0, t: 0 };
  const hacc: HandShape = { curl: 0, spread: 0, thumbSpread: 0, thumbCurl: 0 };
  const qBody = new THREE.Quaternion();
  const qDance = new THREE.Quaternion();
  const qHead = new THREE.Quaternion();
  const qTmp = new THREE.Quaternion();
  const qTmp2 = new THREE.Quaternion();
  const qLimb = new THREE.Quaternion();
  const eBody = new THREE.Euler();
  const eHead = new THREE.Euler();
  const vDir = new THREE.Vector3();
  const vDown = new THREE.Vector3(0, -1, 0);
  const qBodyInv = new THREE.Quaternion();
  /** Points a limb group (hanging along -Y) along a world direction; `rel` = parent's quaternion so the elbow / knee stays local. */
  /** Keeps a limb direction (body space, +z = in front of the chest) from swinging behind the given z: arms must never end up behind the body. */
  const keepInFront = (v: THREE.Vector3, minZ: number) => {
    if (v.z >= minZ) return v.normalize();
    const flat = Math.hypot(v.x, v.y) || 1;
    const k = Math.sqrt(Math.max(0, 1 - minZ * minZ)) / flat;
    return v.set(v.x * k, v.y * k, minZ).normalize();
  };
  const aim = (grp: THREE.Object3D, d: [number, number, number], w: number, out: THREE.Quaternion, minZ = -2) => {
    vDir.set(d[0], d[1], d[2]).applyQuaternion(qBodyInv).normalize();
    if (minZ > -1) keepInFront(vDir, minZ);
    out.setFromUnitVectors(vDown, vDir);
    grp.quaternion.slerp(out, w);
  };
  const neonColor = new THREE.Color();
  const moodColor = new THREE.Color();
  const tones: Tones = resolveTones({ eyeWarm: 0, fxRed: 0, fxGreen: 0, fxViolet: 0, fxGold: 0, fxDusk: 0 });
  const setTone = (c: THREE.Color, tone: [number, number, number]) => c.setRGB(tone[0] / 255, tone[1] / 255, tone[2] / 255, THREE.SRGBColorSpace);

  const applyArm = (arm: ArmRig, w: ArmWeightsIn, t: number) => {
    Object.assign(acc, arm.rest);
    Object.assign(hacc, HAND_REST);
    mixArm(ARM_CHIN, w.chin, arm.rest, acc);
    mixArm(ARM_TALK, w.talk, arm.rest, acc);
    mixArm(ARM_THUMB, w.thumb, arm.rest, acc);
    mixArm(ARM_WAVE, w.wave, arm.rest, acc);
    mixArm(ARM_CHEER, w.cheer, arm.rest, acc);
    mixArm(ARM_HEART, w.heart, arm.rest, acc);
    mixArm(ARM_OPEN, w.open, arm.rest, acc);
    mixArm(ARM_FRONT, w.front, arm.rest, acc);
    mixArm(ARM_FIRM, w.firm, arm.rest, acc);
    mixArm(ARM_DROOP, w.droop, arm.rest, acc);
    mixHand(HAND_CHIN, w.chin, hacc);
    mixHand(HAND_TALK, Math.max(w.talk, w.cheer * 0.4), hacc);
    mixHand(HAND_THUMB, w.thumb, hacc);
    mixHand(HAND_WAVE, Math.max(w.wave, w.cheer), hacc);
    mixHand(HAND_OPEN, w.open, hacc);
    mixHand(HAND_SOFT, Math.max(w.heart, w.front * 0.6), hacc);
    mixHand(HAND_FIST, w.firm, hacc);
    mixHand(HAND_LIMP, w.droop, hacc);

    const ph = arm.side === 1 ? 0 : 1.7; // desynchronise the two arms
    // procedural life on top of the poses
    acc.e += 0.28 * w.talk * Math.sin(t * 5.2 + ph) + 0.5 * w.wave * Math.sin(t * 9) + 0.12 * w.cheer * Math.sin(t * 8 + ph) + 0.05 * w.thumb * Math.sin(t * 6);
    acc.a += 0.08 * w.talk * Math.sin(t * 3.1 + 1 + ph) + 0.1 * w.cheer * Math.sin(t * 8 + ph + 1.2);
    acc.b += 0.1 * w.talk * Math.sin(t * 4 + ph) + 0.08 * w.wave * Math.sin(t * 9 + 0.6);
    acc.a = Math.min(acc.a, 0.1); // the upper arm never swings back behind the torso
    arm.shoulder.rotation.set(acc.a, -arm.side * acc.t, arm.side * acc.b); // Euler XYZ: outward swing (z) first, then the inward twist (y), then the forward pitch (x)
    arm.elbow.rotation.x = acc.e;

    // fingers: curl toward the palm, splay with `spread`; a little finger ripple while waving
    const h = arm.hand;
    h.fingers.forEach((f, i) => {
      const ripple = 0.12 * w.wave * Math.sin(t * 9 + i * 0.7);
      const c = Math.max(0, hacc.curl + ripple);
      f.base.rotation.set(c * 0.85, 0, (f.x / 0.12) * 0.17 * hacc.spread);
      f.tip.rotation.x = c * 0.85;
      f.end.rotation.x = c * 0.55;
    });
    h.thumbBase.rotation.set(hacc.thumbCurl, 0, -arm.side * hacc.thumbSpread);
    h.thumbTip.rotation.x = hacc.thumbCurl * 0.8;
  };

  return {
    root,
    update(p, _state, t, _dt, dance) {
      // eyes (texture redraw only when the expression changed, ~15x a second while hearts / stars / tears animate)
      eyeTex.update(p, t);
      resolveTones(p, tones);
      const mood = moodStrength(p);

      // head & body (relaxed 3/4 stance + the brain's pose)
      // trembling (rage, fear, sobbing): a fast little shake of the whole body and head
      const sh = p.shake;
      const shX = sh > 0.01 ? Math.sin(t * 43) * 0.016 * sh : 0;
      const k0 = root.userData.square ? 0 : 1; // on the SoulTalk stage SAMZ stands square to the viewer
      head.rotation.set(p.headPitch, p.headYaw + BASE.headYaw * k0, p.headRoll + BASE.headRoll * k0 + (sh > 0.01 ? Math.sin(t * 57 + 1) * 0.022 * sh : 0));
      body.rotation.set(p.bodyPitch, p.bodyYaw + BASE.bodyYaw * k0, p.bodyLean + BASE.bodyLean * k0);
      body.position.set(shX, p.bob, 0);
      const dw = dance && dance.weight > 0.001 ? dance.weight : 0;
      if (dw > 0) {
        const df = dance!.frame;
        const e = dw * dw * (3 - 2 * dw);
        // torso: the pose's own lean blended towards the dancer's torso (a little damped so it never over-twists)
        qBody.setFromEuler(eBody.set(body.rotation.x, body.rotation.y, body.rotation.z, "XYZ"));
        qDance.set(df.torso[0], df.torso[1], df.torso[2], df.torso[3]);
        qTmp.identity().slerp(qDance, 0.85);
        body.quaternion.copy(qBody.slerp(qTmp, e));
        // head: relative to the torso
        qHead.setFromEuler(eHead.set(head.rotation.x, head.rotation.y, head.rotation.z, "YXZ"));
        qTmp2.set(df.head[0], df.head[1], df.head[2], df.head[3]);
        qTmp.copy(body.quaternion).invert().multiply(qTmp2); // head orientation relative to the (damped) torso
        head.quaternion.copy(qHead.slerp(qTmp, e));
        // hips: bob and sway (clamped; the robot is small)
        const k = 3.2 * 0.4;
        body.position.x += Math.max(-0.35, Math.min(0.35, df.hip[0] * k)) * e;
        body.position.y += Math.max(-0.3, Math.min(0.3, df.hip[1] * k)) * e;
      }
      const br = p.breath;
      // heartbeat of the chest core: a "lub-dub" that is calm for love and racing for rage or fear
      const beat = p.pulse > 0.02 ? heartbeat(t, heartbeatHz(p)) * p.pulse : 0;
      torso.scale.set(1 + 0.012 * br + 0.012 * beat, 1 + 0.016 * br + 0.01 * beat, 1 + 0.012 * br + 0.012 * beat);
      core.scale.setScalar(1 + 0.45 * beat);
      coreHalo.scale.set(0.85 * (1 + 0.5 * beat), 0.85 * (1 + 0.5 * beat), 1);

      // headphones: ear cups sway a little against the head's motion
      cups[0].rotation.z = p.phones - p.headRoll * 0.3;
      cups[1].rotation.z = -p.phones - p.headRoll * 0.3;

      // glow intensity on neon parts, halos and the aura
      const glowNow = p.glow + 0.16 * p.voice; // the lights flicker with the voice while speaking
      const g = 0.72 + 0.28 * glowNow;
      neonColor.setRGB(0.29 * g, 0.94 * g, 1.0 * g);
      // the feeling's colour: all the neon (rings, stripes, chest core), halos, aura and headphone shells follow it
      const k = Math.min(1, mood * 1.3);
      if (k > 0.001) {
        setTone(moodColor, tones.neon);
        neonColor.lerp(moodColor.multiplyScalar(0.55 + 0.45 * g), k);
      }
      neon.color.copy(neonColor);
      setTone(haloMat.color, tones.neon);
      setTone(auraMat.color, tones.aura);
      setTone(blue.color, tones.shell);
      if (mood > 0.03) setTone(blue.emissive, tones.shell);
      else blue.emissive.setRGB(0, 0, 0);
      blue.emissiveIntensity = 0.28 * mood;
      haloMat.opacity = Math.min(0.9, 0.22 + 0.28 * glowNow);
      auraMat.opacity = Math.min(1, 0.45 + 0.35 * glowNow);
      aura.scale.setScalar(4.0 + 0.35 * glowNow + 0.08 * Math.sin(t * 1.6));
      visorMat.emissiveIntensity = 1.35 + 0.15 * glowNow;

      applyArm(armR, { chin: p.rChin, talk: p.rTalk, thumb: p.rThumb, wave: p.rWave, cheer: p.rCheer, heart: p.rHeart, open: p.open, front: p.front, firm: p.firm, droop: p.droop }, t);
      applyArm(armL, { chin: 0, talk: p.lTalk, thumb: 0, wave: 0, cheer: p.lCheer, heart: 0, open: p.open, front: p.front, firm: p.firm, droop: p.droop }, t);
      if (dw > 0) {
        const df = dance!.frame;
        const e = dw * dw * (3 - 2 * dw);
        qBodyInv.copy(body.quaternion).invert();
        // character's left (index 0,1) = the robot's +x arm (armR); right (2,3) = armL
        for (const [arm, iu, iF] of [[armR, 0, 1], [armL, 2, 3]] as Array<[ArmRig, number, number]>) {
          aim(arm.shoulder, df.dirs[iu], e, qLimb, 0.15); // upper arm: never behind the torso
          qTmp.copy(arm.shoulder.quaternion); // the blended upper-arm rotation (parent of the elbow)
          // forearm: aim in body space, then express relative to the (blended) upper arm
          vDir.set(df.dirs[iF][0], df.dirs[iF][1], df.dirs[iF][2]).applyQuaternion(qBodyInv).normalize();
          keepInFront(vDir, 0.4); // forearm and hand stay in front of the body
          qLimb.setFromUnitVectors(vDown, vDir).premultiply(qTmp.invert());
          arm.elbow.quaternion.slerp(qLimb, e);
        }
        // legs: [viewer-left (-x) = character's right, viewer-right (+x) = character's left]
        const legDirs: Array<[number, number]> = [[6, 7], [4, 5]];
        legs.forEach((lg, n) => {
          lg.hip.quaternion.identity();
          aim(lg.hip, df.dirs[legDirs[n][0]], e, qLimb);
          qTmp.copy(lg.hip.quaternion);
          vDir.set(df.dirs[legDirs[n][1]][0], df.dirs[legDirs[n][1]][1], df.dirs[legDirs[n][1]][2]).applyQuaternion(qBodyInv).normalize();
          qLimb.setFromUnitVectors(vDown, vDir).premultiply(qTmp.invert());
          lg.knee.quaternion.identity().slerp(qLimb, e);
        });
      } else {
        for (const lg of legs) {
          lg.hip.quaternion.identity();
          lg.knee.quaternion.identity();
        }
      }
    },
    dispose() {
      root.traverse((o: THREE.Object3D) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      for (const mat of [armor, joint, blackShell, blue, navy, neon, visorMat, bezelMat, auraMat, haloMat]) mat.dispose();
      eyeTex.dispose();
      auraTex.dispose();
      dotTex.dispose();
    },
  };
}
