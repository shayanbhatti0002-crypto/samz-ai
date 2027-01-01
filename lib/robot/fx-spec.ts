/**
 * What each feeling DOES to the 3D robot beyond its pose: glow colour, special eye shapes and 3D effects around it.
 *
 *   anger    -> eyes + rings + chest turn RED, steam from the ears, pulsing anger mark, body trembles (rage: flames)
 *   love     -> heart-shaped beating eyes, rose glow, blush, 3D hearts float up, chest core beats
 *   sadness  -> dark-blue dusk, tears run down the visor and fall (heavy sadness: a little rain cloud)
 *   ... and so on for every emotion and every fine-grained nuance (see the tables below).
 *
 * Pure data + tiny functions (no Three.js, no React), so it is unit-tested like the rest of the emotion system.
 * `look` values are blended into the Pose (so colours and eye shapes cross-fade smoothly); `emit` / `burst` / `cloud`
 * are read by the particle system (fx-system.ts).
 */
import type { Emotion } from "./emotion-types";
import type { NuanceName } from "./nuances";
import type { Pose } from "./pose";

export const FX_KINDS = [
  "heart", // 3D glossy heart, floats up and spins
  "brokenheart", // grey heart split in two, sinks slowly
  "steam", // white puffs from the ears
  "sparkle", // twinkling 4-point stars
  "star", // gold 5-point stars
  "tear", // teardrop running down from the eyes
  "rain", // streak falling from the rain cloud
  "note", // music notes
  "zzz", // sleeping Z
  "question", // floating question mark
  "exclaim", // exclamation mark
  "sweat", // sweat drop on the head
  "confetti", // coloured paper
  "flame", // fire above the head
  "anger", // the red "cross-vein" anger mark
  "orb", // soft warm lights floating up
  "ring", // expanding ring of light
] as const;
export type FxKind = (typeof FX_KINDS)[number];

/** The Pose keys an effect may drive. */
export type FxLookKey = "fxRed" | "fxGreen" | "fxViolet" | "fxGold" | "fxDusk" | "eyeHeart" | "eyeStar" | "eyeTear" | "blush" | "pulse" | "shake" | "mouthShow" | "mouthCurve" | "mouthOpen" | "mouthGrit";
export type FxLook = Partial<Pick<Pose, FxLookKey>>;
export const FX_LOOK_KEYS: readonly FxLookKey[] = ["fxRed", "fxGreen", "fxViolet", "fxGold", "fxDusk", "eyeHeart", "eyeStar", "eyeTear", "blush", "pulse", "shake", "mouthShow", "mouthCurve", "mouthOpen", "mouthGrit"];
/** The mouth keys: a nuance that does not define its own mouth keeps the mouth of its base emotion. Only mouthCurve may be negative (frown). */
export const MOUTH_KEYS: readonly FxLookKey[] = ["mouthShow", "mouthCurve", "mouthOpen", "mouthGrit"];

export interface FxSpec {
  /** Target values at 100 % intensity (scaled down for weak feelings). */
  look: FxLook;
  /** Particles per second at 100 % intensity. */
  emit: Partial<Record<FxKind, number>>;
  /** Particles released at once when the feeling starts. */
  burst?: Partial<Record<FxKind, number>>;
  /** 0..1: the rain cloud above the head (heavy sadness). */
  cloud?: number;
}

const NONE: FxSpec = { look: {}, emit: {} };

