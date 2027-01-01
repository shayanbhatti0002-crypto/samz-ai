/**
 * Studio product specification: pure data + validation (no Three.js, no DOM), shared by the browser, the server route and the tests.
 * A ProductSpec is plain JSON, so it can be saved, sent to the AI route, and rebuilt into 3D by products.ts.
 */

export type Category = "sneaker" | "hoodie" | "jacket" | "tshirt" | "pants" | "cap";
export type MaterialId = "glossy" | "leather" | "suede" | "fabric" | "metallic" | "glass" | "rubber" | "carbon" | "neon";
export type PatternId = "none" | "stripes" | "checker" | "dots" | "camo" | "gradient" | "knit" | "carbon" | "grid" | "denim" | "linen" | "plaid";
export type FontId = "sans" | "serif" | "mono" | "display";
export type Slot = "top" | "bottom" | "shoes" | "head";

export interface CategoryInfo {
  id: Category;
  label: string;
  group: "Footwear" | "Apparel";
  /** Where it mounts on the character. */
  slot: Slot;
  styles: Array<{ id: string; label: string }>;
  /** Category-specific proportion sliders, each 0..1. */
  params: Array<{ id: string; label: string; def: number }>;
}

export const CATEGORIES: CategoryInfo[] = [
  { id: "sneaker", label: "Sneakers", group: "Footwear", slot: "shoes", styles: [{ id: "low", label: "Low-top" }, { id: "high", label: "High-top" }, { id: "runner", label: "Runner" }, { id: "boot", label: "Boot" }, { id: "samz", label: "SAMZ" }], params: [{ id: "sole", label: "Sole thickness", def: 0.5 }, { id: "toe", label: "Toe box", def: 0.5 }, { id: "laces", label: "Lace tension", def: 0.5 }] },
  { id: "hoodie", label: "Hoodie", group: "Apparel", slot: "top", styles: [{ id: "classic", label: "Classic" }, { id: "zip", label: "Zip-up" }, { id: "crop", label: "Cropped" }, { id: "oversized", label: "Oversized" }, { id: "samz", label: "SAMZ jacket" }, { id: "street", label: "Street" }], params: [{ id: "fit", label: "Fit (slim to loose)", def: 0.5 }, { id: "length", label: "Length", def: 0.5 }, { id: "hood", label: "Hood size", def: 0.5 }] },
  { id: "jacket", label: "Jacket", group: "Apparel", slot: "top", styles: [{ id: "bomber", label: "Bomber" }, { id: "puffer", label: "Puffer" }, { id: "varsity", label: "Varsity" }, { id: "coat", label: "Long coat" }], params: [{ id: "fit", label: "Fit (slim to loose)", def: 0.5 }, { id: "length", label: "Length", def: 0.5 }, { id: "collar", label: "Collar height", def: 0.5 }] },
  { id: "tshirt", label: "T-shirt & shirt", group: "Apparel", slot: "top", styles: [{ id: "crew", label: "Crew" }, { id: "oversized", label: "Oversized" }, { id: "fitted", label: "Fitted" }, { id: "polo", label: "Polo" }, { id: "shirt", label: "Button shirt" }, { id: "slash", label: "Sport stripe" }, { id: "flannel", label: "Check overshirt" }], params: [{ id: "fit", label: "Fit (slim to loose)", def: 0.4 }, { id: "length", label: "Length", def: 0.5 }] },
  { id: "pants", label: "Pants", group: "Apparel", slot: "bottom", styles: [{ id: "joggers", label: "Joggers" }, { id: "straight", label: "Straight" }, { id: "shorts", label: "Shorts" }, { id: "slim", label: "Slim" }, { id: "wide", label: "Wide-leg" }, { id: "baggy", label: "Baggy" }, { id: "cargo", label: "Cargo" }, { id: "cargojog", label: "Cargo jogger" }], params: [{ id: "fit", label: "Fit (slim to loose)", def: 0.5 }, { id: "length", label: "Length", def: 0.7 }, { id: "waist", label: "Waistband", def: 0.5 }] },
  { id: "cap", label: "Cap", group: "Apparel", slot: "head", styles: [{ id: "baseball", label: "Curved brim" }, { id: "flat", label: "Flat brim" }], params: [] },
];

