/**
 * SAMZ robot "brain": a framework-free animation state machine.
 *
 * It knows nothing about React or Three.js. The chat code calls the play*() functions when real chat
 * events happen (message sent, answer streaming, error, ...). A renderer calls update(dt) once per frame
 * and reads `pose` - a plain bag of numbers (eye shape, gaze, head angles, arm-gesture weights ...).
 *
 * Why a separate brain:
 *  - animations are driven by explicit states + timers, never by React re-renders;
 *  - the same brain can drive the procedural rig, a GLB rig, or a 2D fallback;
 *  - it is unit-testable (see tests/robot-brain.test.ts).
 */

import { EmotionEngine, type EmotionLayer } from "./emotion-engine";
import { slapKick } from "./slap";
import { listeningPose } from "./emotion-mapper";
import { FX_KINDS, STATE_FX, fxFor, fxScale, type FxKind } from "./fx-spec";
import type { CueSource, EmotionMeta, EmotionStatus } from "./emotion-types";
import { POSE_KEYS, REST_POSE, type Pose } from "./pose";
import { makeDanceFrame, sampleDance, type DanceClip, type DanceFrame } from "./dance";

/**
 * What the renderer's particle system should do this frame (hearts for love, steam for anger, tears for sadness ...).
 * The brain fills `rates` and `cloud` every frame; `bursts` is a queue of one-shots that the renderer empties.
 */
export interface FxFrame {
  /** Particles per second for each kind, already scaled by how strongly the feeling is showing right now. */
  rates: Record<FxKind, number>;
  /** One-shot bursts at the start of a feeling (a puff of steam, a shower of hearts ...). */
  bursts: Array<{ kind: FxKind; count: number }>;
  /** 0..1 size of the rain cloud above the head. */
  cloud: number;
}

const emptyRates = (): Record<FxKind, number> => Object.fromEntries(FX_KINDS.map((k) => [k, 0])) as Record<FxKind, number>;

export type RobotState = "idle" | "greeting" | "reading" | "thinking" | "generating" | "happy" | "confused" | "imageGeneration";

export { REST_POSE, POSE_KEYS, type Pose } from "./pose";

const KEYS = POSE_KEYS;

/** Smoothing speed per key (higher = snappier). Eyes are snappy, the body is lazy. */
const RATE: Partial<Record<keyof Pose, number>> = {
  eyeOpen: 14, eyeSmile: 11, eyeLower: 11, eyeWide: 18, eyeTilt: 10, eyeAsym: 10, glow: 6,
  gazeX: 11, gazeY: 11,
  headPitch: 5, headYaw: 4.5, headRoll: 4.5, bodyYaw: 3.5, bodyLean: 3.5, bob: 9, phones: 9,
  rChin: 5, rTalk: 5, rThumb: 6, rWave: 6, rCheer: 6, lTalk: 5, lCheer: 6,
  eyeWarm: 5, wink: 24, bodyPitch: 3.5, voice: 16, rHeart: 4, open: 4, front: 4.5, firm: 5, droop: 3.5,
  fxRed: 5, fxGreen: 4, fxViolet: 4, fxGold: 4, fxDusk: 3.5, eyeHeart: 7, eyeStar: 7, eyeTear: 3, blush: 4, pulse: 4, shake: 6,
  mouthShow: 9, mouthCurve: 8, mouthOpen: 14, mouthGrit: 10,
};
const DEFAULT_RATE = 6;

/** Timed states return to idle (or to a queued state) after this many seconds. */
const DURATION: Partial<Record<RobotState, number>> = { greeting: 2.4, happy: 2.8, confused: 3.2, imageGeneration: 3.2 };
/** "Reading" is held briefly so the user visibly sees the robot notice the message before it starts thinking. */
const READING_HOLD = 1.0;
/** Safety nets so a missed event can never leave the robot stuck in a working pose. */
const STUCK_AFTER: Partial<Record<RobotState, number>> = { reading: 12, thinking: 90, generating: 90 };
/** Reaction states that must not be overwritten by a later "working" request while queued. */
const RESULT_STATES: ReadonlySet<RobotState> = new Set(["happy", "confused", "imageGeneration"]);