/** One entry per base emotion. */
export const EMOTION_FX: Readonly<Record<Emotion, FxSpec>> = {
  idle: NONE,
  happy: { look: { mouthShow: 1, mouthCurve: 0.9, mouthOpen: 0.15, fxGold: 0.12 }, emit: { sparkle: 3.2, star: 0.4 }, burst: { sparkle: 8 } },
  sad: { look: { mouthShow: 1, mouthCurve: -0.8, mouthOpen: 0, fxDusk: 0.8, fxRed: 0.15, eyeTear: 0.55 }, emit: { tear: 1.6 }, burst: { tear: 2 } },
  angry: { look: { mouthShow: 1, mouthCurve: -0.55, mouthOpen: 0.25, mouthGrit: 1, fxRed: 1, shake: 0.55, pulse: 0.8 }, emit: { steam: 5, anger: 0.55 }, burst: { anger: 1, steam: 8 } },
  love: { look: { mouthShow: 1, mouthCurve: 0.6, mouthOpen: 0.08, eyeHeart: 1, blush: 0.65, pulse: 0.85 }, emit: { heart: 2.3 }, burst: { heart: 7 } },
  caring: { look: { mouthShow: 1, mouthCurve: 0.5, mouthOpen: 0, fxGold: 0.3, blush: 0.2, pulse: 0.4 }, emit: { orb: 1.7, heart: 0.5 }, burst: { orb: 5 } },
  excited: { look: { mouthShow: 1, mouthCurve: 1, mouthOpen: 0.7, eyeStar: 1, fxGold: 0.15, pulse: 0.5 }, emit: { confetti: 9, sparkle: 6, star: 1.6 }, burst: { confetti: 26, star: 4 } },
  shy: { look: { mouthShow: 1, mouthCurve: 0.22, mouthOpen: 0, blush: 1, pulse: 0.5 }, emit: { heart: 0.45, sweat: 0.4 }, burst: { heart: 2 } },
  surprised: { look: { mouthShow: 1, mouthCurve: 0, mouthOpen: 1, shake: 0.15 }, emit: { sparkle: 1 }, burst: { exclaim: 1, ring: 1 } },
  confused: { look: { mouthShow: 1, mouthCurve: -0.25, mouthOpen: 0.12, fxViolet: 0.5 }, emit: { question: 0.75 }, burst: { question: 1 } },
  curious: { look: { mouthShow: 1, mouthCurve: 0.2, mouthOpen: 0.2, fxGold: 0.1 }, emit: { question: 0.3, sparkle: 1.2 }, burst: { question: 1 } },
  bored: { look: { mouthShow: 1, mouthCurve: -0.12, mouthOpen: 0.05, fxDusk: 0.35 }, emit: { zzz: 0.5 } },
  playful: { look: { mouthShow: 1, mouthCurve: 0.85, mouthOpen: 0.3, fxViolet: 0.4, blush: 0.15 }, emit: { note: 1.7, star: 1, sparkle: 1.5 }, burst: { note: 3 } },
  calm: { look: { mouthShow: 0.8, mouthCurve: 0.3, mouthOpen: 0, fxGreen: 0.18 }, emit: { orb: 1, ring: 0.18 } },
};

