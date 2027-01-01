import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RobotBrain } from "../lib/robot/brain";
import { EMOTIONS } from "../lib/robot/emotion-types";
import { mapEmotionToPose } from "../lib/robot/emotion-mapper";
import { eyeKey, eyesAnimated, type EyeParams } from "../lib/robot/eyes";
import { EMOTION_FX, FX_KINDS, FX_LOOK_KEYS, NUANCE_FX, STATE_FX, fxAccent, fxFor, fxScale } from "../lib/robot/fx-spec";
import { BASE_TONES, heartbeat, heartbeatHz, moodStrength, resolveTones } from "../lib/robot/palette";
import { NUANCES, NUANCE_NAMES, normalizeNuance } from "../lib/robot/nuances";
import { POSE_KEYS, REST_POSE, type Pose } from "../lib/robot/pose";

const FRAME = 1 / 60;
function run(b: RobotBrain, seconds: number, each?: (b: RobotBrain) => void) {
  const n = Math.round(seconds / FRAME);
  for (let i = 0; i < n; i++) {
    b.update(FRAME);
    each?.(b);
  }
}
const calm = () => new RobotBrain({ rng: () => 0.5 });

describe("FX tables", () => {
  it("every emotion has an entry and every number is sane", () => {
    for (const e of EMOTIONS) assert.ok(EMOTION_FX[e], `missing FX for ${e}`);
    const all = [...Object.entries(EMOTION_FX), ...Object.entries(NUANCE_FX), ...Object.entries(STATE_FX)];
    for (const [name, spec] of all) {
      assert.ok(spec, name);
      for (const [k, v] of Object.entries(spec.look)) {
        assert.ok((FX_LOOK_KEYS as readonly string[]).includes(k), `${name}: unknown look key ${k}`);
        assert.ok((POSE_KEYS as string[]).includes(k), `${name}: ${k} is not a pose key`);
        assert.ok(Number.isFinite(v) && (v as number) >= (k === "mouthCurve" ? -1 : 0) && (v as number) <= 1, `${name}.${k} = ${v}`);
      }
      for (const [k, v] of [...Object.entries(spec.emit), ...Object.entries(spec.burst ?? {})]) {
        assert.ok((FX_KINDS as readonly string[]).includes(k), `${name}: unknown particle kind ${k}`);
        assert.ok(Number.isFinite(v) && (v as number) > 0 && (v as number) < 60, `${name}.${k} = ${v}`);
      }
      if (spec.cloud !== undefined) assert.ok(spec.cloud >= 0 && spec.cloud <= 1, `${name}.cloud`);
    }
  });

  it("every nuance entry is a real nuance, and most nuances have their own effect", () => {
    for (const n of Object.keys(NUANCE_FX)) assert.ok(n in NUANCES, `unknown nuance ${n}`);
    const covered = NUANCE_NAMES.filter((n) => NUANCE_FX[n]);
    assert.ok(covered.length >= NUANCE_NAMES.length - 3, `only ${covered.length}/${NUANCE_NAMES.length} nuances have effects`);
  });

  it("the signature effects are in place: red anger, heart-eyed love, tearful sadness", () => {
    assert.ok((EMOTION_FX.angry.look.fxRed ?? 0) >= 0.9 && (EMOTION_FX.angry.emit.steam ?? 0) > 0 && (EMOTION_FX.angry.burst?.anger ?? 0) > 0);
    assert.ok((EMOTION_FX.love.look.eyeHeart ?? 0) >= 0.9 && (EMOTION_FX.love.emit.heart ?? 0) > 0 && (EMOTION_FX.love.look.blush ?? 0) > 0.3);
    assert.ok((EMOTION_FX.sad.look.eyeTear ?? 0) > 0.3 && (EMOTION_FX.sad.emit.tear ?? 0) > 0 && (EMOTION_FX.sad.look.fxDusk ?? 0) > 0.5);
    assert.ok((EMOTION_FX.excited.look.eyeStar ?? 0) >= 0.9 && (EMOTION_FX.excited.emit.confetti ?? 0) > 0);
    assert.ok((EMOTION_FX.confused.emit.question ?? 0) > 0 && (EMOTION_FX.bored.emit.zzz ?? 0) > 0 && (EMOTION_FX.surprised.burst?.exclaim ?? 0) > 0);
    assert.ok((NUANCE_FX.furious?.emit.flame ?? 0) > 0 && (NUANCE_FX.furious?.look.fxRed ?? 0) === 1);
    assert.ok((NUANCE_FX.jealous?.look.fxGreen ?? 0) > 0.8, "jealous = green eyes");
    assert.ok((NUANCE_FX.crying?.cloud ?? 0) > 0.5 && (NUANCE_FX.heartbroken?.emit.brokenheart ?? 0) > 0);
    assert.ok((NUANCE_FX.adoring?.look.eyeHeart ?? 0) === 1 && (NUANCE_FX.sleepy?.emit.zzz ?? 0) > 0);
  });

  it("a nuance overrides its base emotion's effects, otherwise the emotion's own apply", () => {
    assert.equal(fxFor("angry", "jealous"), NUANCE_FX.jealous);
    assert.equal(fxFor("angry", "sarcastic" as never) === EMOTION_FX.angry, false); // sarcastic has its own
    assert.equal(fxFor("angry", null), EMOTION_FX.angry);
    assert.equal(fxFor("happy", undefined), EMOTION_FX.happy);
  });

  it("weak feelings scale down but never vanish", () => {
    assert.ok(fxScale(0) >= 0.3 && fxScale(100) === 1 && fxScale(50) > fxScale(20));
  });

  it("accent colours follow the feeling", () => {
    assert.equal(fxAccent("angry", null), "#ff5a4d");
    assert.equal(fxAccent("angry", "jealous"), "#7dff4a");
    assert.equal(fxAccent("love", null), "#ff6fa5");
    assert.equal(fxAccent("idle", null), null);
  });
});

