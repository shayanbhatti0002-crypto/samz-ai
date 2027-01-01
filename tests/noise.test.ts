import { test } from "node:test";
import assert from "node:assert/strict";
import { turnStep, type SilenceState } from "../lib/client/recorder";

const run = (levels: number[]) => {
  let state: SilenceState = { heard: false, quietMs: 0, totalMs: 0 };
  for (let i = 0; i < levels.length; i++) {
    const next = turnStep(state, levels[i], 50);
    state = next.state;
    if (next.done) return { ms: (i + 1) * 50, heard: state.heard };
  }
  return { ms: Infinity, heard: state.heard };
};

test("a sentence in a noisy room ends soon after the voice stops", () => {
  const noise = Array(100).fill(0.02); // 5 s of fan
  const speech = Array.from({ length: 60 }, (_, i) => (i % 8 < 6 ? 0.12 : 0.025));
  const r = run([...noise, ...speech, ...Array(100).fill(0.02)]);
  assert.ok(r.heard);
  assert.ok(r.ms >= 8000 && r.ms <= 10_500, String(r.ms));
});

test("quiet speech in a quiet room is still heard", () => {
  const r = run([...Array(20).fill(0.002), ...Array.from({ length: 40 }, (_, i) => (i % 8 < 6 ? 0.02 : 0.004)), ...Array(60).fill(0.002)]);
  assert.ok(r.heard);
  assert.ok(r.ms >= 4500 && r.ms <= 5000, String(r.ms));
});

test("a long sentence spoken at once is not cut off", () => {
  const r = run([...Array.from({ length: 200 }, (_, i) => (i % 10 < 8 ? 0.1 : 0.02)), ...Array(60).fill(0.005)]);
  assert.ok(r.heard);
  assert.ok(r.ms >= 11_000, String(r.ms));
});
