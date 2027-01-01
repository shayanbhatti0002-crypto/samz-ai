/** The looks a person can pick in Settings. `mode` keeps the older light / dark styling in step. */
export const THEMES = [
  { id: "wave", name: "Neon Wave", mode: "dark" },
  { id: "moon", name: "Moonlight Lake", mode: "dark" },
  { id: "crystal", name: "Crystal", mode: "dark" },
  { id: "azure", name: "Blue Crystal", mode: "dark" },
  { id: "sky", name: "Blue Wave", mode: "light" },
  { id: "white", name: "Pearl White", mode: "light" },
  { id: "palm", name: "Palm Sky", mode: "dark" },
  { id: "hearts", name: "Hearts", mode: "light" },
  { id: "kitten", name: "Kitten", mode: "light" },
  { id: "night", name: "Black Moon", mode: "dark" },
] as const;

export type SkinId = (typeof THEMES)[number]["id"];
export const isSkin = (v: unknown): v is SkinId => THEMES.some((t) => t.id === v);
