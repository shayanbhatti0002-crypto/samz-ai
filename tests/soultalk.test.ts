import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEvent, initialStreamState } from "../lib/ai/events";
import { DEFAULT_FAILOVER_CONFIG, FailoverManager, buildMessages, IDENTITY_RULE } from "../lib/ai/failover-manager";
import { HealthTracker } from "../lib/ai/health";
import { setLogSink } from "../lib/ai/logger";
import { ModelRegistry } from "../lib/ai/model-registry";
import { RetryManager } from "../lib/ai/retry-manager";
import { ProviderError } from "../lib/ai/errors";
import { withSoulFilter } from "../lib/ai/soul-stream";
import { buildSoulContext, soultalkRule } from "../lib/ai/soultalk";
import { validateChatRequest } from "../lib/ai/validate";
import type { ChatRequest, FailoverEvent, Provider, ProviderId, ProviderRequest, StreamOptions } from "../lib/ai/types";
import { toApiMessages, type Msg } from "../lib/client/store";
import { REST_POSE, RobotBrain, type Pose } from "../lib/robot/brain";
import { detectEmotion, detectUserMood, empatheticResponse, fallbackCue } from "../lib/robot/emotion-detect";
import { EmotionEngine } from "../lib/robot/emotion-engine";
import { ALT_REACTIONS, mapEmotionToPose, PROFILES, REACTION_DURATION, resolveMeta, timingFor } from "../lib/robot/emotion-mapper";
import { buildSoulTag, extractSoul, normalizeIntensity, parseSoulPayload, SoulStreamFilter, validateEmotionMeta } from "../lib/robot/emotion-protocol";
import { EMOTIONS, REACTIONS, VOICE_STYLES } from "../lib/robot/emotion-types";
import { POSE_KEYS } from "../lib/robot/pose";
import { detectSpeechLang, isRomanUrdu, pickBestVoice, prosodyFor, speechText, splitSentences } from "../lib/robot/voice";
import { toUrduScript } from "../lib/ai/translit";
import { EMOTION_DIRECTION } from "../lib/ai/tts";
import { NUANCES, NUANCE_NAMES, normalizeNuance } from "../lib/robot/nuances";
import { NUANCE_MOTION } from "../lib/robot/nuance-motion";
import { buildTtsPrompt, parseTtsResponse, pcmToWav, rateFromMime, synthesize } from "../lib/ai/tts";

setLogSink(() => {});
const FRAME = 1 / 60;
const run = (b: RobotBrain, s: number, each?: () => void) => {
  for (let i = 0; i < Math.round(s / FRAME); i++) {
    b.update(FRAME);
    each?.();
  }
};

// ------------------------------------------------------------------------------------------------ detection
describe("emotion detection", () => {
  it("reads feelings from English, Roman Urdu and emoji", () => {
    assert.equal(detectEmotion("I'm so sad today, I feel lonely").emotion, "sad");
    assert.equal(detectEmotion("Yaar aaj bohot udaas hoon").emotion, "sad");
    assert.equal(detectEmotion("I am furious, this is unacceptable!").emotion, "angry");
    assert.equal(detectEmotion("I love you so much 😍").emotion, "love");
    assert.equal(detectEmotion("omg I can't wait!! so excited").emotion, "excited");
    assert.equal(detectEmotion("I don't understand, what do you mean?").emotion, "confused");
    assert.equal(detectEmotion("so bored, nothing to do 😴").emotion, "bored");
    assert.equal(detectEmotion("Don't worry, I'm here for you").emotion, "caring");
  });
  it("detects laughter and picks a matching reaction", () => {
    const d = detectEmotion("Hahaha! Tum bhi na! 😂");
    assert.equal(d.emotion, "happy");
    assert.equal(d.reaction, "natural_laugh");
    assert.equal(detectEmotion("hehe okay okay").reaction, "giggle");
  });
  it("handles negation: 'not happy' is not happy", () => {
    assert.notEqual(detectEmotion("I'm not happy about this").emotion, "happy");
  });
  it("stays neutral (no invented feeling) for plain text, code and URLs", () => {
    for (const t of ["The capital of France is Paris.", "```js\nconst happy = 'sad angry'\n```", "see https://example.com/love-you", ""]) {
      const d = detectEmotion(t);
      assert.equal(d.emotion, "idle", t);
      assert.equal(d.confidence, 0);
    }
  });
  it("is deterministic and keeps intensity in range", () => {
    const a = detectEmotion("WOW!!! THIS IS AMAZING!!!");
    const b = detectEmotion("WOW!!! THIS IS AMAZING!!!");
    assert.deepEqual(a, b);
    assert.ok(a.intensity >= 0 && a.intensity <= 100);
  });
  it("mirrors the user's mood like a friend when the AI sent nothing", () => {
    assert.equal(empatheticResponse("sad"), "caring");
    assert.equal(empatheticResponse("angry"), "calm");
    assert.equal(fallbackCue("Okay.", "I had a really bad day, I feel so sad")?.emotion, "caring");
    assert.equal(fallbackCue("Okay.", "what is 2+2")?.emotion ?? null, null);
    assert.equal(fallbackCue("Haha, that's hilarious!", "tell me a joke")?.source, "detected");
  });
  it("detectUserMood ignores weak guesses", () => {
    assert.equal(detectUserMood("ok").emotion, "idle");
    assert.equal(detectUserMood("I feel so depressed and hopeless").emotion, "sad");
  });
});

