import { test } from "node:test";
import assert from "node:assert/strict";
import { capParts, pantsParts, topParts, SHOE, sneakerParts } from "../lib/studio/garments";
import { CAPS, LOOKS, LOOK_CAPS, LOOK_SHOES, SHOES, capSpec, lookShoe, lookSpec, matchLook, shoeSpec } from "../lib/studio/looks";
import { CATEGORIES, validateSpec } from "../lib/studio/spec";

test("every ready-made look survives validation and builds sound geometry", () => {
  for (const look of LOOKS) {
    const top = lookSpec(look.top), bottom = lookSpec(look.bottom);
    assert.deepEqual(validateSpec(top), top, look.id);
    assert.deepEqual(validateSpec(bottom), bottom, look.id);
    for (const p of [...topParts(top), ...pantsParts(bottom)]) {
      assert.ok(p.pos.every(Number.isFinite), `${look.id} ${p.name}`);
      assert.ok(Math.max(...p.idx) < p.pos.length / 3, `${look.id} ${p.name}`);
    }
  }
});

test("each look is found from its own sentence", () => {
  for (const look of LOOKS) assert.equal(matchLook(look.prompt)?.id, look.id);
  assert.equal(matchLook("red sneaker"), undefined);
});

test("every cap is a valid spec that sits on the head and hides the headband", () => {
  for (const x of CAPS) {
    assert.deepEqual(validateSpec(capSpec(x)), capSpec(x), x.id);
    const parts = capParts(capSpec(x));
    for (const p of parts) {
      assert.equal(p.node, "SAMZ_HeadPivot");
      assert.ok(p.pos.every(Number.isFinite), p.name);
      assert.ok(Math.max(...p.idx) < p.pos.length / 3, p.name);
      for (let i = 1; i < p.pos.length; i += 3) assert.ok(p.pos[i] > 1.2 && p.pos[i] < 2.15, `${p.name} ${p.pos[i]}`);
    }
    assert.ok(parts.some((p) => p.hide?.includes("SAMZ_Headband")));
  }
  for (const id of Object.values(LOOK_CAPS)) assert.ok(CAPS.some((c) => c.id === id), id);
});

test("only footwear, clothing and caps are offered", () => {
  assert.deepEqual(CATEGORIES.map((c) => c.id), ["sneaker", "hoodie", "jacket", "tshirt", "pants", "cap"]);
});

test("the SAMZ sneakers are sound geometry that sits under the trouser hem", () => {
  const parts = sneakerParts(shoeSpec(lookShoe("samz-blue")));
  for (const p of parts) {
    assert.ok(p.pos.every(Number.isFinite), p.name);
    assert.ok(Math.max(...p.idx) < p.pos.length / 3, p.name);
    for (let i = 1; i < p.pos.length; i += 3) assert.ok(p.pos[i] >= SHOE.bottom - 0.03 && p.pos[i] < -0.2, p.name);
  }
  assert.deepEqual([...new Set(parts.map((p) => p.node))].sort(), ["SAMZ_KneeL", "SAMZ_KneeR"]);
});

test("every look has matching shoes, and every shoe is a valid sneaker", () => {
  for (const look of LOOKS) assert.equal(lookShoe(look.id).id, LOOK_SHOES[look.id], look.id);
  for (const x of SHOES) assert.deepEqual(validateSpec(shoeSpec(x)), shoeSpec(x), x.id);
});
