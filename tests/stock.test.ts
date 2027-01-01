import { test } from "node:test";
import assert from "node:assert/strict";
import { stockQuery } from "../lib/ai/stock-query";

test("the photo search looks for the thing asked for, not the request words", () => {
  assert.equal(stockQuery("Ek picture create kro attractive se car ke"), "car");
  assert.equal(stockQuery("Generate an image: a cricket stadium, high quality, detailed, no text or lettering"), "cricket stadium");
  assert.equal(stockQuery("ek picture banao"), "");
});

test("a web photo is used first only when it clearly shows what was asked", async () => {
  const { wantedWords, isAbout } = await import("../lib/ai/stock-query");
  assert.deepEqual(wantedWords("create a picture of a red car"), ["red", "car"]);
  assert.deepEqual(wantedWords("cartoon cat picture"), []);
  assert.deepEqual(wantedWords("a cat riding a bike"), []);
  assert.ok(isAbout(["red", "car"], { title: "Old red car", tags: [] }));
  assert.ok(!isAbout(["red", "car"], { title: "Red flower", tags: [{ name: "garden" }] }));
});