export const MATERIALS: Array<{ id: MaterialId; label: string }> = [
  { id: "glossy", label: "Glossy clearcoat" }, { id: "leather", label: "Leather" }, { id: "suede", label: "Suede" }, { id: "fabric", label: "Fabric" },
  { id: "metallic", label: "Metallic" }, { id: "glass", label: "Glass" }, { id: "rubber", label: "Rubber" }, { id: "carbon", label: "Carbon fibre" }, { id: "neon", label: "Neon glow" },
];
export const PATTERNS: Array<{ id: PatternId; label: string }> = [
  { id: "none", label: "Solid" }, { id: "stripes", label: "Stripes" }, { id: "checker", label: "Checker" }, { id: "dots", label: "Dots" }, { id: "camo", label: "Camo" },
  { id: "gradient", label: "Gradient" }, { id: "knit", label: "Knit" }, { id: "carbon", label: "Carbon weave" }, { id: "grid", label: "Tech grid" }, { id: "denim", label: "Denim" }, { id: "linen", label: "Linen" }, { id: "plaid", label: "Plaid" },
];
export const FONTS: Array<{ id: FontId; label: string }> = [{ id: "sans", label: "Modern sans" }, { id: "serif", label: "Luxury serif" }, { id: "mono", label: "Tech mono" }, { id: "display", label: "Bold display" }];

export interface ProductSpec {
  category: Category;
  style: string;
  name: string;
  colors: { primary: string; secondary: string; accent: string; trim: string };
  material: MaterialId;
  pattern: PatternId;
  patternScale: number; // 0.3..3
  glow: boolean; // neon-blue glowing edges
  size: { w: number; h: number; d: number }; // 0.6..1.5 multipliers
  params: Record<string, number>; // 0..1, ids from CATEGORIES[].params
  text: { content: string; color: string; font: FontId };
  logo: { show: boolean; scale: number }; // the image itself lives outside the spec
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const hex = (v: unknown, d: string) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : d);
export const categoryInfo = (c: Category) => CATEGORIES.find((x) => x.id === c)!;

export function defaultSpec(category: Category): ProductSpec {
  const info = categoryInfo(category);
  const apparel = info.group === "Apparel";
  return {
    category,
    style: info.styles[0].id,
    name: info.label,
    colors: { primary: apparel ? "#f4f7ff" : "#ffffff", secondary: "#1f4fff", accent: "#22e5ff", trim: "#0a1230" },
    material: apparel ? "fabric" : "glossy",
    pattern: "none",
    patternScale: 1,
    glow: true,
    size: { w: 1, h: 1, d: 1 },
    params: Object.fromEntries(info.params.map((p) => [p.id, p.def])),
    text: { content: "SAMZ", color: "#1f4fff", font: "display" },
    logo: { show: true, scale: 1 },
  };
}

/** Accepts anything (an AI answer, a saved file) and returns a safe, complete spec. Unknown values fall back to the defaults. */
export function validateSpec(input: unknown, fallbackCategory: Category = "sneaker"): ProductSpec {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, any>;
  const category: Category = CATEGORIES.some((c) => c.id === o.category) ? o.category : fallbackCategory;
  const base = defaultSpec(category);
  const info = categoryInfo(category);
  const c = (o.colors && typeof o.colors === "object" ? o.colors : {}) as Record<string, unknown>;
  const sz = (o.size && typeof o.size === "object" ? o.size : {}) as Record<string, unknown>;
  const pr = (o.params && typeof o.params === "object" ? o.params : {}) as Record<string, unknown>;
  const tx = (o.text && typeof o.text === "object" ? o.text : {}) as Record<string, unknown>;
  const lg = (o.logo && typeof o.logo === "object" ? o.logo : {}) as Record<string, unknown>;
  return {
    category,
    style: info.styles.some((s) => s.id === o.style) ? o.style : base.style,
    name: typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 40) : base.name,
    colors: { primary: hex(c.primary, base.colors.primary), secondary: hex(c.secondary, base.colors.secondary), accent: hex(c.accent, base.colors.accent), trim: hex(c.trim, base.colors.trim) },
    material: MATERIALS.some((m) => m.id === o.material) ? o.material : base.material,
    pattern: PATTERNS.some((p) => p.id === o.pattern) ? o.pattern : base.pattern,
    patternScale: clamp(o.patternScale, 0.3, 3, 1),
    glow: typeof o.glow === "boolean" ? o.glow : base.glow,
    size: { w: clamp(sz.w, 0.6, 1.5, 1), h: clamp(sz.h, 0.6, 1.5, 1), d: clamp(sz.d, 0.6, 1.5, 1) },
    params: Object.fromEntries(info.params.map((p) => [p.id, clamp(pr[p.id], 0, 1, p.def)])),
    text: { content: typeof tx.content === "string" ? tx.content.replace(/[\u0000-\u001f]/g, "").slice(0, 24) : base.text.content, color: hex(tx.color, base.text.color), font: FONTS.some((f) => f.id === tx.font) ? (tx.font as FontId) : base.text.font },
    logo: { show: typeof lg.show === "boolean" ? lg.show : true, scale: clamp(lg.scale, 0.3, 1.8, 1) },
  };
}

