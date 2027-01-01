/**
 * Body measurements of the SAMZ robot and the pure geometry that makes garments fit it. No Three.js here, so the tests can prove the
 * fit numerically. The numbers mirror lib/robot/rig.ts (TORSO, SHOULDER, limb capsules, leg pivots); `fit.test` checks the torso formula
 * against rig.ts's own torsoPoint so the two can never drift apart silently.
 */
export const BODY = {
  torso: { sx: 1.02, sy: 1.04, sz: 0.68, cy: -1.02, boxy: 3.2, taper: 0.4 },
  shoulder: { x: 1.2, y: -0.3, z: 0.02 },
  upperArm: { len: 0.3, r: 0.23 }, // capsule, total length = len + 2r
  forearm: { len: 0.26, r: 0.19 },
  hip: { x: 0.37, y: -2.02, z: 0.02 },
  thigh: { len: 0.14, r: 0.25 },
  shin: { len: 0.12, r: 0.22 },
  kneeY: -0.53, // knee pivot below the hip pivot
  neckY: -0.04,
};
export const UPPER_ARM_LEN = BODY.upperArm.len + BODY.upperArm.r * 2; // 0.76
export const FOREARM_LEN = BODY.forearm.len + BODY.forearm.r * 2; // 0.64

/** Normalised height (-1 bottom .. 1 top) of a body-space Y on the torso ellipsoid. */
export const torsoNormY = (y: number) => (y - BODY.torso.cy) / BODY.torso.sy;

/** Torso surface cross-section at body height `y`: [x, z] for angle `theta` (0 = +x, PI/2 = +z, the front). `inflate` is added outward. */
export function torsoRing(y: number, theta: number, inflate = 0, scale = 1): [number, number] {
  const T = BODY.torso;
  const ny = Math.max(-0.999, Math.min(0.999, torsoNormY(y)));
  const n = T.boxy;
  const r = Math.pow(1 - Math.pow(Math.abs(ny), n), 1 / n);
  const f = 1 - T.taper * (1 - (ny + 1) / 2);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const e = 2 / n;
  const x = T.sx * f * r * Math.sign(c) * Math.pow(Math.abs(c), e);
  const z = T.sz * f * r * Math.sign(s) * Math.pow(Math.abs(s), e);
  const len = Math.hypot(x, z) || 1;
  return [(x + (x / len) * inflate) * scale, (z + (z / len) * inflate) * scale];
}

/** Front surface Z of the torso at height y (where a chest logo sits). */
export const torsoFrontZ = (y: number, inflate = 0) => torsoRing(y, Math.PI / 2, inflate)[1];

/** Garment looseness 0..1 -> how far the cloth stands off the body. */
export const looseness = (fit: number, base: number, range: number) => base + Math.min(1, Math.max(0, fit)) * range;

export interface TubeSpec { rTop: number; rBottom: number; length: number }

/** Radius a sleeve/leg tube needs so it always clears the limb capsule underneath (limb radius + ease). */
export const tubeRadius = (limbR: number, ease: number) => limbR + ease;

/**
 * Garment cross-section at body height `y`. On the chest it follows the torso (plus `ease`); towards the hips it widens into a rounded
 * oval that covers the waist joint and the top of the trousers, so a shirt never sinks into the narrowing torso or the pants.
 */
export const WAIST_Y = -1.9;
export const HIP = { a: 0.715, b: 0.515 }; // just outside the trouser waistline (garments.ts PELVIS)
export function garmentRing(y: number, theta: number, ease: number): [number, number] {
  const [tx, tz] = torsoRing(Math.max(y, -1.8), theta, ease);
  const u = Math.min(1, Math.max(0, (-1.3 - y) / 0.45));
  const w = u * u * (3 - 2 * u);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const hx = (HIP.a + ease * 0.6) * Math.sign(c) * Math.pow(Math.abs(c), 2 / 2.6);
  const hz = (HIP.b + ease * 0.6) * Math.sign(s) * Math.pow(Math.abs(s), 2 / 2.6);
  const out = (t: number, h: number) => (Math.abs(h) > Math.abs(t) ? t + (h - t) * w : t);
  return [out(tx, hx), out(tz, hz)];
}
