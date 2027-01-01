/** Hand shapes as plain triangle data (no Three.js): a lofted palm and tapered finger bones with rounded ends. */
export interface Shape { pos: number[]; idx: number[] }

/** Rings of [y, halfWidth, halfDepth], top to bottom. `square` > 2 flattens the cross-section like a palm. */
function loft(rings: Array<[number, number, number]>, square = 2, segs = 24): Shape {
  const pos: number[] = [], idx: number[] = [];
  const e = 2 / square;
  for (const [y, w, d] of rings) for (let k = 0; k <= segs; k++) {
    const c = Math.cos((k / segs) * Math.PI * 2), s = Math.sin((k / segs) * Math.PI * 2);
    pos.push(w * Math.sign(c) * Math.abs(c) ** e, y, d * Math.sign(s) * Math.abs(s) ** e);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let k = 0; k < segs; k++) {
    const a = i * (segs + 1) + k, b = a + segs + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  return { pos, idx };
}

/** A bone hanging from its joint (y = 0) down to y = -len, radius r0 at the joint and r1 at the far end, both ends rounded. */
export function bone(len: number, r0: number, r1: number): Shape {
  const rings: Array<[number, number, number]> = [];
  const steps = 6;
  for (let i = 0; i <= steps; i++) { const a = (1 - i / steps) * (Math.PI / 2); const r = Math.max(0.0005, r0 * Math.cos(a)); rings.push([r0 * Math.sin(a), r, r]); }
  for (let i = 0; i <= steps; i++) { const a = (i / steps) * (Math.PI / 2); const r = Math.max(0.0005, r1 * Math.cos(a)); rings.push([-len - r1 * Math.sin(a), r, r]); }
  return loft(rings, 2, 16);
}

/** Narrow at the wrist, widest just below the knuckles. */
export const palm = (): Shape => loft([[0.19, 0.01, 0.008], [0.18, 0.11, 0.09], [0.1, 0.142, 0.106], [0.02, 0.172, 0.108], [-0.07, 0.186, 0.096], [-0.13, 0.18, 0.074], [-0.165, 0.15, 0.052], [-0.18, 0.02, 0.012]], 2.5, 32);

/** Finger layout, little finger to index or back: x on the palm and the three bone lengths. */
export const FINGERS: Array<{ x: number; drop: number; len: [number, number, number] }> = [
  { x: -0.129, drop: -0.135, len: [0.078, 0.054, 0.038] },
  { x: -0.043, drop: -0.15, len: [0.094, 0.064, 0.044] },
  { x: 0.043, drop: -0.15, len: [0.09, 0.062, 0.042] },
  { x: 0.129, drop: -0.135, len: [0.066, 0.046, 0.034] },
];

/** Chunky glove fingers: radius of each bone at its two ends, then the two thumb bones. */
export const FINGER_R: Array<[number, number]> = [[0.052, 0.049], [0.05, 0.047], [0.048, 0.044]];
export const THUMB = { len: [0.11, 0.08] as const, r: [[0.072, 0.06], [0.062, 0.05]] as Array<[number, number]> };
