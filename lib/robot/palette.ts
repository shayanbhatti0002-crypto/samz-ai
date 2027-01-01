/**
 * Colour moods of the robot. Pure maths, no Three.js / DOM, so the 2D eye painter, the 3D rig and the tests share it.
 *
 * The robot's normal glow is cyan/blue. A feeling pulls every glowing part toward its own colour:
 *   pink (eyeWarm) = love / shy, red (fxRed) = anger, green = jealousy / disgust, violet = mischief / fear,
 *   gold = pride / gratitude, dusk = sadness / tiredness.
 * Each weight is a 0..1 mix, applied one after another, so two feelings that overlap blend instead of flickering.
 */
import type { Pose } from "./pose";

export type RGB = [number, number, number];

/** What the palette needs from a Pose. */
export type PaletteInput = Pick<Pose, "eyeWarm" | "fxRed" | "fxGreen" | "fxViolet" | "fxGold" | "fxDusk">;

export type ToneName = "core" | "light" | "main" | "deep" | "halo" | "neon" | "aura" | "shell";
export type Tones = Record<ToneName, RGB>;

const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const T = (core: string, light: string, main: string, deep: string, halo: string, neon: string, aura: string, shell: string): Tones => ({
  core: hex(core), light: hex(light), main: hex(main), deep: hex(deep), halo: hex(halo), neon: hex(neon), aura: hex(aura), shell: hex(shell),
});

export const BASE_TONES: Tones = T("#e9feff", "#8ff6ff", "#2fe0ff", "#2f78ff", "#1f6bff", "#4af0ff", "#4696ff", "#2a66ff");
const PINK = T("#fff4f1", "#ffd0cf", "#ff9fb4", "#ff6f9c", "#e8508f", "#ff8fb8", "#ff5f9e", "#ff5c9a");
const RED = T("#fff0e8", "#ff9a8a", "#ff3b2f", "#c4160f", "#ff1a1a", "#ff3a2a", "#ff2a1a", "#d01a12");
const GREEN = T("#f4ffe8", "#c6ff8a", "#7dff3a", "#2fb81f", "#3fe020", "#7dff4a", "#4dff3a", "#2fb81f");
const VIOLET = T("#f6eeff", "#d4b8ff", "#a46bff", "#6a35e8", "#7a3dff", "#b07dff", "#9a5cff", "#6a35e8");
const GOLD = T("#fffbe6", "#ffe9a0", "#ffc933", "#ff9a1a", "#ffb02e", "#ffcf4a", "#ffb82e", "#e09a10");
const DUSK = T("#dde8ff", "#8fa8ff", "#4f6cff", "#2a3fb0", "#1c2f9a", "#6a86ff", "#3a56e0", "#24379a");

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const TONE_NAMES: ToneName[] = ["core", "light", "main", "deep", "halo", "neon", "aura", "shell"];

/** The mix order: later feelings win when two overlap (anger beats pink, sadness beats nothing, ...). */
const STEPS: Array<[keyof PaletteInput, Tones]> = [
  ["eyeWarm", PINK],
  ["fxDusk", DUSK],
  ["fxViolet", VIOLET],
  ["fxGold", GOLD],
  ["fxGreen", GREEN],
  ["fxRed", RED],
];

/** The eight tones for the current pose. `out` can be passed in to avoid allocating every frame. */
export function resolveTones(p: PaletteInput, out: Tones = { core: [0, 0, 0], light: [0, 0, 0], main: [0, 0, 0], deep: [0, 0, 0], halo: [0, 0, 0], neon: [0, 0, 0], aura: [0, 0, 0], shell: [0, 0, 0] }): Tones {
  for (const n of TONE_NAMES) {
    const o = out[n];
    const b = BASE_TONES[n];
    o[0] = b[0];
    o[1] = b[1];
    o[2] = b[2];
  }
  for (const [key, pal] of STEPS) {
    const w = clamp01(p[key]);
    if (w <= 0.001) continue;
    for (const n of TONE_NAMES) {
      const o = out[n];
      const c = pal[n];
      o[0] += (c[0] - o[0]) * w;
      o[1] += (c[1] - o[1]) * w;
      o[2] += (c[2] - o[2]) * w;
    }
  }
  return out;
}

export const rgbCss = (c: RGB): string => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

/** 0..1: how strongly the robot currently feels a colour mood (used to drive the coloured fill light). */
export function moodStrength(p: PaletteInput & Pick<Pose, "eyeHeart">): number {
  return clamp01(Math.max(p.fxRed, p.fxGreen, p.fxViolet, p.fxGold, p.fxDusk, p.eyeWarm * 0.8, p.eyeHeart));
}

/**
 * Heartbeat curve: a sharp "lub" followed by a softer "dub", once per period. Returns 0..1.
 * `hz` = beats per second.
 */
export function heartbeat(t: number, hz: number): number {
  const ph = (((t * hz) % 1) + 1) % 1;
  const g = (x: number, w: number) => Math.exp(-(((ph - x) / w) ** 2));
  return Math.min(1, g(0.04, 0.06) + 0.7 * g(0.3, 0.07));
}

/** Beats per second of the chest core: calm for love, racing for rage or fear. */
export function heartbeatHz(p: Pick<Pose, "fxRed" | "eyeWide" | "shake">): number {
  return 1.25 + 1.5 * clamp01(p.fxRed) + 0.9 * clamp01(p.eyeWide) + 0.8 * clamp01(p.shake);
}
