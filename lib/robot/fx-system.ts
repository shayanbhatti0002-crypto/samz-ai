/**
 * 3D effects around the robot: floating glossy hearts for love, steam + anger marks + flames for anger, tears and a rain
 * cloud for sadness, sparkles, stars, confetti, music notes, "Z"s, "?" and "!" ... one particle pool for everything.
 *
 * The brain decides WHAT is happening (brain.fx = rates per second, one-shot bursts, cloud size); this file only draws it.
 * Cheap on purpose (phones!): ~100 pooled billboards + ~24 pooled meshes, no allocations per frame, nothing is updated
 * or visible while no feeling is active, and `busy` tells the render loop when it may go back to idle frame rates.
 *
 * Robot space: head centre ~ (0, 0.75, 0), top of the helmet y ~ 1.5, ears x ~ +-0.98, eyes (+-0.39, 0.6, 0.78),
 * chest core (0, -0.66, 0.66). The camera looks along -z from z = 11.8.
 */
import * as THREE from "three";
import type { FxFrame } from "./brain";
import { FX_KINDS, type FxKind } from "./fx-spec";
import { moodStrength, resolveTones, type Tones } from "./palette";
import type { Pose } from "./pose";

// ---------------------------------------------------------------------------------------------------------------
// tiny helpers
// ---------------------------------------------------------------------------------------------------------------

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
const sign = () => (Math.random() < 0.5 ? -1 : 1);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a || 1));
  return t * t * (3 - 2 * t);
};
/** Overshooting ease-out (a "pop"). */
const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const t = clamp01(x) - 1;
  return 1 + c3 * t * t * t + c1 * t * t;
};

type Ctx = CanvasRenderingContext2D;

