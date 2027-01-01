/** Ready-made outfits: one tap in the Studio (or the same sentence in "Design with AI") dresses the character. Pure data. */
import { defaultSpec, type Category, type PatternId, type ProductSpec } from "./spec";

interface Piece { category: Category; style: string; name: string; color: string; trim: string; pattern?: PatternId; fit?: number; accent?: string; second?: string; glow?: boolean }
export interface Look { id: string; label: string; prompt: string; keys: string[]; top: Piece; bottom: Piece }

const top = (category: Category, style: string, name: string, color: string, trim: string, pattern?: PatternId): Piece => ({ category, style, name, color, trim, pattern });
const pants = (style: string, name: string, color: string, trim: string, pattern?: PatternId): Piece => ({ category: "pants", style, name, color, trim, pattern });

/** A shelf outfit: a sporty top (main colour, stripe colour, thin line colour) over cargo joggers. */
function street(id: string, label: string, prompt: string, keys: string[], category: Category, style: string, color: string, second: string, trim: string, accent: string, legs: string, pattern?: PatternId): Look {
  return {
    id, label, prompt, keys,
    top: { category, style, name: label, color, second, trim, accent: style === "slash" ? accent : trim, pattern },
    bottom: pants("cargojog", "Cargo joggers", legs, legs === "#e9ecf3" ? "#b9c0cf" : "#3a4466"),
  };
}

