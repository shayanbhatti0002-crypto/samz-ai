/**
 * Emotion -> robot pose. Pure functions: given an emotion, its intensity and how long it has been active,
 * return the pose numbers the RobotBrain should blend in. Nothing here knows about React, Three.js or time.
 *
 * The robot has NO face and NO mouth - only a glowing visor, head, body, arms and hands - so every emotion is
 * expressed with those: eye shape/gaze/colour/glow, head tilt and motion, body lean and bounce, arm gestures.
 */
import { REST_POSE, type Pose } from "./pose";
import { EMOTION_FX, FX_LOOK_KEYS, MOUTH_KEYS, fxFor, fxScale } from "./fx-spec";
import { NUANCE_MOTION } from "./nuance-motion";
import { normalizeNuance, type NuanceName } from "./nuances";
import {
  isEmotion,
  isReaction,
  isVoiceStyle,
  type ArmWeights,
  type Emotion,
  type EmotionMeta,
  type EmotionProfile,
  type EmotionTiming,
  type Reaction,
  type VoiceStyle,
} from "./emotion-types";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a || 1), 0, 1);
  return t * t * (3 - 2 * t);
};
const TAU = Math.PI * 2;

const timing = (hold: number, attack = 0.45, release = 1.5): EmotionTiming => ({ attack, hold, release });
const still = { kind: "none", amp: 0, hz: 0 } as const;
const noBob = { amp: 0, hz: 0, bounce: false, offset: 0 };

/**
 * The emotion table. Values are the pose at 100 % intensity; weaker intensities scale toward the neutral pose.
 * (Angles in radians. eyeTilt: negative = narrowed/focused, positive = soft/worried.)
 */
