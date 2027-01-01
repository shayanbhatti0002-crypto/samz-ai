import { test } from "node:test";
import assert from "node:assert/strict";
import { isSlapCommand, slapKick, slapLine, SLAP_LINES, swipeSlap } from "../lib/robot/slap";
import { RobotBrain } from "../lib/robot/brain";

test("only a quick sideways swipe or a short slap command counts", () => {
  assert.equal(swipeSlap(80, 10, 150), 1);
  assert.equal(swipeSlap(-80, 10, 150), -1);
  assert.equal(swipeSlap(10, 2, 100), 0);
  assert.equal(swipeSlap(40, 90, 150), 0);
  assert.equal(swipeSlap(120, 0, 900), 0);
  for (const t of ["slap", "thappar maar", "ek chamat"]) assert.ok(isSlapCommand(t), t);
  for (const t of ["slap kya hota hai", "thappar mat maro", "mujhe gana sunao"]) assert.ok(!isSlapCommand(t), t);
});

test("the head is knocked aside in the swipe's direction and settles again", () => {
  const b = new RobotBrain({ rng: () => 0.2 });
  b.update(0.05);
  b.slap(1);
  b.update(0.05); b.update(0.03);
  assert.ok(b.pose.headYaw > 0.4, `${b.pose.headYaw}`);
  for (let i = 0; i < 40; i++) b.update(0.05);
  assert.ok(Math.abs(b.pose.headYaw) < 0.2);
  assert.equal(slapKick(2), 0);
  assert.equal(slapLine(9, () => 0), SLAP_LINES[2][0]);
});
