import test from "node:test";
import assert from "node:assert/strict";
import { acceptCorrection, fixRequestWords } from "../lib/ai/spelling";
import { isImageRequestText } from "../lib/ai/intent";

test("a mistyped picture request is still recognised", () => {
  assert.equal(fixRequestWords("creat a picutre of jinna"), "create a picture of jinna");
  assert.ok(isImageRequestText(fixRequestWords("creat a picutre of jinna")));
});

test("only a believable spelling fix is accepted", () => {
  assert.equal(acceptCorrection("picture of mohamad ali jina", '"picture of Muhammad Ali Jinnah"'), "picture of Muhammad Ali Jinnah");
  assert.equal(acceptCorrection("picture of jina", "Sure! Here is a long explanation of who Muhammad Ali Jinnah was and why"), "picture of jina");
  assert.equal(acceptCorrection("picture of jina", ""), "picture of jina");
});
