/**
 * Clothing shapes as plain triangle data (no Three.js), in the local space of the robot's joints. products.ts turns each Part into a
 * mesh; keeping the geometry pure means fit can be checked (and previewed) without a browser.
 */
import { BODY, FOREARM_LEN, UPPER_ARM_LEN, garmentRing, tubeRadius } from "./fit";
import type { ProductSpec } from "./spec";

export type Role = "primary" | "secondary" | "accent" | "trim" | "hardware" | "glow";
export interface Part { node: string; name: string; role: Role; pos: number[]; uv: number[]; idx: number[]; hide?: string[] }
type V = [number, number, number];

const TAU = Math.PI * 2;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const P = (spec: ProductSpec, id: string) => spec.params[id] ?? 0.5;

/** Grid surface: fn(u, v) with u, v in 0..1. */
function grid(node: string, name: string, role: Role, nu: number, nv: number, fn: (u: number, v: number) => V): Part {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nv; i++) for (let k = 0; k <= nu; k++) { pos.push(...fn(k / nu, i / nv)); uv.push(k / nu, i / nv); }
  for (let i = 0; i < nv; i++) for (let k = 0; k < nu; k++) {
    const a = i * (nu + 1) + k, b = a + nu + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  return { node, name, role, pos, uv, idx };
}

/** Smooth tube through profile points [y, radiusX, radiusZ, centreZ], top to bottom. `square` > 2 gives a boxier section. */
function profile(node: string, name: string, role: Role, pts: Array<[number, number, number, number?]>, square = 2, segs = 48): Part {
  const n = pts.length - 1;
  return grid(node, name, role, segs, n * 16, (u, v) => {
    const s = v * n, i = Math.min(n - 1, Math.floor(s)), t = s - i;
    const a = pts[i], b = pts[i + 1];
    const c = Math.cos(u * TAU), d = Math.sin(u * TAU), e = 2 / square;
    return [lerp(a[1], b[1], t) * Math.sign(c) * Math.abs(c) ** e, lerp(a[0], b[0], t), lerp(a[3] ?? 0, b[3] ?? 0, t) + lerp(a[2], b[2], t) * Math.sign(d) * Math.abs(d) ** e];
  });
}

/** Round cord along a polyline. */
function cord(node: string, name: string, role: Role, pts: V[], r: number): Part {
  const n = pts.length - 1;
  return grid(node, name, role, 8, n * 3, (u, v) => {
    const s = v * n, i = Math.min(n - 1, Math.floor(s)), t = s - i;
    const a = pts[i], b = pts[i + 1];
    let dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    // two axes perpendicular to the segment
    let px = -dz, py = 0, pz = dx;
    if (Math.hypot(px, pz) < 1e-3) { px = 1; pz = 0; }
    const pl = Math.hypot(px, py, pz);
    px /= pl; pz /= pl;
    const qx = dy * pz - dz * py, qy = dz * px - dx * pz, qz = dx * py - dy * px;
    const c = Math.cos(u * TAU) * r, q = Math.sin(u * TAU) * r;
    return [lerp(a[0], b[0], t) + px * c + qx * q, lerp(a[1], b[1], t) + py * c + qy * q, lerp(a[2], b[2], t) + pz * c + qz * q];
  });
}

/** `e` below 1 squares it off (patch pockets). */
const ellipsoid = (node: string, name: string, role: Role, c: V, r: V, e = 1): Part =>
  grid(node, name, role, 24, 16, (u, v) => {
    const th = u * TAU, ph = v * Math.PI;
    const q = (x: number) => Math.sign(x) * Math.abs(x) ** e;
    return [c[0] + r[0] * q(Math.sin(ph) * Math.cos(th)), c[1] + r[1] * q(Math.cos(ph)), c[2] + r[2] * q(Math.sin(ph) * Math.sin(th))];
  });

/**
 * Makes cloth look worn instead of moulded: soft creases where fabric bunches (elbows, wrists, knees, ankles, waist sides) and fine
 * ridges on ribbed cuffs and hems. Points only ever move outward, so nothing can sink into the body.
 */
function drape(parts: Part[]): Part[] {
  const bump = (y: number, c: number, w: number) => Math.max(0, 1 - ((y - c) / w) ** 2);
  for (const p of parts) {
    const rib = p.name === "cuff" || (p.name === "hem" && p.role === "secondary");
    for (let i = 0; i < p.pos.length; i += 3) {
      const x = p.pos[i], y = p.pos[i + 1], z = p.pos[i + 2], th = Math.atan2(z, x);
      let k = 0;
      if (rib) k = 0.01 * (1 + Math.cos(th * (p.name === "cuff" ? 24 : 36)));
      else {
        let w = 0, amp = 0.024;
        if (p.name === "sleeve") w = bump(y, -0.66, 0.2);
        else if (p.name === "sleeve-fore") w = bump(y, -0.08, 0.16) + bump(y, -0.47, 0.14);
        else if (p.name === "thigh") w = bump(y, -0.45, 0.14);
        else if (p.name === "shin") w = bump(y, -0.3, 0.13);
        else if (p.name === "body") { w = bump(y, -1.45, 0.4) * Math.cos(th) ** 4; amp = 0.018; }
        if (w > 0) k = amp * w * Math.max(0, Math.sin(y * 26 + th + 0.8 * Math.sin(th * 2))) ** 2;
      }
      if (k) { p.pos[i] = x * (1 + k); p.pos[i + 2] = z * (1 + k); }
    }
  }
  return parts;
}

// ---------------------------------------------------------------------------------------------
// PANTS
// ---------------------------------------------------------------------------------------------
/** Leg radii [thigh, knee, ankle]. Never below the limb underneath (thigh .25, shin .22, shin stripe .24). */
export const LEG: Record<string, [number, number, number]> = {
  slim: [0.3, 0.262, 0.248],
  straight: [0.315, 0.292, 0.282],
  wide: [0.32, 0.33, 0.385],
  baggy: [0.355, 0.355, 0.31],
  cargo: [0.355, 0.35, 0.295],
  joggers: [0.33, 0.29, 0.25],
  cargojog: [0.358, 0.342, 0.252],
  shorts: [0.33, 0.31, 0.31],
};
/** Waist-to-crotch sections [y, halfWidth, halfDepth] in body space: wide enough to hide the hip joints, no wider. */
export const PELVIS: Array<[number, number, number]> = [[-1.8, 0.625, 0.445], [-1.92, 0.665, 0.47], [-2.06, 0.685, 0.465], [-2.18, 0.665, 0.41], [-2.27, 0.52, 0.29], [-2.31, 0.02, 0.02]];