// ------------------------------------------------------------------------------------------------ validation
describe("emotion metadata validation", () => {
  it("accepts the documented example", () => {
    const r = validateEmotionMeta({ text: "x", emotion: "happy", intensity: 90, reaction: "natural_laugh", voiceStyle: "cheerful" });
    assert.deepEqual(r.meta, { emotion: "happy", intensity: 90, reaction: "natural_laugh", voiceStyle: "cheerful" });
    assert.equal(r.issues.length, 0);
  });
  it("normalises aliases, case and numeric strings", () => {
    const r = validateEmotionMeta({ emotion: "  JOY ", intensity: "85%", reaction: "Laughing", voiceStyle: "Happy" });
    assert.deepEqual(r.meta, { emotion: "happy", intensity: 85, reaction: "natural_laugh", voiceStyle: "cheerful" });
    assert.equal(normalizeIntensity(0.8), 80);
    assert.equal(normalizeIntensity("high"), 80);
    assert.equal(normalizeIntensity(250), 100);
    assert.equal(normalizeIntensity(-4), 0);
    assert.equal(normalizeIntensity(NaN), null);
  });
  it("repairs bad optional fields with the emotion's defaults and reports them", () => {
    const r = validateEmotionMeta({ emotion: "sad", intensity: "lots", reaction: "explode", voiceStyle: 7 });
    assert.equal(r.ok, true);
    assert.equal(r.meta?.intensity, PROFILES.sad.defaultIntensity);
    assert.equal(r.meta?.reaction, PROFILES.sad.defaultReaction);
    assert.equal(r.meta?.voiceStyle, PROFILES.sad.voice);
    assert.ok(r.issues.length >= 2);
  });
  it("rejects unusable input without throwing", () => {
    for (const bad of [null, undefined, 5, "happy", [], {}, { emotion: "ecstatic-unicorn" }, { emotion: 4 }]) {
      const r = validateEmotionMeta(bad);
      assert.equal(r.ok, false);
      assert.equal(r.meta, null);
    }
  });
  it("parses tag payloads: strict JSON, sloppy JSON and shorthand", () => {
    assert.equal(parseSoulPayload('{"emotion":"love","intensity":70}').meta?.emotion, "love");
    assert.equal(parseSoulPayload("{'emotion':'shy','intensity':50,}").meta?.emotion, "shy");
    assert.equal(parseSoulPayload("excited|90").meta?.intensity, 90);
    assert.equal(parseSoulPayload("{not json").ok, false);
    assert.equal(parseSoulPayload("").ok, false);
  });
  it("resolveMeta clamps and defaults safely", () => {
    const m = resolveMeta({ emotion: "nonsense" as never, intensity: 9999 });
    assert.equal(m.emotion, "idle");
    assert.equal(m.intensity, 100);
  });
  it("round-trips a tag", () => {
    const meta = { emotion: "playful", intensity: 60, reaction: "wink", voiceStyle: "expressive" } as const;
    const x = extractSoul(`${buildSoulTag(meta)}Teasing you 😏`);
    assert.deepEqual(x.meta, meta);
    assert.equal(x.text, "Teasing you 😏");
  });
});

// ------------------------------------------------------------------------------------------------ stream filter
describe("SoulStreamFilter (the user must never see the tag or JSON)", () => {
  const TAG = '[[soul:{"emotion":"happy","intensity":90,"reaction":"natural_laugh","voiceStyle":"cheerful"}]]';
  function feed(chunks: string[]) {
    const f = new SoulStreamFilter();
    const shown: string[] = [];
    let meta = null as ReturnType<typeof validateEmotionMeta>["meta"];
    let metaAt = -1;
    chunks.forEach((c, i) => {
      const r = f.push(c);
      if (r.meta && !meta) {
        meta = r.meta;
        metaAt = shown.length; // visible chunks already on screen when the emotion arrived
      }
      if (r.text) shown.push(r.text);
    });
    const e = f.end();
    if (e.text) shown.push(e.text);
    if (e.meta && !meta) meta = e.meta;
    return { text: shown.join(""), meta, metaAt };
  }
  it("hides a leading tag, even when split at every possible position", () => {
    const full = `${TAG}Hahaha! Tum bhi na!`;
    for (let cut = 1; cut < TAG.length + 4; cut++) {
      const r = feed([full.slice(0, cut), full.slice(cut)]);
      assert.equal(r.text, "Hahaha! Tum bhi na!", `cut at ${cut}`);
      assert.equal(r.meta?.emotion, "happy");
    }
  });
  it("works char by char (worst-case streaming)", () => {
    const r = feed([...`${TAG}\nOh no, kya hua?`]);
    assert.equal(r.text, "Oh no, kya hua?");
    assert.equal(r.meta?.intensity, 90);
  });
  it("delivers metadata BEFORE the first visible word", () => {
    const r = feed([TAG.slice(0, 20), TAG.slice(20) + "Hel", "lo there"]);
    assert.equal(r.metaAt, 0);
    assert.equal(r.text, "Hello there");
  });
  it("handles a trailing tag and ignores repeated ones", () => {
    const r = feed(["Hello friend", ` ${TAG}`, '[[soul:{"emotion":"sad"}]]']);
    assert.equal(r.text, "Hello friend");
    assert.equal(r.meta?.emotion, "happy"); // first valid one wins
  });
  it("tolerates case, spaces and a forgotten closing ]]", () => {
    assert.equal(feed(['[[ SOUL : {"emotion":"calm","intensity":40}]]Sab theek hai']).text, "Sab theek hai");
    const r = feed(['[[soul:{"emotion":"sad","intensity":60}\nOh no, kya hua?']);
    assert.equal(r.text, "Oh no, kya hua?");
    assert.equal(r.meta?.emotion, "sad");
  });
  it("never swallows normal text that merely looks like a tag start", () => {
    assert.equal(feed(["Use [link](x) and [1] and [[nested]] list"]).text, "Use [link](x) and [1] and [[nested]] list");
    assert.equal(feed(["array[", "0] = 1"]).text, "array[0] = 1");
    assert.equal(feed(["a ["]).text, "a [");
  });
  it("drops a tag that was cut off at the end instead of showing it", () => {
    assert.equal(feed(["Hi there [[so"]).text.trimEnd(), "Hi there");
    assert.equal(feed(['[[soul:{"emotion":"hap']).text, "");
  });
  it("invalid metadata is hidden too (the robot falls back to detection)", () => {
    const r = feed(['[[soul:{"emotion":"unicorn"}]]Hello!']);
    assert.equal(r.text, "Hello!");
    assert.equal(r.meta, null);
  });
  it("understands a full JSON envelope and streams its text live", () => {
    const json = JSON.stringify({ text: 'Hahaha! "Tum" bhi na!\nSach.', emotion: "happy", intensity: 90, reaction: "natural_laugh", voiceStyle: "cheerful" });
    const chunks = json.match(/.{1,7}/g)!;
    const f = new SoulStreamFilter();
    let shown = "";
    const partials: string[] = [];
    for (const c of chunks) {
      const r = f.push(c);
      shown += r.text;
      partials.push(shown);
    }
    shown += f.end().text;
    assert.equal(shown, 'Hahaha! "Tum" bhi na!\nSach.');
    assert.ok(partials.some((p) => p.length > 0 && p.length < shown.length), "text streams before the JSON is complete");
    assert.ok(partials.every((p) => !/[{}]|emotion/.test(p)), "no JSON ever visible");
    assert.equal(extractSoul(json).meta?.emotion, "happy");
  });
  it("leaves real code / JSON answers alone", () => {
    assert.equal(feed(["```json\n", '{"a": 1}\n```']).text, '```json\n{"a": 1}\n```');
    assert.equal(feed(['{"name": "x"}']).text, '{"name": "x"}');
  });
  it("reset() forgets everything (provider failover)", () => {
    const f = new SoulStreamFilter();
    f.push("[[soul:{\"emotion\":\"sad\"}]]Half an ans");
    f.reset();
    const r = f.push(`${TAG}Fresh start`);
    assert.equal(r.text, "Fresh start");
    assert.equal(r.meta?.emotion, "happy");
  });
});

