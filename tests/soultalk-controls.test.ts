import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSoulCommand } from "../lib/music/intent";
import { needsRoman, romanize } from "../lib/client/romanize";
import { turnStep } from "../lib/client/recorder";
import { DANCES, isDanceClip, mixClips, namedDance } from "../lib/robot/dance";

const seek = (t: string) => parseSoulCommand(t, Math.random, { musicPlaying: true });

test("any number of seconds moves the playing song", () => {
  assert.deepEqual(seek("ye song 5 sec agy kro"), { type: "seek", seconds: 5 });
  assert.deepEqual(seek("5 peeche"), { type: "seek", seconds: -5 });
  assert.deepEqual(seek("song 20sec peche karo"), { type: "seek", seconds: -20 });
  assert.deepEqual(seek("10 second forward"), { type: "seek", seconds: 10 });
  assert.deepEqual(seek("1 minute aage kro"), { type: "seek", seconds: 60 });
  assert.equal(seek("agla gana").type, "next-song");
  assert.notEqual(parseSoulCommand("5 sec agy kro").type, "seek");
  assert.notEqual(seek("mujhe 5 baje se pehle uthana").type, "seek");
});

test("only non-Latin speech is sent to be romanized, and failures keep the original", async () => {
  assert.equal(needsRoman("play a song"), false);
  assert.equal(needsRoman("آپ کیسے ہیں"), true);
  const ok = (async () => new Response(JSON.stringify({ text: "aap kaise hain" }))) as unknown as typeof fetch;
  const bad = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
  assert.equal(await romanize("آپ کیسے ہیں", ok), "aap kaise hain");
  assert.equal(await romanize("آپ", bad), "آپ");
  assert.equal(await romanize("hello", bad), "hello");
});

test("the dance medley uses every clip and stays a valid clip", () => {
  const clips = DANCES.map((d) => JSON.parse(readFileSync(`public/dances/${d.id}.json`, "utf8")));
  const mix = mixClips(clips);
  assert.ok(isDanceClip(mix));
  assert.equal(mix.data.length, mix.frames * mix.stride);
  assert.ok(mix.data.every(Number.isFinite));
  assert.equal(namedDance("dance karo"), null);
  assert.equal(namedDance("chicken dance karo"), "chicken");
});

test("a spoken turn ends after a pause, or gives up when nobody talks", () => {
  let s = { heard: false, quietMs: 0, totalMs: 0 };
  const run = (level: number, ms: number) => { let done = false; for (let t = 0; t < ms; t += 100) { const n = turnStep(s, level, 100); s = n.state; done = n.done; if (done) break; } return done; };
  assert.equal(run(0.001, 3000), false);
  assert.equal(run(0.2, 1500), false);
  assert.equal(run(0.001, 1500), false);
  assert.equal(run(0.001, 200), true);
  s = { heard: false, quietMs: 0, totalMs: 0 };
  assert.equal(run(0.001, 8000), true);
});