function makeTexture(size: number, draw: (ctx: Ctx, s: number) => void, w = size): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = size;
  const ctx = c.getContext("2d")!;
  draw(ctx, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

// ---------------------------------------------------------------------------------------------------------------
// textures (all painted once, on a canvas - no network, no assets)
// ---------------------------------------------------------------------------------------------------------------

type TexName = "soft" | "sparkle" | "star" | "brokenheart" | "tear" | "drop" | "rain" | "z" | "q" | "ex" | "anger" | "note" | "square" | "ring";

const glowText = (ctx: Ctx, s: number, text: string, fill: string, glow: string, stroke: string) => {
  ctx.clearRect(0, 0, s, s);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `900 ${s * 0.82}px "Arial Black", Arial, Helvetica, sans-serif`;
  ctx.lineJoin = "round";
  ctx.shadowColor = glow;
  ctx.shadowBlur = s * 0.1;
  ctx.lineWidth = s * 0.1;
  ctx.strokeStyle = stroke;
  ctx.strokeText(text, s / 2, s * 0.54);
  ctx.shadowBlur = 0;
  ctx.fillStyle = fill;
  ctx.fillText(text, s / 2, s * 0.54);
};

const PAINT: Record<TexName, (ctx: Ctx, s: number) => void> = {
  soft(ctx, s) {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.3, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  },
  sparkle(ctx, s) {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c * 0.55);
    g.addColorStop(0, "rgba(255,255,255,0.9)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "rgba(255,255,255,0.9)";
    ctx.shadowBlur = s * 0.06;
    ctx.beginPath();
    ctx.moveTo(c, s * 0.04);
    ctx.quadraticCurveTo(c, c, s * 0.96, c);
    ctx.quadraticCurveTo(c, c, c, s * 0.96);
    ctx.quadraticCurveTo(c, c, s * 0.04, c);
    ctx.quadraticCurveTo(c, c, c, s * 0.04);
    ctx.fill();
  },
  star(ctx, s) {
    const c = s / 2;
    ctx.shadowColor = "rgba(255,190,40,0.95)";
    ctx.shadowBlur = s * 0.1;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const r = (i % 2 === 0 ? 0.4 : 0.19) * s;
      const x = c + Math.cos(a) * r;
      const y = c + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(c, c, s * 0.03, c, c, s * 0.42);
    g.addColorStop(0, "#fffbe0");
    g.addColorStop(0.6, "#ffd84a");
    g.addColorStop(1, "#ff9d1a");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineJoin = "round";
    ctx.lineWidth = s * 0.03;
    ctx.strokeStyle = "rgba(255,246,200,0.85)";
    ctx.stroke();
  },
  brokenheart(ctx, s) {
    const c = s / 2;
    const heart = () => {
      ctx.beginPath();
      ctx.moveTo(c, s * 0.88);
      ctx.bezierCurveTo(s * 0.02, s * 0.55, s * 0.1, s * 0.12, c, s * 0.34);
      ctx.bezierCurveTo(s * 0.9, s * 0.12, s * 0.98, s * 0.55, c, s * 0.88);
      ctx.closePath();
    };
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = s * 0.05;
    heart();
    const g = ctx.createLinearGradient(0, s * 0.2, 0, s * 0.9);
    g.addColorStop(0, "#9aa6c4");
    g.addColorStop(1, "#4d5a80");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowBlur = 0;
    // the crack: a jagged line, and the two halves shifted apart
    ctx.save();
    heart();
    ctx.clip();
    ctx.strokeStyle = "#0b1020";
    ctx.lineWidth = s * 0.07;
    ctx.lineJoin = "miter";
    ctx.beginPath();
    ctx.moveTo(c + s * 0.02, s * 0.2);
    ctx.lineTo(c - s * 0.07, s * 0.42);
    ctx.lineTo(c + s * 0.08, s * 0.56);
    ctx.lineTo(c - s * 0.04, s * 0.7);
    ctx.lineTo(c + s * 0.02, s * 0.9);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.beginPath();
    ctx.ellipse(s * 0.27, s * 0.34, s * 0.09, s * 0.05, -0.6, 0, Math.PI * 2);
    ctx.fill();
  },
  tear(ctx, s) {
    const c = s / 2;
    ctx.shadowColor = "rgba(120,210,255,0.95)";
    ctx.shadowBlur = s * 0.08;
    ctx.beginPath();
    ctx.moveTo(c, s * 0.06);
    ctx.bezierCurveTo(c + s * 0.08, s * 0.3, c + s * 0.3, s * 0.45, c + s * 0.3, s * 0.64);
    ctx.arc(c, s * 0.64, s * 0.3, 0, Math.PI, false);
    ctx.bezierCurveTo(c - s * 0.3, s * 0.45, c - s * 0.08, s * 0.3, c, s * 0.06);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, s * 0.1, 0, s * 0.95);
    g.addColorStop(0, "#f2fbff");
    g.addColorStop(1, "#4fb6ff");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath();
    ctx.ellipse(c - s * 0.1, s * 0.6, s * 0.05, s * 0.11, 0.3, 0, Math.PI * 2);
    ctx.fill();
  },
  drop(ctx, s) {
    // white teardrop, tinted per particle (sweat)
    const c = s / 2;
    ctx.shadowColor = "rgba(255,255,255,0.8)";
    ctx.shadowBlur = s * 0.05;
    ctx.beginPath();
    ctx.moveTo(c, s * 0.08);
    ctx.bezierCurveTo(c + s * 0.08, s * 0.3, c + s * 0.3, s * 0.45, c + s * 0.3, s * 0.64);
    ctx.arc(c, s * 0.64, s * 0.3, 0, Math.PI, false);
    ctx.bezierCurveTo(c - s * 0.3, s * 0.45, c - s * 0.08, s * 0.3, c, s * 0.08);
    ctx.closePath();
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(40,110,190,0.55)";
    ctx.lineWidth = s * 0.035;
    ctx.stroke();
  },
  rain(ctx, s) {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, "rgba(190,230,255,0)");
    g.addColorStop(0.6, "rgba(190,230,255,0.9)");
    g.addColorStop(1, "rgba(255,255,255,1)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(s * 0.42, 0, s * 0.16, s, s * 0.08);
    ctx.fill();
  },
  z(ctx, s) {
    glowText(ctx, s, "Z", "#ffffff", "rgba(150,190,255,0.9)", "rgba(80,110,200,0.9)");
  },
  q(ctx, s) {
    glowText(ctx, s, "?", "#ffffff", "rgba(190,160,255,0.9)", "rgba(90,60,190,0.9)");
  },
  ex(ctx, s) {
    glowText(ctx, s, "!", "#ffffff", "rgba(255,200,80,0.95)", "rgba(200,90,20,0.95)");
  },
  anger(ctx, s) {
    // the classic comic "cross-vein" anger mark: four red crescents around an empty centre
    ctx.translate(s / 2, s / 2);
    const k = s / 128;
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(8 * k, 8 * k);
      ctx.quadraticCurveTo(8 * k, 52 * k, 56 * k, 56 * k);
      ctx.quadraticCurveTo(40 * k, 34 * k, 8 * k, 8 * k);
      ctx.closePath();
      ctx.shadowColor = "rgba(255,40,20,0.95)";
      ctx.shadowBlur = 10 * k;
      ctx.lineJoin = "round";
      ctx.lineWidth = 6 * k;
      ctx.strokeStyle = "#7a0c06";
      ctx.stroke();
      ctx.shadowBlur = 0;
      const g = ctx.createLinearGradient(8 * k, 8 * k, 56 * k, 56 * k);
      g.addColorStop(0, "#ff7a5c");
      g.addColorStop(1, "#e01408");
      ctx.fillStyle = g;
      ctx.fill();
      ctx.restore();
    }
  },
  note(ctx, s) {
    const k = s / 128;
    ctx.shadowColor = "rgba(255,255,255,0.9)";
    ctx.shadowBlur = 8 * k;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.ellipse(44 * k, 92 * k, 21 * k, 15 * k, -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(59 * k, 22 * k, 8 * k, 70 * k);
    ctx.beginPath();
    ctx.moveTo(67 * k, 22 * k);
    ctx.bezierCurveTo(70 * k, 50 * k, 100 * k, 46 * k, 96 * k, 78 * k);
    ctx.bezierCurveTo(94 * k, 58 * k, 78 * k, 54 * k, 67 * k, 46 * k);
    ctx.closePath();
    ctx.fill();
  },
  square(ctx, s) {
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.roundRect(s * 0.1, s * 0.1, s * 0.8, s * 0.8, s * 0.12);
    ctx.fill();
  },
  ring(ctx, s) {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, s * 0.34, c, c, s * 0.5);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.55, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  },
};