// ------------------------------------------------------------------------------------------------ mapping
describe("emotion -> robot mapping", () => {
  it("defines every emotion completely (timing, face, eyes, head, body, voice)", () => {
    for (const e of EMOTIONS) {
      const p = PROFILES[e];
      assert.equal(p.id, e);
      assert.ok(p.label && p.body.gesture);
      assert.ok(p.timing.attack > 0 && p.timing.hold > 0 && p.timing.release > 0, e);
      assert.ok(p.defaultIntensity >= 0 && p.defaultIntensity <= 100);
      assert.ok((VOICE_STYLES as readonly string[]).includes(p.voice));
      assert.ok((REACTIONS as readonly string[]).includes(p.defaultReaction));
      assert.ok(p.face.glow > 0 && p.head.motion.kind && p.body.bob);
    }
  });
  it("matches the requested look for each emotion", () => {
    assert.ok((PROFILES.happy.eyes.eyeSmile ?? 0) >= 0.9 && PROFILES.happy.defaultReaction === "thumbs_up");
    assert.ok((PROFILES.sad.eyes.gazeY ?? 0) < -0.5 && PROFILES.sad.face.glow < 0.8 && PROFILES.sad.head.pitch > 0.2);
    assert.ok((PROFILES.angry.eyes.eyeTilt ?? 0) < -0.5 && (PROFILES.angry.eyes.eyeOpen ?? 1) < 0.8 && PROFILES.angry.body.pitch > 0);
    assert.ok(PROFILES.love.face.warm > 0.7 && PROFILES.love.head.roll > 0.1);
    assert.ok((PROFILES.shy.eyes.gazeY ?? 0) < -0.3 && Math.abs(PROFILES.shy.eyes.gazeX ?? 0) > 0.3);
    assert.ok((PROFILES.excited.eyes.eyeWide ?? 0) > 0.6 && PROFILES.excited.face.glow > 1.6 && PROFILES.excited.body.arms.rCheer === 1 && PROFILES.excited.body.arms.lCheer === 1);
    assert.ok((PROFILES.surprised.eyes.eyeWide ?? 0) >= 0.9 && PROFILES.surprised.head.motion.kind === "jolt");
    assert.ok(Math.abs(PROFILES.confused.eyes.eyeAsym ?? 0) > 0.5 && Math.abs(PROFILES.confused.head.roll) > 0.2);
    assert.equal(PROFILES.happy.voice, "cheerful");
    assert.equal(PROFILES.sad.voice, "soft");
    assert.equal(PROFILES.angry.voice, "firm");
    assert.equal(PROFILES.caring.voice, "warm");
    assert.equal(PROFILES.excited.voice, "energetic");
    assert.equal(PROFILES.calm.voice, "relaxed");
    assert.equal(PROFILES.playful.voice, "expressive");
  });
  it("only ever produces finite numbers for real Pose keys", () => {
    for (const e of EMOTIONS) {
      for (const r of REACTIONS) {
        for (const age of [0, 0.3, 1, 2.5, 6]) {
          for (const reduced of [false, true]) {
            const t = mapEmotionToPose(e, 80, r, age, reduced);
            for (const part of [t.set, t.add]) {
              for (const [k, v] of Object.entries(part)) {
                assert.ok((POSE_KEYS as string[]).includes(k), `${e}/${r}: unknown key ${k}`);
                assert.ok(Number.isFinite(v), `${e}/${r}@${age}: ${k}`);
              }
            }
          }
        }
      }
    }
  });
  it("scales with intensity: stronger feeling, bigger expression", () => {
    const lo = mapEmotionToPose("sad", 20, "none", 1, false).set;
    const hi = mapEmotionToPose("sad", 100, "none", 1, false).set;
    assert.ok((hi.gazeY ?? 0) < (lo.gazeY ?? 0));
    assert.ok((hi.glow ?? 1) < (lo.glow ?? 1));
    assert.ok((hi.droop ?? 0) > (lo.droop ?? 0));
    assert.ok(timingFor("happy", 100).hold > timingFor("happy", 10).hold);
  });
  it("reduced motion shrinks decorative motion", () => {
    const full = mapEmotionToPose("excited", 100, "cheer", 0.7, false).add.bob ?? 0;
    const calm = mapEmotionToPose("excited", 100, "cheer", 0.7, true).add.bob ?? 0;
    assert.ok(Math.abs(calm) < Math.abs(full));
  });
  it("one-shot reactions start and finish cleanly", () => {
    for (const r of REACTIONS) {
      if (r === "none") continue;
      const dur = REACTION_DURATION[r];
      assert.ok(dur > 0, r);
      const before = mapEmotionToPose("calm", 60, r, dur + 1, false);
      assert.deepEqual(before.add.headRoll ?? 0, mapEmotionToPose("calm", 60, "none", dur + 1, false).add.headRoll ?? 0, `${r} leaves nothing behind`);
    }
    assert.equal(mapEmotionToPose("calm", 60, "wink", 0.3, false).set.wink! > 0.5, true);
  });
  it("tolerates unknown emotion / reaction names", () => {
    // @ts-expect-error deliberately invalid
    const t = mapEmotionToPose("nope", 50, "nothing", 1, false);
    assert.deepEqual(t.set, {});
  });
});