export function pantsParts(spec: ProductSpec): Part[] {
  const fit = P(spec, "fit"), len = P(spec, "length"), waist = P(spec, "waist");
  const style = LEG[spec.style] ? spec.style : "straight";
  const extra = (fit - 0.5) * 0.04;
  const [rT, rK, rA] = LEG[style].map((r, i) => Math.max([0.29, 0.255, 0.245][i], r + extra));
  const shorts = style === "shorts", cargo = style === "cargo" || style === "cargojog", jog = style === "joggers" || style === "cargojog", denim = spec.pattern === "denim";
  const out: Part[] = [];
  const B = "SAMZ_Body";

  const pelvis = profile(B, "pelvis", "primary", PELVIS.map(([y, a, b]) => [y, a, b]), 2.5);
  pelvis.hide = ["SAMZ_HipGuard", "SAMZ_Waist"];
  out.push(pelvis);
  const bandH = 0.07 + 0.06 * waist;
  out.push(profile(B, "waistband", jog ? "secondary" : "primary", [[-1.775, 0.636, 0.456], [-1.775 - bandH, 0.672, 0.482]], 2.5));
  out.push(profile(B, "waist-lining", "trim", [[-1.79, 0.62, 0.44], [-1.792, 0.01, 0.01]], 2.5));
  const front = (y: number) => (y > -1.92 ? lerp(0.45, 0.47, (-1.8 - y) / 0.12) : 0.47) + 0.014;
  if (!jog) {
    out.push(cord(B, "belt-line", "secondary", Array.from({ length: 41 }, (_, i) => { const t = (i / 40) * TAU, y = -1.775 - bandH; const c = Math.cos(t), s = Math.sin(t); return [0.674 * Math.sign(c) * Math.abs(c) ** 0.8, y, 0.485 * Math.sign(s) * Math.abs(s) ** 0.8] as V; }), 0.008));
    out.push(cord(B, "fly", "secondary", [[0, -1.8 - bandH, front(-1.9)], [0.005, -2.06, 0.478], [-0.04, -2.17, 0.43]], 0.009));
    out.push(ellipsoid(B, "button", "hardware", [0, -1.775 - bandH / 2, front(-1.82) + 0.004], [0.028, 0.028, 0.014]));
  } else {
    for (const s of [-1, 1]) out.push(cord(B, "drawcord", "accent", [[s * 0.03, -1.84, 0.485], [s * 0.09, -1.98, 0.495], [s * 0.1, -2.07, 0.485]], 0.012));
  }
  if (denim) for (const s of [-1, 1]) out.push(cord(B, "pocket-stitch", "secondary", [[s * 0.2, -1.84, 0.475], [s * 0.3, -1.99, 0.475], [s * 0.52, -2.02, 0.4]], 0.007));

  const knee = Math.abs(BODY.kneeY);
  const ankle = 0.38 + 0.06 * len; // ends above the shoe
  for (const sd of ["L", "R"] as const) {
    const s = sd === "L" ? -1 : 1;
    const H = `SAMZ_Hip${sd}`, K = `SAMZ_Knee${sd}`;
    const top = Math.min(rT, 0.3);
    if (shorts) {
      const l = knee * (0.6 + 0.35 * len);
      out.push(profile(H, "thigh", "primary", [[0.02, top, top], [-0.2, rT, rT, 0.01], [-l, rK, rK, 0.025]]));
      out.push(profile(H, "hem", "secondary", [[-l + 0.06, rK + 0.008, rK + 0.008, 0.025], [-l, rK + 0.01, rK + 0.01, 0.025]]));
      continue;
    }
    out.push(profile(H, "thigh", "primary", [[0.02, top, top], [-0.2, rT, rT, 0.01], [-knee, rK, rK, 0.03]]));
    out.push(ellipsoid(K, "knee", "primary", [0, 0, 0], [rK * 0.97, rK * 0.97, rK * 0.97]));
    out.push(profile(K, "shin", "primary", [[0, rK, rK], [-ankle * 0.55, lerp(rK, rA, 0.45), lerp(rK, rA, 0.45)], [-ankle, rA, rA]]));
    out.push(profile(K, "ankle-hem", jog ? "secondary" : "primary", [[-ankle + (jog ? 0.09 : 0.035), rA + 0.008, rA + 0.008], [-ankle, rA + 0.01, rA + 0.01]]));
    if (denim || cargo) {
      out.push(cord(H, "side-seam", "secondary", [[s * (top + 0.004), 0, 0], [s * (rT + 0.004), -0.2, 0.01], [s * (rK + 0.004), -knee, 0.03]], 0.007));
      out.push(cord(K, "side-seam", "secondary", [[s * (rK + 0.004), 0, 0], [s * (lerp(rK, rA, 0.45) + 0.004), -ankle * 0.55, 0], [s * (rA + 0.004), -ankle, 0]], 0.007));
    } else if (!jog) {
      out.push(cord(H, "crease", "secondary", [[0, -0.2, rT + 0.012], [0, -knee, rK + 0.032]], 0.006));
      out.push(cord(K, "crease", "secondary", [[0, 0, rK + 0.002], [0, -ankle * 0.55, lerp(rK, rA, 0.45) + 0.002], [0, -ankle + 0.02, rA + 0.002]], 0.006));
    }
    if (cargo) {
      out.push(ellipsoid(H, "cargo-pocket", "primary", [s * rK, -0.38, 0.02], [0.055, 0.14, 0.16], 0.35));
      out.push(cord(H, "cargo-flap", "secondary", [[s * (rK + 0.052), -0.3, -0.1], [s * (rK + 0.075), -0.29, 0.02], [s * (rK + 0.052), -0.3, 0.14]], 0.012));
    }
    // a contrast racing stripe down the outer leg
    if (!spec.glow && !cargo && !denim && spec.colors.accent !== spec.colors.trim) {
      for (const dz of [-0.028, 0.028]) {
        out.push(cord(H, "leg-stripe", "accent", [[s * (top + 0.008), -0.02, dz], [s * (rT + 0.008), -0.2, dz + 0.01], [s * (rK + 0.008), -knee, dz + 0.03]], 0.014));
        out.push(cord(K, "leg-stripe", "accent", [[s * (rK + 0.008), 0, dz], [s * (lerp(rK, rA, 0.45) + 0.008), -ankle * 0.55, dz], [s * (rA + 0.008), -ankle + 0.05, dz]], 0.014));
      }
    }
    if (spec.glow) {
      out.push(cord(H, "side-light", "glow", [[s * (top + 0.012), -0.02, 0], [s * (rT + 0.012), -0.2, 0.01], [s * (rK + 0.012), -knee, 0.03]], 0.016));
      out.push(cord(K, "side-light", "glow", [[s * (rK + 0.012), 0, 0], [s * (lerp(rK, rA, 0.45) + 0.012), -ankle * 0.55, 0], [s * (rA + 0.012), -ankle + 0.09, 0]], 0.016));
    }
    if (spec.glow) out.push(profile(K, "neon-edge", "glow", [[-ankle + 0.1, rA + 0.016, rA + 0.016], [-ankle + 0.085, rA + 0.016, rA + 0.016]]));
  }
  if (!jog) {
    for (const x of [-0.42, -0.2, 0.2, 0.42]) {
      const z = 0.482 * Math.max(0, 1 - Math.abs(x / 0.672) ** 2.5) ** (1 / 2.5);
      out.push(cord(B, "belt-loop", "secondary", [[x, -1.77, z + 0.006], [x, -1.79 - bandH, z + 0.01]], 0.016));
    }
    for (const sd of [-1, 1]) {
      const back = (x: number, y: number): V => [sd * x, y, -(0.47 * Math.max(0, 1 - Math.abs(x / 0.68) ** 2.5) ** (1 / 2.5) + 0.012)];
      out.push(cord(B, "back-pocket", "secondary", [back(0.14, -1.93), back(0.44, -1.93), back(0.42, -2.1), back(0.29, -2.16), back(0.16, -2.1), back(0.14, -1.93)], 0.008));
    }
  }
  return drape(out);
}