// ---------------------------------------------------------------------------------------------------------------
// particle definitions
// ---------------------------------------------------------------------------------------------------------------

interface Particle {
  alive: boolean;
  kind: FxKind;
  age: number;
  life: number;
  delay: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  grav: number;
  size0: number;
  size1: number;
  stretch: number;
  alpha: number;
  spin: number;
  rot0: number;
  sway: number;
  swayHz: number;
  phase: number;
  /** pop in with an overshoot */
  pop: boolean;
  /** quick pulsing scale (anger mark) */
  throb: boolean;
  /** paper confetti tumbling */
  flip: boolean;
  /** envelope: how fast it fades in (fraction of life) and when it starts to fade out */
  fadeIn: number;
  fadeOut: number;
  sprite?: THREE.Sprite;
  mat?: THREE.SpriteMaterial;
  mesh?: THREE.Mesh;
}

interface Def {
  tex?: TexName;
  additive?: boolean;
  tints?: readonly string[];
  init(p: Particle, tint: THREE.Color): void;
}

const SPARKLE_TINTS = ["#fff7c2", "#c9f6ff", "#ffd6ee", "#ffffff"] as const;
const CONFETTI_TINTS = ["#ff5c8a", "#ffd23a", "#4be0ff", "#8dff6a", "#b57bff", "#ff8a3a"] as const;

/** A point around the robot that is NOT in front of the face (so effects never hide the eyes). */
function aroundRobot(p: THREE.Vector3, rx = 1.9, yMin = -1.8, yMax = 2.0, z0 = 0.15, z1 = 0.9): void {
  for (let i = 0; i < 5; i++) {
    const x = rnd(-rx, rx);
    const y = rnd(yMin, yMax);
    const inFace = Math.abs(x) < 1.0 && y > 0.05 && y < 1.4;
    p.set(x, y, rnd(z0, z1));
    if (!inFace) return;
  }
}