export const PROFILES: Readonly<Record<Emotion, EmotionProfile>> = {
  idle: {
    id: "idle", label: "Neutral", defaultIntensity: 0, timing: timing(0.1, 0.4, 1.2),
    face: { glow: 1, warm: 0, phones: 0 }, eyes: {}, head: { pitch: 0, yaw: 0, roll: 0, motion: still },
    body: { lean: 0, pitch: 0, yaw: 0, bob: noBob, arms: {}, gesture: "relaxed stance" },
    defaultReaction: "none", voice: "neutral",
  },
  happy: {
    id: "happy", label: "Happy", defaultIntensity: 70, timing: timing(3.4),
    face: { glow: 1.5, warm: 0, phones: 0.05 },
    eyes: { eyeOpen: 1, eyeSmile: 1, eyeLower: 0, gazeX: 0, gazeY: 0.05 },
    head: { pitch: -0.05, yaw: 0, roll: 0.1, motion: { kind: "sway", amp: 0.03, hz: 0.9 } },
    body: { lean: 0, pitch: 0, yaw: 0, bob: { amp: 0.045, hz: 2.4, bounce: true, offset: 0 }, arms: {}, gesture: "happy bounce + thumbs-up / wave" },
    defaultReaction: "thumbs_up", voice: "cheerful",
  },
  sad: {
    id: "sad", label: "Sad", defaultIntensity: 65, timing: timing(4.6, 0.8, 2.2),
    face: { glow: 0.62, warm: 0, phones: 0.01 },
    eyes: { eyeOpen: 0.72, eyeLower: 0.3, eyeTilt: 0.8, eyeSmile: 0, gazeX: -0.12, gazeY: -0.78 },
    head: { pitch: 0.3, yaw: 0, roll: -0.06, motion: { kind: "droop", amp: 0.025, hz: 0.25 } },
    body: { lean: 0, pitch: 0.08, yaw: 0, bob: { amp: 0.008, hz: 0.5, bounce: false, offset: -0.05 }, arms: { droop: 1 }, gesture: "slumped, arms hanging" },
    defaultReaction: "sigh", voice: "soft",
  },
  angry: {
    id: "angry", label: "Angry", defaultIntensity: 65, timing: timing(3.4, 0.35, 1.6),
    face: { glow: 1.35, warm: 0, phones: 0.01 },
    eyes: { eyeOpen: 0.62, eyeLower: 0.34, eyeTilt: -0.95, eyeSmile: 0, gazeX: 0, gazeY: 0.0 },
    head: { pitch: 0.1, yaw: 0, roll: 0.03, motion: { kind: "nod", amp: 0.045, hz: 0.9 } },
    body: { lean: 0.04, pitch: 0.1, yaw: 0, bob: noBob, arms: { firm: 1 }, gesture: "firm stance, closed fists" },
    defaultReaction: "nod", voice: "firm",
  },
  love: {
    id: "love", label: "Affectionate", defaultIntensity: 70, timing: timing(4.2, 0.7, 1.8),
    face: { glow: 1.55, warm: 0.9, phones: 0.03 },
    eyes: { eyeOpen: 1, eyeSmile: 0.88, eyeLower: 0.06, gazeX: 0, gazeY: 0.06 },
    head: { pitch: -0.02, yaw: 0, roll: 0.17, motion: { kind: "sway", amp: 0.03, hz: 0.5 } },
    body: { lean: 0, pitch: 0.02, yaw: 0, bob: { amp: 0.02, hz: 1.0, bounce: false, offset: 0 }, arms: { rHeart: 1 }, gesture: "hand on chest" },
    defaultReaction: "hand_on_chest", voice: "warm",
  },
  caring: {
    id: "caring", label: "Caring", defaultIntensity: 70, timing: timing(4.4, 0.7, 1.8),
    face: { glow: 1.2, warm: 0.28, phones: 0.02 },
    eyes: { eyeOpen: 0.94, eyeSmile: 0.42, eyeLower: 0.16, eyeTilt: 0.22, gazeX: 0, gazeY: 0.02 },
    head: { pitch: 0.05, yaw: 0, roll: 0.17, motion: { kind: "sway", amp: 0.02, hz: 0.4 } },
    body: { lean: 0, pitch: 0.05, yaw: 0, bob: { amp: 0.012, hz: 0.8, bounce: false, offset: 0 }, arms: { open: 0.75 }, gesture: "open, welcoming arms" },
    defaultReaction: "open_arms", voice: "warm",
  },
  excited: {
    id: "excited", label: "Excited", defaultIntensity: 80, timing: timing(3.2, 0.3, 1.4),
    face: { glow: 1.75, warm: 0, phones: 0.1 },
    eyes: { eyeOpen: 1, eyeWide: 0.85, eyeSmile: 0.3, eyeLower: 0, gazeX: 0, gazeY: 0.1 },
    head: { pitch: -0.07, yaw: 0, roll: 0.05, motion: { kind: "sway", amp: 0.09, hz: 2.4 } },
    body: { lean: 0, pitch: -0.02, yaw: 0, bob: { amp: 0.085, hz: 3.1, bounce: true, offset: 0 }, arms: { rCheer: 1, lCheer: 1 }, gesture: "both arms cheering" },
    defaultReaction: "cheer", voice: "energetic",
  },
  shy: {
    id: "shy", label: "Shy", defaultIntensity: 65, timing: timing(3.8, 0.6, 1.8),
    face: { glow: 1.12, warm: 0.55, phones: 0.01 },
    eyes: { eyeOpen: 0.9, eyeSmile: 0.55, eyeLower: 0.2, gazeX: 0.6, gazeY: -0.55 },
    head: { pitch: 0.19, yaw: 0.14, roll: -0.15, motion: { kind: "sway", amp: 0.035, hz: 0.8 } },
    body: { lean: 0, pitch: 0.03, yaw: 0.12, bob: { amp: 0.01, hz: 0.7, bounce: false, offset: 0 }, arms: { front: 1 }, gesture: "hands together, looking away" },
    defaultReaction: "fidget", voice: "soft",
  },
  surprised: {
    id: "surprised", label: "Surprised", defaultIntensity: 80, timing: timing(1.6, 0.12, 1.2),
    face: { glow: 1.6, warm: 0, phones: 0.05 },
    eyes: { eyeOpen: 1, eyeWide: 1, eyeSmile: 0, eyeLower: 0, gazeX: 0, gazeY: 0.12 },
    head: { pitch: -0.1, yaw: 0, roll: 0, motion: { kind: "jolt", amp: 0.16, hz: 0 } },
    body: { lean: 0, pitch: -0.07, yaw: 0, bob: noBob, arms: { rCheer: 0.3, lCheer: 0.3 }, gesture: "startled, hands up" },
    defaultReaction: "gasp", voice: "expressive",
  },
  confused: {
    id: "confused", label: "Confused", defaultIntensity: 65, timing: timing(3.2, 0.4, 1.6),
    face: { glow: 0.85, warm: 0, phones: 0.02 },
    eyes: { eyeOpen: 0.9, eyeAsym: 0.7, eyeTilt: 0.5, eyeLower: 0.05, gazeX: -0.3, gazeY: 0.2 },
    head: { pitch: 0.04, yaw: -0.1, roll: 0.27, motion: { kind: "shake", amp: 0.05, hz: 0.7 } },
    body: { lean: 0, pitch: 0, yaw: 0, bob: noBob, arms: { open: 0.35, rChin: 0.45 }, gesture: "curious shrug, hand to chin" },
    defaultReaction: "shrug", voice: "expressive",
  },
  curious: {
    id: "curious", label: "Curious", defaultIntensity: 65, timing: timing(3.4, 0.45, 1.6),
    face: { glow: 1.25, warm: 0, phones: 0.03 },
    eyes: { eyeOpen: 1, eyeWide: 0.4, eyeAsym: 0.28, eyeTilt: 0.08, gazeX: 0.35, gazeY: 0.22 },
    head: { pitch: -0.04, yaw: 0.13, roll: 0.21, motion: { kind: "sway", amp: 0.03, hz: 0.6 } },
    body: { lean: 0, pitch: 0.05, yaw: 0.04, bob: { amp: 0.01, hz: 0.9, bounce: false, offset: 0 }, arms: { rChin: 0.55 }, gesture: "leaning in, hand near chin" },
    defaultReaction: "think", voice: "expressive",
  },
  bored: {
    id: "bored", label: "Bored", defaultIntensity: 60, timing: timing(4.0, 0.9, 2.0),
    face: { glow: 0.8, warm: 0, phones: 0 },
    eyes: { eyeOpen: 0.55, eyeLower: 0.45, eyeTilt: 0.2, gazeX: 0.0, gazeY: -0.1 },
    head: { pitch: 0.12, yaw: 0, roll: -0.17, motion: { kind: "droop", amp: 0.03, hz: 0.2 } },
    body: { lean: 0, pitch: 0.05, yaw: 0, bob: { amp: 0.01, hz: 0.35, bounce: false, offset: -0.02 }, arms: { rChin: 0.65 }, gesture: "slouching, head on hand" },
    defaultReaction: "sigh", voice: "relaxed",
  },
  playful: {
    id: "playful", label: "Playful", defaultIntensity: 70, timing: timing(3.4, 0.35, 1.5),
    face: { glow: 1.45, warm: 0.1, phones: 0.06 },
    eyes: { eyeOpen: 1, eyeSmile: 0.75, eyeAsym: 0.15, eyeLower: 0, gazeX: 0.05, gazeY: 0.06 },
    head: { pitch: -0.02, yaw: 0.04, roll: 0.1, motion: { kind: "sway", amp: 0.1, hz: 1.5 } },
    body: { lean: 0, pitch: 0, yaw: 0.05, bob: { amp: 0.03, hz: 2.6, bounce: true, offset: 0 }, arms: { rTalk: 0.55, lTalk: 0.35 }, gesture: "cheeky hand gestures" },
    defaultReaction: "wink", voice: "expressive",
  },
  calm: {
    id: "calm", label: "Calm", defaultIntensity: 60, timing: timing(4.2, 0.9, 1.8),
    face: { glow: 1.05, warm: 0.05, phones: 0.01 },
    eyes: { eyeOpen: 0.88, eyeLower: 0.14, eyeSmile: 0.18, gazeX: 0, gazeY: 0 },
    head: { pitch: 0, yaw: 0, roll: 0.02, motion: { kind: "sway", amp: 0.02, hz: 0.3 } },
    body: { lean: 0, pitch: 0, yaw: 0, bob: { amp: 0.015, hz: 0.6, bounce: false, offset: 0 }, arms: { open: 0.2 }, gesture: "relaxed, slow breathing" },
    defaultReaction: "none", voice: "relaxed",
  },
};

