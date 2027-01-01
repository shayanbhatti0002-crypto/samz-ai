/**
 * The saved Studio session, shared by the Studio (writer) and the chat / SoulTalk robot (reader), so what the character
 * wears in the Studio is what it wears everywhere. Pure data: no Three.js and no React here.
 */
import { LOOKS, lookShoe, lookSpec, shoeSpec } from "./looks";
import { CATEGORIES, validateSpec, type Category, type ProductSpec, type Slot } from "./spec";

const STORE = "samz-studio-v1";
export type Items = Partial<Record<Category, ProductSpec>>;
export type Worn = Partial<Record<Slot, Category>>;
export interface Wardrobe {
  items: Items;
  worn: Worn;
  active: Category;
  logo: string | null;
  /** AI-generated pattern picture (data URL). */
  ai: string | null;
}

const image = (v: unknown) => (typeof v === "string" && v.startsWith("data:image/") ? v : null);

export function parseWardrobe(raw: string | null): Wardrobe | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    const items: Items = {};
    for (const c of CATEGORIES) if (o.items?.[c.id]) items[c.id] = validateSpec(o.items[c.id], c.id);
    const worn: Worn = {};
    for (const [slot, cat] of Object.entries(o.worn ?? {})) if (CATEGORIES.some((c) => c.id === cat && c.slot === slot)) worn[slot as Slot] = cat as Category;
    if ((worn.top || worn.bottom) && !worn.shoes) worn.shoes = "sneaker"; // a dressed character is never barefoot
    const active: Category = CATEGORIES.some((c) => c.id === o.active) ? o.active : "sneaker";
    return { items, worn, active, logo: image(o.logo), ai: image(o.ai) };
  } catch {
    return null;
  }
}

/** What SAMZ wears until someone dresses it differently in the Studio: the blue jacket, navy trousers and blue sneakers. */
export function defaultWardrobe(): Wardrobe {
  const look = LOOKS.find((l) => l.id === "samz-blue")!;
  const top = lookSpec(look.top), bottom = lookSpec(look.bottom);
  return {
    items: { [top.category]: top, [bottom.category]: bottom, sneaker: shoeSpec(lookShoe(look.id)) },
    worn: { top: top.category, bottom: bottom.category, shoes: "sneaker" },
    active: top.category,
    logo: null,
    ai: null,
  };
}

/** The saved session, or the default outfit when nothing has been put on yet. */
export const dressedOrDefault = (saved: Wardrobe | null): Wardrobe =>
  saved && (Object.keys(saved.worn).length || Object.keys(saved.items).length) ? saved : defaultWardrobe();

const subs = new Set<() => void>();
let cachedRaw: string | null | undefined; // undefined: not read yet
let cached: Wardrobe | null = null;

/** Returns the same object until the stored text changes (safe for useSyncExternalStore). */
export function loadWardrobe(): Wardrobe | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORE);
  } catch {
    return (cached ??= defaultWardrobe()); // storage blocked: keep what this tab saved
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = dressedOrDefault(parseWardrobe(raw));
  }
  return cached;
}

/** Returns false when the browser would not store it (private mode, storage full or blocked). */
export function saveWardrobe(w: Wardrobe): boolean {
  try {
    localStorage.setItem(STORE, JSON.stringify(w));
  } catch {
    try {
      localStorage.setItem(STORE, JSON.stringify({ ...w, ai: null })); // storage full: keep the outfit, drop the big picture
    } catch {
      return false;
    }
  }
  subs.forEach((f) => f());
  return true;
}

export function subscribeWardrobe(cb: () => void): () => void {
  subs.add(cb);
  window.addEventListener("storage", cb); // another tab changed the outfit
  return () => {
    subs.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