/** Fine-grained feelings override the base emotion's effects (any nuance not listed here uses its base emotion's). */
export const NUANCE_FX: Readonly<Partial<Record<NuanceName, FxSpec>>> = {
  // love & warmth
  affectionate: { look: { eyeHeart: 0.85, blush: 0.5, pulse: 0.8 }, emit: { heart: 1.8 }, burst: { heart: 5 } },
  adoring: { look: { mouthShow: 1, mouthCurve: 0.8, mouthOpen: 0.1, eyeHeart: 1, blush: 0.9, pulse: 1 }, emit: { heart: 3.8, sparkle: 1.5 }, burst: { heart: 12 } },
  longing: { look: { eyeHeart: 0.35, fxDusk: 0.25, blush: 0.2, pulse: 0.6 }, emit: { heart: 0.8, orb: 0.8 } },
  grateful: { look: { fxGold: 0.45, eyeHeart: 0.3, blush: 0.3, pulse: 0.5 }, emit: { heart: 1.1, sparkle: 2 }, burst: { sparkle: 8, heart: 3 } },
  sympathetic: { look: { fxDusk: 0.25, fxGold: 0.2, eyeTear: 0.35 }, emit: { orb: 1.2, tear: 0.5 } },
  protective: { look: { fxGold: 0.4, pulse: 0.5 }, emit: { ring: 0.7, orb: 0.8 }, burst: { ring: 1 } },
  nostalgic: { look: { fxGold: 0.4, fxDusk: 0.15 }, emit: { orb: 1.1, sparkle: 1 } },
  // joy
  joyful: { look: { fxGold: 0.18 }, emit: { sparkle: 4.2, star: 0.6 }, burst: { sparkle: 10 } },
  delighted: { look: { mouthShow: 1, mouthCurve: 1, mouthOpen: 0.5, eyeStar: 0.6, fxGold: 0.2 }, emit: { sparkle: 5, star: 1.2 }, burst: { sparkle: 12, star: 2 } },
  amused: { look: { fxGold: 0.1 }, emit: { sparkle: 2.5, note: 0.6 } },
  laughing: { look: { mouthShow: 1, mouthCurve: 1, mouthOpen: 1, fxGold: 0.15, eyeTear: 0.6, shake: 0.25 }, emit: { tear: 2.6, sparkle: 3, note: 0.8 }, burst: { sparkle: 8 } },
  proud: { look: { fxGold: 0.55, pulse: 0.4 }, emit: { star: 2, sparkle: 2.4 }, burst: { star: 5 } },
  relieved: { look: { fxGold: 0.12 }, emit: { sweat: 1.4, orb: 1 }, burst: { sweat: 2 } },
  hopeful: { look: { fxGold: 0.35 }, emit: { sparkle: 2.2, star: 1.1, orb: 0.7 } },
  ecstatic: { look: { mouthShow: 1, mouthCurve: 1, mouthOpen: 0.85, eyeStar: 1, fxGold: 0.25, pulse: 0.7, shake: 0.2 }, emit: { confetti: 16, star: 3, sparkle: 8 }, burst: { confetti: 40, star: 7 } },
  eager: { look: { eyeStar: 0.5, fxGold: 0.15, pulse: 0.6 }, emit: { sparkle: 3.5, star: 0.8 } },
  // sadness
  melancholy: { look: { mouthShow: 1, mouthCurve: -0.7, mouthOpen: 0, fxDusk: 0.7, eyeTear: 0.4 }, emit: { tear: 1.2 }, cloud: 0.55 },
  heartbroken: { look: { mouthShow: 1, mouthCurve: -0.95, mouthOpen: 0.3, mouthGrit: 0.3, fxDusk: 0.6, fxRed: 0.5, eyeTear: 0.8, pulse: 0.3 }, emit: { tear: 4, brokenheart: 0.55, rain: 3 }, burst: { brokenheart: 1, tear: 4 }, cloud: 1 },
  crying: { look: { mouthShow: 1, mouthCurve: -1, mouthOpen: 0.45, mouthGrit: 0.2, fxDusk: 0.85, fxRed: 0.4, eyeTear: 1, shake: 0.3 }, emit: { tear: 6, rain: 4 }, burst: { tear: 6 }, cloud: 0.85 },
  lonely: { look: { mouthShow: 1, mouthCurve: -0.5, mouthOpen: 0, fxDusk: 0.6, eyeTear: 0.25 }, emit: { tear: 0.7, rain: 1.2 }, cloud: 0.45 },
  disappointed: { look: { mouthShow: 1, mouthCurve: -0.6, mouthOpen: 0, fxDusk: 0.55, eyeTear: 0.2 }, emit: { tear: 0.5, rain: 1.5 }, cloud: 0.55 },
  guilty: { look: { mouthShow: 1, mouthCurve: -0.4, mouthOpen: 0, fxDusk: 0.5, eyeTear: 0.3 }, emit: { sweat: 1.4, tear: 0.5 } },
  hurt: { look: { mouthShow: 1, mouthCurve: -0.8, mouthOpen: 0.12, mouthGrit: 0.5, fxDusk: 0.4, fxRed: 0.6, eyeTear: 0.6, pulse: 0.3 }, emit: { tear: 1.8, brokenheart: 0.25 }, burst: { brokenheart: 1 } },
  grieving: { look: { mouthShow: 1, mouthCurve: -0.9, mouthOpen: 0.2, fxDusk: 0.7, fxRed: 0.35, eyeTear: 0.7 }, emit: { tear: 2.4, rain: 3.4 }, cloud: 1 },
  pain: { look: { fxRed: 0.85, eyeTear: 0.7, shake: 0.35, pulse: 0.9, mouthShow: 1, mouthCurve: -0.75, mouthOpen: 0.25, mouthGrit: 0.85 }, emit: { tear: 3, sweat: 1.6, steam: 0.6 }, burst: { tear: 4, sweat: 2 } },
  sorry: { look: { fxDusk: 0.3, fxGold: 0.15, eyeTear: 0.4, blush: 0.2 }, emit: { tear: 0.8, sweat: 0.6 } },
  // anger family
  annoyed: { look: { mouthShow: 1, mouthCurve: -0.4, mouthOpen: 0.1, mouthGrit: 0.6, fxRed: 0.5, shake: 0.2 }, emit: { steam: 2, anger: 0.3 }, burst: { steam: 3 } },
  frustrated: { look: { mouthShow: 1, mouthCurve: -0.6, mouthOpen: 0.2, mouthGrit: 1, fxRed: 0.72, shake: 0.4, pulse: 0.7 }, emit: { steam: 4.5, anger: 0.7, sweat: 0.5 }, burst: { anger: 1, steam: 6 } },
  furious: { look: { mouthShow: 1, mouthCurve: -0.5, mouthOpen: 0.6, mouthGrit: 1, fxRed: 1, shake: 1, pulse: 1 }, emit: { flame: 15, steam: 8, anger: 1.3 }, burst: { anger: 2, steam: 14, flame: 12 } },
  sulking: { look: { mouthShow: 1, mouthCurve: -0.7, mouthOpen: 0, fxRed: 0.3, fxDusk: 0.35 }, emit: { steam: 0.9, sweat: 0.3 } },
  jealous: { look: { mouthShow: 1, mouthCurve: -0.5, mouthOpen: 0.1, mouthGrit: 0.8, fxGreen: 0.92, fxRed: 0.15, shake: 0.2, pulse: 0.6 }, emit: { steam: 2.5, anger: 0.3 }, burst: { steam: 5 } },
  sarcastic: { look: { fxViolet: 0.35 }, emit: { sparkle: 1.2, star: 0.4 } },
  disgusted: { look: { mouthShow: 1, mouthCurve: -0.8, mouthOpen: 0.18, fxGreen: 0.7 }, emit: { sweat: 1, steam: 0.8 }, burst: { sweat: 2 } },
  // fear & unease
  nervous: { look: { mouthShow: 1, mouthCurve: -0.15, mouthOpen: 0.18, mouthGrit: 0.3, blush: 0.2, pulse: 0.8, shake: 0.2 }, emit: { sweat: 2.2 }, burst: { sweat: 2 } },
  anxious: { look: { mouthShow: 1, mouthCurve: -0.3, mouthOpen: 0.2, mouthGrit: 0.4, fxViolet: 0.25, pulse: 0.9, shake: 0.25 }, emit: { sweat: 2.6, question: 0.3 } },
  scared: { look: { mouthShow: 1, mouthCurve: -0.3, mouthOpen: 0.65, mouthGrit: 0.5, fxViolet: 0.35, fxDusk: 0.2, pulse: 1, shake: 0.7 }, emit: { sweat: 4 }, burst: { exclaim: 1, sweat: 4 } },
  embarrassed: { look: { blush: 1, pulse: 0.6 }, emit: { sweat: 1.4, steam: 1.2 }, burst: { sweat: 2 } },
  awkward: { look: { blush: 0.4 }, emit: { sweat: 1.5 }, burst: { sweat: 1 } },
  // shy / romantic / playful
  blushing: { look: { blush: 1, eyeHeart: 0.3, pulse: 0.7 }, emit: { heart: 0.9 }, burst: { heart: 3 } },
  flirty: { look: { eyeHeart: 0.55, blush: 0.45, pulse: 0.7 }, emit: { heart: 1.6, sparkle: 1.5 }, burst: { heart: 4 } },
  teasing: { look: { fxViolet: 0.45 }, emit: { note: 1.5, star: 1.1, sparkle: 1.5 } },
  mischievous: { look: { fxViolet: 0.8 }, emit: { sparkle: 2, star: 0.8, note: 0.4 }, burst: { sparkle: 6 } },
  begging: { look: { mouthShow: 1, mouthCurve: -0.2, mouthOpen: 0.15, eyeStar: 0.7, eyeTear: 0.4, blush: 0.3 }, emit: { sparkle: 2, tear: 0.7 } },
  // surprise & thought
  amazed: { look: { mouthShow: 1, mouthCurve: 0.25, mouthOpen: 0.7, eyeStar: 1, fxGold: 0.15 }, emit: { sparkle: 5, star: 1.4 }, burst: { sparkle: 12, ring: 1 } },
  shocked: { look: { mouthShow: 1, mouthCurve: 0, mouthOpen: 1, shake: 0.2 }, emit: { sparkle: 0.8 }, burst: { exclaim: 2, ring: 2 } },
  skeptical: { look: { fxViolet: 0.2 }, emit: { question: 0.3 } },
  thoughtful: { look: { fxGold: 0.12 }, emit: { question: 0.35, orb: 0.6 } },
  determined: { look: { fxRed: 0.28, fxGold: 0.4, pulse: 0.6 }, emit: { ring: 0.7, sparkle: 1.5 }, burst: { ring: 1 } },
  confident: { look: { fxGold: 0.35 }, emit: { sparkle: 2.2, star: 0.7 } },
  // low energy
  sleepy: { look: { mouthShow: 1, mouthCurve: -0.1, mouthOpen: 0.45, fxDusk: 0.5 }, emit: { zzz: 1.3 } },
  tired: { look: { fxDusk: 0.4 }, emit: { zzz: 0.55, sweat: 0.5 } },
  overwhelmed: { look: { fxViolet: 0.3, pulse: 0.9, shake: 0.3 }, emit: { sweat: 2.2, question: 0.5, exclaim: 0.25 } },
  serene: { look: { fxGreen: 0.25, fxGold: 0.1 }, emit: { orb: 1.3, ring: 0.3 } },
};