export const LOOKS: Look[] = [
  { id: "samz-blue", label: "SAMZ blue hoodie", prompt: "Wear the SAMZ blue hoodie with white sleeves and navy trousers.", keys: ["samz", "hoodie"],
    top: { category: "hoodie", style: "samz", name: "SAMZ blue hoodie", color: "#0a52f8", trim: "#f4f7ff", accent: "#2f9bff", glow: true }, bottom: { ...pants("slim", "Navy slim trousers", "#111a38", "#2b3a6b"), accent: "#35b4ff", glow: true } },
  { id: "black-cargo", label: "Black tee + beige cargo", prompt: "Wear a premium black oversized T-shirt with beige baggy cargo pants.", keys: ["black", "oversized", "cargo"],
    top: { ...top("tshirt", "oversized", "Black oversized tee", "#15161b", "#2a2c34"), accent: "#c9b48f" }, bottom: pants("cargo", "Beige baggy cargo", "#c9b48f", "#a58f6b") },
  { id: "white-wide", label: "White tee + blue wide jeans", prompt: "Wear a white fitted T-shirt with light blue wide-leg jeans.", keys: ["white", "fitted", "wide"],
    top: { ...top("tshirt", "fitted", "White fitted tee", "#f3f4f6", "#d5d8de"), accent: "#0a52f8" }, bottom: pants("wide", "Light blue wide jeans", "#8fb3d9", "#d2b48c", "denim") },
  { id: "navy-polo", label: "Navy polo + black trousers", prompt: "Wear a luxury navy blue polo shirt with slim-fit black trousers.", keys: ["navy", "polo"],
    top: { ...top("tshirt", "polo", "Navy polo", "#16254c", "#24396b"), accent: "#e8eefc" }, bottom: pants("slim", "Black slim trousers", "#14151a", "#33353d") },
  { id: "grey-hoodie", label: "Grey hoodie + black jeans", prompt: "Wear a stylish grey oversized hoodie with black baggy jeans.", keys: ["grey", "hoodie", "baggy jeans"],
    top: { ...top("hoodie", "oversized", "Grey oversized hoodie", "#8b8f98", "#72767f"), accent: "#2f7bff" }, bottom: pants("baggy", "Black baggy jeans", "#1b1c21", "#55575f", "denim") },
  { id: "linen", label: "Beige linen + white trousers", prompt: "Wear a premium beige linen shirt with white straight-fit trousers.", keys: ["beige", "linen"],
    top: top("tshirt", "shirt", "Beige linen shirt", "#d6c4a1", "#b39f7a", "linen"), bottom: pants("straight", "White straight trousers", "#eef0f2", "#c6cad1") },
  { id: "maroon", label: "Maroon tee + light grey baggy", prompt: "Wear a dark maroon oversized T-shirt with light grey baggy pants.", keys: ["maroon", "oversized"],
    top: { ...top("tshirt", "oversized", "Maroon oversized tee", "#5a1626", "#76263a"), accent: "#e7c9a0" }, bottom: pants("baggy", "Light grey baggy pants", "#c3c7ce", "#9da2ab") },
  { id: "sky-shirt", label: "Sky blue shirt + dark jeans", prompt: "Wear a stylish sky blue casual shirt with dark blue straight-fit jeans.", keys: ["sky blue", "shirt"],
    top: top("tshirt", "shirt", "Sky blue shirt", "#9cccf0", "#6fa3cc"), bottom: pants("straight", "Dark blue jeans", "#1e3156", "#c49a5c", "denim") },
  { id: "winter-coat", label: "Black winter coat", prompt: "Wear a luxurious long black winter coat with a premium tailored fit, paired with a stylish black turtleneck shirt and elegant slim-fit black trousers.", keys: ["coat", "turtleneck"],
    top: top("jacket", "coat", "Long black coat", "#17181d", "#3a3c45"), bottom: pants("slim", "Black slim trousers", "#101116", "#2e3038") },
  // the store collection: the same pieces that hang on the Studio's shelves
  street("white-street", "White + blue hoodie", "Wear the white street hoodie with blue stripes and black cargo joggers.", ["white street hoodie"], "hoodie", "street", "#f4f6fb", "#0a52f8", "#2f9bff", "#2f9bff", "#17181f"),
  street("black-street", "Black + blue hoodie", "Wear the black street hoodie with blue stripes and white cargo joggers.", ["black street hoodie"], "hoodie", "street", "#14161e", "#0a52f8", "#f4f7ff", "#2f9bff", "#e9ecf3"),
  street("royal-street", "Royal blue hoodie", "Wear the royal street hoodie with white sleeves and navy cargo joggers.", ["royal street hoodie"], "hoodie", "street", "#0a52f8", "#f4f7ff", "#f4f7ff", "#f4f7ff", "#16254c"),
  street("white-slash", "White stripe tee", "Wear the white stripe tee with navy cargo joggers.", ["white stripe tee"], "tshirt", "slash", "#f4f6fb", "#0a52f8", "#0a1a5c", "#0a52f8", "#1c3566"),
  street("black-slash", "Black stripe tee", "Wear the black stripe tee with black cargo joggers.", ["black stripe tee"], "tshirt", "slash", "#111319", "#0a52f8", "#2f9bff", "#2f9bff", "#17181f"),
  street("blue-check", "Blue check shirt", "Wear the blue check shirt over a white tee with black cargo joggers.", ["check", "shirt"], "tshirt", "flannel", "#1456e8", "#08184a", "#f4f6fb", "#08184a", "#17181f", "plaid"),
];

export function lookSpec(p: Piece): ProductSpec {
  const d = defaultSpec(p.category);
  const turtleneck = p.style === "coat";
  return {
    ...d,
    style: p.style,
    name: p.name,
    colors: { primary: p.color, secondary: turtleneck ? "#0c0d11" : p.style === "samz" ? "#0636c0" : (p.second ?? p.trim), accent: turtleneck ? "#55575f" : (p.accent ?? p.trim), trim: turtleneck ? "#34363f" : p.trim },
    material: "fabric",
    pattern: p.pattern ?? "none",
    glow: p.glow ?? false,
    text: { ...d.text, content: "" },
    logo: { ...d.logo, show: false },
  };
}