const DEFS: Record<FxKind, Def> = {
  heart: { init() {} }, // 3D mesh, see spawnHeart()
  brokenheart: {
    tex: "brokenheart",
    init(p) {
      p.pos.set(rnd(-1.3, 1.3), rnd(1.7, 2.05), rnd(0.3, 0.7));
      p.vel.set(0, -0.2, 0);
      Object.assign(p, { life: 2.8, size0: 0.55, size1: 0.6, alpha: 0.95, spin: rnd(-0.25, 0.25), pop: true, fadeOut: 0.7 });
    },
  },
  steam: {
    tex: "soft",
    tints: ["#f4f6fb", "#dfe5f1"],
    init(p) {
      const side = sign();
      p.pos.set(side * 0.96, rnd(0.85, 1.0), rnd(0.15, 0.4));
      p.vel.set(side * rnd(0.12, 0.5), rnd(0.75, 1.25), 0);
      Object.assign(p, { life: rnd(1.1, 1.7), size0: 0.22, size1: rnd(0.75, 1.0), alpha: 0.55, spin: rnd(-1, 1), sway: 0.08, swayHz: rnd(0.8, 1.4), fadeIn: 0.15, fadeOut: 0.45 });
    },
  },
  anger: {
    tex: "anger",
    init(p) {
      const side = sign();
      p.pos.set(side * rnd(0.55, 0.85), rnd(1.25, 1.45), rnd(0.45, 0.6));
      p.vel.set(0, 0.05, 0);
      Object.assign(p, { life: 1.15, size0: 0.55, size1: 0.55, alpha: 1, rot0: side * 0.2, pop: true, throb: true, fadeOut: 0.78 });
    },
  },
  flame: {
    tex: "soft",
    additive: true,
    tints: ["#ff4a14", "#ff7a1a", "#ffb02e", "#ff5a1a"],
    init(p) {
      p.pos.set(rnd(-0.8, 0.8), rnd(1.1, 1.45), rnd(0.1, 0.5));
      p.vel.set(rnd(-0.25, 0.25), rnd(1.1, 1.9), 0);
      Object.assign(p, { life: rnd(0.55, 0.95), size0: rnd(0.45, 0.7), size1: 0.1, alpha: 0.85, sway: 0.1, swayHz: rnd(2, 4), fadeIn: 0.08, fadeOut: 0.4 });
    },
  },
  sparkle: {
    tex: "sparkle",
    additive: true,
    tints: SPARKLE_TINTS,
    init(p) {
      aroundRobot(p.pos);
      p.vel.set(0, rnd(0.04, 0.25), 0);
      Object.assign(p, { life: rnd(0.8, 1.4), size0: rnd(0.15, 0.34), size1: 0.05, alpha: 0.95, spin: rnd(-2, 2), rot0: rnd(0, 1), fadeIn: 0.25, fadeOut: 0.5 });
    },
  },
  star: {
    tex: "star",
    init(p) {
      aroundRobot(p.pos, 1.8, -1.2, 1.9, 0.2, 0.9);
      p.vel.set(rnd(-0.1, 0.1), rnd(0.35, 0.7), 0);
      Object.assign(p, { life: rnd(1.4, 2), size0: rnd(0.26, 0.42), size1: 0.18, alpha: 1, spin: rnd(-1.5, 1.5), pop: true, fadeOut: 0.5 });
    },
  },
  tear: {
    tex: "tear",
    init(p) {
      const side = sign();
      p.pos.set(side * rnd(0.3, 0.46), rnd(0.47, 0.55), rnd(0.9, 0.98));
      p.vel.set(side * 0.03, -0.12, 0);
      Object.assign(p, { life: 0.95, grav: -3.0, size0: rnd(0.1, 0.14), size1: 0.09, alpha: 0.95, fadeIn: 0.1, fadeOut: 0.3 });
    },
  },
  rain: {
    tex: "rain",
    init(p) {
      p.pos.set(rnd(-0.75, 0.75), rnd(1.6, 1.75), rnd(0.15, 0.65));
      p.vel.set(0, -2.6, 0);
      Object.assign(p, { life: rnd(0.65, 0.9), grav: -2, size0: 0.055, size1: 0.055, stretch: 5, alpha: 0.9, fadeIn: 0.05, fadeOut: 0.25 });
    },
  },
  note: {
    tex: "note",
    tints: ["#ff8fd0", "#8fe6ff", "#ffe08f", "#c9a8ff"],
    init(p) {
      const side = sign();
      p.pos.set(side * rnd(0.95, 1.55), rnd(0.4, 1.4), rnd(0.2, 0.7));
      p.vel.set(side * 0.1, rnd(0.45, 0.75), 0);
      Object.assign(p, { life: rnd(1.9, 2.5), size0: rnd(0.28, 0.4), size1: 0.3, alpha: 0.95, sway: 0.2, swayHz: rnd(0.7, 1.1), spin: rnd(-0.4, 0.4), pop: true, fadeOut: 0.45 });
    },
  },
  zzz: {
    tex: "z",
    tints: ["#c4d6ff", "#a9c0ff"],
    init(p) {
      p.pos.set(0.55, 1.2, 0.35);
      p.vel.set(0.26, 0.5, 0);
      Object.assign(p, { life: 2.7, size0: 0.16, size1: 0.52, alpha: 0.95, sway: 0.06, swayHz: 0.8, rot0: -0.15, fadeIn: 0.18, fadeOut: 0.4 });
    },
  },
  question: {
    tex: "q",
    tints: ["#c4aeff", "#9be9ff", "#e0d0ff"],
    init(p) {
      p.pos.set(rnd(-0.25, 0.6), rnd(1.5, 1.65), rnd(0.35, 0.5));
      p.vel.set(rnd(-0.05, 0.1), 0.35, 0);
      Object.assign(p, { life: 2.1, size0: 0.3, size1: 0.55, alpha: 1, sway: 0.1, swayHz: 0.9, rot0: rnd(-0.2, 0.2), pop: true, fadeOut: 0.4 });
    },
  },
  exclaim: {
    tex: "ex",
    tints: ["#ffd23a", "#ffe066"],
    init(p) {
      p.pos.set(rnd(0.3, 0.55), 1.58, 0.45);
      p.vel.set(0, 0.15, 0);
      Object.assign(p, { life: 1.25, size0: 0.58, size1: 0.6, alpha: 1, rot0: rnd(-0.1, 0.2), pop: true, throb: true, fadeOut: 0.6 });
    },
  },
  sweat: {
    tex: "drop",
    tints: ["#bfe8ff", "#d6f1ff"],
    init(p) {
      const side = sign();
      p.pos.set(side * rnd(0.55, 0.75), rnd(1.15, 1.3), rnd(0.55, 0.65));
      p.vel.set(side * 0.06, -0.08, 0);
      Object.assign(p, { life: 1.15, grav: -0.9, size0: 0.04, size1: 0.17, alpha: 0.95, pop: true, fadeOut: 0.4 });
    },
  },
  confetti: {
    tex: "square",
    tints: CONFETTI_TINTS,
    init(p) {
      p.pos.set(rnd(-1.9, 1.9), rnd(2.0, 2.45), rnd(-0.1, 1.0));
      p.vel.set(rnd(-0.3, 0.3), -rnd(0.9, 1.5), 0);
      Object.assign(p, { life: 2.6, size0: rnd(0.11, 0.17), size1: 0.12, stretch: 0.6, alpha: 1, spin: rnd(-8, 8), rot0: rnd(0, 6), sway: 0.3, swayHz: rnd(0.8, 1.6), flip: true, fadeIn: 0.02, fadeOut: 0.2 });
    },
  },
  orb: {
    tex: "soft",
    additive: true,
    tints: ["#ffd98a", "#ffb8d0", "#bfe8ff"],
    init(p) {
      aroundRobot(p.pos, 1.7, -1.8, 0.9, 0.1, 0.8);
      p.vel.set(rnd(-0.05, 0.05), rnd(0.2, 0.45), 0);
      Object.assign(p, { life: rnd(2.4, 3.4), size0: rnd(0.25, 0.55), size1: 0.12, alpha: 0.55, sway: 0.15, swayHz: rnd(0.3, 0.6), fadeIn: 0.3, fadeOut: 0.5 });
    },
  },
  ring: {
    tex: "ring",
    additive: true,
    init(p) {
      p.pos.set(0, 0.75, 0.55);
      p.vel.set(0, 0, 0);
      Object.assign(p, { life: 1.1, size0: 0.5, size1: 3.6, alpha: 0.85, fadeIn: 0.05, fadeOut: 0.2 });
    },
  },
};

