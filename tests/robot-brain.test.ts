import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { RobotBrain, REST_POSE, type Pose, type RobotState } from "../lib/robot/brain";

/** Small seeded RNG so the tests are deterministic. */
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const FRAME = 1 / 60;

function run(b: RobotBrain, seconds: number, each?: (b: RobotBrain) => void) {
  const n = Math.round(seconds / FRAME);
  for (let i = 0; i < n; i++) {
    b.update(FRAME);
    each?.(b);
  }
}

describe("blinking", () => {
  it("blinks every 3-6 s, sometimes twice in a row", () => {
    const b = new RobotBrain({ rng: seeded(7) });
    const starts: number[] = [];
    let prev = 0;
    run(b, 600, () => {
      if (prev === 0 && b.pose.blink > 0) starts.push(b.time);
      prev = b.pose.blink;
    });
    // collapse double blinks (second blink starts < 0.5 s after the first)
    const groups = starts.filter((t, i) => i === 0 || t - starts[i - 1] > 0.5);
    const doubles = starts.length - groups.length;
    assert.ok(groups.length > 100, `expected ~130 blinks in 10 min, got ${groups.length}`);
    for (let i = 1; i < groups.length; i++) {
      const gap = groups[i] - groups[i - 1];
      assert.ok(gap >= 2.95 && gap <= 6.1, `blink gap ${gap.toFixed(2)}s out of range`);
    }
    assert.ok(doubles > 0, "expected some double blinks");
    assert.ok(doubles < groups.length * 0.4, "double blinks should be occasional");
  });

  it("eyes are never kept closed", () => {
    const b = new RobotBrain({ rng: seeded(11) });
    let closedFor = 0;
    let worst = 0;
    run(b, 300, () => {
      const open = b.pose.eyeOpen * (1 - b.pose.blink);
      closedFor = open < 0.2 ? closedFor + FRAME : 0;
      worst = Math.max(worst, closedFor);
    });
    assert.ok(worst < 0.25, `eyes stayed shut for ${worst.toFixed(2)}s`);
  });

  it("manual blink works and finishes", () => {
    const b = new RobotBrain({ rng: seeded(3) });
    b.update(FRAME);
    b.playBlink();
    let peak = 0;
    run(b, 0.5, () => (peak = Math.max(peak, b.pose.blink)));
    assert.ok(peak > 0.9);
    assert.equal(b.pose.blink, 0);
  });
});

describe("state machine", () => {
  it("new message -> reading, then queued thinking after the short hold", () => {
    const b = new RobotBrain({ rng: seeded(1) });
    b.update(FRAME);
    b.playReading();
    b.playThinking(); // runChat() fires this right after send()
    assert.equal(b.state, "reading");
    run(b, 0.5);
    assert.equal(b.state, "reading");
    run(b, 0.7);
    assert.equal(b.state, "thinking");
  });

  it("thinking -> generating -> happy -> idle", () => {
    const b = new RobotBrain({ rng: seeded(2) });
    b.update(FRAME);
    b.playThinking();
    assert.equal(b.state, "thinking");
    b.playGenerating();
    assert.equal(b.state, "generating");
    b.playHappy();
    assert.equal(b.state, "happy");
    run(b, 3.2);
    assert.equal(b.state, "idle");
  });

  it("error shows confusion, and an early error waits for the reading hold", () => {
    const b = new RobotBrain({ rng: seeded(4) });
    b.update(FRAME);
    b.playReading();
    b.playThinking();
    b.playConfused();
    b.playThinking(); // a later "working" request must not overwrite the queued error reaction
    run(b, 1.2);
    assert.equal(b.state, "confused");
    run(b, 3.5);
    assert.equal(b.state, "idle");
  });

  it("images -> excited reaction, then back to idle", () => {
    const b = new RobotBrain({ rng: seeded(5) });
    b.update(FRAME);
    b.playImageGeneration();
    assert.equal(b.state, "imageGeneration");
    run(b, 3.5);
    assert.equal(b.state, "idle");
  });

  it("working states are idempotent (no restart on repeated calls)", () => {
    const b = new RobotBrain({ rng: seeded(6) });
    b.update(FRAME);
    b.playGenerating();
    run(b, 1);
    const events: string[] = [];
    b.onStateChange((s) => events.push(s));
    for (let i = 0; i < 100; i++) b.playGenerating();
    assert.deepEqual(events, []);
  });

  it("stop returns to idle immediately and clears the queue", () => {
    const b = new RobotBrain({ rng: seeded(8) });
    b.update(FRAME);
    b.playReading();
    b.playThinking();
    b.playIdle();
    run(b, 2);
    assert.equal(b.state, "idle");
  });

  it("a stuck working state recovers on its own", () => {
    const b = new RobotBrain({ rng: seeded(9) });
    b.update(FRAME);
    b.playThinking();
    run(b, 95);
    assert.equal(b.state, "idle");
  });

  it("happy alternates thumbs-up and wave", () => {
    const b = new RobotBrain({ rng: seeded(10) });
    b.update(FRAME);
    const seen: string[] = [];
    for (let i = 0; i < 2; i++) {
      b.playHappy();
      run(b, 1.2);
      seen.push(b.pose.rThumb > 0.5 ? "thumb" : b.pose.rWave > 0.5 ? "wave" : "none");
      run(b, 2.5);
    }
    assert.deepEqual(seen, ["thumb", "wave"]);
  });
});