describe("pose mapping", () => {
  it("anger turns the eyes red, love makes heart eyes, idle changes nothing", () => {
    const angry = mapEmotionToPose("angry", 90, "none", 3);
    assert.ok((angry.set.fxRed ?? 0) > 0.8 && (angry.set.shake ?? 0) > 0.3 && (angry.set.pulse ?? 0) > 0.3);
    const love = mapEmotionToPose("love", 90, "none", 3);
    assert.ok((love.set.eyeHeart ?? 0) > 0.8 && (love.set.blush ?? 0) > 0.4);
    const idle = mapEmotionToPose("idle", 0, "none", 3);
    for (const k of FX_LOOK_KEYS) assert.equal(idle.set[k], undefined);
  });
  it("a nuance's colour replaces the emotion's", () => {
    const j = mapEmotionToPose("angry", 90, "none", 3, false, "jealous");
    assert.ok((j.set.fxGreen ?? 0) > 0.7);
    assert.equal(j.set.fxRed !== undefined && j.set.fxRed < 0.3, true);
  });
  it("stronger feelings show more", () => {
    const weak = mapEmotionToPose("angry", 20, "none", 3).set.fxRed ?? 0;
    const strong = mapEmotionToPose("angry", 100, "none", 3).set.fxRed ?? 0;
    assert.ok(strong > weak && weak > 0.2);
  });
  it("reduced motion keeps the colours but calms the trembling", () => {
    const full = mapEmotionToPose("angry", 100, "none", 3, false).set;
    const reduced = mapEmotionToPose("angry", 100, "none", 3, true).set;
    assert.equal(reduced.fxRed, full.fxRed);
    assert.ok((reduced.shake ?? 0) < (full.shake ?? 0) * 0.5);
  });
});

