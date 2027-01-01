import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spokenText, writeInRoman } from "../lib/client/heard";

describe("speech result", () => {
  it("drops made-up noise segments and keeps real speech", () => {
    const h = { text: "gaana sunao Thank you.", segments: [{ text: " gaana sunao", no_speech_prob: 0.02, avg_logprob: -0.2 }, { text: " Thank you.", no_speech_prob: 0.9, avg_logprob: -0.9 }] };
    assert.equal(spokenText(h), "gaana sunao");
    assert.equal(spokenText({ text: " hello " }), "hello");
  });
  it("romanizes only Urdu-family speech", () => {
    assert.ok(writeInRoman("Urdu") && writeInRoman("Hindi") && writeInRoman(null));
    assert.ok(!writeInRoman("Arabic") && !writeInRoman("English"));
  });
});
