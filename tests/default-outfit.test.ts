import { test } from "node:test";
import assert from "node:assert/strict";
import { dressedOrDefault, parseWardrobe } from "../lib/studio/wardrobe";

test("with nothing saved SAMZ wears the blue jacket outfit", () => {
  for (const saved of [null, parseWardrobe(JSON.stringify({ items: {}, worn: {} }))]) {
    const w = dressedOrDefault(saved);
    assert.deepEqual(Object.keys(w.worn).sort(), ["bottom", "shoes", "top"]);
    assert.equal(w.items.hoodie?.style, "samz");
  }
});

test("an outfit chosen in the Studio is kept", () => {
  const mine = parseWardrobe(JSON.stringify({ items: { hoodie: { category: "hoodie", style: "zip" } }, worn: { top: "hoodie" } }));
  assert.equal(dressedOrDefault(mine), mine);
});
