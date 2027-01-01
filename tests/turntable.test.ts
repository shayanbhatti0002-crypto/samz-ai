import { test } from "node:test";
import assert from "node:assert/strict";
import { isTurnDrag, turnBy, turntable } from "../lib/robot/turntable.ts";
import { cursorFlick } from "../lib/robot/slap";

test("the turntable only moves when dragged, both ways", () => {
  assert.equal(turntable.yaw, 0);
  turnBy(100);
  assert.ok(turntable.yaw > 0);
  turnBy(-200);
  assert.ok(turntable.yaw < 0);
});

test("a low drag or a long drag turns; a quick swipe over SAMZ does not", () => {
  assert.equal(isTurnDrag(450, 500, 100), true);
  assert.equal(isTurnDrag(200, 500, 100), false);
  assert.equal(isTurnDrag(200, 500, 600), true);
});

test("a fast mouse flick across SAMZ is a slap; other moves are not", () => {
  const p = (x: number, y = 100) => ({ x, y, t: 0 });
  assert.equal(cursorFlick([p(100), p(300)], 200), 1);
  assert.equal(cursorFlick([p(300), p(100)], 200), -1);
  assert.equal(cursorFlick([p(10), p(150)], 200), 0); // never reaches him
  assert.equal(cursorFlick([p(180), p(220)], 200), 0); // too small
  assert.equal(cursorFlick([p(140, 0), p(260, 200)], 200), 0); // mostly downwards
});