export type StateListener = (state: RobotState, previous: RobotState) => void;

export interface BrainOptions {
  /** Injectable RNG (tests use a seeded one). */
  rng?: () => number;
  reducedMotion?: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (p: number) => p * p * (3 - 2 * p);

export class RobotBrain {
  readonly pose: Pose = { ...REST_POSE };
  state: RobotState = "idle";
  /** Seconds of animation time (advances only while a renderer calls update()). */
  time = 0;

  private enteredAt = 0;
  private queued: RobotState | null = null;
  private readonly rng: () => number;
  private reduced: boolean;
  private readonly listeners = new Set<StateListener>();
  private readonly target: Pose = { ...REST_POSE };

  // ---- SoulTalk: emotions, speech and listening layered on top of the state machine ----
  /** Owns the life-cycle (fade in / hold / fade out) of the AI's emotions. */
  readonly emotion: EmotionEngine;
  private pendingEmotion: (Partial<EmotionMeta> & { source?: CueSource }) | null = null;
  /** Effects for the particle system (hearts, steam, tears, ...), refreshed every frame. */
  readonly fx: FxFrame = { rates: emptyRates(), bursts: [], cloud: 0 };
  private burstedLayer = 0;
  /** Dancing: `weight` eases 0..1 while a clip plays; the rig blends the sampled bone directions in by it. */
  readonly dance: { weight: number; frame: DanceFrame; clip: DanceClip | null; time: number; on: boolean } = { weight: 0, frame: makeDanceFrame(), clip: null, time: 0, on: false };
  private speaking = false;
  private listening = false;
  /** 0..1 energy of the current syllable/word, decays quickly (fed by TTS word boundaries). */
  private speechPulse = 0;

  // blink scheduler
  private nextBlinkAt: number;
  private blinkStart = -1;
  private secondBlinkAt = -1;
  private readonly blinkDur = 0.2;

  // idle glances
  private glance = { x: 0, y: 0.04, until: 0 };

  // a slap knocks the head aside; added on top of the smoothed pose so it lands instantly
  private slapAt = -10;
  private slapDir = 1;
  private kick = 0;

  // one-shot overlays / variants
  private surprise = 0;
  private happyCount = 0;
  private happyVariant: "thumb" | "wave" = "thumb";

  constructor(opts: BrainOptions = {}) {
    this.rng = opts.rng ?? Math.random;
    this.reduced = !!opts.reducedMotion;
    this.emotion = new EmotionEngine({ reducedMotion: this.reduced });
    this.nextBlinkAt = 1.2 + this.rng() * 2;
  }

  // ------------------------------------------------------------------ public animation functions

  /** Start dancing to a loaded clip (loops until stopDance). */
  playDance(clip: DanceClip): void {
    this.dance.clip = clip;
    this.dance.time = 0;
    this.dance.on = true;
  }
  /** Stop dancing (the robot eases back to its normal pose). */
  stopDance(): void {
    this.dance.on = false;
  }
  get dancing(): boolean {
    return this.dance.on;
  }