// ------------------------------------------------------------------------------------------------ transitions
describe("animation transitions", () => {
  function maxStep(b: RobotBrain, seconds: number, keys: Array<keyof Pose>) {
    let worst = 0;
    let prev = { ...b.pose };
    run(b, seconds, () => {
      for (const k of keys) {
        if (k === "blink") continue;
        worst = Math.max(worst, Math.abs(b.pose[k] - prev[k]));
      }
      prev = { ...b.pose };
    });
    return worst;
  }
  const SMOOTH_KEYS: Array<keyof Pose> = ["eyeOpen", "eyeSmile", "eyeLower", "eyeWide", "eyeTilt", "gazeX", "gazeY", "glow", "headPitch", "headYaw", "headRoll", "bodyPitch", "droop", "open", "front", "rHeart", "firm"];

  it("fades in, holds, and returns to a neutral idle by itself", () => {
    const b = new RobotBrain({ rng: () => 0.5 });
    run(b, 1);
    b.playEmotion({ emotion: "sad", intensity: 90, source: "model" });
    run(b, 1.5);
    assert.ok(b.pose.gazeY < -0.3 && b.pose.glow < 0.85, "visibly sad");
    assert.equal(b.emotionStatus.emotion, "sad");
    run(b, 12);
    assert.equal(b.emotion.active, false, "layer finished");
    assert.equal(b.emotionStatus.emotion, "idle");
    run(b, 3);
    assert.ok(Math.abs(b.pose.glow - REST_POSE.glow) < 0.08, "glow back to normal");
    assert.ok(Math.abs(b.pose.droop) < 0.02 && Math.abs(b.pose.headPitch) < 0.1);
  });
  it("never jumps: per-frame pose change stays small for every emotion", () => {
    for (const e of EMOTIONS) {
      const b = new RobotBrain({ rng: () => 0.5 });
      run(b, 0.5);
      b.playEmotion({ emotion: e, intensity: 100, source: "model" });
      const worst = maxStep(b, 14, SMOOTH_KEYS);
      assert.ok(worst < (e === "surprised" ? 0.16 : 0.09), `${e}: biggest per-frame step ${worst.toFixed(3)}`);
    }
  });
  it("cross-fades from one emotion to another without a jump", () => {
    const b = new RobotBrain({ rng: () => 0.5 });
    run(b, 0.5);
    b.playEmotion({ emotion: "angry", intensity: 90 });
    run(b, 2);
    b.playEmotion({ emotion: "happy", intensity: 90 });
    assert.ok(maxStep(b, 3, SMOOTH_KEYS) < 0.09);
    assert.ok(b.pose.eyeSmile > 0.6 && b.pose.eyeTilt > -0.3, "ended up happy");
    assert.ok(b.emotion.layers.length <= 3);
  });
  it("the same emotion again extends it instead of restarting, and varies the gesture", () => {
    const eng = new EmotionEngine();
    const a = eng.trigger({ emotion: "happy", intensity: 70 });
    eng.update(1);
    const w = eng.layers[0].weight;
    const b = eng.trigger({ emotion: "happy", intensity: 80 });
    assert.equal(eng.layers.length, 1, "no second layer");
    eng.update(0.016);
    assert.ok(Math.abs(eng.layers[0].weight - w) < 0.05, "no restart of the fade-in");
    assert.equal(a.reaction, "thumbs_up");
    assert.notEqual(b.reaction, a.reaction);
    assert.ok(ALT_REACTIONS.happy!.includes(b.reaction));
  });
  it("waits while the robot is reading / thinking, then plays with the answer", () => {
    const b = new RobotBrain({ rng: () => 0.5 });
    b.playReading();
    run(b, 1.2);
    b.playThinking();
    b.playEmotion({ emotion: "excited", intensity: 90 });
    run(b, 1.5);
    assert.equal(b.emotion.active, false, "not shown while thinking");
    b.playGenerating();
    assert.equal(b.emotion.active, true, "starts the moment the first words arrive");
    run(b, 1);
    assert.ok(b.pose.eyeWide > 0.3);
  });
  it("'idle' settles the current emotion; clearEmotion fades it and drops waiting cues", () => {
    const b = new RobotBrain({ rng: () => 0.5 });
    b.playEmotion({ emotion: "love", intensity: 80 });
    run(b, 1);
    b.playEmotion({ emotion: "idle" });
    run(b, 8);
    assert.equal(b.emotion.active, false);
    b.playThinking();
    b.playEmotion({ emotion: "sad" });
    b.clearEmotion();
    b.playGenerating();
    assert.equal(b.emotion.active, false);
  });
  it("handles garbage safely", () => {
    const b = new RobotBrain({ rng: () => 0.5 });
    assert.doesNotThrow(() => {
      // @ts-expect-error deliberately invalid
      b.playEmotion({ emotion: "???", intensity: "x", reaction: 5 });
      // @ts-expect-error deliberately invalid
      b.playEmotion(null as unknown);
      run(b, 2);
    });
    for (const k of POSE_KEYS) assert.ok(Number.isFinite(b.pose[k]), k);
  });
  it("respects reduced motion (smaller bounce) and keeps the frame rate calm only when nothing is happening", () => {
    const mk = (reduced: boolean) => {
      const b = new RobotBrain({ rng: () => 0.5, reducedMotion: reduced });
      b.playEmotion({ emotion: "excited", intensity: 100, reaction: "none" });
      let peak = 0;
      run(b, 4, () => (peak = Math.max(peak, Math.abs(b.pose.bob))));
      return peak;
    };
    assert.ok(mk(true) < mk(false));
    const b = new RobotBrain({ rng: () => 0.5 });
    assert.equal(b.isCalm, true);
    b.playEmotion({ emotion: "happy" });
    assert.equal(b.isCalm, false, "expressive moments render at the higher frame rate");
    run(b, 14);
    assert.equal(b.isCalm, true);
  });
  it("speaking and listening overlays move the robot and clean up", () => {
    const b = new RobotBrain({ rng: () => 0.5 });
    b.setListening(true);
    run(b, 1);
    assert.ok(b.pose.eyeWide > 0.15 && b.pose.headRoll > 0.04);
    b.setListening(false);
    b.setSpeaking(true);
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      if (i % 12 === 0) b.pulseSpeech(0.9);
      b.update(FRAME);
      peak = Math.max(peak, b.pose.voice);
    }
    assert.ok(peak > 0.4 && b.pose.rTalk > 0);
    b.setSpeaking(false);
    run(b, 2);
    assert.ok(b.pose.voice < 0.05);
  });
  it("notifies the UI only when the emotion actually changes", () => {
    const b = new RobotBrain({ rng: () => 0.5 });
    const seen: string[] = [];
    const off = b.onEmotionChange((s) => seen.push(s.emotion));
    b.playEmotion({ emotion: "happy", intensity: 70 });
    run(b, 30 * 0.1);
    b.playEmotion({ emotion: "sad", intensity: 70 });
    run(b, 20);
    off();
    assert.deepEqual(seen.filter((x, i) => seen.indexOf(x) === i || x === "idle"), ["happy", "sad", "idle"]);
    assert.ok(seen.length <= 6);
  });
});

