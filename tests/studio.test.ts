import { test } from "node:test";
import assert from "node:assert/strict";
import { BODY, torsoRing, torsoFrontZ, tubeRadius } from "../lib/studio/fit";
import { CATEGORIES, defaultSpec, extractJsonObject, specFromBrief, validateSpec } from "../lib/studio/spec";

test("every category has a valid default spec that survives validation unchanged", () => {
  for (const c of CATEGORIES) {
    const d = defaultSpec(c.id);
    assert.deepEqual(validateSpec(d), d, c.id);
    assert.ok(c.styles.length >= 1 && c.params.every((p) => p.def >= 0 && p.def <= 1));
  }
});

test("validateSpec clamps and rejects hostile or garbage input", () => {
  const s = validateSpec({ category: "hoodie", style: "nope", colors: { primary: "red", secondary: "#ABCDEF" }, size: { w: 99, h: -4 }, params: { fit: 7, bogus: 1 }, text: { content: "x".repeat(99) + "\u0000", font: "comic" }, material: "lava", pattern: 5, logo: { scale: 50 } });
  assert.equal(s.style, "classic");
  assert.equal(s.colors.primary, "#f4f7ff");
  assert.equal(s.colors.secondary, "#abcdef");
  assert.equal(s.size.w, 1.5); assert.equal(s.size.h, 0.6);
  assert.equal(s.params.fit, 1); assert.ok(!("bogus" in s.params));
  assert.equal(s.text.content.length, 24); assert.equal(s.text.font, "display");
  assert.equal(s.material, "fabric"); assert.equal(s.pattern, "none"); assert.equal(s.logo.scale, 1.8);
  assert.equal(validateSpec(null).category, "sneaker");
  assert.equal(validateSpec("<script>").category, "sneaker");
});

test("brief parser understands category, style, colours, material, pattern and quoted text", () => {
  const s = specFromBrief('electric blue high-top sneaker with white stripes, leather, text "NOVA"');
  assert.equal(s.category, "sneaker"); assert.equal(s.style, "high");
  assert.equal(s.material, "leather"); assert.equal(s.pattern, "stripes");
  assert.equal(s.colors.primary, "#2f7bff"); assert.equal(s.text.content, "NOVA");
  assert.equal(specFromBrief("black cropped hoodie").style, "crop");
  assert.equal(specFromBrief("something vague", "pants").category, "pants");
});

test("extractJsonObject finds JSON inside prose and fences, and survives braces in strings", () => {
  assert.deepEqual(extractJsonObject('Sure!\n```json\n{"a":{"b":"}"},"c":1}\n```'), { a: { b: "}" }, c: 1 });
  assert.equal(extractJsonObject("no json"), null);
  assert.equal(extractJsonObject("{broken"), null);
});

test("garment shells fit: with positive ease every ring point lies outside the body at the same height and angle", () => {
  for (let y = -1.95; y <= 0.0; y += 0.05) {
    for (let k = 0; k < 64; k++) {
      const th = (k / 64) * Math.PI * 2;
      const [bx, bz] = torsoRing(y, th, 0);
      const [gx, gz] = torsoRing(y, th, 0.05);
      assert.ok(Math.hypot(gx, gz) > Math.hypot(bx, bz) - 1e-9, `y=${y} th=${th}`);
    }
  }
});

test("torso measurements match the constants in rig.ts (guards against drift)", async () => {
  // rig.ts imports three; load only the pure function by reading the source and evaluating it.
  const fs = await import("node:fs");
  const src = fs.readFileSync(new URL("../lib/robot/rig.ts", import.meta.url), "utf8");
  const m = /export const TORSO = (\{[^}]*\})/.exec(src);
  assert.ok(m, "TORSO const not found");
  const T = new Function(`return ${m![1]}`)();
  for (const k of Object.keys(BODY.torso) as Array<keyof typeof BODY.torso>) assert.equal((T as any)[k], BODY.torso[k], `TORSO.${k} changed in rig.ts`);
  const sh = /export const SHOULDER = (\{[^}]*\})/.exec(src);
  const S = new Function(`return ${sh![1]}`)();
  assert.equal(S.x, BODY.shoulder.x); assert.equal(S.y, BODY.shoulder.y);
});

test("chest logo anchor sits on the front surface and tubes clear the limbs", () => {
  assert.ok(torsoFrontZ(-0.6) > 0.5 && torsoFrontZ(-0.6) < BODY.torso.sz);
  assert.ok(tubeRadius(BODY.upperArm.r, 0.05) > BODY.upperArm.r);
  assert.ok(tubeRadius(BODY.thigh.r, 0.05) > BODY.thigh.r);
});