describe("palette", () => {
  const rest = { eyeWarm: 0, fxRed: 0, fxGreen: 0, fxViolet: 0, fxGold: 0, fxDusk: 0 };
  it("is the normal blue neon when nothing is felt", () => {
    const t = resolveTones(rest);
    for (const k of Object.keys(BASE_TONES) as Array<keyof typeof BASE_TONES>) assert.deepEqual(t[k], BASE_TONES[k]);
  });
  it("anger is really red: strong red, hardly any blue", () => {
    const [r, g, b] = resolveTones({ ...rest, fxRed: 1 }).main;
    assert.ok(r > 200 && g < 90 && b < 90, `main = ${r},${g},${b}`);
    const [nr, , nb] = resolveTones({ ...rest, fxRed: 1 }).neon;
    assert.ok(nr > 200 && nb < 90);
  });
  it("jealousy is green, love is pink, sadness is a deeper blue, mixes are in between", () => {
    const g = resolveTones({ ...rest, fxGreen: 1 }).main;
    assert.ok(g[1] > g[0] && g[1] > g[2]);
    const pink = resolveTones({ ...rest, eyeWarm: 1 }).main;
    assert.ok(pink[0] > pink[2] && pink[0] > 200);
    const dusk = resolveTones({ ...rest, fxDusk: 1 }).main;
    assert.ok(dusk[2] > dusk[0] && dusk[1] < BASE_TONES.main[1]);
    const half = resolveTones({ ...rest, fxRed: 0.5 }).main;
    assert.ok(half[0] > BASE_TONES.main[0] && half[0] < 255 && half[2] < BASE_TONES.main[2]);
  });
  it("anger wins over pink when both are present (furious has a little eyeWarm)", () => {
    const [r, g, b] = resolveTones({ ...rest, eyeWarm: 0.6, fxRed: 1 }).main;
    assert.ok(r > 240 && g < 80 && b < 80);
  });
  it("reuses the output object when asked to (no allocation per frame)", () => {
    const out = resolveTones(rest);
    assert.equal(resolveTones({ ...rest, fxRed: 1 }, out), out);
  });
  it("mood strength is 0 at rest and 1 at full feeling", () => {
    assert.equal(moodStrength({ ...rest, eyeHeart: 0 }), 0);
    assert.equal(moodStrength({ ...rest, fxRed: 1, eyeHeart: 0 }), 1);
    assert.ok(moodStrength({ ...rest, eyeHeart: 1 }) === 1);
  });
  it("heartbeat is a lub-dub in 0..1, faster for rage than for love", () => {
    let max = 0;
    let min = 1;
    for (let i = 0; i < 1000; i++) {
      const v = heartbeat(i / 1000, 1);
      assert.ok(v >= 0 && v <= 1);
      max = Math.max(max, v);
      min = Math.min(min, v);
    }
    assert.ok(max > 0.95 && min < 0.05);
    assert.ok(heartbeatHz({ fxRed: 1, eyeWide: 0, shake: 0 }) > heartbeatHz({ fxRed: 0, eyeWide: 0, shake: 0 }) + 1);
  });
});

describe("eyes cache key", () => {
  const base = { ...REST_POSE } as EyeParams;
  it("static eyes do not repaint with time", () => {
    assert.equal(eyesAnimated(base), false);
    assert.equal(eyeKey(base, 1), eyeKey(base, 9));
  });
  it("heart / star / tear / angry eyes repaint ~15x per second", () => {
    for (const patch of [{ eyeHeart: 1 }, { eyeStar: 1 }, { eyeTear: 0.5 }, { fxRed: 1 }]) {
      const p = { ...base, ...patch } as EyeParams;
      assert.equal(eyesAnimated(p), true);
      assert.notEqual(eyeKey(p, 1), eyeKey(p, 1.1));
      assert.equal(eyeKey(p, 1.01), eyeKey(p, 1.02));
    }
  });
  it("every FX value is part of the key (changing one forces a repaint)", () => {
    const k0 = eyeKey(base);
    for (const k of ["fxRed", "fxGreen", "fxViolet", "fxGold", "fxDusk", "eyeHeart", "eyeStar", "eyeTear", "blush"] as const) assert.notEqual(eyeKey({ ...base, [k]: 0.5 }), k0, k);
  });
});