// ------------------------------------------------------------------------------------------------ voice
describe("voice personality", () => {
  it("maps voice styles to prosody honestly (rate/pitch/volume only)", () => {
    const cheer = prosodyFor("cheerful", 100);
    const soft = prosodyFor("soft", 100);
    assert.ok(cheer.pitch > 1 && cheer.rate > 1);
    assert.ok(soft.rate < 1 && soft.volume < 1);
    assert.ok(prosodyFor("energetic", 100).rate > prosodyFor("energetic", 10).rate);
    for (const s of VOICE_STYLES) {
      const p = prosodyFor(s, 100);
      assert.ok(p.rate >= 0.6 && p.rate <= 1.5 && p.pitch >= 0.5 && p.pitch <= 1.6 && p.volume > 0 && p.volume <= 1);
    }
  });
  it("cleans markdown for speech and chunks long text", () => {
    assert.equal(speechText("**Hi** [there](http://x.y) `code` 😀\n```js\nsecret()\n```"), "Hi there code");
    const chunks = splitSentences("One. Two! Three? " + "word ".repeat(80) + ".");
    assert.ok(chunks.length >= 2 && chunks.every((c) => c.length <= 260));
  });
});

describe("Urdu / Hindi voice", () => {
  it("detects the speech language from script and Roman Urdu", () => {
    assert.equal(detectSpeechLang("آپ کیسے ہیں؟"), "ur-PK");
    assert.equal(detectSpeechLang("आप कैसे हैं"), "hi-IN");
    assert.equal(detectSpeechLang("Yaar tum kaise ho, main theek hoon bhai", "en-US"), "hi-IN");
    assert.equal(detectSpeechLang("How are you doing today?", "en-US"), "en-US");
    assert.equal(isRomanUrdu("Let me know if this helps"), false);
  });
  it("prefers natural / exact-language voices and falls back ur -> hi", () => {
    const voices = [
      { name: "Google US English", lang: "en-US" },
      { name: "Google हिन्दी", lang: "hi-IN" },
      { name: "Microsoft Madhur Online (Natural) - Hindi (India)", lang: "hi-IN" },
      { name: "Microsoft Uzma Online (Natural) - Urdu (Pakistan)", lang: "ur-PK" },
      { name: "Microsoft Asad Online (Natural) - Urdu (Pakistan)", lang: "ur-PK" },
    ];
    // SAMZ is a man: the male Urdu voice wins, the female one is only a last resort
    assert.equal(pickBestVoice(voices, "ur-PK")?.name, "Microsoft Asad Online (Natural) - Urdu (Pakistan)");
    assert.ok(pickBestVoice([{ name: "Microsoft Uzma Online (Natural) - Urdu (Pakistan)", lang: "ur-PK" }], "ur-PK"), "a female voice is still used when it is the only one");
    assert.equal(pickBestVoice(voices, "hi-IN")?.name, "Microsoft Madhur Online (Natural) - Hindi (India)");
    assert.equal(pickBestVoice(voices.filter((v) => v.lang !== "ur-PK"), "ur-PK")?.lang, "hi-IN");
    assert.equal(pickBestVoice([{ name: "x", lang: "en-US" }], "ur-PK"), undefined);
  });
  it("SoulTalk prompt keeps replies in Roman Urdu unless script is requested", () => {
    const rule = soultalkRule({ userMood: "idle", lastEmotion: null, lastIntensity: 0, recent: [] });
    assert.ok(rule.includes("Roman Urdu") && rule.includes("NEVER write replies in Urdu script"));
    assert.ok(rule.includes("you are MALE") && rule.includes("main kar raha hoon") && rule.includes("NEVER use feminine forms"), "SAMZ speaks as a man");
    assert.ok(rule.includes("PROFESSIONAL TONE"));
  });
  it("acts every emotion in the voice and adds laugh/sigh sound tags only for models that support them", () => {
    for (const e of EMOTIONS) assert.ok(EMOTION_DIRECTION[e].length > 10);
    const angry = buildTtsPrompt("ہاں", "firm", 90, { emotion: "angry" });
    assert.ok(angry.includes("angry") && angry.includes("strongly"));
    const love = buildTtsPrompt("ہاں", "warm", 80, { emotion: "love" });
    assert.ok(love.includes("loving and tender"));
    assert.ok(buildTtsPrompt("ہاہاہا", "cheerful", 90, { emotion: "happy", reaction: "natural_laugh", tags: true }).endsWith("[laughs] ہاہاہا"));
    assert.ok(buildTtsPrompt("ہاہاہا", "cheerful", 90, { emotion: "happy", reaction: "natural_laugh", tags: false }).endsWith("\nہاہاہا"));
  });
  it("knows 50+ human feelings, each tied to a valid base emotion, and the voice acts the exact one", () => {
    assert.ok(NUANCE_NAMES.length >= 50);
    for (const n of NUANCE_NAMES) {
      assert.ok((EMOTIONS as readonly string[]).includes(NUANCES[n].base), n);
      assert.ok(NUANCES[n].direction.length > 10, n);
    }
    assert.equal(normalizeNuance("Broken Heart"), "heartbroken");
    assert.equal(normalizeNuance("jealous"), "jealous");
    assert.equal(normalizeNuance("zzz"), null);
    const p = buildTtsPrompt("ہاں", "firm", 85, { emotion: "angry", nuance: "jealous" });
    assert.ok(p.includes("jealous and possessive-hurt") && !p.includes("really angry and upset"));
    assert.ok(buildTtsPrompt("ہاں", "soft", 85, { emotion: "sad", nuance: "crying", tags: true }).endsWith("[sobs] ہاں"));
  });
  it("carries the nuance through validation, the event reducer and the replayed tag (and stays absent when unused)", () => {
    const r = validateEmotionMeta({ emotion: "angry", intensity: 80, reaction: "shake_head", voiceStyle: "firm", nuance: "Jealous" });
    assert.equal(r.meta?.nuance, "jealous");
    assert.ok(buildSoulTag(r.meta!).includes('"nuance":"jealous"'));
    assert.equal(extractSoul(`${buildSoulTag(r.meta!)}Hmph.`).meta?.nuance, "jealous");
    const bad = validateEmotionMeta({ emotion: "happy", intensity: 50, nuance: "nonsense" });
    assert.ok(!("nuance" in (bad.meta as object)));
    assert.ok(!buildSoulTag(bad.meta!).includes("nuance"));
  });
  it("every feeling has real body language: valid pose keys, finite numbers, and it changes the robot", () => {
    for (const n of NUANCE_NAMES) {
      const m = NUANCE_MOTION[n];
      assert.ok(m && Object.keys(m.set).length >= 3, n);
      for (const [k, v] of Object.entries(m.set)) assert.ok((POSE_KEYS as string[]).includes(k) && Number.isFinite(v as number), `${n}: ${k}`);
      for (const [k, a, hz] of m.osc ?? []) assert.ok((POSE_KEYS as string[]).includes(k) && a > 0 && hz > 0, `${n}: osc ${k}`);
      for (const age of [0, 0.4, 1.7]) for (const reduced of [false, true]) {
        const t = mapEmotionToPose(NUANCES[n].base, 85, "none", age, reduced, n);
        for (const part of [t.set, t.add]) for (const [k, v] of Object.entries(part)) assert.ok((POSE_KEYS as string[]).includes(k) && Number.isFinite(v), `${n}@${age}: ${k}`);
      }
    }
  });
  it("crying sobs, laughing shakes, jealous turns away - and without a nuance nothing changes", () => {
    const base = mapEmotionToPose("sad", 90, "none", 0.1, false);
    const cry = mapEmotionToPose("sad", 90, "none", 0.1, false, "crying");
    assert.ok(Math.abs(cry.add.bodyPitch ?? 0) > 0 && JSON.stringify(cry) !== JSON.stringify(base));
    const laugh = [0.05, 0.1, 0.15, 0.2].map((a) => mapEmotionToPose("happy", 90, "none", a, false, "laughing").add.bob ?? 0);
    assert.ok(Math.max(...laugh) - Math.min(...laugh) > 0.01);
    const jealous = mapEmotionToPose("angry", 90, "none", 1, false, "jealous");
    assert.ok((jealous.set.gazeX ?? 0) > 0.4 && (jealous.set.headYaw ?? 0) < -0.1);
    assert.deepEqual(mapEmotionToPose("sad", 90, "none", 0.1, false), base);
    assert.deepEqual(mapEmotionToPose("sad", 90, "none", 0.1, false, undefined), base);
    // reactions still play on top of a feeling (a laugh gesture keeps its smile)
    assert.equal(mapEmotionToPose("sad", 90, "natural_laugh", 0.5, false, "crying").set.eyeSmile !== undefined, true);
  });
  it("the engine plays a feeling, shows it in the status, and re-triggers when only the feeling changes", () => {
    const eng = new EmotionEngine();
    eng.trigger({ emotion: "angry", intensity: 80, nuance: "jealous" });
    assert.equal(eng.status.nuance, "jealous");
    assert.equal(eng.layers.length, 1);
    eng.update(0.1);
    eng.trigger({ emotion: "angry", intensity: 80, nuance: "furious" });
    assert.equal(eng.layers.length, 2);
    assert.equal(eng.status.nuance, "furious");
    eng.trigger({ emotion: "angry", intensity: 70, nuance: "bogus" as never });
    assert.equal(eng.status.nuance, undefined);
  });
  it("builds the neural TTS prompt without touching the text, and wraps PCM as WAV", () => {
    const p = buildTtsPrompt("Kya haal hai yaar?", "cheerful", 80);
    assert.ok(p.endsWith("Kya haal hai yaar?") && p.includes("Pakistani") && p.includes("cheerfully"));
    const wav = pcmToWav(new Uint8Array(100), 24000);
    assert.equal(wav.length, 144);
    assert.equal(String.fromCharCode(...wav.slice(0, 4)), "RIFF");
    assert.equal(new DataView(wav.buffer).getUint32(24, true), 24000);
    assert.equal(rateFromMime("audio/L16;codec=pcm;rate=24000"), 24000);
  });
  it("converts Roman Urdu to Urdu script for the voice, and refuses junk output", async () => {
    const reply = (t: string) => (async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] }), { status: 200 })) as unknown as typeof fetch;
    assert.equal(await toUrduScript("kya haal hai yaar", { apiKey: "k", fetchImpl: reply("کیا حال ہے یار") }), "کیا حال ہے یار");
    assert.equal(await toUrduScript("theek hai bhai ok", { apiKey: "k", fetchImpl: reply("Sure! Here is the text") }), null);
    const fail = (async () => new Response("x", { status: 500 })) as unknown as typeof fetch;
    assert.equal(await toUrduScript("acha ji main aata hoon", { apiKey: "k", fetchImpl: fail }), null);
  });
  it("sends the language code and retries without it when the model rejects it", async () => {
    const pcm = Buffer.alloc(400, 1).toString("base64");
    const ok = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcm } }] } }] };
    const bodies: string[] = [];
    const f = (async (_u: string, init: RequestInit) => {
      bodies.push(String(init.body));
      return bodies.length === 1 ? new Response("bad", { status: 400 }) : new Response(JSON.stringify(ok), { status: 200 });
    }) as unknown as typeof fetch;
    await synthesize({ text: "ہیلو", lang: "ur-PK", style: "neutral", intensity: 50, apiKey: "k", models: ["m"], fetchImpl: f });
    assert.ok(bodies[0].includes("ur-PK") && !bodies[1].includes("ur-PK"));
  });
  it("synthesize tries the next model, parses audio, and stops on a bad key", async () => {
    const pcm = Buffer.alloc(400, 1).toString("base64");
    const ok = { candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: pcm } }] } }] };
    assert.equal(parseTtsResponse({}), null);
    const urls: string[] = [];
    const f = (async (url: string) => {
      urls.push(url);
      return urls.length === 1 ? new Response("x", { status: 500 }) : new Response(JSON.stringify(ok), { status: 200 });
    }) as unknown as typeof fetch;
    const wav = await synthesize({ text: "hi", style: "neutral", intensity: 50, apiKey: "k", models: ["a", "b"], fetchImpl: f });
    assert.equal(wav.length, 444);
    assert.equal(urls.length, 2);
    let calls = 0;
    const bad = (async () => (calls++, new Response("no", { status: 403 }))) as unknown as typeof fetch;
    await assert.rejects(() => synthesize({ text: "hi", style: "neutral", intensity: 50, apiKey: "k", models: ["a", "b"], fetchImpl: bad }));
    assert.equal(calls, 1);
  });
});