// ---------------------------------------------------------------------------------------------
// Brief -> spec without any AI (used when no provider answers, and as a cross-check). Deterministic.
// ---------------------------------------------------------------------------------------------
const COLOR_WORDS: Record<string, string> = {
  white: "#f4f7ff", black: "#0b0f1c", blue: "#1f4fff", "royal blue": "#1f4fff", navy: "#0a1a4d", cyan: "#22e5ff", "electric blue": "#2f7bff", red: "#e5322d", pink: "#ff7ab8",
  green: "#22c55e", yellow: "#ffd23f", orange: "#ff8a1f", purple: "#7c4dff", violet: "#7c4dff", grey: "#8a93a8", gray: "#8a93a8", silver: "#c8d0de", gold: "#d9b24c", beige: "#d8c7a6", brown: "#6b4a32", maroon: "#5a1626", "sky blue": "#9cccf0", "light blue": "#8fb3d9", "dark blue": "#1e3156",
};
const CATEGORY_WORDS: Array<[RegExp, Category]> = [
  [/sneaker|shoe|trainer|kicks|boot/, "sneaker"], [/\bcap\b|\bhat\b/, "cap"], [/hoodie|hoody|sweatshirt/, "hoodie"], [/jacket|bomber|puffer|coat\b|varsity/, "jacket"], [/t-?shirt|tee\b|shirt|polo/, "tshirt"], [/pants|jogger|trouser|jeans|shorts/, "pants"],
];
const MATERIAL_WORDS: Array<[RegExp, MaterialId]> = [[/leather/, "leather"], [/suede/, "suede"], [/metal|chrome|steel/, "metallic"], [/glass|crystal|transparent/, "glass"], [/rubber/, "rubber"], [/carbon/, "carbon"], [/neon|glow/, "neon"], [/cotton|fabric|knit|wool/, "fabric"], [/gloss|shiny|lacquer/, "glossy"]];
const PATTERN_WORDS: Array<[RegExp, PatternId]> = [[/stripe/, "stripes"], [/check/, "checker"], [/dot/, "dots"], [/camo/, "camo"], [/gradient/, "gradient"], [/denim|jeans/, "denim"], [/linen/, "linen"], [/knit/, "knit"], [/carbon/, "carbon"], [/grid/, "grid"]];
const STYLE_WORDS: Record<string, string> = { "high-top": "high", "high top": "high", hightop: "high", runner: "runner", running: "runner", boot: "boot", zip: "zip", crop: "crop", bomber: "bomber", puffer: "puffer", varsity: "varsity", "coat": "coat", polo: "polo", "casual shirt": "shirt", "linen shirt": "shirt", "button": "shirt", fitted: "fitted", oversized: "oversized", shorts: "shorts", jogger: "joggers", cargo: "cargo", wide: "wide", baggy: "baggy", slim: "slim" };

export function specFromBrief(brief: string, fallback: Category = "sneaker"): ProductSpec {
  const t = brief.toLowerCase();
  const cat = CATEGORY_WORDS.find(([re]) => re.test(t))?.[1] ?? fallback;
  const spec = defaultSpec(cat);
  const info = categoryInfo(cat);
  for (const [w, id] of Object.entries(STYLE_WORDS)) if (t.includes(w) && info.styles.some((s) => s.id === id)) { spec.style = id; break; }
  const found: Array<{ i: number; hex: string }> = [];
  for (const [w, h] of Object.entries(COLOR_WORDS)) {
    let from = 0;
    for (;;) {
      const i = t.indexOf(w, from);
      if (i < 0) break;
      if (!found.some((f) => Math.abs(f.i - i) < w.length && f.hex === h) && !found.some((f) => i >= f.i && i < f.i + 12 && f.hex !== h && w.length < 5 && t.slice(f.i, i + w.length).includes(" "))) found.push({ i, hex: h });
      from = i + w.length;
    }
  }
  found.sort((a, b) => a.i - b.i);
  const uniq = [...new Set(found.map((f) => f.hex))];
  if (uniq[0]) spec.colors.primary = uniq[0];
  if (uniq[1]) spec.colors.secondary = uniq[1];
  if (uniq[2]) spec.colors.accent = uniq[2];
  const m = MATERIAL_WORDS.find(([re]) => re.test(t));
  if (m) spec.material = m[1];
  const p = PATTERN_WORDS.find(([re]) => re.test(t));
  if (p) spec.pattern = p[1];
  const quoted = brief.match(/["“']([^"”']{1,24})["”']/);
  if (quoted) spec.text.content = quoted[1];
  spec.glow = !/no glow|without glow/.test(t);
  spec.name = brief.trim().slice(0, 40) || spec.name;
  return validateSpec(spec, cat);
}

/** Pulls the first JSON object out of a model answer (which may be wrapped in prose or code fences). */
export function extractJsonObject(text: string): unknown | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) { try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; } }
  }
  return null;
}