// ---------------------------------------------------------------------------------------------------------------
// the 3D heart
// ---------------------------------------------------------------------------------------------------------------

function heartGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.95);
  s.bezierCurveTo(-1.55, -0.1, -1.2, 1.0, 0, 0.38);
  s.bezierCurveTo(1.2, 1.0, 1.55, -0.1, 0, -0.95);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: true, bevelThickness: 0.2, bevelSize: 0.16, bevelSegments: 4, curveSegments: 20 });
  g.center();
  g.computeBoundingBox();
  const w = g.boundingBox!.max.x - g.boundingBox!.min.x;
  g.scale(1 / w, 1 / w, 1 / w); // unit width: mesh.scale = size in world units
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------------------------------------------
// the system
// ---------------------------------------------------------------------------------------------------------------

const SPRITE_POOL = 84;
const HEART_POOL = 22;

const newParticle = (): Particle => ({
  alive: false, kind: "sparkle", age: 0, life: 1, delay: 0, pos: new THREE.Vector3(), vel: new THREE.Vector3(), grav: 0, size0: 0.2, size1: 0.2, stretch: 1, alpha: 1,
  spin: 0, rot0: 0, sway: 0, swayHz: 1, phase: 0, pop: false, throb: false, flip: false, fadeIn: 0.12, fadeOut: 0.55,
});