  /** Relaxed idle: breathing, blinking, small head movements, occasional looking around. */
  playIdle(): void {
    this.queued = null;
    if (this.state !== "idle") this.enter("idle");
  }
  /** A new user message arrived: look down/toward it, slight head dip, curious face, blink. */
  playReading(): void {
    this.request("reading");
  }
  /** SAMZ AI is thinking: hand near chin, eyes up/sideways, subtle head motion. */
  playThinking(): void {
    this.request("thinking");
  }
  /** Answer is streaming in: looks toward the chat, focused eyes, small hand gestures. */
  playGenerating(): void {
    this.request("generating");
  }
  /** Answer finished: looks at the user, smiling glowing eyes, thumbs-up or welcoming wave. */
  playHappy(): void {
    this.request("happy");
  }
  /** Something went wrong: confused, tilted head, slightly disappointed (dimmer) eyes. */
  playConfused(): void {
    this.request("confused");
  }
  /** Friendly hello wave. */
  playGreeting(): void {
    this.request("greeting");
  }
  /** An image was generated: excited, looks at it, cheers with both hands. */
  playImageGeneration(): void {
    this.request("imageGeneration");
  }
  /** Quick "surprised" eye widening that overlays whatever state is active. */
  playSurprised(): void {
    this.surprise = 1;
  }
  /** SAMZ was slapped: the head snaps to that side (+1 = viewer's right) and the eyes squeeze shut. */
  slap(dir: 1 | -1): void {
    this.slapAt = this.time;
    this.slapDir = dir;
    this.startBlink(this.time, false);
  }
  /** Trigger a blink right now (optionally a double blink). Safe to call at any time. */
  playBlink(double = false): void {
    if (this.blinkStart >= 0) return;
    this.startBlink(this.time, double);
  }

  /**
   * Play an emotion (SoulTalk). Input is untrusted: unknown names are ignored, numbers are clamped.
   * While the robot is busy reading / thinking / in a timed reaction the cue waits and starts the moment the
   * robot is free to show it - so the reaction lines up with the answer instead of fighting the "thinking" pose.
   */
  playEmotion(cue: Partial<EmotionMeta> & { emotion?: unknown; source?: CueSource }): void {
    if (!cue || typeof cue !== "object") return;
    if (this.emotionGate() > 0) {
      this.pendingEmotion = null;
      this.emotion.trigger(cue);
    } else {
      this.pendingEmotion = cue;
    }
  }
  /** Fade out whatever emotion is showing (and drop a waiting one). */
  clearEmotion(): void {
    this.pendingEmotion = null;
    this.emotion.release();
  }
  /** Current emotion for UI indicators (updated through onEmotionChange). */
  get emotionStatus(): EmotionStatus {
    return this.emotion.status;
  }
  onEmotionChange(fn: (s: EmotionStatus) => void): () => void {
    return this.emotion.onChange(fn);
  }
  /** The robot is speaking aloud (TTS): talk gestures, glow flicker and headphone sway follow the voice. */
  setSpeaking(on: boolean): void {
    this.speaking = on;
    if (!on) this.speechPulse = 0;
  }
  /** One word / syllable was spoken: a short burst of speech energy (0..1). */
  pulseSpeech(level = 0.7): void {
    if (this.speaking) this.speechPulse = clamp(Math.max(this.speechPulse, level), 0, 1);
  }
  /** The robot is listening to the user's microphone: attentive eyes, head tipped toward the user. */
  setListening(on: boolean): void {
    this.listening = on;
  }
  get isSpeaking(): boolean {
    return this.speaking;
  }
  get isListening(): boolean {
    return this.listening;
  }

