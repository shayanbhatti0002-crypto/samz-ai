/** Measurements of the SoulTalk platform (plain data, no Three.js). Heights are relative to the top face. */
export interface Tier { top: number; bottom: number; y: number; h: number; color: string; gloss?: boolean }
export interface Ring { r: number; tube: number; y: number; color: string; glow: number }

/** A low, clean stage: a dark glossy deck on a slightly wider base. */
export const TIERS: Tier[] = [
  { top: 1.52, bottom: 1.56, y: 0, h: 0.09, color: "#10286e" },
  { top: 1.47, bottom: 1.47, y: 0.004, h: 0.004, color: "#050f33", gloss: true },
  { top: 1.74, bottom: 1.8, y: -0.09, h: 0.09, color: "#0b1d5c" },
];
export const RINGS: Ring[] = [
  { r: 1.4, tube: 0.024, y: 0.008, color: "#dff3ff", glow: 0.14 },
  { r: 1.14, tube: 0.016, y: 0.008, color: "#7fd4ff", glow: 0.09 },
  { r: 1.55, tube: 0.008, y: -0.012, color: "#3cb4ff", glow: 0.05 },
  { r: 1.76, tube: 0.022, y: -0.092, color: "#2a9cff", glow: 0.14 },
];

/** Style Studio: a taller two-step podium with a polished blue marble top and a ring of light on the floor around it. */
export const STUDIO_TIERS: Tier[] = [
  { top: 1.72, bottom: 1.72, y: 0, h: 0.2, color: "#1d4598" },
  { top: 1.66, bottom: 1.66, y: 0.004, h: 0.004, color: "#3566c4", gloss: true },
  { top: 2.08, bottom: 2.14, y: -0.2, h: 0.18, color: "#0b1d5c" },
];
export const STUDIO_RINGS: Ring[] = [
  { r: 1.72, tube: 0.026, y: 0.006, color: "#dff6ff", glow: 0.13 },
  { r: 1.73, tube: 0.022, y: -0.19, color: "#49c4ff", glow: 0.14 },
  { r: 2.09, tube: 0.02, y: -0.198, color: "#8fdcff", glow: 0.11 },
  { r: 2.15, tube: 0.022, y: -0.375, color: "#2a9cff", glow: 0.14 },
  { r: 2.75, tube: 0.016, y: -0.38, color: "#49c4ff", glow: 0.1 },
];