export class FxSystem {
  /** Add this to the scene (same origin as the robot). */
  readonly group = new THREE.Group();
  private readonly textures = {} as Record<TexName, THREE.CanvasTexture>;
  private readonly sprites: Particle[] = [];
  private readonly hearts: Particle[] = [];
  private readonly heartGeo = heartGeometry();
  private readonly heartMats: THREE.MeshPhysicalMaterial[];
  private readonly light = new THREE.PointLight(0xffffff, 0, 9, 2);
  private readonly cloud = new THREE.Group();
  private readonly cloudMat = new THREE.MeshStandardMaterial({ color: 0xb4bdd2, roughness: 0.9, metalness: 0, emissive: 0x1a2038, emissiveIntensity: 0.6, transparent: true, opacity: 0.96 });
  private cloudAmt = 0;
  private alive = 0;
  private readonly tones: Tones = resolveTones({ eyeWarm: 0, fxRed: 0, fxGreen: 0, fxViolet: 0, fxGold: 0, fxDusk: 0 });
  private readonly tmp = new THREE.Color();

  constructor() {
    this.group.name = "SAMZ_FX";
    for (const k of Object.keys(PAINT) as TexName[]) this.textures[k] = makeTexture(128, PAINT[k]);

    const heartMat = (color: number) => new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.5, roughness: 0.22, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08 });
    this.heartMats = [heartMat(0xff5c92), heartMat(0xff2f6e), heartMat(0xff8fb8), heartMat(0xe01048)];

    for (let i = 0; i < SPRITE_POOL; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.textures.soft, transparent: true, depthWrite: false, toneMapped: false });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 5;
      this.group.add(sprite);
      const p = newParticle();
      p.sprite = sprite;
      p.mat = mat;
      this.sprites.push(p);
    }
    for (let i = 0; i < HEART_POOL; i++) {
      const mesh = new THREE.Mesh(this.heartGeo, this.heartMats[0]);
      mesh.visible = false;
      mesh.renderOrder = 5;
      this.group.add(mesh);
      const p = newParticle();
      p.kind = "heart";
      p.mesh = mesh;
      this.hearts.push(p);
    }

    // coloured fill light: the face and body are lit RED when angry, rose when in love ...
    this.light.position.set(0.2, 0.9, 3.4);
    this.group.add(this.light);

    // rain cloud (heavy sadness): a few overlapping soft grey spheres above the head
    const puffs: Array<[number, number, number, number]> = [
      [-0.5, -0.04, 0, 0.27], [-0.2, 0.08, 0.03, 0.34], [0.14, 0.1, 0, 0.36], [0.46, -0.02, 0.02, 0.28], [0, -0.1, 0.05, 0.3],
    ];
    for (const [x, y, z, r] of puffs) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 14), this.cloudMat);
      m.position.set(x, y, z);
      m.scale.set(1.15, 0.85, 1);
      this.cloud.add(m);
    }
    this.cloud.position.set(0, 1.98, 0.25);
    this.cloud.visible = false;
    this.group.add(this.cloud);
  }

  /** True while anything is still on screen (the render loop uses it to keep full frame rate until it is gone). */
  get busy(): boolean {
    return this.alive > 0 || this.cloudAmt > 0.02 || this.light.intensity > 0.05;
  }

  /** Remove every particle at once (used before taking the still portrait). */
  clear(): void {
    for (const p of this.sprites) this.kill(p);
    for (const p of this.hearts) this.kill(p);
    this.cloudAmt = 0;
    this.cloud.visible = false;
    this.light.intensity = 0;
  }

  // ---------------------------------------------------------------- spawning

  private spawn(kind: FxKind, delay = 0): void {
    if (kind === "heart") {
      this.spawnHeart(delay);
      return;
    }
    const def = DEFS[kind];
    const p = this.sprites.find((s) => !s.alive);
    if (!p || !p.sprite || !p.mat || !def.tex) return;
    this.reset(p, kind, delay);
    def.init(p, this.tmp);
    p.life = Math.max(0.2, p.life);
    // look
    p.mat.map = this.textures[def.tex];
    p.mat.blending = def.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.mat.opacity = 0;
    if (kind === "ring") p.mat.color.setRGB(this.tones.neon[0] / 255, this.tones.neon[1] / 255, this.tones.neon[2] / 255);
    else if (def.tints) p.mat.color.set(pick(def.tints));
    else p.mat.color.set(0xffffff);
    p.sprite.visible = delay <= 0;
    this.alive++;
  }

  private spawnHeart(delay: number): void {
    const p = this.hearts.find((h) => !h.alive);
    if (!p || !p.mesh) return;
    this.reset(p, "heart", delay);
    const side = sign();
    p.pos.set(side * rnd(0.75, 1.7), rnd(-0.5, 1.0), rnd(0.25, 0.9));
    p.vel.set(side * rnd(0, 0.15), rnd(0.5, 0.85), 0);
    p.life = rnd(2.2, 3.2);
    p.size0 = rnd(0.24, 0.4);
    p.size1 = p.size0;
    p.spin = rnd(1.0, 2.0) * sign();
    p.sway = 0.18;
    p.swayHz = rnd(0.5, 0.9);
    p.pop = true;
    p.fadeOut = 0.78;
    p.mesh.material = pick(this.heartMats);
    p.mesh.visible = delay <= 0;
    this.alive++;
  }

  private reset(p: Particle, kind: FxKind, delay: number): void {
    p.alive = true;
    p.kind = kind;
    p.age = 0;
    p.delay = delay;
    p.grav = 0;
    p.stretch = 1;
    p.alpha = 1;
    p.spin = 0;
    p.rot0 = 0;
    p.sway = 0;
    p.swayHz = 1;
    p.phase = Math.random() * 6.28;
    p.pop = false;
    p.throb = false;
    p.flip = false;
    p.fadeIn = 0.12;
    p.fadeOut = 0.55;
    p.vel.set(0, 0, 0);
  }

  private kill(p: Particle): void {
    if (p.alive) this.alive--;
    p.alive = false;
    if (p.sprite) p.sprite.visible = false;
    if (p.mesh) p.mesh.visible = false;
  }

  // ---------------------------------------------------------------- per frame

  /**
   * @param dt seconds since the last frame
   * @param t animation time
   * @param pose current smoothed pose (colours)
   * @param fx what the brain wants this frame (rates, bursts, cloud)
   */
  update(dt: number, t: number, pose: Pose, fx: FxFrame): void {
    // 1) colour mood -> fill light
    resolveTones(pose, this.tones);
    const mood = moodStrength(pose);
    if (mood > 0.03) {
      const n = this.tones.neon;
      this.light.color.setRGB(n[0] / 255, n[1] / 255, n[2] / 255);
      const flicker = pose.fxRed > 0.3 ? 0.82 + 0.18 * Math.sin(t * 19) * Math.sin(t * 7.3) : 1;
      this.light.intensity = 24 * mood * flicker;
    } else {
      this.light.intensity = 0;
    }

    // 2) bursts (one-shots), then continuous emission
    if (fx.bursts.length) {
      for (const b of fx.bursts) for (let i = 0; i < b.count; i++) this.spawn(b.kind, i === 0 ? 0 : rnd(0.02, 0.55));
      fx.bursts.length = 0;
    }
    for (const kind of FX_KINDS) {
      const rate = fx.rates[kind];
      if (rate <= 0.001) continue;
      const n = rate * dt;
      let c = Math.floor(n);
      if (Math.random() < n - c) c++;
      for (let i = 0; i < c; i++) this.spawn(kind);
    }

    // 3) rain cloud
    this.cloudAmt += (fx.cloud - this.cloudAmt) * (1 - Math.exp(-2.2 * dt));
    if (this.cloudAmt > 0.02) {
      this.cloud.visible = true;
      const a = this.cloudAmt;
      this.cloud.scale.setScalar(0.35 + 0.75 * a);
      this.cloud.position.set(0.04 * Math.sin(t * 0.9), 1.98 + 0.04 * Math.sin(t * 1.7) - 0.25 * (1 - a), 0.25);
      this.cloudMat.opacity = Math.min(0.96, 0.3 + 0.9 * a);
      const dark = 0.55 + 0.45 * (1 - a); // heavier sadness -> darker cloud
      this.cloudMat.color.setRGB(0.7 * dark, 0.74 * dark, 0.82 * dark);
    } else {
      this.cloud.visible = false;
    }

    // 4) simulate
    if (this.alive > 0) {
      for (const p of this.sprites) if (p.alive) this.step(p, dt);
      for (const p of this.hearts) if (p.alive) this.step(p, dt);
    }
  }

  private step(p: Particle, dt: number): void {
    if (p.delay > 0) {
      p.delay -= dt;
      if (p.delay > 0) return;
      if (p.sprite) p.sprite.visible = true;
      if (p.mesh) p.mesh.visible = true;
    }
    p.age += dt;
    const a = p.age / p.life;
    if (a >= 1) {
      this.kill(p);
      return;
    }
    p.vel.y += p.grav * dt;
    p.pos.addScaledVector(p.vel, dt);
    const swayX = p.sway ? Math.sin(p.age * p.swayHz * 6.283 + p.phase) * p.sway : 0;
    const env = smooth(0, p.fadeIn, a) * (1 - smooth(p.fadeOut, 1, a));
    const grow = p.size0 + (p.size1 - p.size0) * (1 - (1 - a) * (1 - a));
    let size = grow * (p.pop ? Math.max(0, easeOutBack(a / 0.2)) : 1);
    if (p.throb) size *= 1 + 0.14 * Math.sin(p.age * 22);

    if (p.mesh) {
      // hearts shrink away at the end instead of fading (they are opaque)
      const s = size * (a > p.fadeOut ? 1 - smooth(p.fadeOut, 1, a) : 1);
      p.mesh.position.set(p.pos.x + swayX, p.pos.y, p.pos.z);
      p.mesh.scale.setScalar(Math.max(0.0001, s));
      p.mesh.rotation.set(0.12 * Math.sin(p.age * 1.3 + p.phase), p.age * p.spin + p.phase, 0.18 * Math.sin(p.age * p.swayHz * 3 + p.phase));
      return;
    }
    if (!p.sprite || !p.mat) return;
    p.sprite.position.set(p.pos.x + swayX, p.pos.y, p.pos.z);
    const flip = p.flip ? Math.max(0.12, Math.abs(Math.cos(p.age * 5 + p.phase))) : 1;
    p.sprite.scale.set(size * flip, size * p.stretch, 1);
    p.mat.opacity = p.alpha * env;
    p.mat.rotation = p.kind === "rain" ? 0 : p.rot0 + p.spin * p.age;
  }

  dispose(): void {
    this.clear();
    for (const k of Object.keys(this.textures) as TexName[]) this.textures[k].dispose();
    for (const p of this.sprites) p.mat?.dispose();
    this.heartGeo.dispose();
    for (const m of this.heartMats) m.dispose();
    this.cloud.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.cloudMat.dispose();
    this.light.dispose?.();
  }
}
