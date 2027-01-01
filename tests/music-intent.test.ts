import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseSoulCommand } from "../lib/music/intent";

const r = () => 0;
describe("soul commands", () => {
  it("play requests", () => {
    const c = parseSoulCommand("Billo Atif Aslam ka gana chalao", r);
    assert.equal(c.type, "play");
    if (c.type === "play") assert.equal(c.query, "billo atif aslam");
    const e = parseSoulCommand("play despacito", r);
    assert.equal(e.type, "play");
    if (e.type === "play") assert.equal(e.query, "despacito");
    assert.equal(parseSoulCommand("mujhe ek gana sunao", r).type, "ask-song");
    assert.equal(parseSoulCommand("song suno", r).type, "ask-song");
    const k = parseSoulCommand("Tum hi ho song suno", r);
    assert.equal(k.type, "play");
    if (k.type === "play") assert.equal(k.query, "tum hi ho");
  });
  it("stop and dance", () => {
    assert.equal(parseSoulCommand("gana band karo", r).type, "stop-music");
    assert.equal(parseSoulCommand("stop", r).type, "stop-music");
    assert.equal(parseSoulCommand("chicken dance karo", r).type, "dance");
    assert.equal(parseSoulCommand("dance band karo", r).type, "stop-dance");
  });
  it("normal talk is left to the AI", () => {
    for (const s of ["Aap kaise hain?", "Mujhe motivate karo", "Koi mazedar baat batao", "Aaj ka din mushkil tha", "mujhe kahani sunao", "suno meri baat"]) assert.equal(parseSoulCommand(s, r).type, "none", s);
  });
});

import { extractPlayTag, stripMeta } from "../lib/ai/soultalk";
describe("title + suno and AI play tag", () => {
  it("accepts a short title with suno, not ordinary talk", () => {
    const c = parseSoulCommand("Tere Bina Atif Aslam suno bs ab", () => 0);
    assert.equal(c.type, "play");
    if (c.type === "play") assert.equal(c.query, "tere bina atif aslam");
    assert.equal(parseSoulCommand("suno meri baat", () => 0).type, "none");
    assert.equal(parseSoulCommand("suno aap kaisay hain", () => 0).type, "none");
  });
  it("play tag is extracted and hidden", () => {
    const t = 'Ji zaroor, abhi chalata hoon! [[play:"Tere Bina Atif Aslam"]]';
    assert.equal(extractPlayTag(t), "Tere Bina Atif Aslam");
    assert.equal(stripMeta(t), "Ji zaroor, abhi chalata hoon!");
    assert.equal(stripMeta('Ji! [[play:"Tere Bi'), "Ji!");
  });
});