/** Different one-shot gestures to rotate through when the same emotion repeats (avoids repetitive movement). */
export const ALT_REACTIONS: Readonly<Partial<Record<Emotion, Reaction[]>>> = {
  happy: ["thumbs_up", "happy_wave", "head_tilt"],
  excited: ["cheer", "natural_laugh", "cheer"],
  playful: ["wink", "head_tilt", "giggle"],
  love: ["hand_on_chest", "head_tilt"],
  caring: ["open_arms", "head_tilt", "nod"],
  sad: ["sigh", "none"],
  curious: ["think", "head_tilt"],
};

export const profileFor = (e: Emotion): EmotionProfile => PROFILES[e] ?? PROFILES.idle;

/** Seconds an emotion stays visible: scales with intensity so weak feelings pass quickly. */
export function timingFor(emotion: Emotion, intensity: number): EmotionTiming {
  const t = profileFor(emotion).timing;
  const i = clamp(intensity / 100, 0, 1);
  return { attack: t.attack, hold: Math.max(0.6, t.hold * (0.45 + 0.55 * i)), release: t.release };
}

/** Fills in defaults for a (possibly partial) cue and clamps every number. Unknown names fall back to safe values. */
export function resolveMeta(m: Partial<EmotionMeta> & { emotion?: unknown }): EmotionMeta {
  const emotion: Emotion = isEmotion(m.emotion) ? m.emotion : "idle";
  const p = profileFor(emotion);
  const intensity = typeof m.intensity === "number" && Number.isFinite(m.intensity) ? clamp(Math.round(m.intensity), 0, 100) : p.defaultIntensity;
  const reaction: Reaction = isReaction(m.reaction) ? m.reaction : p.defaultReaction;
  const voiceStyle: VoiceStyle = isVoiceStyle(m.voiceStyle) ? m.voiceStyle : p.voice;
  const meta: EmotionMeta = { emotion, intensity, reaction, voiceStyle };
  const nuance = normalizeNuance(m.nuance);
  if (nuance) meta.nuance = nuance;
  return meta;
}