// ---------------------------------------------------------------------------------------------
// TOPS
// ---------------------------------------------------------------------------------------------
export interface TopShape { ease: number; hem: number; flare: number; sleeve: number /* 2 = down to the wrist */ }

/** Ease, hem height, hem flare and sleeve length for every top style. All tops have full sleeves. */
export function topShape(spec: ProductSpec): TopShape {
  const fit = P(spec, "fit"), len = (P(spec, "length") - 0.5) * 0.24;
  const k = `${spec.category}:${spec.style}`;
  const f = (ease: number, hem: number, sleeve: number, flare = 0): TopShape => ({ ease: ease + (fit - 0.5) * 0.05, hem: hem - len, sleeve, flare });
  switch (k) {
    case "tshirt:fitted": return f(0.04, -1.86, 2);
    case "tshirt:oversized": return f(0.14, -2.06, 2);
    case "tshirt:polo": return f(0.05, -1.9, 2);
    case "tshirt:shirt": return f(0.075, -1.98, 2);
    case "tshirt:slash": return f(0.085, -1.97, 2);
    case "tshirt:flannel": return f(0.11, -2.04, 2);
    case "hoodie:street": return f(0.13, -2.04, 2);
    case "hoodie:oversized": return f(0.16, -2.12, 2);
    case "hoodie:samz": return f(0.1, -1.96, 2);
    case "hoodie:crop": return f(0.09, -1.5, 2);
    case "jacket:coat": return f(0.11, -2.74, 2, 0.2);
    case "jacket:puffer": return f(0.15, -1.92, 2);
    default: return spec.category === "hoodie" ? f(0.1, -1.98, 2) : spec.category === "jacket" ? f(0.12, -1.9, 2) : f(0.065, -1.94, 2);
  }
}

/** A point on the cloth at height y and angle th, pushed `lift` further out. */
export function clothPoint(s: TopShape, y: number, th: number, lift = 0): V {
  const t = Math.min(1, Math.max(0, y / s.hem));
  const [x, z] = garmentRing(y, th, s.ease * (1.02 - 0.2 * (1 - t)) + lift);
  const k = 1 + s.flare * Math.max(0, -1.9 - y);
  return [x * k, y, z * k];
}
export const clothFrontZ = (s: TopShape, y: number, lift = 0) => clothPoint(s, y, Math.PI / 2, lift)[2];