/** Built-in robot states (not emotions) that also get a little FX: success sparkles, error question marks ... */
export const STATE_FX: Readonly<Record<string, FxSpec>> = {
  greeting: { look: {}, emit: { sparkle: 1.6 } },
  happy: { look: {}, emit: { sparkle: 3.5, star: 0.5 } },
  confused: { look: {}, emit: { question: 0.8 } },
  imageGeneration: { look: {}, emit: { star: 2.6, sparkle: 5 } },
};

/** The effects of a feeling: the nuance's own, otherwise its base emotion's. */
export function fxFor(emotion: Emotion, nuance?: NuanceName | null): FxSpec {
  return (nuance ? NUANCE_FX[nuance] : undefined) ?? EMOTION_FX[emotion] ?? NONE;
}

/** How far toward the full effect a feeling of this intensity goes (0..100 -> 0.3..1). */
export const fxScale = (intensity: number): number => 0.3 + 0.7 * Math.min(1, Math.max(0, intensity / 100));

/** Accent colour of a feeling for the UI (stage glow, chips): jealous = green, love = rose, crying = blue ... null = use the default. */
export function fxAccent(emotion: Emotion, nuance?: NuanceName | null): string | null {
  const l = fxFor(emotion, nuance).look;
  const candidates: Array<[number, string]> = [
    [l.fxRed ?? 0, "#ff5a4d"],
    [l.fxGreen ?? 0, "#7dff4a"],
    [(l.eyeHeart ?? 0) * 0.9, "#ff6fa5"],
    [(l.fxDusk ?? 0) * 0.9, "#6f8bff"],
    [l.fxViolet ?? 0, "#b497ff"],
    [l.fxGold ?? 0, "#ffcf4a"],
  ];
  let best: [number, string] | null = null;
  for (const c of candidates) if (c[0] >= 0.3 && (!best || c[0] > best[0])) best = c;
  return best ? best[1] : null;
}