describe("pose targets per state", () => {
  const settle = (fn: (b: RobotBrain) => void, seconds = 1.6) => {
    const b = new RobotBrain({ rng: seeded(21) });
    b.update(FRAME);
    fn(b);
    run(b, seconds);
    return b.pose;
  };

  it("reading: looks down with a curious widening", () => {
    const p = settle((b) => b.playReading(), 0.9);
    assert.ok(p.gazeY < -0.3, "eyes down");
    assert.ok(p.headPitch > 0.08, "head dips");
    assert.ok(p.eyeWide > 0.1, "curious");
  });
  it("thinking: hand at chin, eyes up", () => {
    const p = settle((b) => b.playThinking());
    assert.ok(p.rChin > 0.9);
    assert.ok(p.gazeY > 0.3);
  });
  it("generating: focused eyes, small gestures, looks at the chat", () => {
    const p = settle((b) => b.playGenerating());
    assert.ok(p.rTalk > 0.9);
    assert.ok(p.eyeTilt < -0.15);
    assert.ok(p.gazeX > 0.2);
  });
  it("happy: smiling glowing eyes looking at the user", () => {
    const p = settle((b) => b.playHappy(), 1.2);
    assert.ok(p.eyeSmile > 0.9);
    assert.ok(p.glow > 1.3);
    assert.ok(Math.abs(p.gazeX) < 0.15);
    assert.ok(p.rThumb > 0.8);
  });
  it("confused: tilted head, worried and dimmer eyes", () => {
    const p = settle((b) => b.playConfused(), 1.2);
    assert.ok(p.headRoll > 0.15);
    assert.ok(p.eyeTilt > 0.5);
    assert.ok(p.glow < 0.85);
  });
  it("image: excited wide eyes and both hands up", () => {
    const p = settle((b) => b.playImageGeneration(), 0.7);
    assert.ok(p.eyeWide > 0.4);
    assert.ok(p.rCheer > 0.8 && p.lCheer > 0.8);
  });
  it("surprise widens the eyes briefly", () => {
    const b = new RobotBrain({ rng: seeded(22) });
    b.update(FRAME);
    b.playSurprised();
    run(b, 0.25);
    assert.ok(b.pose.eyeWide > 0.4);
    run(b, 2);
    assert.ok(b.pose.eyeWide < 0.1);
  });
});

describe("smoothness", () => {
  it("never jumps between frames, even across hard state changes", () => {
    const b = new RobotBrain({ rng: seeded(31) });
    const keys = Object.keys(REST_POSE).filter((k) => k !== "blink") as Array<keyof Pose>;
    let prev = { ...b.pose };
    const order: Array<(x: RobotBrain) => void> = [(x) => x.playReading(), (x) => x.playThinking(), (x) => x.playGenerating(), (x) => x.playHappy(), (x) => x.playConfused(), (x) => x.playImageGeneration(), (x) => x.playIdle(), (x) => x.playGreeting()];
    // eyes may move fast (saccades, surprise); head, body and arms must glide
    const fastEyeKeys = new Set<string>(["eyeOpen", "eyeSmile", "eyeLower", "eyeWide", "eyeTilt", "eyeAsym", "gazeX", "gazeY", "glow"]);
    let worstEye = 0;
    let worstBody = 0;
    let worstArm = 0;
    for (const fn of order) {
      fn(b);
      run(b, 2.2, () => {
        for (const k of keys) {
          const d = Math.abs(b.pose[k] - prev[k]);
          if (fastEyeKeys.has(k)) worstEye = Math.max(worstEye, d);
          else if (/^[rl][A-Z]/.test(k)) worstArm = Math.max(worstArm, d); // 0..1 gesture weights
          else worstBody = Math.max(worstBody, d);
        }
        prev = { ...b.pose };
      });
    }
    assert.ok(worstEye < 0.25, `largest single-frame eye change was ${worstEye.toFixed(3)}`);
    assert.ok(worstArm < 0.11, `largest single-frame arm-weight change was ${worstArm.toFixed(3)}`);
    assert.ok(worstBody < 0.04, `largest single-frame head/body change was ${worstBody.toFixed(3)}`);
  });

  it("idle keeps breathing and looks around/at the user over time", () => {
    const b = new RobotBrain({ rng: seeded(41) });
    let minBreath = 1;
    let maxBreath = 0;
    let atUser = 0;
    let away = 0;
    run(b, 120, () => {
      minBreath = Math.min(minBreath, b.pose.breath);
      maxBreath = Math.max(maxBreath, b.pose.breath);
      if (Math.abs(b.pose.gazeX) < 0.12) atUser++;
      else if (Math.abs(b.pose.gazeX) > 0.35) away++;
    });
    assert.ok(maxBreath - minBreath > 0.8);
    assert.ok(atUser > 0 && away > 0);
  });

  it("reduced motion keeps the robot calm but alive (still blinks)", () => {
    const b = new RobotBrain({ rng: seeded(51), reducedMotion: true });
    let maxYaw = 0;
    let blinks = 0;
    let prev = 0;
    run(b, 60, () => {
      maxYaw = Math.max(maxYaw, Math.abs(b.pose.headYaw));
      if (prev === 0 && b.pose.blink > 0) blinks++;
      prev = b.pose.blink;
    });
    assert.ok(maxYaw < 0.05);
    assert.ok(blinks > 5);
  });
});

describe("snapshot readiness", () => {
  it("is only ready when idle and eyes are open", () => {
    const b = new RobotBrain({ rng: seeded(61) });
    b.update(FRAME);
    b.playThinking();
    run(b, 2);
    assert.equal(b.snapshotReady, false);
    b.playIdle();
    let ready = false;
    run(b, 12, () => (ready ||= b.snapshotReady && b.pose.blink === 0));
    assert.ok(ready);
  });
});

// make sure the type is exercised
const _states: RobotState[] = ["idle", "greeting", "reading", "thinking", "generating", "happy", "confused", "imageGeneration"];
void _states;