export function topParts(spec: ProductSpec): Part[] {
  const s = topShape(spec);
  const { category: cat, style } = spec;
  const B = "SAMZ_Body";
  const out: Part[] = [];
  const band = (name: string, role: Role, y0: number, y1: number, lift: number) => grid(B, name, role, 72, 3, (u, v) => clothPoint(s, lerp(y0, y1, v), u * TAU, lift));
  /** Strip lying on the front, between the x positions xa(y) and xb(y). */
  const panel = (name: string, role: Role, y0: number, y1: number, xa: (t: number) => number, xb: (t: number) => number, lift: number) =>
    grid(B, name, role, 6, 24, (u, v) => {
      const y = lerp(y0, y1, v), x = lerp(xa(v), xb(v), u);
      const [hx] = clothPoint(s, y, 0, lift);
      const c = Math.max(-0.99, Math.min(0.99, x / Math.max(hx, 0.05)));
      const th = Math.acos(Math.sign(c) * Math.abs(c) ** (clothExp(y) / 2));
      return [x, y, clothPoint(s, y, th, lift)[2]];
    });
  const line = (name: string, role: Role, ys: [number, number], x: number, lift: number, r: number) =>
    cord(B, name, role, Array.from({ length: 13 }, (_, i) => { const y = lerp(ys[0], ys[1], i / 12); return [x, y, clothFrontZ(s, y, lift)] as V; }), r);
  const buttons = (from: number, to: number, count: number, x = 0) => {
    for (let i = 0; i < count; i++) { const y = count > 1 ? lerp(from, to, i / (count - 1)) : from; out.push(ellipsoid(B, "button", "accent", [x, y, clothFrontZ(s, y, 0.028)], [0.028, 0.028, 0.014])); }
  };
  /** Folded collar with pointed tips either side of the front opening. */
  const collar = () =>
    out.push(grid(B, "collar", style === "polo" ? "secondary" : "primary", 64, 3, (u, v) => {
      const th = Math.PI / 2 + 0.16 + u * (TAU - 0.32);
      const near = Math.max(0, Math.sin(th)) ** 3;
      const rx = lerp(0.36, 0.56 + 0.04 * near, v), rz = lerp(0.34, 0.49 + s.ease * 0.6 + 0.08 * near, v);
      return [rx * Math.cos(th), lerp(0.085, -0.05 - 0.14 * near, v), rz * Math.sin(th)];
    }));

  const body = grid(B, "body", "primary", 72, 36, (u, v) => clothPoint(s, lerp(s.hem, 0, v), u * TAU));
  body.hide = ["SAMZ_ChestGear"];
  out.push(body);
  // closes the gap between the shoulders and the neck
  out.push(grid(B, "yoke", style === "samz" ? "trim" : "primary", 72, 4, (u, v) => {
    const a = clothPoint(s, 0, u * TAU), b: V = [0.34 * Math.cos(u * TAU), 0.035, 0.31 * Math.sin(u * TAU)];
    return [lerp(a[0], b[0], v), lerp(a[1], b[1], v), lerp(a[2], b[2], v)];
  }));
  const rib = cat === "hoodie" || (cat === "jacket" && style !== "coat");
  out.push(band("hem", rib ? "secondary" : "primary", s.hem, s.hem + (rib ? 0.13 : 0.045), 0.01));
  const neck = (role: Role, y0: number, y1: number, r: number, name = "neck") => out.push(profile(B, name, role, [[y1, r * 0.95, r * 0.9], [(y0 + y1) / 2, r, r * 0.95], [y0, r * 1.05, r]]));

  if (cat === "tshirt") {
    if (style === "polo" || style === "shirt") {
      collar();
      const end = style === "polo" ? -0.62 : s.hem + 0.05;
      out.push(panel("placket", style === "polo" ? "secondary" : "primary", -0.02, end, () => -0.055, () => 0.055, 0.016));
      for (const x of [-0.056, 0.056]) out.push(line("placket-stitch", "secondary", [-0.02, end], x, 0.022, 0.006));
      if (style === "polo") buttons(-0.14, -0.5, 3);
      else {
        buttons(-0.16, end + 0.16, 6);
        out.push(cord(B, "chest-pocket", "secondary", ([[-0.52, -0.52], [-0.22, -0.52], [-0.22, -0.84], [-0.37, -0.9], [-0.52, -0.84], [-0.52, -0.52]] as Array<[number, number]>).map(([x, y]) => [x, y, clothFrontZ(s, y, 0.018)] as V), 0.007));
      }
    } else neck("secondary", -0.01, 0.075, 0.355);
  } else if (cat === "hoodie") {
    neck("secondary", -0.01, 0.08, 0.37);
    const hood = P(spec, "hood");
    out.push(ellipsoid(B, "hood", "primary", [0, -0.2, -0.5 - 0.06 * hood], [0.5 + 0.22 * hood, 0.34 + 0.16 * hood, 0.2 + 0.12 * hood]));
    for (const sd of [-1, 1]) {
      out.push(line("drawstring", style === "samz" ? "trim" : "accent", [-0.02, -0.68], sd * 0.16, 0.03, 0.013));
      out.push(ellipsoid(B, "aglet", "hardware", [sd * 0.16, -0.72, clothFrontZ(s, -0.72, 0.035)], [0.02, 0.05, 0.02]));
    }
    if (style === "zip" || style === "samz") out.push(line("zipper", "hardware", [-0.02, s.hem + 0.1], 0, 0.014, 0.018));
    if (style === "samz") {
      // white shoulder yoke with lit piping, and a lit edge either side of the zip
      out.push(band("shoulder-panel", "trim", -0.24, 0, 0.01), band("yoke-light", "glow", -0.265, -0.245, 0.016));
      for (const sd of [-1, 1]) out.push(line("front-light", "glow", [-0.27, s.hem + 0.16], sd * 0.06, 0.022, 0.008));
    } else if (style !== "zip") {
      const y0 = s.hem + 0.56, y1 = s.hem + 0.18;
      out.push(panel("pocket", "primary", y0, y1, (t) => -0.28 - 0.14 * t, (t) => 0.28 + 0.14 * t, 0.028));
      for (const sd of [-1, 1]) out.push(cord(B, "pocket-seam", "secondary", [[sd * 0.28, y0, clothFrontZ(s, y0, 0.05) - 0.012], [sd * 0.42, y1, clothFrontZ(s, y1, 0.05) - 0.03]], 0.01));
    }
  } else if (style === "coat") {
    // turtleneck shirt showing in the open V, lapels, buttons and flap pockets
    neck("secondary", -0.02, 0.17, 0.35, "turtleneck");
    neck("secondary", 0.05, 0.1, 0.362, "turtleneck-fold");
    const V0 = 0.0, V1 = -0.86, w = 0.26;
    out.push(panel("shirt-front", "secondary", V0, V1, (t) => -w * (1 - t), (t) => w * (1 - t), 0.014));
    for (const sd of [-1, 1]) {
      out.push(panel("lapel", "primary", V0, V1, (t) => sd * w * (1 - t), (t) => sd * (w * (1 - t) + 0.19 * Math.sin(Math.PI * Math.min(0.94, t * 0.9 + 0.06))), 0.034));
      out.push(cord(B, "lapel-edge", "trim", Array.from({ length: 9 }, (_, i) => { const t = i / 8, y = lerp(V0, V1, t); return [sd * w * (1 - t), y, clothFrontZ(s, y, 0.045)] as V; }), 0.008));
      out.push(panel("pocket-flap", "primary", -1.62, -1.72, () => sd * 0.28, () => sd * 0.56, 0.03));
    }
    out.push(line("front-edge", "trim", [V1, s.hem + 0.03], 0.02, 0.014, 0.007));
    buttons(-1.02, -1.82, 3, -0.08);
  } else {
    neck("secondary", -0.01, 0.07 + 0.1 * P(spec, "collar"), 0.375);
    out.push(line("zipper", "hardware", [0, s.hem + 0.1], 0, 0.014, 0.017));
    if (style === "puffer") for (let i = 1; i < 6; i++) { const y = lerp(s.hem, 0, i / 6); out.push(cord(B, "quilt-seam", "trim", Array.from({ length: 49 }, (_, k) => clothPoint(s, y, (k / 48) * TAU, 0.006)), 0.012)); }
    if (style === "varsity") out.push(band("collar-stripe", "accent", -0.08, 0, 0.012));
  }
  /** A point on the front (side 1) or back (side -1) of the cloth at sideways position x. */
  const onCloth = (x: number, y: number, lift: number, side = 1): V => {
    const c = Math.max(-0.97, Math.min(0.97, x / Math.max(clothPoint(s, y, 0, lift)[0], 0.05)));
    return [x, y, clothPoint(s, y, side * Math.acos(Math.sign(c) * Math.abs(c) ** (clothExp(y) / 2)), lift)[2]];
  };
  if (style === "street" || style === "slash") {
    // bold diagonal sport stripes across the front and back
    const rise = cat === "hoodie" ? 0.6 : 0.95;
    const low = cat === "hoodie" ? -1.46 : -1.74;
    for (const side of [1, -1]) for (const [off, w, role] of [[0, 0.19, "secondary"], [0.26, 0.065, "trim"], [-0.13, 0.04, "trim"]] as Array<[number, number, Role]>)
      out.push(grid(B, "slash", role, 40, 4, (u, v) => {
        const x = lerp(-0.86, 0.86, u);
        return onCloth(x, Math.max(s.hem + 0.14, Math.min(-0.12, low + rise * u + off + (v - 0.5) * w)), 0.04, side);
      }));
  }
  if (style === "flannel") {
    // open check overshirt over a plain tee
    const half = (t: number) => 0.13 + 0.09 * t;
    out.push(panel("inner-tee", "trim", -0.02, s.hem + 0.03, (t) => -half(t), half, 0.02));
    for (const sd of [-1, 1]) {
      out.push(panel("shirt-edge", "primary", -0.02, s.hem + 0.03, (t) => sd * half(t), (t) => sd * (half(t) + 0.09), 0.042));
      for (let i = 0; i < 5; i++) { const t = 0.14 + i * 0.18, y = lerp(-0.02, s.hem, t); out.push(ellipsoid(B, "button", "hardware", [sd * (half(t) + 0.045), y, clothFrontZ(s, y, 0.056)], [0.024, 0.024, 0.012])); }
      const px = (x: number, y: number) => onCloth(sd * x, y, 0.03);
      out.push(cord(B, "chest-pocket", "secondary", [px(0.3, -0.5), px(0.57, -0.5), px(0.57, -0.83), px(0.435, -0.9), px(0.3, -0.83), px(0.3, -0.5)], 0.011));
      out.push(cord(B, "pocket-flap", "secondary", [px(0.3, -0.58), px(0.435, -0.63), px(0.57, -0.58)], 0.011));
    }
    collar();
  }
  // premium finishing: embroidered S badge on the chest
  const finish = spec.colors.accent !== spec.colors.trim && !["samz", "coat", "flannel", "shirt", "slash"].includes(style);
  if (finish) {
    const cx = 0.42, cy = -0.58;
    const badge = (pts: Array<[number, number]>, r: number, lift: number) => out.push(cord(B, "badge", "accent", pts.map(([x, y]) => onCloth(cx + x, cy + y, lift)), r));
    badge(Array.from({ length: 33 }, (_, i) => { const t = (i / 32) * TAU; return [0.13 * Math.cos(t), 0.13 * Math.sin(t)] as [number, number]; }), 0.012, 0.035);
    badge([[0.05, 0.055], [-0.01, 0.072], [-0.055, 0.045], [-0.035, 0.012], [0.035, -0.012], [0.055, -0.045], [0.01, -0.072], [-0.05, -0.055]], 0.016, 0.042);
    if (style !== "polo") for (const [dy, r] of [[-0.24, 0.022], [-0.31, 0.009]]) out.push(cord(B, "chest-line", "accent", Array.from({ length: 33 }, (_, i) => onCloth(lerp(-0.8, 0.8, i / 32), cy + dy, 0.03)), r));
  }
  if (spec.glow) out.push(band("neon-edge", "glow", s.hem + 0.17, s.hem + 0.185, 0.02));
  if (style === "samz") {
    /** A point on the front of the cloth at sideways position x. */
    const at = (x: number, y: number, lift: number): V => {
      const c = Math.max(-0.99, Math.min(0.99, x / Math.max(clothPoint(s, y, 0, lift)[0], 0.05)));
      return [x, y, clothPoint(s, y, Math.acos(Math.sign(c) * Math.abs(c) ** (clothExp(y) / 2)), lift)[2]];
    };
    const path = (name: string, role: Role, pts: Array<[number, number]>, lift: number, r: number) => {
      const fine: V[] = [];
      for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 8; k++) fine.push(at(lerp(pts[i][0], pts[i + 1][0], k / 8), lerp(pts[i][1], pts[i + 1][1], k / 8), lift));
      fine.push(at(...pts[pts.length - 1], lift));
      out.push(cord(B, name, role, fine, r));
    };
    // thick rolled hood collar, open at the front, with a lit inner edge
    const roll = (name: string, role: Role, rx: number, rz: number, lift: number, r: number) =>
      out.push(cord(B, name, role, Array.from({ length: 49 }, (_, i) => {
        const th = Math.PI / 2 + 0.3 + (i / 48) * (TAU - 0.6), front = Math.max(0, Math.sin(th)) ** 2;
        return [rx * Math.cos(th), lift - 0.15 * front, (rz + 0.08 * front) * Math.sin(th)] as V;
      }), r));
    roll("hood-collar", "primary", 0.52, 0.5, 0.02, 0.095);
    roll("hood-lining", "trim", 0.43, 0.42, 0.08, 0.04);
    roll("hood-light", "glow", 0.605, 0.585, 0.0, 0.012);
    // dark side panels give the jacket a fitted waist
    for (const th0 of [0, Math.PI]) out.push(grid(B, "side-panel", "secondary", 10, 24, (u, v) => {
      const y = lerp(-0.5, s.hem + 0.13, v), half = 0.12 + 0.36 * v;
      return clothPoint(s, y, th0 + lerp(-half, half, u), 0.012);
    }));
    for (const sd of [-1, 1]) {
      path("collar-edge", "glow", [[sd * 0.3, -0.27], [sd * 0.07, -0.56]], 0.024, 0.012);
      path("pocket-edge", "glow", [[sd * 0.62, -1.18], [sd * 0.34, -1.62]], 0.026, 0.014);
      path("pocket-seam", "secondary", [[sd * 0.67, -1.19], [sd * 0.39, -1.64]], 0.02, 0.022);
    }
    // metal zip teeth with a pull, eyelets for the drawstrings and knotted ends
    for (let i = 0; i < 46; i++) {
      const y = lerp(-0.1, s.hem + 0.17, i / 45);
      out.push(ellipsoid(B, "zip-tooth", "hardware", [i % 2 ? 0.014 : -0.014, y, clothFrontZ(s, y, 0.024)], [0.018, 0.011, 0.012], 0.5));
    }
    out.push(ellipsoid(B, "zip-slider", "hardware", [0, -0.56, clothFrontZ(s, -0.56, 0.042)], [0.035, 0.045, 0.022], 0.5));
    out.push(cord(B, "zip-pull", "hardware", [[0, -0.59, clothFrontZ(s, -0.59, 0.055)], [0, -0.69, clothFrontZ(s, -0.69, 0.05)]], 0.014));
    for (const sd of [-1, 1]) {
      out.push(ellipsoid(B, "eyelet", "hardware", [sd * 0.16, -0.04, clothFrontZ(s, -0.04, 0.026)], [0.036, 0.036, 0.016]));
      out.push(ellipsoid(B, "knot", "trim", [sd * 0.16, -0.62, clothFrontZ(s, -0.62, 0.036)], [0.027, 0.03, 0.022]));
    }
    // double stitching above the hem and along the shoulder yoke
    for (const [y, lift] of [[s.hem + 0.21, 0.01], [-0.31, 0.012]] as const) out.push(cord(B, "stitch", "secondary", Array.from({ length: 73 }, (_, i) => clothPoint(s, y, (i / 72) * TAU, lift)), 0.005));
    // round SAMZ badge on the chest
    const ring = (name: string, role: Role, rad: number, lift: number, r: number) =>
      out.push(cord(B, name, role, Array.from({ length: 33 }, (_, i) => { const t = (i / 32) * TAU; return at(0.45 + rad * Math.cos(t), -0.62 + rad * Math.sin(t), lift); }), r));
    ring("badge-back", "secondary", 0.075, 0.03, 0.078);
    ring("badge-bezel", "hardware", 0.158, 0.05, 0.016);
    ring("badge-rim", "glow", 0.132, 0.085, 0.011);
    path("badge-letter", "trim", [[0.51, -0.555], [0.41, -0.545], [0.39, -0.59], [0.45, -0.62], [0.51, -0.65], [0.49, -0.695], [0.39, -0.685]], 0.115, 0.019);
  }

  // sleeves
  const role: Role = style === "varsity" ? "secondary" : style === "samz" ? "trim" : style === "street" && spec.colors.secondary === "#f4f7ff" ? "secondary" : "primary";
  const rU = tubeRadius(BODY.upperArm.r, s.ease * 0.45 + 0.04);
  const rF = tubeRadius(BODY.forearm.r, s.ease * 0.4 + 0.03);
  for (const sd of ["L", "R"] as const) {
    const S = `SAMZ_Shoulder${sd}`, E = `SAMZ_Elbow${sd}`;
    const len = UPPER_ARM_LEN;
    const r = Math.max(0.315, rU + 0.015); // the black shoulder joint (0.3) must stay inside
    const cap = ellipsoid(S, "shoulder-cap", role, [0, 0, 0], [r, r * 0.95, r]);
    cap.hide = ["SAMZ_ArmBulge"];
    out.push(cap, profile(S, "sleeve", role, [[0, rU + 0.01, rU + 0.01], [-len, rU * 0.95, rU * 0.95]]));
    const lenF = FOREARM_LEN * 0.97;
    const elbow = ellipsoid(E, "elbow", role, [0, 0, 0], [rU * 0.96, rU * 0.96, rU * 0.96]);
    elbow.hide = ["SAMZ_ForeBulge"];
    const puff: Array<[number, number]> = [[0, rU * 0.97], [-0.04, rU * 1.04], [-0.09, rU * 1.05], [-0.14, rU * 0.9], [-0.19, rF * 1.1], [-0.25, rF * 1.14], [-0.31, rF * 1.04], [-lenF, rF]];
    out.push(elbow, profile(E, "sleeve-fore", role, style === "samz" ? puff.map(([y, r]) => [y, r, r] as [number, number, number]) : [[0, rU * 0.97, rU * 0.97], [-lenF, rF, rF]]));
    if (style === "samz") out.push(profile(E, "cuff", "primary", [[-lenF + 0.08, rF + 0.012, rF + 0.012], [-lenF + 0.05, rF + 0.035, rF + 0.035], [-lenF - 0.05, rF + 0.028, rF + 0.028], [WRIST_Y, 0.215, 0.215]])); // thick ribbed band
    else out.push(profile(E, "cuff", rib || style === "shirt" || style === "slash" ? "secondary" : role, [[-lenF + 0.11, rF + 0.012, rF + 0.012], [-lenF + 0.03, 0.222, 0.222], [WRIST_Y, 0.196, 0.196]]));
    const ringBand = (node: string, name: string, part: Role, y: number, h: number, rad: number) => out.push(profile(node, name, part, [[y, rad, rad], [y - h, rad, rad]]));
    if (style === "street") {
      const white = spec.colors.secondary === "#f4f7ff"; // the royal hoodie has white sleeves with blue ends
      ringBand(E, "fore-block", white ? "primary" : "secondary", -lenF * 0.45, lenF * 0.45 - 0.1, rF + 0.045);
      ringBand(E, "fore-line", "trim", -lenF * 0.45 + 0.07, 0.04, rU + 0.022);
    }
    if (style === "slash") {
      ringBand(S, "arm-band", "secondary", -0.34, 0.1, rU + 0.02);
      ringBand(S, "arm-line", "trim", -0.49, 0.035, rU + 0.018);
    }
    if (finish) ringBand(S, "arm-band", "accent", -0.4, 0.055, rU + 0.018);
    if (style === "samz") {
      const ringAt = (node: string, name: string, role: Role, y: number, h: number, rad: number) => out.push(profile(node, name, role, [[y, rad, rad], [y - h, rad, rad]]));
      ringAt(S, "arm-band", "primary", -0.38, 0.18, rU + 0.02);
      ringAt(E, "fore-band", "primary", -lenF + 0.24, 0.11, rF + 0.04); // thick blue band, a white gap, then the cuff
      const side = sd === "L" ? -1 : 1;
      out.push(cord(S, "arm-stripe", "glow", [[side * (r + 0.006), 0, 0], [side * (rU + 0.026), -0.38, 0]], 0.014));
    }
  }
  // stitched seams where the sleeve joins and along the hem
  if (style !== "samz") for (const sd of ["L", "R"] as const) out.push(cord(`SAMZ_Shoulder${sd}`, "armhole-seam", "secondary", Array.from({ length: 33 }, (_, i) => { const t = (i / 32) * TAU; return [(rU + 0.014) * Math.cos(t), -0.13, (rU + 0.014) * Math.sin(t)] as V; }), 0.006));
  if (!rib) out.push(cord(B, "hem-stitch", "secondary", Array.from({ length: 73 }, (_, i) => clothPoint(s, s.hem + 0.065, (i / 72) * TAU, 0.012)), 0.005));
  return drape(out);
}
/** Where a sleeve cuff ends, below the elbow: over the wrist of the hand. */
export const WRIST_Y = -(FOREARM_LEN + 0.07);

