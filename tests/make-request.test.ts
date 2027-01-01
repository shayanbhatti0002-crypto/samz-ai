import { test } from "node:test";
import assert from "node:assert/strict";
import { isMakeRequest } from "../lib/ai/make-request";

test("jobs spoken in SoulTalk go to the chat", () => {
  for (const t of ["ek billi ki picture bana do", "create a cat picture", "is ka pdf bana do", "marks ki excel file banao", "snake game banao", "leave application likh do", "5 slides ki presentation bana do", "internet pe search karo ke K2 kitna uncha hai", "ye sawal solve kar do", "computer network detail mein samjhao"]) assert.ok(isMakeRequest(t), t);
});

test("ordinary talk stays in SoulTalk", () => {
  for (const t of ["kya haal hai", "aaj ka din thoda mushkil tha", "chai kaise banate hain", "pdf kya hai", "koi mazedar baat batao", "tum bohat achay ho"]) assert.ok(!isMakeRequest(t), t);
});