// ------------------------------------------------------------------------------------------------ prompt / memory
describe("SoulTalk request, prompt and emotional memory", () => {
  const body = (mode?: unknown) => ({ requestId: "req-12345678", mode, messages: [{ role: "user", content: "hi" }], routing: { mode: "auto" } });
  it("only accepts the soultalk mode; everything else is a normal chat", () => {
    assert.equal(validateChatRequest(body("soultalk")).ok && (validateChatRequest(body("soultalk")) as { value: ChatRequest }).value.mode, "soultalk");
    for (const m of [undefined, "normal", "evil", 5]) assert.equal((validateChatRequest(body(m)) as { value: ChatRequest }).value.mode, undefined);
  });
  it("normal requests keep the exact old system prompt; SoulTalk adds the rules", () => {
    const base: ChatRequest = { requestId: "req-12345678", messages: [{ role: "user", content: "hi" }], settings: { systemPrompt: "SYS" }, routing: { mode: "auto" } };
    assert.equal(buildMessages(base)[0].content, `SYS\n\n${IDENTITY_RULE}`);
    const soul = buildMessages({ ...base, mode: "soultalk" })[0].content;
    assert.ok(soul.startsWith(`SYS\n\n${IDENTITY_RULE}`));
    assert.ok(soul.includes("[[soul:") && soul.includes("SOULTALK MODE"));
    for (const e of EMOTIONS) assert.ok(soul.includes(e));
  });
  it("derives mood and emotional memory from the conversation itself (nothing stored, nothing invented)", () => {
    const meta = buildSoulTag({ emotion: "caring", intensity: 80, reaction: "open_arms", voiceStyle: "warm" });
    const ctx = buildSoulContext([
      { role: "user", content: "I feel so sad and lonely today" },
      { role: "assistant", content: `${meta}I'm here.` },
      { role: "user", content: "hmm, okay" },
    ]);
    assert.equal(ctx.userMood, "sad");
    assert.equal(ctx.lastEmotion, "caring");
    assert.equal(ctx.lastIntensity, 80);
    const rule = soultalkRule(ctx);
    assert.ok(rule.includes("seems sad") && rule.includes("previous emotion was caring"));
    assert.equal(buildSoulContext([{ role: "user", content: "what is 2+2" }]).lastEmotion, null);
  });
  it("replays the hidden tag in history only in SoulTalk mode", () => {
    const msgs: Msg[] = [
      { id: "1", role: "user", content: "hi", createdAt: 1 },
      { id: "2", role: "assistant", content: "Hey!", createdAt: 2, emotion: { emotion: "happy", intensity: 70, reaction: "happy_wave", voiceStyle: "cheerful" } },
      { id: "3", role: "user", content: "how are you", createdAt: 3 },
    ];
    assert.equal(toApiMessages(msgs)[1].content, "Hey!");
    assert.ok(toApiMessages(msgs, { soul: true })[1].content.startsWith("[[soul:"));
    assert.equal(extractSoul(toApiMessages(msgs, { soul: true })[1].content).text, "Hey!");
  });
});

