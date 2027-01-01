/**
 * The look of a generated file. SAMZ picks the colours from what was asked and writes them as the first line of the file:
 *   <!-- theme: emerald -->   or   <!-- theme: primary=#0f766e accent=#f59e0b page=#f6fffb -->
 */
export interface DocTheme {
  primary: string; // title band, headings, table headers (hex without #)
  accent: string; // lines, bullets, details
  page: string;
  text: string;
  heading: string;
  soft: string; // alternate table rows
  line: string;
  onPrimary: string;
}

const PRESETS: Record<string, [string, string, string]> = {
  blue: ["1b4fd8", "06b6d4", "ffffff"],
  ocean: ["0369a1", "14b8a6", "f5fbff"],
  emerald: ["047857", "f59e0b", "f6fdf9"],
  royal: ["5b21b6", "e11d8f", "fbf9ff"],
  sunset: ["c2410c", "db2777", "fffaf5"],
  rose: ["be185d", "fb7185", "fff7fa"],
  gold: ["7c5a0a", "d4a017", "fffdf5"],
  slate: ["1f2937", "64748b", "ffffff"],
  dark: ["2563eb", "22d3ee", "0b1020"],
};
const THEME_LINE = /^[ \t]*<!--\s*theme\s*:([^>]*?)-->[ \t]*$/im;

const rgb = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
export const mix = (a: string, b: string, t: number) => rgb(a).map((v, i) => Math.round(v + (rgb(b)[i] - v) * t).toString(16).padStart(2, "0")).join("");
export const luminance = (h: string) => rgb(h).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0) / 255;

export function themeOf(content: string): DocTheme {
  const spec = (THEME_LINE.exec(content)?.[1] ?? "").toLowerCase();
  const named = PRESETS[spec.trim().split(/[\s,]+/)[0]] ?? PRESETS.blue;
  const pick = (key: string, fallback: string) => new RegExp(`${key}\\s*=\\s*#?([0-9a-f]{6})\\b`).exec(spec)?.[1] ?? fallback;
  const primary = pick("primary", named[0]);
  const accent = pick("accent", named[1]);
  const page = pick("page", named[2]);
  const dark = luminance(page) < 0.4;
  // headings must stay readable on the page, whatever colour was asked for
  const heading = dark ? mix(primary, "ffffff", 0.55) : luminance(primary) > 0.55 ? mix(primary, "000000", 0.5) : primary;
  return {
    primary, accent, page, heading,
    text: dark ? "e8ecf8" : "1c2033",
    soft: mix(page, primary, dark ? 0.22 : 0.08),
    line: mix(page, primary, dark ? 0.5 : 0.28),
    onPrimary: luminance(primary) > 0.62 ? "111827" : "ffffff",
  };
}

export const stripTheme = (content: string) => content.replace(new RegExp(THEME_LINE.source, "gim"), "").replace(/^\s*\n/, "");

/** A picture SAMZ asked for, on its own line: ![what it shows](picture) */
export const PICTURE_LINE = /^\s*!\[([^\]]*)\]\([^)]*\)\s*$/;
export const MAX_PICTURES = 4;
export function picturePrompts(content: string): string[] {
  const found = content.split("\n").flatMap((l) => PICTURE_LINE.exec(l)?.[1].trim() || []);
  return [...new Set(found)].slice(0, MAX_PICTURES);
}

/** JPEG bytes and pixel size, ready to be put inside a file. */
export interface DocPicture { data: Uint8Array; w: number; h: number }
export type Pictures = Record<string, DocPicture>;
