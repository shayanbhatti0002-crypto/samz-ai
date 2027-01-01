/**
 * Shared vocabulary of SoulTalk's emotional system. Pure types + constants (no logic, no imports of Three/React),
 * so the server (prompt + stream filter), the browser (UI) and the animation code all agree on the same names.
 */
import type { Pose } from "./pose";

export const EMOTIONS = ["idle", "happy", "sad", "angry", "love", "caring", "excited", "shy", "surprised", "confused", "curious", "bored", "playful", "calm"] as const;
export type Emotion = (typeof EMOTIONS)[number];

/** Named one-shot gestures the AI may request on top of an emotion. */
export const REACTIONS = [
  "none",
  "natural_laugh",
  "giggle",
  "thumbs_up",
  "happy_wave",
  "cheer",
  "nod",
  "shake_head",
  "shrug",
  "open_arms",
  "hand_on_chest",
  "fidget",
  "wink",
  "gasp",
  "head_tilt",
  "sigh",
  "think",
] as const;
export type Reaction = (typeof REACTIONS)[number];

export const VOICE_STYLES = ["neutral", "cheerful", "soft", "firm", "warm", "energetic", "relaxed", "expressive"] as const;
export type VoiceStyle = (typeof VOICE_STYLES)[number];

/** The validated metadata the AI sends alongside its reply. */
export interface EmotionMeta {
  emotion: Emotion;
  /** 0..100 */
  intensity: number;
  reaction: Reaction;
  voiceStyle: VoiceStyle;
  /** Optional fine-grained human feeling (jealous, heartbroken, relieved ...) that colours the voice. See nuances.ts. */
  nuance?: string;
}

/** Where a cue came from: the AI itself, text analysis of the reply, or a mirror of the user's mood. */
export type CueSource = "model" | "detected" | "empathy";

export interface EmotionCue extends EmotionMeta {
  source: CueSource;
}

/** Timing of one emotion (seconds). `hold` is the time at full intensity; it shrinks for weak emotions. */
export interface EmotionTiming {
  attack: number;
  hold: number;
  release: number;
}

export type HeadMotionKind = "none" | "nod" | "shake" | "sway" | "bounce" | "jolt" | "droop";
export interface HeadMotion {
  kind: HeadMotionKind;
  /** radians */
  amp: number;
  hz: number;
}

export interface BobMotion {
  /** world units */
  amp: number;
  hz: number;
  /** true = |sin| (bouncing off the floor), false = smooth float */
  bounce: boolean;
  /** constant offset (negative = sinking) */
  offset: number;
}

/** Overall luminous expression of the visor (the robot has no mouth or face, so "face" = light + colour). */
export interface FaceSpec {
  glow: number;
  warm: number;
  /** headphone-ring sway (radians) */
  phones: number;
}

/** Eye shape and gaze: the keys of Pose that the eye renderer understands. */
export type EyeSpec = Partial<Pick<Pose, "eyeOpen" | "eyeSmile" | "eyeLower" | "eyeWide" | "eyeTilt" | "eyeAsym" | "gazeX" | "gazeY">>;

export interface HeadSpec {
  pitch: number;
  yaw: number;
  roll: number;
  motion: HeadMotion;
}

export type ArmWeights = Partial<Pick<Pose, "rChin" | "rTalk" | "rThumb" | "rWave" | "rCheer" | "lTalk" | "lCheer" | "rHeart" | "open" | "front" | "firm" | "droop">>;

export interface BodySpec {
  lean: number;
  pitch: number;
  yaw: number;
  bob: BobMotion;
  /** Resting gesture held while the emotion is active. */
  arms: ArmWeights;
  /** Human-readable name of the signature gesture (documentation + UI tooltips). */
  gesture: string;
}

/** Everything that defines how one emotion looks and sounds. */
export interface EmotionProfile {
  id: Emotion;
  label: string;
  /** Used when the AI gives no intensity. */
  defaultIntensity: number;
  timing: EmotionTiming;
  /** Visor light / colour. */
  face: FaceSpec;
  /** Eye shape + gaze. */
  eyes: EyeSpec;
  head: HeadSpec;
  body: BodySpec;
  /** Reaction played when the AI does not name one. */
  defaultReaction: Reaction;
  /** How the voice should sound. */
  voice: VoiceStyle;
}

export const isEmotion = (v: unknown): v is Emotion => typeof v === "string" && (EMOTIONS as readonly string[]).includes(v);
export const isReaction = (v: unknown): v is Reaction => typeof v === "string" && (REACTIONS as readonly string[]).includes(v);
export const isVoiceStyle = (v: unknown): v is VoiceStyle => typeof v === "string" && (VOICE_STYLES as readonly string[]).includes(v);

/** What the UI shows next to the robot. */
export interface EmotionStatus {
  emotion: Emotion;
  intensity: number;
  /** Fine-grained feeling currently shown (jealous, crying ...), if any. */
  nuance?: string;
}
