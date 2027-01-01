/** The glowing round platform SAMZ stands on in SoulTalk. It lives in the same 3D scene as the robot, so the feet always meet it. */
import * as THREE from "three";
import { RINGS, TIERS, type Ring, type Tier } from "./platform-spec";

/** Height of the platform's top face: just under the soles. */
export const PLATFORM_TOP = -3.26;

export function createPlatform(tiers: Tier[] = TIERS, rings: Ring[] = RINGS, slits = true) {
  const lowest = tiers.reduce((a, b) => (b.y - b.h < a.y - a.h ? b : a));
  const wide = lowest.bottom / 1.8; // the shadow and reflection grow with the base
  const group = new THREE.Group();
  group.name = "SAMZ_Platform";
  const owned: Array<{ dispose(): void }> = [];
  const keep = <T extends { dispose(): void }>(x: T): T => (owned.push(x), x);
  const light = (color: string, opacity = 1) =>
    keep(new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: opacity < 1, opacity, blending: opacity < 1 ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: opacity >= 1 }));

  for (const t of tiers) {
    const mat = keep(new THREE.MeshStandardMaterial({ color: t.color, roughness: t.gloss ? 0.08 : 0.28, metalness: t.gloss ? 0.55 : 0.85 }));
    const m = new THREE.Mesh(keep(new THREE.CylinderGeometry(t.top, t.bottom, t.h, 128)), mat);
    m.position.y = PLATFORM_TOP + t.y - t.h / 2;
    group.add(m);
  }

  const ring = (radius: number, tube: number, y: number, mat: THREE.Material, arc = Math.PI * 2, turn = 0) => {
    const m = new THREE.Mesh(keep(new THREE.TorusGeometry(radius, tube, 10, 160, arc)), mat);
    m.rotation.set(Math.PI / 2, 0, turn);
    m.position.y = y;
    group.add(m);
    return m;
  };
  for (const r of rings) {
    ring(r.r, r.tube, PLATFORM_TOP + r.y, light(r.color));
    // two wider, faint shells around each light give it a neon bloom without post-processing
    ring(r.r, r.tube * 2.4, PLATFORM_TOP + r.y, light(r.color, r.glow * 1.6));
    ring(r.r, r.tube * 5, PLATFORM_TOP + r.y, light("#0a66ff", r.glow * 0.6));
  }
  // it rests on the floor: a tight dark contact shadow under the base, then a wide blue reflection around it
  const blot = (size: number, y: number, inner: string, mid: string, at: number, additive: boolean) => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const x = c.getContext("2d");
    if (x) {
      const fill = x.createRadialGradient(128, 128, 0, 128, 128, 128);
      fill.addColorStop(0, inner);
      fill.addColorStop(at, mid);
      fill.addColorStop(1, "rgba(0,0,0,0)");
      x.fillStyle = fill;
      x.fillRect(0, 0, 256, 256);
    }
    const m = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(size, size)),
      keep(new THREE.MeshBasicMaterial({ map: keep(new THREE.CanvasTexture(c)), transparent: true, depthWrite: false, toneMapped: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending })),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    group.add(m);
  };
  const floor = PLATFORM_TOP + lowest.y - lowest.h - 0.002;
  blot(4.5 * wide, floor, "rgba(0,4,30,0.85)", "rgba(0,6,45,0.75)", 0.8, false);
  blot(5.2 * wide, floor + 0.002, "rgba(0,0,0,0)", "rgba(20,120,255,0.45)", 0.7, true);

  // two small lights on the front of the base
  const slitGeo = keep(new THREE.BoxGeometry(0.26, 0.028, 0.02));
  const slitMat = light("#bfeaff");
  for (const a of slits ? [-0.75, 0.75] : []) {
    const slit = new THREE.Mesh(slitGeo, slitMat);
    slit.position.set(Math.sin(a) * 1.775, PLATFORM_TOP - 0.135, Math.cos(a) * 1.775);
    slit.rotation.y = a;
    group.add(slit);
  }

  // soft pool of light on the top face
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d");
  if (g) {
    const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    fill.addColorStop(0, "rgba(40,140,255,0.55)");
    fill.addColorStop(0.7, "rgba(20,90,255,0.2)");
    fill.addColorStop(1, "rgba(0,40,200,0)");
    g.fillStyle = fill;
    g.fillRect(0, 0, 128, 128);
  }
  const glow = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(2.66, 2.66)),
    keep(new THREE.MeshBasicMaterial({ map: keep(new THREE.CanvasTexture(canvas)), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = PLATFORM_TOP + 0.012;
  group.add(glow);

  // stage lights that make the turning visible: studs round the base, bright arcs on the step, a tick dial on the deck
  const deck = tiers[0]!.top;
  const base = (lowest.top + lowest.bottom) / 2;
  const stud = keep(new THREE.BoxGeometry(0.11, 0.05, 0.03));
  const tick = keep(new THREE.BoxGeometry(0.018, 0.004, 0.13));
  const bright = light("#dff6ff");
  const cyan = light("#19d3ff");
  const soft = light("#5fc8ff", 0.55);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const m = new THREE.Mesh(stud, i % 3 ? cyan : bright);
    m.position.set(Math.sin(a) * (base + 0.005), PLATFORM_TOP + lowest.y - lowest.h / 2, Math.cos(a) * (base + 0.005));
    m.rotation.y = a;
    group.add(m);
  }
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const m = new THREE.Mesh(tick, soft);
    const r = deck * (i % 4 ? 0.87 : 0.84);
    m.position.set(Math.sin(a) * r, PLATFORM_TOP + 0.012, Math.cos(a) * r);
    m.rotation.y = a;
    m.scale.z = i % 4 ? 0.6 : 1.2;
    group.add(m);
  }
  for (let i = 0; i < 3; i++) {
    const turn = (i / 3) * Math.PI * 2;
    ring((deck + base) / 2, 0.028, PLATFORM_TOP + lowest.y + 0.008, bright, 0.9, turn);
    ring(deck * 0.66, 0.012, PLATFORM_TOP + 0.014, cyan, 1.3, turn + 1);
  }
  // a low curtain of light rising from the rim of the deck
  const fade = document.createElement("canvas");
  fade.width = 4;
  fade.height = 64;
  const f = fade.getContext("2d");
  if (f) {
    const fill = f.createLinearGradient(0, 64, 0, 0);
    fill.addColorStop(0, "rgba(40,190,255,0.75)");
    fill.addColorStop(0.45, "rgba(20,120,255,0.2)");
    fill.addColorStop(1, "rgba(0,60,255,0)");
    f.fillStyle = fill;
    f.fillRect(0, 0, 4, 64);
  }
  const aura = new THREE.Mesh(
    keep(new THREE.CylinderGeometry(deck, deck, 0.42, 96, 1, true)),
    keep(new THREE.MeshBasicMaterial({ map: keep(new THREE.CanvasTexture(fade)), transparent: true, opacity: 0.6, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })),
  );
  aura.position.y = PLATFORM_TOP + 0.21;
  group.add(aura);

  return {
    group,
    /** The outer light breathes very slowly. */
    update(t: number) {
      glow.material.opacity = 0.85 + 0.15 * Math.sin(t * 1.4);
      aura.material.opacity = 0.5 + 0.18 * Math.sin(t * 2);
    },
    dispose: () => owned.forEach((x) => x.dispose()),
  };
}