// ------------------------------------------------------------------------------------------------ streaming + failover
type Behavior = (req: ProviderRequest, opts: StreamOptions) => Promise<string>;
function mock(id: ProviderId, behavior: Behavior): Provider & { seen: ProviderRequest[] } {
  const seen: ProviderRequest[] = [];
  return {
    id,
    label: id,
    seen,
    capabilities: { imageGeneration: false, vision: false, documents: false },
    isConfigured: () => true,
    async stream(r, o) {
      seen.push(r);
      return { content: await behavior(r, o), provider: id, model: r.model, latencyMs: 1 };
    },
    async listModels() {
      return [{ id: `${id}-m`, name: id, provider: id }];
    },
  };
}
const streams = (chunks: string[], failAfter = false): Behavior => async (_r, o) => {
  let all = "";
  for (const c of chunks) {
    o.onDelta(c);
    all += c;
  }
  if (failAfter) throw new ProviderError("server", "boom", 503);
  return all;
};
function manager(ps: { gemini: Provider; openrouter: Provider; groq: Provider }) {
  return new FailoverManager(ps as Record<ProviderId, Provider>, new ModelRegistry(ps as Record<ProviderId, Provider>, {}), new HealthTracker(), new RetryManager(), { ...DEFAULT_FAILOVER_CONFIG, priority: ["gemini", "openrouter", "groq", "horde"], retryBaseDelayMs: 1 });
}
const soulReq = (): ChatRequest => ({ requestId: "req-12345678", mode: "soultalk", messages: [{ role: "user", content: "Tum bohot funny ho" }], settings: {}, routing: { mode: "auto" } });
const TAGGED = (e: string, i: number) => `[[soul:{"emotion":"${e}","intensity":${i}}]]`;

describe("streaming synchronisation", () => {
  it("emits the emotion before the first visible word, and the text never contains the tag", async () => {
    const ps = { gemini: mock("gemini", streams(["[[so", 'ul:{"emotion":"happy","inten', 'sity":90,"reaction":"natural_laugh"}]]Hah', "aha! Tum ", "bhi na!"])), openrouter: mock("openrouter", streams(["x"])), groq: mock("groq", streams(["x"])) };
    const events: FailoverEvent[] = [];
    await manager(ps).run(soulReq(), withSoulFilter((e) => events.push(e)), new AbortController().signal);
    const types = events.map((e) => e.type);
    assert.ok(types.indexOf("emotion") >= 0 && types.indexOf("emotion") < types.indexOf("delta"));
    assert.equal(types.filter((t) => t === "emotion").length, 1);
    assert.equal(types[types.length - 1], "done");
    const deltas = events.filter((e): e is Extract<FailoverEvent, { type: "delta" }> => e.type === "delta").map((e) => e.text);
    assert.equal(deltas.join(""), "Hahaha! Tum bhi na!");
    assert.ok(deltas.every((d) => !d.includes("[[") && !d.includes("emotion")));
    let st = initialStreamState();
    for (const e of events) st = applyEvent(st, e);
    assert.equal(st.content, "Hahaha! Tum bhi na!");
    assert.deepEqual(st.emotion, { emotion: "happy", intensity: 90, reaction: "natural_laugh", voiceStyle: PROFILES.happy.voice });
  });
  it("the robot is driven once per answer, not per streamed token", async () => {
    const chunks = [TAGGED("playful", 70), ...Array.from({ length: 60 }, (_, i) => `w${i} `)];
    const ps = { gemini: mock("gemini", streams(chunks)), openrouter: mock("openrouter", streams(["x"])), groq: mock("groq", streams(["x"])) };
    const events: FailoverEvent[] = [];
    await manager(ps).run(soulReq(), withSoulFilter((e) => events.push(e)), new AbortController().signal);
    assert.equal(events.filter((e) => e.type === "emotion").length, 1);
    assert.ok(events.filter((e) => e.type === "delta").length >= 50, "text still streams token by token");
  });
  it("normal mode is untouched: no filter, no emotion events", async () => {
    const ps = { gemini: mock("gemini", streams(["[[soul:{\"emotion\":\"happy\"}]]hi"])), openrouter: mock("openrouter", streams(["x"])), groq: mock("groq", streams(["x"])) };
    const events: FailoverEvent[] = [];
    await manager(ps).run({ ...soulReq(), mode: undefined }, (e) => events.push(e), new AbortController().signal);
    assert.equal(events.some((e) => e.type === "emotion"), false);
  });
});