/** Exponent of the cloth cross-section at height y (boxy torso above, rounder hips below). */
const clothExp = (y: number) => (y < -1.7 ? 2.6 : BODY.torso.boxy);

// ---------------------------------------------------------------------------------------------
// SAMZ SNEAKERS (the pair that goes with the SAMZ jacket), in knee space
// ---------------------------------------------------------------------------------------------
export const SHOE = { bottom: -0.7, heel: -0.4, length: 1.06, halfWidth: 0.35 };

export function sneakerParts(spec: ProductSpec): Part[] {
  const { bottom, heel, length, halfWidth } = SHOE;
  const zAt = (t: number) => heel + t * length;
  /** Footprint half-width along the shoe (t: 0 heel .. 1 toe), rounded at both ends. */
  const hw = (t: number) => halfWidth * Math.max(0.02, Math.sin(Math.PI * Math.min(0.985, Math.max(0.015, t)))) ** 0.42 * (1 - 0.09 * Math.exp(-(((t - 0.42) / 0.14) ** 2)));
  const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const sole = bottom + 0.14; // top of the sole unit
  /** Height of the upper above the sole: high at the ankle, low over the toes. */
  const top = (t: number) => lerp(0.14, 0.27, smooth(0.66, 0.3, t)) * Math.min(1, Math.sqrt(t / 0.06 + 0.04)) * Math.sqrt(Math.max(0.04, Math.min(1, (1 - t) / 0.12)));
  const out: Part[] = [];
  for (const sd of ["L", "R"] as const) {
    const K = `SAMZ_Knee${sd}`, outer = sd === "L" ? -1 : 1;
    /** A slice of the sole unit between two heights, with softly rounded edges; the toe turns up a little. */
    const slab = (name: string, role: Role, y0: number, y1: number, grow: number) => {
      const rings: Array<[number, number]> = [[y0, 0], [y0, 0.93], [lerp(y0, y1, 0.2), 1], [lerp(y0, y1, 0.8), 1], [y1, 0.95], [y1, 0]];
      out.push(grid(K, name, role, 64, rings.length - 1, (u, v) => {
        const i = Math.min(rings.length - 1, Math.round(v * (rings.length - 1)));
        const [y, k] = rings[i];
        const a = u * TAU, t = 0.5 - 0.5 * Math.cos(a), side = Math.sin(a) >= 0 ? 1 : -1;
        return [side * (hw(t) + grow) * k, y + 0.05 * smooth(0.72, 1, t), zAt(0.5 + (t - 0.5) * (1 + grow) * k)];
      }));
    };
    slab("outsole", "secondary", bottom, bottom + 0.042, 0.014);
    slab("midsole", "trim", bottom + 0.042, sole, 0.008);
    /** Point on the upper: t along the foot, a from 0 (+x side) over the top (PI/2) to PI. */
    const on = (t: number, a: number, lift = 0): V => {
      const c = Math.cos(a), q = Math.sin(a), e = 2 / 2.7;
      return [(hw(t) * 0.95 + lift) * Math.sign(c) * Math.abs(c) ** e, sole - 0.012 + 0.05 * smooth(0.72, 1, t) + (top(t) + lift) * Math.abs(q) ** e, zAt(t)];
    };
    const shell = (name: string, role: Role, t0: number, t1: number, lift: number, a0 = 0, a1 = Math.PI) =>
      out.push(grid(K, name, role, 32, 32, (u, v) => on(lerp(t0, t1, v), lerp(a0, a1, u), lift)));
    const upper = grid(K, "upper", "primary", 32, 40, (u, v) => on(v, u * Math.PI));
    upper.hide = ["SAMZ_Boot"];
    out.push(upper);
    shell("toe-cap", "secondary", 0.8, 1, 0.012);
    shell("heel-counter", "secondary", 0, 0.2, 0.012);
    shell("tongue", "secondary", 0.33, 0.7, 0.016, Math.PI * 0.36, Math.PI * 0.64);
    const line = (name: string, role: Role, n: number, fn: (k: number) => V, r: number) => out.push(cord(K, name, role, Array.from({ length: n + 1 }, (_, i) => fn(i / n)), r));
    // criss-cross laces over the tongue, with a bow
    for (let i = 0; i < 4; i++) for (const d of [-1, 1]) line("lace", "trim", 10, (k) => on(0.4 + 0.07 * i + 0.055 * (d > 0 ? k : 1 - k), Math.PI * (0.34 + 0.32 * k), 0.034), 0.011);
    for (const d of [-1, 1]) {
      const c = on(0.37, Math.PI / 2, 0.042);
      line("lace-bow", "trim", 16, (k) => [c[0] + d * 0.085 * Math.sin(Math.PI * k), c[1] + 0.028 * Math.sin(TAU * k), c[2] - 0.03 * Math.sin(Math.PI * k)], 0.011);
    }
    for (const a of [0.2, Math.PI - 0.2]) {
      // sweeping side stripe with a lit edge
      line("swoosh", "secondary", 20, (k) => on(0.18 + 0.58 * k, a < 1 ? a + 0.5 * (1 - k) ** 2 : a - 0.5 * (1 - k) ** 2, 0.008), 0.026);
      line("swoosh-light", "glow", 20, (k) => on(0.22 + 0.56 * k, a < 1 ? a - 0.09 + 0.5 * (1 - k) ** 2 : a + 0.09 - 0.5 * (1 - k) ** 2, 0.02), 0.009);
    }
    // padded collar round the ankle, pull tab and a small SAMZ light on the outer side
    line("collar", "secondary", 40, (k) => [0.205 * Math.cos(k * TAU), sole + top(0.3) - 0.012, zAt(0.26) + 0.17 * Math.sin(k * TAU)], 0.036);
    line("pull-tab", "secondary", 12, (k) => [0.05 * Math.cos(Math.PI * k), sole + top(0.1) - 0.02 + 0.085 * Math.sin(Math.PI * k), zAt(0.035)], 0.017);
    const bx = outer * (hw(0.3) * 0.95 + 0.016);
    line("badge", "glow", 20, (k) => [bx, sole + 0.12 + 0.04 * Math.sin(k * TAU), zAt(0.3) + 0.04 * Math.cos(k * TAU)], 0.009);
    // light strip round the midsole and tread notches
    line("sole-light", "glow", 80, (k) => { const a = k * TAU, t = 0.5 - 0.5 * Math.cos(a); return [(Math.sin(a) >= 0 ? 1 : -1) * (hw(t) + 0.016), bottom + 0.092 + 0.05 * smooth(0.72, 1, t), zAt(0.5 + (t - 0.5) * 1.012)]; }, 0.011);
    for (let i = 1; i < 8; i++) for (const d of [-1, 1]) { const t = i / 8; line("tread", "trim", 1, (k) => [d * (hw(t) + 0.012), bottom + 0.006 + 0.034 * k + 0.05 * smooth(0.72, 1, t), zAt(t + 0.015 * k)], 0.008); }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// CAPS, in head space (the helmet: half sizes 1.12 x 0.96 x 1.02, centred at y 0.9)
// ---------------------------------------------------------------------------------------------
export function capParts(spec: ProductSpec): Part[] {
  const H = "SAMZ_HeadPivot";
  const flat = spec.style === "flat";
  const RX = 1.17, RZ = 1.09, TOP = 2.02;
  /** Height of the cap's lower edge at angle th (PI/2 = front): higher over the visor than at the back. */
  const rim = (th: number) => 1.42 + 0.06 * Math.sin(th);
  /** Crown: v 0 = lower edge, 1 = top. */
  const dome = (th: number, v: number, lift = 0): V => {
    const a = v * (Math.PI / 2), c = Math.cos(th), q = Math.sin(th), r = Math.cos(a) ** 0.72, e = 0.82;
    return [(RX + lift) * r * Math.sign(c) * Math.abs(c) ** e, lerp(rim(th), TOP + lift, Math.sin(a) ** 0.9), (RZ + lift) * r * Math.sign(q) * Math.abs(q) ** e];
  };
  const out: Part[] = [];
  const crown = grid(H, "crown", "primary", 64, 20, (u, v) => dome(u * TAU, v));
  crown.hide = ["SAMZ_Headband"];
  out.push(crown);
  out.push(grid(H, "front-panel", "secondary", 24, 14, (u, v) => dome(Math.PI / 2 + lerp(-0.62, 0.62, u) * (1 - 0.45 * v), v * 0.82, 0.008)));
  // the brim: from the front edge of the crown, forward and slightly down at the sides
  const brim = (u: number, v: number, dy: number): V => {
    const th = Math.PI / 2 + lerp(-0.95, 0.95, u);
    const [x, y, z] = dome(th, 0, 0.005);
    const reach = v * Math.cos((u - 0.5) * Math.PI) ** 0.55;
    const curve = flat ? 0 : 0.17 * (2 * u - 1) ** 2 * v;
    return [x * (1 + 0.04 * v), y + dy + 0.09 * reach - curve, z + 0.62 * reach];
  };
  out.push(grid(H, "brim-top", "secondary", 40, 10, (u, v) => brim(u, v, 0.045)));
  out.push(grid(H, "brim-under", "trim", 40, 10, (u, v) => brim(u, v, 0)));
  out.push(grid(H, "brim-edge", "secondary", 40, 2, (u, v) => brim(u, 1, v * 0.045)));
  for (const k of [0.55, 0.75]) out.push(cord(H, "brim-stitch", "accent", Array.from({ length: 33 }, (_, i) => brim(i / 32, k, 0.052)), 0.007));
  out.push(cord(H, "band", "secondary", Array.from({ length: 65 }, (_, i) => dome((i / 64) * TAU, 0.015, 0.012)), 0.035));
  for (let k = 0; k < 6; k++) out.push(cord(H, "seam", "trim", Array.from({ length: 13 }, (_, i) => dome(Math.PI / 6 + (k * TAU) / 6, i / 12, 0.008)), 0.007));
  out.push(ellipsoid(H, "top-button", "secondary", [0, TOP + 0.02, 0], [0.09, 0.05, 0.09]));
  // raised S on the front
  const mark = (x: number, v: number): V => dome(Math.PI / 2 - x, v, 0.035);
  out.push(cord(H, "cap-logo", "accent", ([[0.11, 0.56], [0, 0.61], [-0.12, 0.54], [-0.07, 0.45], [0.07, 0.39], [0.12, 0.3], [0, 0.23], [-0.11, 0.28]] as Array<[number, number]>).map(([x, v]) => mark(x, v)), 0.03));
  return out;
}
