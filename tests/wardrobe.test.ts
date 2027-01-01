import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWardrobe } from "../lib/studio/wardrobe";

test("saved outfit is restored, and hostile values are dropped", () => {
  const w = parseWardrobe(JSON.stringify({ items: { hoodie: { category: "hoodie", style: "zip" } }, worn: { top: "hoodie", head: "sneaker" }, active: "nope", logo: "http://x/y.png", ai: "data:image/png;base64,AA==" }))!;
  assert.deepEqual(w.worn, { top: "hoodie", shoes: "sneaker" });
  assert.equal(w.items.hoodie?.style, "zip");
  assert.equal(w.active, "sneaker");
  assert.equal(w.logo, null);
  assert.equal(w.ai, "data:image/png;base64,AA==");
  assert.equal(parseWardrobe("{broken"), null);
});