describe("the brain drives the effects", () => {
  it("anger: red eyes, trembling, steam, an anger mark, then everything calms down", () => {
    const b = calm();
    run(b, 1);
    b.playEmotion({ emotion: "angry", intensity: 90, source: "model" });
    let steam = 0;
    let sawBurst = false;
    run(b, 2, () => {
      steam = Math.max(steam, b.fx.rates.steam);
      if (b.fx.bursts.some((x) => x.kind === "anger")) sawBurst = true;
    });
    assert.ok(b.pose.fxRed > 0.7, `fxRed ${b.pose.fxRed.toFixed(2)}`);
    assert.ok(b.pose.shake > 0.2 && b.pose.pulse > 0.3);
    assert.ok(steam > 1, `steam rate ${steam}`);
    assert.ok(sawBurst, "anger mark burst");
    run(b, 14);
    assert.ok(b.pose.fxRed < 0.05 && b.pose.shake < 0.02, "calm again");
    for (const k of FX_KINDS) assert.equal(b.fx.rates[k], 0, `${k} still emitting`);
    assert.equal(b.fx.cloud, 0);
  });

  it("love: heart eyes, blush, hearts rising", () => {
    const b = calm();
    run(b, 1);
    b.playEmotion({ emotion: "love", intensity: 90, source: "model" });
    let hearts = 0;
    run(b, 2, () => (hearts = Math.max(hearts, b.fx.rates.heart)));
    assert.ok(b.pose.eyeHeart > 0.7 && b.pose.blush > 0.4 && b.pose.eyeWarm > 0.5);
    assert.ok(hearts > 1, `heart rate ${hearts}`);
    assert.ok(b.pose.fxRed < 0.05, "love is rose, not red");
  });

  it("sadness: dusk colours, tears, and a rain cloud for crying", () => {
    const b = calm();
    run(b, 1);
    b.playEmotion({ emotion: "sad", intensity: 90, nuance: "crying", source: "model" });
    run(b, 3);
    assert.ok(b.pose.fxDusk > 0.7 && b.pose.eyeTear > 0.7);
    assert.ok(b.fx.rates.tear > 1 && b.fx.rates.rain > 1 && b.fx.cloud > 0.5, `cloud ${b.fx.cloud}`);
  });

  it("jealous = green eyes (not red)", () => {
    const b = calm();
    run(b, 1);
    b.playEmotion({ emotion: "angry", intensity: 90, nuance: "jealous", source: "model" });
    run(b, 3);
    assert.ok(b.pose.fxGreen > 0.6 && b.pose.fxRed < 0.3);
  });

  it("changing feelings cross-fades the colour: angry -> happy never flashes both at full strength", () => {
    const b = calm();
    run(b, 1);
    b.playEmotion({ emotion: "angry", intensity: 100, source: "model" });
    run(b, 2);
    b.playEmotion({ emotion: "love", intensity: 100, source: "model" });
    let worstSum = 0;
    let prevRed = b.pose.fxRed;
    let maxStep = 0;
    run(b, 4, () => {
      worstSum = Math.max(worstSum, b.pose.fxRed + b.pose.eyeHeart);
      maxStep = Math.max(maxStep, Math.abs(b.pose.fxRed - prevRed));
      prevRed = b.pose.fxRed;
    });
    assert.ok(worstSum < 1.8, `both at once: ${worstSum.toFixed(2)}`);
    assert.ok(maxStep < 0.08, `colour jumped by ${maxStep.toFixed(3)} in one frame`);
    assert.ok(b.pose.eyeHeart > 0.6 && b.pose.fxRed < 0.2);
  });

  it("every emotion and nuance runs with finite numbers, bounded rates and a bounded burst queue", () => {
    for (const e of EMOTIONS) {
      const b = calm();
      run(b, 0.5);
      b.playEmotion({ emotion: e, intensity: 100, source: "model" });
      run(b, 5, () => {
        for (const k of POSE_KEYS) assert.ok(Number.isFinite(b.pose[k as keyof Pose]), `${e}/${k}`);
        for (const k of FX_KINDS) assert.ok(Number.isFinite(b.fx.rates[k]) && b.fx.rates[k] >= 0 && b.fx.rates[k] < 60, `${e}/${k}`);
      });
      assert.ok(b.fx.bursts.length <= 40);
    }
    for (const n of NUANCE_NAMES) {
      const b = calm();
      run(b, 0.5);
      b.playEmotion({ emotion: NUANCES[n].base, intensity: 100, nuance: n, source: "model" });
      run(b, 3, () => {
        for (const k of POSE_KEYS) assert.ok(Number.isFinite(b.pose[k as keyof Pose]), `${n}/${k}`);
      });
    }
  });

  it("nobody consuming bursts cannot make the queue grow forever", () => {
    const b = calm();
    for (let i = 0; i < 60; i++) {
      b.playEmotion({ emotion: i % 2 ? "love" : "angry", intensity: 100, source: "model" });
      run(b, 0.3);
    }
    assert.ok(b.fx.bursts.length <= 40);
  });

  it("reduced motion: fewer particles, same colours", () => {
    const full = calm();
    const reduced = new RobotBrain({ rng: () => 0.5, reducedMotion: true });
    for (const b of [full, reduced]) {
      run(b, 1);
      b.playEmotion({ emotion: "love", intensity: 100, source: "model" });
    }
    let a = 0;
    let c = 0;
    run(full, 2, () => (a = Math.max(a, full.fx.rates.heart)));
    run(reduced, 2, () => (c = Math.max(c, reduced.fx.rates.heart)));
    assert.ok(c < a * 0.5, `reduced ${c} vs full ${a}`);
    assert.ok(Math.abs(full.pose.eyeHeart - reduced.pose.eyeHeart) < 0.1);
  });

  it("built-in states get a little sparkle too (success = sparkles, error = question marks)", () => {
    const b = calm();
    run(b, 1);
    b.playHappy();
    run(b, 0.5);
    assert.ok(b.fx.rates.sparkle > 1);
    const c = calm();
    run(c, 1);
    c.playConfused();
    run(c, 0.5);
    assert.ok(c.fx.rates.question > 0.3);
  });
});