describe("provider failover compatibility", () => {
  it("every provider receives the SoulTalk prompt", async () => {
    const ps = { gemini: mock("gemini", streams([], true)), openrouter: mock("openrouter", streams([], true)), groq: mock("groq", streams([TAGGED("calm", 40), "Hi"])) };
    await manager(ps).run(soulReq(), withSoulFilter(() => {}), new AbortController().signal);
    for (const p of Object.values(ps)) {
      assert.ok(p.seen.length >= 1);
      assert.ok(p.seen[0].messages[0].content.includes("SOULTALK MODE"), p.id);
    }
  });
  it("a provider that fails mid-answer leaves no emotion or text behind; the next provider's emotion wins", async () => {
    const ps = {
      gemini: mock("gemini", streams([TAGGED("angry", 95), "Half an answ"], true)),
      openrouter: mock("openrouter", streams([TAGGED("caring", 70), "Main yahin hoon, ", "bolo."])),
      groq: mock("groq", streams(["x"])),
    };
    const events: FailoverEvent[] = [];
    await manager(ps).run(soulReq(), withSoulFilter((e) => events.push(e)), new AbortController().signal);
    assert.ok(events.some((e) => e.type === "reset"), "failover reset happened");
    let st = initialStreamState();
    const emotions: string[] = [];
    for (const e of events) {
      st = applyEvent(st, e);
      if (e.type === "emotion") emotions.push(e.emotion);
      if (e.type === "reset") assert.equal(st.emotion, null, "reset clears the failed provider's emotion");
    }
    assert.equal(emotions[0], "angry");
    assert.equal(emotions[emotions.length - 1], "caring");
    assert.ok(!emotions.slice(emotions.lastIndexOf("angry") + 1).includes("angry"));
    assert.equal(st.content, "Main yahin hoon, bolo.");
    assert.equal(st.emotion?.emotion, "caring");
  });
  it("a provider that sends no tag still produces a clean answer; the client falls back to detection", async () => {
    const ps = { gemini: mock("gemini", streams(["Haha, ye toh zabardast tha! 😂"])), openrouter: mock("openrouter", streams(["x"])), groq: mock("groq", streams(["x"])) };
    const events: FailoverEvent[] = [];
    await manager(ps).run(soulReq(), withSoulFilter((e) => events.push(e)), new AbortController().signal);
    let st = initialStreamState();
    for (const e of events) st = applyEvent(st, e);
    assert.equal(st.emotion, null);
    assert.equal(st.content, "Haha, ye toh zabardast tha! 😂");
    assert.equal(fallbackCue(st.content, "joke sunao")?.emotion, "happy");
  });
});

import { stripMeta } from "../lib/ai/soultalk";
it("stripMeta removes leaked reasoning but keeps normal replies", () => {
  const leaked = "Assalam o alaikum! Main theek hoon. I'll write the reply in Roman Urdu as instructed.\n(Also, I should note that the previous reply was already in Roman Urdu as required.)";
  assert.equal(stripMeta(leaked), "Assalam o alaikum! Main theek hoon.");
  assert.equal(stripMeta("Aap kaise hain? (Mausam acha hai)"), "Aap kaise hain? (Mausam acha hai)");
});

import { parseSoulCommand as parseNav } from "../lib/music/intent";
describe("song navigation by voice", () => {
  it("next / previous song commands", () => {
    for (const t of ["agay kro", "agla gana", "next song", "skip", "aage kar do", "next gana chalao"]) assert.equal(parseNav(t, Math.random, { musicPlaying: true }).type, "next-song", t);
    for (const t of ["peeche kro", "pichla gana", "previous song", "back", "pehle wala gana"]) assert.equal(parseNav(t, Math.random, { musicPlaying: true }).type, "prev-song", t);
  });
  it("without a song playing only explicit song words count; real titles still play", () => {
    assert.equal(parseNav("agay kro", Math.random, { musicPlaying: false }).type, "none");
    assert.equal(parseNav("agla gana", Math.random, { musicPlaying: false }).type, "next-song");
    assert.equal(parseNav("play next to you", Math.random, { musicPlaying: true }).type, "play");
  });
});

describe("romantic companion", () => {
  const base = { userMood: "idle" as const, lastEmotion: null, lastIntensity: 0, recent: [] };
  it("is affectionate but keeps its boundaries", () => {
    const rule = soultalkRule(base);
    for (const s of ["romantic", "Follow their lead", "never sexual", "under 18", "Love never pressures"]) assert.ok(rule.includes(s), s);
  });
  it("knows the time of day and a return, only when told", () => {
    assert.ok(!/(night|morning|afternoon|evening) for the user|back after a while/.test(soultalkRule(base)));
    const rule = soultalkRule({ ...base, hour: 23, awayHours: 30 });
    assert.ok(rule.includes("night for the user") && rule.includes("back after a while"));
  });
  it("validates the local clock and ignores junk", () => {
    const read = (local: unknown) => {
      const r = validateChatRequest({ requestId: "req-12345678", mode: "soultalk", messages: [{ role: "user", content: "hi" }], settings: {}, routing: { mode: "auto" }, local });
      assert.ok(r.ok);
      return r.value.local;
    };
    assert.deepEqual(read({ hour: 8, awayHours: 10 }), { hour: 8, awayHours: 10 });
    assert.equal(read({ hour: 99 }), undefined);
  });
});
