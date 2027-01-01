/**
 * SAMZ's emotional engine: a small, framework-free state machine that the RobotBrain owns.
 *
 * It does NOT decide which emotion to feel (that comes from the conversation: the AI's own metadata, or text analysis
 * - see emotion-protocol.ts / emotion-detect.ts). It only manages the *life* of an emotion once one is triggered:
 *
 *   attack (ease in)  ->  hold (stays visible, scaled by intensity)  ->  release (eases back to neutral idle)
 *
 * A new emotion cross-fades with the previous one (the old layer releases while the new one fades in), asking for the
 * same emotion again extends it instead of restarting it, and when nothing is left the robot is back to its normal
 * idle behaviour. Up to three layers can overlap, so transitions are never abrupt.
 */
import { ALT_REACTIONS, mapEmotionToPose, profileFor, resolveMeta, timingFor, type PoseTarget } from "./emotion-mapper";
import type { NuanceName } from "./nuances";
import { normalizeNuance } from "./nuances";
import type { CueSource, Emotion, EmotionMeta, EmotionStatus, EmotionTiming, Reaction } from "./emotion-types";

export interface EmotionLayer {
  readonly id: number;
  emotion: Emotion;
  /** Fine-grained feeling that shapes the posture (see nuance-motion.ts). */
  nuance?: NuanceName;
  /** 0..100 */
  intensity: number;
  reaction: Reaction;
  source: CueSource;
  timing: EmotionTiming;
  startedAt: number;
  reactionStartedAt: number;
  /** Engine time at which the hold ends and the release begins. */
  holdUntil: number;
  /** Set when a newer emotion (or clear()) asked this one to fade out early. */
  releaseAt: number | null;
  /** Current envelope 0..1 (updated by update()). */
  weight: number;
}

export type EmotionListener = (status: EmotionStatus) => void;

const MAX_LAYERS = 3;
const NEUTRAL: EmotionStatus = { emotion: "idle", intensity: 0 };
const smooth = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export class EmotionEngine {
  /** Seconds of emotion time (advances only through update()). */
  time = 0;
  readonly layers: EmotionLayer[] = [];
  reducedMotion: boolean;

  private nextId = 1;
  private readonly listeners = new Set<EmotionListener>();
  private last: EmotionStatus = NEUTRAL;
  private lastEmotion: Emotion = "idle";
  private lastTriggerAt = -Infinity;
  private repeat = 0;

  constructor(opts: { reducedMotion?: boolean } = {}) {
    this.reducedMotion = !!opts.reducedMotion;
  }

  /** True while any emotion is still visible (including while it fades out). */
  get active(): boolean {
    return this.layers.length > 0;
  }

  /** The strongest current emotion, for the UI indicator. */
  get status(): EmotionStatus {
    return this.last;
  }

  onChange(fn: EmotionListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * Start (or extend) an emotion. Accepts partial / untrusted input: unknown names become "idle", numbers are clamped.
   * Returns the resolved cue that is actually being played.
   */
  trigger(input: Partial<EmotionMeta> & { emotion?: unknown; source?: CueSource }): EmotionMeta {
    const meta = resolveMeta(input);
    if (meta.emotion === "idle") {
      // "idle" means "settle down": fade whatever is playing, start nothing new
      this.release();
      return meta;
    }
    const profile = profileFor(meta.emotion);
    let reaction = meta.reaction;
    // asking for the same emotion again soon: vary the signature gesture instead of repeating it
    if (meta.emotion === this.lastEmotion && this.time - this.lastTriggerAt < 30) {
      this.repeat++;
      const alts = ALT_REACTIONS[meta.emotion];
      if (alts && reaction === profile.defaultReaction) reaction = alts[this.repeat % alts.length];
    } else {
      this.repeat = 0;
    }
    this.lastEmotion = meta.emotion;
    this.lastTriggerAt = this.time;

    const timing = timingFor(meta.emotion, meta.intensity);
    const top = this.layers[this.layers.length - 1];
    const nuance = normalizeNuance(meta.nuance) ?? undefined;
    if (top && top.emotion === meta.emotion && top.nuance === nuance && top.releaseAt === null && this.time <= top.holdUntil) {
      // same emotion: extend and retarget, no restart
      top.intensity = meta.intensity;
      top.reaction = reaction;
      top.reactionStartedAt = this.time;
      top.timing = timing;
      top.holdUntil = Math.max(top.holdUntil, this.time + timing.hold);
      this.emit();
      return { ...meta, reaction };
    }

    this.fadeOutAll(); // the old emotion fades out as the new one fades in
    this.layers.push({
      id: this.nextId++,
      emotion: meta.emotion,
      nuance,
      intensity: meta.intensity,
      reaction,
      source: input.source ?? "model",
      timing,
      startedAt: this.time,
      reactionStartedAt: this.time,
      holdUntil: this.time + timing.attack + timing.hold,
      releaseAt: null,
      weight: 0,
    });
    while (this.layers.length > MAX_LAYERS) this.layers.shift();
    this.emit();
    return { ...meta, reaction };
  }

  /** Fade everything back to neutral (smoothly). */
  release(): void {
    this.fadeOutAll();
    this.emit();
  }

  private fadeOutAll(): void {
    // a layer that is already in its natural release keeps its progress (min with holdUntil), so nothing jumps back up
    for (const l of this.layers) if (l.releaseAt === null) l.releaseAt = Math.min(this.time, l.holdUntil);
  }

  /** Drop everything immediately (used on teardown). */
  reset(): void {
    this.layers.length = 0;
    this.emit();
  }

  /** Advance time and update every layer's envelope. */
  update(dt: number): void {
    if (!(dt > 0)) return;
    this.time += dt;
    let changed = false;
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i];
      const releaseStart = l.releaseAt ?? l.holdUntil;
      const attackW = smooth((this.time - l.startedAt) / Math.max(0.05, l.timing.attack));
      const relW = smooth((this.time - releaseStart) / Math.max(0.05, l.timing.release));
      l.weight = attackW * (1 - relW);
      if (this.time >= releaseStart && relW >= 1) {
        this.layers.splice(i, 1);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  /** Pose contribution of one layer (the brain blends it in using `layer.weight`). */
  sample(layer: EmotionLayer): PoseTarget {
    return mapEmotionToPose(layer.emotion, layer.intensity, layer.reaction, this.time - layer.reactionStartedAt, this.reducedMotion, layer.nuance);
  }

  private emit(): void {
    const top = [...this.layers].reverse().find((l) => l.releaseAt === null) ?? this.layers[this.layers.length - 1];
    const next: EmotionStatus = top ? { emotion: top.emotion, intensity: top.intensity, ...(top.nuance ? { nuance: top.nuance } : {}) } : NEUTRAL;
    if (next.emotion === this.last.emotion && next.intensity === this.last.intensity && next.nuance === this.last.nuance) return;
    this.last = next;
    for (const fn of this.listeners) fn(next);
  }
}