describe("face: mouth, pain and the male voice", () => {
  it("pain is a real feeling, 'dard' means pain, and it shows RED with clenched teeth", () => {
    assert.ok("pain" in NUANCES && NUANCES.pain.base === "sad");
    assert.equal(normalizeNuance("dard"), "pain");
    const f = NUANCE_FX.pain!;
    assert.ok((f.look.fxRed ?? 0) >= 0.8 && (f.look.mouthGrit ?? 0) >= 0.5 && (f.look.eyeTear ?? 0) > 0.4);
  });
  it("the hurt family has red in its eyes, plain sadness stays blue", () => {
    for (const n of ["hurt", "heartbroken", "crying", "grieving"] as const) assert.ok((NUANCE_FX[n]!.look.fxRed ?? 0) >= 0.3, n);
    assert.ok((EMOTION_FX.sad.look.fxRed ?? 0) < 0.2 && (EMOTION_FX.sad.look.fxDusk ?? 0) >= 0.7);
  });
  it("every emotion has a mouth (except idle) and the signature mouths are right", () => {
    for (const e of EMOTIONS) if (e !== "idle") assert.ok((EMOTION_FX[e].look.mouthShow ?? 0) > 0.5, e);
    assert.ok((EMOTION_FX.happy.look.mouthCurve ?? 0) > 0.5, "happy smiles");
    assert.ok((EMOTION_FX.sad.look.mouthCurve ?? 0) < -0.5, "sad frowns");
    assert.ok((EMOTION_FX.angry.look.mouthGrit ?? 0) === 1, "angry grits its teeth");
    assert.ok((EMOTION_FX.surprised.look.mouthOpen ?? 0) === 1, "surprised: open mouth");
  });
  it("mouth comes from the nuance when it has one, otherwise from the base emotion", () => {
    const own = mapEmotionToPose("angry", 100, "none", 3, false, "sulking").set; // sulking: own mouth, no teeth
    assert.equal(own.mouthGrit, 0);
    const inherited = mapEmotionToPose("angry", 100, "none", 3, false, "determined").set; // determined: no mouth of its own
    assert.ok((inherited.mouthGrit ?? 0) > 0.9, "falls back to the angry mouth");
  });
  it("the brain shows the mouth on the face", () => {
    const b = calm();
    run(b, 1);
    assert.ok(b.pose.mouthShow < 0.05, "no mouth at rest");
    b.playEmotion({ emotion: "angry", intensity: 95, source: "model" });
    run(b, 2);
    assert.ok(b.pose.mouthShow > 0.7 && b.pose.mouthGrit > 0.6 && b.pose.mouthCurve < -0.2);
    b.playEmotion({ emotion: "happy", intensity: 95, source: "model" });
    run(b, 4);
    assert.ok(b.pose.mouthCurve > 0.4 && b.pose.mouthGrit < 0.2);
  });
  it("speech lip-syncs: the eye/mouth texture is repainted while SAMZ talks", () => {
    const base = { ...REST_POSE } as EyeParams;
    assert.equal(eyesAnimated({ ...base, voice: 0.5 }), true);
    assert.notEqual(eyeKey({ ...base, voice: 0.1 }), eyeKey({ ...base, voice: 0.6 }));
    assert.equal(eyeKey({ ...base, voice: 0.51 }, 1.01), eyeKey({ ...base, voice: 0.52 }, 1.02), "quantised: no repaint on every frame");
  });
});