/** Sneakers offered in the Looks tab: upper, side stripes and toe, laces and light, sole. */
export interface Shoe { id: string; label: string; style: string; upper: string; side: string; accent: string; sole: string; glow?: boolean }
const shoe = (id: string, label: string, style: string, upper: string, side: string, accent: string, sole: string, glow?: boolean): Shoe => ({ id, label, style, upper, side, accent, sole, glow });
export const SHOES: Shoe[] = [
  shoe("samz", "SAMZ blue", "samz", "#f4f7ff", "#0a52f8", "#2f9bff", "#eef2fb", true),
  shoe("white", "Clean white", "samz", "#f5f6f8", "#d3d7de", "#aeb4bf", "#ffffff"),
  shoe("black", "All black", "samz", "#17181d", "#2b2d35", "#50535d", "#101116"),
  shoe("beige", "Sand runner", "samz", "#d8c7a6", "#a88f68", "#f3ead8", "#f1ece1"),
  shoe("red", "Red high-top", "high", "#f3f4f6", "#d6293e", "#d6293e", "#ffffff"),
  shoe("royal", "Royal blue", "samz", "#0a52f8", "#f4f7ff", "#9fd0ff", "#ffffff"),
  shoe("night", "Black + blue", "samz", "#15161d", "#0a52f8", "#2f9bff", "#f4f7ff"),
  shoe("ice", "White + blue", "samz", "#f7f9ff", "#2f7bff", "#0a52f8", "#ffffff"),
  shoe("boot", "Black boot", "boot", "#1a1a1f", "#2c2d34", "#6a6d77", "#0c0d10"),
];
/** Which of the sneakers each ready-made outfit comes with. */
export const LOOK_SHOES: Record<string, string> = { "samz-blue": "samz", "black-cargo": "beige", "white-wide": "white", "navy-polo": "white", "grey-hoodie": "black", linen: "beige", maroon: "white", "sky-shirt": "white", "winter-coat": "boot", "white-street": "royal", "black-street": "night", "royal-street": "ice", "white-slash": "ice", "black-slash": "night", "blue-check": "royal" };
export const lookShoe = (id: string): Shoe => SHOES.find((x) => x.id === LOOK_SHOES[id]) ?? SHOES[0];

export function shoeSpec(x: Shoe): ProductSpec {
  const d = defaultSpec("sneaker");
  return {
    ...d,
    style: x.style,
    name: x.label,
    colors: { primary: x.upper, secondary: x.side, accent: x.accent, trim: x.sole },
    material: "leather",
    pattern: "none",
    glow: x.glow ?? false,
    text: { ...d.text, content: "" },
    logo: { ...d.logo, show: false },
  };
}

/** Baseball caps from the store shelf: crown, front panel and brim, under-brim, logo. */
export interface Cap { id: string; label: string; style: string; crown: string; brim: string; under: string; logo: string }
const cap = (id: string, label: string, style: string, crown: string, brim: string, under: string, logo: string): Cap => ({ id, label, style, crown, brim, under, logo });
export const CAPS: Cap[] = [
  cap("blue", "SAMZ blue", "baseball", "#0a52f8", "#0a52f8", "#08297a", "#ffffff"),
  cap("black", "Black", "baseball", "#15161d", "#15161d", "#2b2d38", "#2f9bff"),
  cap("white", "White", "baseball", "#f4f6fb", "#f4f6fb", "#c3cad9", "#0a52f8"),
  cap("duo", "White + blue", "baseball", "#f4f6fb", "#0a52f8", "#08297a", "#ffffff"),
  cap("navy", "Navy flat", "flat", "#16254c", "#16254c", "#2f7bff", "#f4f7ff"),
  cap("red", "Red", "baseball", "#c92a3d", "#15161d", "#2b2d38", "#ffffff"),
];
/** The cap that comes with an outfit (only the store collection brings one). */
export const LOOK_CAPS: Record<string, string> = { "white-street": "duo", "black-street": "black", "royal-street": "blue", "white-slash": "white", "black-slash": "black", "blue-check": "blue" };
export function capSpec(x: Cap): ProductSpec {
  const d = defaultSpec("cap");
  return { ...d, style: x.style, name: `${x.label} cap`, colors: { primary: x.crown, secondary: x.brim, accent: x.logo, trim: x.under }, material: "fabric", pattern: "none", glow: false, text: { ...d.text, content: "" }, logo: { ...d.logo, show: false } };
}

/** The look a typed sentence asks for, if it names one (all of its key words appear). */
export function matchLook(text: string): Look | undefined {
  const t = text.toLowerCase().replace(/gray/g, "grey");
  return LOOKS.find((l) => l.keys.every((k) => t.includes(k)));
}
