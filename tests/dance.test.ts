import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DANCES, isDanceClip, makeDanceFrame, pickDance, sampleDance, type DanceClip } from "../lib/robot/dance";
import { RobotBrain } from "../lib/robot/brain";

const load = (id: string): DanceClip => JSON.parse(readFileSync(`public/dances/${id}.json`, "utf8"));

describe("dance clips", () => {
  for (const d of DANCES) {
    it(`${d.id}: valid, loops, unit directions`, () => {
      const clip = load(d.id);
      assert.ok(isDanceClip(clip));
      const f = makeDanceFrame();
      const seconds = clip.frames / clip.fps;
      for (let t = 0; t < seconds * 2; t += 0.13) {
        sampleDance(clip, t, f);
        for (const dir of f.dirs) assert.ok(Math.abs(Math.hypot(...dir) - 1) < 1e-6);
        assert.ok(Math.abs(Math.hypot(...f.torso) - 1) < 1e-6);
        assert.ok(Math.abs(Math.hypot(...f.head) - 1) < 1e-6);
        assert.ok(f.hip.every(Number.isFinite));
      }
    });
  }
  it("picks a dance by name, otherwise any", () => {
    assert.equal(pickDance("chicken dance karo"), "chicken");
    assert.equal(pickDance("hip hop"), "hiphop");
    assert.ok(DANCES.some((d) => d.id === pickDance("dance karo", () => 0.99)));
  });
  it("brain eases into and out of a dance", () => {
    const b = new RobotBrain({ rng: () => 0.5 });
    b.playDance(load("wave"));
    for (let i = 0; i < 60; i++) b.update(1 / 30);
    assert.ok(b.dance.weight > 0.99);
    assert.ok(b.pose.mouthCurve > 0.5, "smiles while dancing");
    b.stopDance();
    for (let i = 0; i < 60; i++) b.update(1 / 30);
    assert.equal(b.dance.weight, 0);
  });
});

describe("thinking clip", () => {
  it("is valid and neutral", () => {
    const clip = load("thinking");
    assert.ok(isDanceClip(clip));
    assert.equal(clip.mood, "neutral");
    const b = new RobotBrain({ rng: () => 0.5 });
    b.playDance(clip);
    for (let i = 0; i < 60; i++) b.update(1 / 30);
    assert.ok(b.dance.weight > 0.99);
  });
});