// ---------------------------------------------------------------------------------------------------------------
// pose sampling
// ---------------------------------------------------------------------------------------------------------------

/** What an emotion wants the pose to be: `set` = target values (blended in by weight), `add` = extra motion on top. */
export interface PoseTarget {
  set: Partial<Pose>;
  add: Partial<Pose>;
}

const ARM_KEYS: Array<keyof ArmWeights> = ["rChin", "rTalk", "rThumb", "rWave", "rCheer", "lTalk", "lCheer", "rHeart", "open", "front", "firm", "droop"];

/** Slightly irregular oscillation (phase wobble) so loops never look mechanical. */
const wave = (age: number, hz: number, wobble = 0.35) => Math.sin(TAU * hz * age + wobble * Math.sin(age * 0.83 + 1.3));

export function mapEmotionToPose(emotion: Emotion, intensity: number, reaction: Reaction, age: number, reduced = false, nuance?: NuanceName | null): PoseTarget {
  const p = PROFILES[emotion];
  const out: PoseTarget = { set: {}, add: {} };
  if (!p || emotion === "idle") {
    applyReaction(out, reaction, age, 0.6, reduced);
    return out;
  }
  const i = clamp(intensity / 100, 0, 1);
  const k = 0.25 + 0.75 * i; // how far toward the full expression
  const wArm = 0.4 + 0.6 * i;
  const amp = (0.4 + 0.6 * i) * (reduced ? 0.3 : 1); // decorative motion
  const set = out.set;
  const add = out.add;
  const toward = (key: keyof Pose, target: number, f = k) => {
    set[key] = REST_POSE[key] + (target - REST_POSE[key]) * f;
  };

  // eyes
  for (const key of Object.keys(p.eyes) as Array<keyof typeof p.eyes>) {
    const v = p.eyes[key];
    if (v !== undefined) toward(key, v);
  }
  // visor light
  toward("glow", p.face.glow);
  toward("eyeWarm", p.face.warm, 0.3 + 0.7 * i);
  add.phones = p.face.phones * amp * wave(age, 1.3);
  // head
  toward("headPitch", p.head.pitch);
  toward("headYaw", p.head.yaw);
  toward("headRoll", p.head.roll);
  const hm = p.head.motion;
  const hamp = hm.amp * amp;
  switch (hm.kind) {
    case "nod": add.headPitch = hamp * wave(age, hm.hz); break;
    case "shake": add.headYaw = hamp * wave(age, hm.hz); break;
    case "sway": add.headRoll = hamp * wave(age, hm.hz); add.headYaw = hamp * 0.4 * wave(age, hm.hz * 0.7, 0.6); break;
    case "bounce": add.headPitch = hamp * Math.abs(wave(age, hm.hz)); break;
    case "jolt": add.headPitch = -hamp * Math.exp(-age * 6); add.headYaw = hamp * 0.5 * Math.exp(-age * 5) * Math.sin(age * 20); break;
    case "droop": add.headPitch = hamp * (0.5 + 0.5 * wave(age, hm.hz)); break;
    default: break;
  }
  // body
  toward("bodyLean", p.body.lean);
  toward("bodyPitch", p.body.pitch);
  toward("bodyYaw", p.body.yaw);
  const b = p.body.bob;
  add.bob = b.offset * (reduced ? 0.5 : 1) + b.amp * amp * (b.bounce ? Math.abs(wave(age, b.hz)) : wave(age, b.hz));
  // arms: the emotion's resting gesture, scaled by intensity
  for (const key of ARM_KEYS) {
    const w = p.body.arms[key];
    if (w !== undefined) set[key] = w * wArm;
  }
  if (nuance) applyNuance(out, nuance, i, age, reduced);
  applyFxLook(out, emotion, nuance, intensity, reduced);
  applyReaction(out, reaction, age, i, reduced);
  return out;
}