  setReducedMotion(on: boolean): void {
    this.reduced = on;
    this.emotion.reducedMotion = on;
  }
  onStateChange(fn: StateListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  /** True when the robot is calm enough that the renderer may lower its frame rate. */
  get isCalm(): boolean {
    return this.state === "idle" && this.surprise <= 0 && !this.emotion.active && !this.speaking && !this.listening && !this.pendingEmotion;
  }
  /** True when a still portrait would look good (idle, eyes open, looking roughly at the viewer). */
  get snapshotReady(): boolean {
    return this.dance.weight <= 0 && !this.dance.on && this.state === "idle" && this.time - this.enteredAt > 0.8 && this.blinkStart < 0 && this.pose.blink === 0 && Math.abs(this.pose.gazeX) < 0.3 && this.surprise <= 0 && !this.emotion.active && !this.speaking && !this.listening;
  }

  // ------------------------------------------------------------------ state machine

  private request(next: RobotState): void {
    // Hold "reading" briefly: later working/result requests wait in a one-slot queue.
    if (this.state === "reading" && next !== "reading" && this.time < this.enteredAt + READING_HOLD) {
      if (!(this.queued && RESULT_STATES.has(this.queued) && !RESULT_STATES.has(next))) this.queued = next;
      return;
    }
    // Working states are idempotent: calling playThinking() twice must not restart the animation.
    if (next === this.state && (next === "thinking" || next === "generating")) return;
    this.enter(next);
  }

  private enter(next: RobotState): void {
    const previous = this.state;
    this.state = next;
    this.enteredAt = this.time;
    this.queued = null;
    if (next === "happy") this.happyVariant = this.happyCount++ % 2 === 0 ? "thumb" : "wave";
    if (next === "reading") this.startBlink(this.time + 0.3, false); // "blink naturally" as the message lands
    if (next === "imageGeneration") this.surprise = 1;
    if (next === "idle") this.glance = { x: 0, y: 0.04, until: this.time + 1.4 }; // look at the user first
    for (const fn of this.listeners) fn(next, previous);
    if (this.pendingEmotion && this.emotionGate() > 0) {
      const cue = this.pendingEmotion;
      this.pendingEmotion = null;
      this.emotion.trigger(cue);
    }
  }

  /** How much of an emotion may show in the current state (working / timed reaction states keep their own pose). */
  private emotionGate(): number {
    switch (this.state) {
      case "idle": return 1;
      case "generating": return 0.9;
      default: return 0;
    }
  }

  private advanceState(): void {
    const age = this.time - this.enteredAt;
    const dur = DURATION[this.state];
    if (dur !== undefined && age >= dur) {
      const n = this.queued;
      this.enter(n ?? "idle");
    } else if (this.state === "reading" && this.queued && age >= READING_HOLD) {
      this.enter(this.queued);
    } else {
      const stuck = STUCK_AFTER[this.state];
      if (stuck !== undefined && age >= stuck) this.enter("idle");
    }
  }

  // ------------------------------------------------------------------ blinking

  private startBlink(at: number, double: boolean): void {
    this.blinkStart = at;
    this.nextBlinkAt = at + 3 + this.rng() * 3; // a natural blink every 3-6 s
    this.secondBlinkAt = double || this.rng() < 0.16 ? at + this.blinkDur + 0.09 : -1; // ~1 in 6 is a double blink
  }

  private blinkValue(t: number): number {
    if (this.blinkStart < 0 || t < this.blinkStart) return 0;
    const p = (t - this.blinkStart) / this.blinkDur;
    if (p >= 1) {
      this.blinkStart = -1;
      return 0;
    }
    return p < 0.35 ? easeInOut(p / 0.35) : 1 - easeInOut((p - 0.35) / 0.65);
  }

  private updateBlink(t: number): void {
    if (this.blinkStart < 0) {
      if (this.secondBlinkAt >= 0 && t >= this.secondBlinkAt) {
        this.blinkStart = this.secondBlinkAt;
        this.secondBlinkAt = -1;
      } else if (t >= this.nextBlinkAt) {
        this.startBlink(t, false);
      }
    }
    this.pose.blink = this.blinkValue(t);
  }

  // ------------------------------------------------------------------ per-frame update

  /** Advance the animation. Call once per rendered frame with the elapsed seconds. */
  update(dtRaw: number): void {
    const dt = clamp(dtRaw, 0, 0.1);
    if (dt === 0) return;
    this.time += dt;
    this.advanceState();
    this.emotion.update(dt);
    this.speechPulse = Math.max(0, this.speechPulse - dt / 0.22);
    this.computeTarget();
    this.updateDance(dt);
    // take last frame's knock off before smoothing
    this.pose.headYaw -= this.kick * 0.85;
    this.pose.headRoll += this.kick * 0.3;
    this.pose.bodyLean += this.kick * 0.14;
    this.surprise = Math.max(0, this.surprise - dt / 1.0);

    for (const k of KEYS) {
      if (k === "blink") continue;
      const rate = RATE[k] ?? DEFAULT_RATE;
      this.pose[k] += (this.target[k] - this.pose[k]) * (1 - Math.exp(-rate * dt));
    }
    this.pose.breath = this.target.breath; // oscillator: not smoothed
    this.kick = this.slapDir * slapKick(this.time - this.slapAt);
    this.pose.headYaw += this.kick * 0.85;
    this.pose.headRoll -= this.kick * 0.3;
    this.pose.bodyLean -= this.kick * 0.14;
    this.updateBlink(this.time);
  }

  private updateDance(dt: number): void {
    const d = this.dance;
    d.weight = clamp(d.weight + (d.on ? dt / 0.7 : -dt / 0.6), 0, 1);
    if (d.weight <= 0) {
      if (!d.on) d.clip = null;
      return;
    }
    if (!d.clip) return;
    d.time += dt * (this.reduced ? 0.6 : 1);
    sampleDance(d.clip, d.time, d.frame);
    // a dancing robot is happy: lively eyes, a smile, glowing
    const w = easeInOut(d.weight);
    const tg = this.target;
    if (d.clip.mood === "neutral") return;
    tg.mouthShow = Math.max(tg.mouthShow, 0.85 * w);
    tg.mouthCurve = Math.max(tg.mouthCurve, 0.9 * w);
    tg.eyeSmile = Math.max(tg.eyeSmile, 0.7 * w);
    tg.glow = Math.max(tg.glow, 1.25);
  }

  /** Blend one emotion layer into the target pose. Gaze is handled by the caller's locals, everything else in place. */
  private blendLayer(_layer: EmotionLayer, set: Partial<Pose>, add: Partial<Pose>, w: number, gx: number, gy: number): { gx: number; gy: number } {
    const tg = this.target;
    for (const k of Object.keys(set) as Array<keyof Pose>) {
      const v = set[k];
      if (v === undefined || !Number.isFinite(v)) continue;
      if (k === "gazeX") gx = lerp(gx, v, w);
      else if (k === "gazeY") gy = lerp(gy, v, w);
      else tg[k] = lerp(tg[k], v, w);
    }
    for (const k of Object.keys(add) as Array<keyof Pose>) {
      const v = add[k];
      if (v !== undefined && Number.isFinite(v)) tg[k] += v * w;
    }
    return { gx, gy };
  }

  private pickGlance(t: number): void {
    const r = this.rng();
    if (this.reduced || r < 0.5) {
      this.glance = { x: 0, y: 0.04, until: t + 1.5 + this.rng() * 2 }; // toward the user
    } else {
      this.glance = { x: (this.rng() * 2 - 1) * 0.8, y: -0.3 + this.rng() * 0.75, until: t + 0.9 + this.rng() * 1.5 };
    }
  }

  private computeTarget(): void {
    const tg = this.target;
    const t = this.time;
    const age = t - this.enteredAt;
    const m = this.reduced ? 0.35 : 1; // amplitude of purely decorative motion
    const sin = Math.sin;
    Object.assign(tg, REST_POSE);
    const fx = this.fx;
    for (const k of FX_KINDS) fx.rates[k] = 0;
    fx.cloud = 0;
    const fxMul = this.reduced ? 0.35 : 1; // fewer particles when the user prefers reduced motion

    // gaze for the current state
    let gx = 0;
    let gy = 0.04;

    switch (this.state) {
      case "idle": {
        if (t >= this.glance.until) this.pickGlance(t);
        gx = this.glance.x;
        gy = this.glance.y;
        tg.headYaw = 0.08 * sin(t * 0.37) * m;
        tg.headPitch = 0.035 * sin(t * 0.5 + 1) * m;
        tg.headRoll = 0.025 * sin(t * 0.29) * m;
        tg.bodyYaw = 0.06 * sin(t * 0.21) * m;
        tg.bob = 0.025 * sin(t * 1.3) * m;
        tg.phones = 0.035 * sin(t * 1.7) * m;
        break;
      }
      case "greeting": {
        gx = 0;
        gy = 0.05;
        tg.eyeOpen = 1;
        tg.eyeSmile = 0.08;
        tg.glow = 1.35;
        tg.headRoll = 0.07;
        tg.headPitch = -0.03;
        tg.rWave = 1;
        tg.bob = 0.03 * sin(t * 3) * m;
        tg.phones = 0.05 * sin(t * 5) * m;
        break;
      }
      case "reading": {
        const p = (age * 0.9) % 1; // sweep left -> right like reading a line, then snap back
        gx = lerp(-0.1, 0.6, p);
        gy = -0.55;
        tg.eyeOpen = 1;
        tg.eyeSmile = 0;
        tg.eyeLower = 0;
        tg.eyeWide = 0.22; // curious
        tg.glow = 1.1;
        tg.headPitch = 0.14;
        tg.headRoll = -0.06;
        tg.bob = 0.01 * sin(t * 2) * m;
        break;
      }
      case "thinking": {
        const side = Math.floor(age / 2.4) % 2 === 0 ? 1 : -1;
        gx = side * 0.5;
        gy = 0.5;
        tg.eyeOpen = 0.86;
        tg.eyeSmile = 0;
        tg.eyeLower = 0.24;
        tg.eyeTilt = -0.18;
        tg.glow = 1.05;
        tg.headRoll = 0.1;
        tg.headYaw = 0.03 * sin(t * 1.9) * m;
        tg.bob = 0.015 * sin(t * 2.1) * m;
        tg.phones = 0.03 * sin(t * 2.3) * m;
        tg.rChin = 1;
        break;
      }
      case "generating": {
        gx = 0.45 + 0.1 * sin(t * 0.9) * m;
        gy = -0.12;
        tg.eyeOpen = 0.9;
        tg.eyeSmile = 0;
        tg.eyeLower = 0.2;
        tg.eyeTilt = -0.28; // focused
        tg.glow = 1.25;
        tg.headYaw = 0.1 + 0.03 * sin(t * 1.7) * m;
        tg.headPitch = 0.03 + 0.03 * sin(t * 3) * m;
        tg.headRoll = 0.02;
        tg.bob = 0.02 * sin(t * 2.2) * m;
        tg.phones = 0.04 * sin(t * 3.1) * m;
        tg.rTalk = 1;
        tg.lTalk = 0.35;
        break;
      }
      case "happy": {
        gx = 0;
        gy = 0.03;
        tg.eyeOpen = 1;
        tg.eyeSmile = 1;
        tg.eyeLower = 0;
        tg.glow = 1.5;
        tg.headRoll = 0.06;
        tg.headPitch = -0.06;
        tg.bob = 0.05 * Math.abs(sin(t * 5)) * m;
        tg.phones = 0.06 * sin(t * 6) * m;
        if (this.happyVariant === "thumb") tg.rThumb = 1;
        else tg.rWave = 1;
        break;
      }
      case "confused": {
        gx = -0.35 + 0.1 * sin(t * 1.5) * m;
        gy = -0.25;
        tg.eyeOpen = 0.88;
        tg.eyeSmile = 0;
        tg.eyeLower = 0.05;
        tg.eyeWide = 0.1;
        tg.eyeTilt = 0.7; // worried
        tg.eyeAsym = 0.6;
        tg.glow = 0.62; // dimmer = a little disappointed
        tg.headRoll = 0.24;
        tg.headPitch = 0.07;
        tg.headYaw = -0.1 + 0.06 * sin(age * 7) * Math.exp(-age * 1.2) * m; // a decaying "huh?" shake
        tg.rTalk = 0.3;
        tg.lTalk = 0.3;
        break;
      }
      case "imageGeneration": {
        gx = 0.6;
        gy = -0.12;
        tg.eyeOpen = 1;
        // first a wide-eyed "wow!", then it melts into a delighted smile
        tg.eyeSmile = 0.05;
        tg.eyeWide = age < 0.9 ? 0.7 : 0.3;
        tg.eyeLower = 0;
        tg.glow = 1.65;
        tg.headYaw = 0.2;
        tg.headRoll = 0.05;
        tg.headPitch = 0.02;
        tg.bob = 0.06 * Math.abs(sin(t * 6)) * m;
        tg.phones = 0.07 * sin(t * 7) * m;
        tg.rCheer = 1;
        tg.lCheer = 1;
        break;
      }
    }

    // ---- SoulTalk layers: listening, then emotions (older fading layers first, the newest on top) ----
    const gate = this.emotionGate();
    if (this.listening && this.state === "idle") {
      const l = listeningPose(t, this.reduced);
      for (const k of Object.keys(l.set) as Array<keyof Pose>) {
        if (k === "gazeX") gx = lerp(gx, l.set.gazeX ?? 0, 0.85);
        else if (k === "gazeY") gy = lerp(gy, l.set.gazeY ?? 0, 0.85);
        else tg[k] = lerp(tg[k], l.set[k] ?? tg[k], 0.85);
      }
      for (const k of Object.keys(l.add) as Array<keyof Pose>) tg[k] += l.add[k] ?? 0;
    }
    if (gate > 0) {
      for (const layer of this.emotion.layers) {
        const w = layer.weight * gate;
        if (w <= 0.001) continue;
        const s = this.emotion.sample(layer);
        ({ gx, gy } = this.blendLayer(layer, s.set, s.add, w, gx, gy));
        // 3D effects of this feeling: particle rates scale with its current strength, bursts fire once when it starts
        const spec = fxFor(layer.emotion, layer.nuance);
        const f = fxScale(layer.intensity) * w * fxMul;
        for (const k of FX_KINDS) {
          const r = spec.emit[k];
          if (r) fx.rates[k] += r * f;
        }
        if (spec.cloud) fx.cloud = Math.max(fx.cloud, spec.cloud * w);
        if (layer.id > this.burstedLayer) {
          this.burstedLayer = layer.id;
          for (const k of FX_KINDS) {
            const n = spec.burst?.[k];
            if (n) fx.bursts.push({ kind: k, count: Math.max(1, Math.round(n * fxScale(layer.intensity) * (this.reduced ? 0.4 : 1))) });
          }
          if (fx.bursts.length > 40) fx.bursts.splice(0, fx.bursts.length - 40); // nobody is consuming them (no renderer): keep the queue small
        }
      }
    }
    const stateFx = STATE_FX[this.state];
    if (stateFx) for (const k of FX_KINDS) fx.rates[k] += (stateFx.emit[k] ?? 0) * fxMul;
    if (this.speaking) {
      // speech energy: a gentle talking rhythm plus a burst on every spoken word
      const e = clamp(0.35 + 0.35 * Math.sin(t * 7.3) * Math.sin(t * 2.9 + 1) + 0.9 * this.speechPulse, 0, 1);
      tg.voice = e;
      tg.rTalk = Math.max(tg.rTalk, 0.55 * e);
      tg.lTalk = Math.max(tg.lTalk, 0.25 * e);
      tg.phones += 0.05 * e * Math.sin(t * 11) * m;
      tg.headPitch += 0.025 * this.speechPulse * m;
      tg.bob += 0.012 * this.speechPulse * m;
    }

    tg.gazeX = gx;
    tg.gazeY = gy;
    // the head follows the eyes a little, so looking around feels natural
    tg.headYaw += 0.22 * gx;
    tg.headPitch += -0.1 * gy;
    tg.bodyYaw += 0.3 * tg.headYaw;
    tg.breath = 0.5 + 0.5 * sin(t * 2.0);

    // one-shot surprise overlay
    if (this.surprise > 0) {
      const s = easeInOut(clamp(this.surprise, 0, 1));
      tg.eyeWide = Math.max(tg.eyeWide, 0.9 * s);
      tg.eyeOpen = Math.max(tg.eyeOpen, 0.6 + 0.4 * s);
      tg.headPitch -= 0.1 * s;
      tg.glow += 0.25 * s;
    }
  }
}
