import test from "node:test";
import assert from "node:assert/strict";
import { chatPictureIndex, chatPictures } from "../lib/client/chat-pictures";

test("chat pictures come newest first, made and attached alike", () => {
  const found = chatPictures([
    { attachments: [{ kind: "image", mime: "image/png", data: "a" }, { kind: "pdf", mime: "application/pdf", data: "x" }] },
    { images: [{ mime: "image/jpeg", data: "b" }] },
  ]);
  assert.deepEqual(found.map((p) => p.data), ["b", "a"]);
});

test("only 'chat picture' lines reuse a picture", () => {
  assert.equal(chatPictureIndex("chat picture"), 0);
  assert.equal(chatPictureIndex("Chat Picture 2"), 1);
  assert.equal(chatPictureIndex("a chat picture of a robot"), -1);
});