/**
 * Colour mood + special eye shapes + body effects of the feeling (red eyes for anger, heart eyes for love ...).
 * The values are plain Pose targets, so the brain cross-fades them exactly like every other expression.
 */
function applyFxLook(out: PoseTarget, emotion: Emotion, nuance: NuanceName | null | undefined, intensity: number, reduced: boolean): void {
  const fx = fxFor(emotion, nuance);
  const f = fxScale(intensity);
  // the mouth comes from the nuance when it defines one (all four keys, missing = 0), otherwise from the base emotion
  const ownMouth = fx.look.mouthShow !== undefined;
  const baseLook = EMOTION_FX[emotion]?.look ?? {};
  for (const key of FX_LOOK_KEYS) {
    const isMouth = (MOUTH_KEYS as readonly string[]).includes(key);
    const v = isMouth ? (ownMouth ? fx.look[key] ?? 0 : baseLook[key]) : fx.look[key];
    if (v !== undefined) out.set[key] = v * f * (key === "shake" && reduced ? 0.25 : 1);
  }
}

/**
 * Fine-grained feeling on top of the base emotion: its posture replaces the base posture for every key it names
 * (and its arm gesture replaces the base arms), plus its own repeating motion (sobbing, shaking with laughter, nervous glances).
 */
function applyNuance(out: PoseTarget, nuance: NuanceName, i: number, age: number, reduced: boolean): void {
  const m = NUANCE_MOTION[nuance];
  if (!m) return;
  const k = 0.35 + 0.65 * i;
  const wArm = 0.4 + 0.6 * i;
  const amp = (0.4 + 0.6 * i) * (reduced ? 0.3 : 1);
  const keys = Object.keys(m.set) as Array<keyof Pose>;
  if (keys.some((key) => (ARM_KEYS as string[]).includes(key))) for (const a of ARM_KEYS) delete out.set[a];
  for (const key of keys) {
    const target = m.set[key];
    if (target === undefined) continue;
    if ((ARM_KEYS as string[]).includes(key)) out.set[key] = target * wArm;
    else out.set[key] = REST_POSE[key] + (target - REST_POSE[key]) * k;
  }
  for (const [key, a, hz, bounce] of m.osc ?? []) {
    const v = a * amp * (bounce ? Math.abs(wave(age, hz)) : wave(age, hz));
    out.add[key] = (out.add[key] ?? 0) + v;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// one-shot reactions
// ---------------------------------------------------------------------------------------------------------------

/** How long each reaction lasts (seconds). */
export const REACTION_DURATION: Readonly<Record<Reaction, number>> = {
  none: 0, natural_laugh: 2.0, giggle: 1.3, thumbs_up: 2.4, happy_wave: 2.4, cheer: 2.6, nod: 1.5, shake_head: 1.5, shrug: 1.9,
  open_arms: 2.8, hand_on_chest: 3.0, fidget: 2.8, wink: 0.8, gasp: 1.1, head_tilt: 1.8, sigh: 2.4, think: 2.6,
};

const bell = (age: number, dur: number, rise = 0.14, fall = 0.4) => smooth(0, rise, age) * (1 - smooth(dur - fall, dur, age));

function applyReaction(out: PoseTarget, reaction: Reaction, age: number, i: number, reduced: boolean): void {
  const dur = REACTION_DURATION[reaction] ?? 0;
  if (!dur || age < 0 || age > dur) return;
  const env = bell(age, dur);
  const amp = (0.5 + 0.5 * i) * (reduced ? 0.3 : 1);
  const toward = (key: keyof Pose, target: number) => {
    const cur = out.set[key] ?? REST_POSE[key];
    out.set[key] = lerp(cur, target, env);
  };
  const plus = (key: keyof Pose, v: number) => {
    out.add[key] = (out.add[key] ?? 0) + v * env;
  };
  switch (reaction) {
    case "natural_laugh":
      toward("eyeSmile", 1);
      toward("glow", 1.55);
      plus("bob", 0.05 * amp * Math.abs(Math.sin(TAU * 5.5 * age)));
      plus("headPitch", -0.1 * (reduced ? 0.5 : 1) + 0.05 * amp * Math.sin(TAU * 6 * age));
      plus("bodyPitch", -0.03 * amp * Math.sin(TAU * 5.5 * age));
      plus("phones", 0.08 * amp * Math.sin(TAU * 6 * age));
      toward("lTalk", 0.45);
      break;
    case "giggle":
      toward("eyeSmile", 1);
      toward("eyeWarm", 0.25);
      plus("headRoll", 0.12);
      plus("bob", 0.025 * amp * Math.abs(Math.sin(TAU * 4.5 * age)));
      plus("phones", 0.05 * amp * Math.sin(TAU * 5 * age));
      break;
    case "thumbs_up": toward("rThumb", 1); toward("rTalk", 0); break;
    case "happy_wave": toward("rWave", 1); toward("rTalk", 0); break;
    case "cheer":
      toward("rCheer", 1);
      toward("lCheer", 1);
      plus("bob", 0.05 * amp * Math.abs(Math.sin(TAU * 3 * age)));
      break;
    case "nod": plus("headPitch", 0.14 * amp * Math.sin(TAU * 1.8 * age)); break;
    case "shake_head": plus("headYaw", 0.2 * amp * Math.sin(TAU * 2.2 * age)); break;
    case "shrug":
      toward("open", 0.9);
      plus("headRoll", 0.14);
      plus("bob", 0.03);
      break;
    case "open_arms": toward("open", 1); break;
    case "hand_on_chest": toward("rHeart", 1); plus("headRoll", 0.08); break;
    case "fidget": toward("front", 1); plus("headRoll", -0.04 * Math.sin(TAU * 0.9 * age) * amp); break;
    case "wink": {
      const w = smooth(0, 0.12, age) * (1 - smooth(0.42, 0.78, age));
      out.set.wink = Math.max(out.set.wink ?? 0, w);
      toward("eyeSmile", 0.9);
      plus("headRoll", 0.1);
      break;
    }
    case "gasp":
      toward("eyeWide", 1);
      toward("rCheer", 0.35);
      toward("lCheer", 0.35);
      plus("headPitch", -0.14 * Math.exp(-age * 4));
      break;
    case "head_tilt": plus("headRoll", 0.2); break;
    case "sigh": {
      const s = Math.sin(Math.PI * clamp(age / dur, 0, 1));
      out.add.bodyPitch = (out.add.bodyPitch ?? 0) + 0.06 * s;
      out.add.headPitch = (out.add.headPitch ?? 0) + 0.1 * s;
      out.add.bob = (out.add.bob ?? 0) - 0.03 * s;
      break;
    }
    case "think": toward("rChin", 1); toward("gazeY", 0.5); toward("gazeX", 0.4); break;
    default: break;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// listening / speaking overlays (used by the brain while the voice conversation runs)
// ---------------------------------------------------------------------------------------------------------------

/** Attentive "I'm listening" look: wide curious eyes, head tipped toward the user, small nods. */
export function listeningPose(t: number, reduced: boolean): PoseTarget {
  const m = reduced ? 0.3 : 1;
  return {
    set: { eyeWide: 0.3, eyeOpen: 1, glow: 1.25, gazeX: 0, gazeY: 0.04, headRoll: 0.09, bodyPitch: 0.1 },
    add: { headPitch: 0.025 * m * Math.sin(t * 1.1), phones: 0.03 * m * Math.sin(t * 2.4) },
  };
}

/** How a voice style translates to speaking prosody (used by the browser TTS adapter). */
export const VOICE_PROSODY: Readonly<Record<VoiceStyle, { rate: number; pitch: number; volume: number }>> = {
  neutral: { rate: 1, pitch: 1, volume: 1 },
  cheerful: { rate: 1.08, pitch: 1.18, volume: 1 },
  soft: { rate: 0.88, pitch: 0.95, volume: 0.8 },
  firm: { rate: 0.98, pitch: 0.82, volume: 1 },
  warm: { rate: 0.94, pitch: 1.02, volume: 0.92 },
  energetic: { rate: 1.18, pitch: 1.25, volume: 1 },
  relaxed: { rate: 0.9, pitch: 0.94, volume: 0.88 },
  expressive: { rate: 1.04, pitch: 1.12, volume: 1 },
};
