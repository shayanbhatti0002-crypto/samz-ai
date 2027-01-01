"use client";
/** Procedural canvas textures for the Studio: fabric patterns, bump maps, logo and text decals. Everything is generated in the browser. */
import * as THREE from "three";
import type { FontId, PatternId } from "./spec";

const FONT_CSS: Record<FontId, string> = {
  sans: '600 {s}px "Inter", "Helvetica Neue", Arial, sans-serif',
  serif: '600 {s}px "Georgia", "Times New Roman", serif',
  mono: '600 {s}px ui-monospace, "SF Mono", Consolas, monospace',
  display: '900 {s}px "Arial Black", "Helvetica Neue", Impact, sans-serif',
};

const cache = new Map<string, THREE.Texture>();
const tex = (c: HTMLCanvasElement, srgb: boolean, repeat = true) => {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
};
const canvas = (w: number, h = w) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};
/** Seeded PRNG so a pattern looks the same every time it is rebuilt. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Colour map for a pattern in the product's two colours. Returns null for a solid colour. */
export function patternMap(id: PatternId, c1: string, c2: string, scale: number): THREE.Texture | null {
  if (id === "none") return null;
  const key = `p|${id}|${c1}|${c2}|${scale}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const S = 256;
  const c = canvas(S);
  const g = c.getContext("2d")!;
  g.fillStyle = c1;
  g.fillRect(0, 0, S, S);
  g.fillStyle = c2;
  g.strokeStyle = c2;
  if (id === "stripes") for (let i = 0; i < 4; i++) g.fillRect(0, i * 64 + 8, S, 24);
  else if (id === "checker") { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) g.fillRect(x * 32, y * 32, 32, 32); }
  else if (id === "dots") for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.beginPath(); g.arc(x * 64 + (y % 2 ? 32 : 0), y * 64 + 32, 14, 0, 7); g.fill(); }
  else if (id === "camo") {
    const r = rng(7);
    for (let i = 0; i < 26; i++) {
      g.globalAlpha = 0.55 + r() * 0.4;
      g.beginPath();
      g.ellipse(r() * S, r() * S, 18 + r() * 34, 10 + r() * 22, r() * 3, 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  } else if (id === "gradient") {
    const gr = g.createLinearGradient(0, 0, 0, S);
    gr.addColorStop(0, c1);
    gr.addColorStop(1, c2);
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  } else if (id === "knit") {
    g.globalAlpha = 0.45;
    for (let y = 0; y < S; y += 16) for (let x = 0; x < S; x += 16) { g.beginPath(); g.moveTo(x, y + 16); g.lineTo(x + 8, y); g.lineTo(x + 16, y + 16); g.lineWidth = 3; g.stroke(); }
    g.globalAlpha = 1;
  } else if (id === "carbon") {
    g.fillStyle = "#0c0f16";
    g.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 16) for (let x = 0; x < S; x += 16) { const a = ((x + y) / 16) % 2; g.fillStyle = a ? "#1b2130" : "#10141d"; g.fillRect(x, y, 16, 8); g.fillStyle = a ? "#10141d" : "#1b2130"; g.fillRect(x, y + 8, 16, 8); }
  } else if (id === "grid") {
    g.lineWidth = 3;
    for (let i = 0; i <= S; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, S); g.moveTo(0, i); g.lineTo(S, i); g.stroke(); }
  }
  if (id === "plaid") {
    // flannel check: see-through bands both ways, darker where they cross, with a thin light thread
    for (let i = 0; i < S; i += 64) {
      g.globalAlpha = 0.6; g.fillStyle = c2; g.fillRect(i, 0, 28, S); g.fillRect(0, i, S, 28);
      g.globalAlpha = 0.35; g.fillStyle = "#ffffff"; g.fillRect(i + 45, 0, 3, S); g.fillRect(0, i + 45, S, 3);
    }
    g.globalAlpha = 1;
  }
  if (id === "denim" || id === "linen") {
    // woven cloth in the garment's own colour: fine light and dark threads
    g.fillStyle = c1;
    g.fillRect(0, 0, S, S);
    const r = rng(id === "denim" ? 11 : 23);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = r() > 0.5 ? "rgba(255,255,255,0.13)" : "rgba(0,0,0,0.12)";
      const x = r() * S, y = r() * S, l = 4 + r() * 14;
      if (id === "denim") g.fillRect(x, y, 2, l);
      else if (r() > 0.5) g.fillRect(x, y, l, 1.5);
      else g.fillRect(x, y, 1.5, l);
    }
  }
  const t = tex(c, true);
  t.repeat.set(scale * 2, scale * 2);
  cache.set(key, t);
  return t;
}

/** Fine surface relief for leather grain, fabric weave and carbon twill. */
export function bumpMap(kind: "leather" | "fabric" | "carbon" | "suede"): THREE.Texture {
  const key = `b|${kind}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const S = 256;
  const c = canvas(S);
  const g = c.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, S, S);
  const r = rng(kind.length * 977);
  if (kind === "leather" || kind === "suede") {
    for (let i = 0; i < (kind === "leather" ? 2600 : 6000); i++) { const v = 90 + r() * 90; g.fillStyle = `rgb(${v},${v},${v})`; const s = 1 + r() * (kind === "leather" ? 3 : 1.5); g.beginPath(); g.arc(r() * S, r() * S, s, 0, 7); g.fill(); }
  } else if (kind === "fabric") {
    for (let y = 0; y < S; y += 4) for (let x = 0; x < S; x += 4) { g.fillStyle = ((x + y) / 4) % 2 ? "#a0a0a0" : "#606060"; g.fillRect(x, y, 4, 4); }
  } else {
    for (let y = 0; y < S; y += 16) for (let x = 0; x < S; x += 16) { const a = ((x + y) / 16) % 2; g.fillStyle = a ? "#b0b0b0" : "#555"; g.fillRect(x, y, 16, 8); g.fillStyle = a ? "#555" : "#b0b0b0"; g.fillRect(x, y + 8, 16, 8); }
  }
  const t = tex(c, false);
  t.repeat.set(4, 4);
  cache.set(key, t);
  return t;
}

/** A transparent label texture with the user's text. Not cached (it changes while typing); the caller disposes it. */
export function textDecal(text: string, color: string, font: FontId): THREE.CanvasTexture | null {
  const t = text.trim();
  if (!t) return null;
  const W = 1024;
  const H = 256;
  const c = canvas(W, H);
  const g = c.getContext("2d")!;
  let size = 190;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = FONT_CSS[font].replace("{s}", String(size));
  const w = g.measureText(t).width;
  if (w > W * 0.92) size = Math.floor((size * W * 0.92) / w);
  g.font = FONT_CSS[font].replace("{s}", String(size));
  g.fillStyle = color;
  g.fillText(t, W / 2, H / 2 + size * 0.04);
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.anisotropy = 4;
  return tx;
}

/** Longest edge of an uploaded logo after downscaling. */
export const LOGO_MAX = 512;
export const LOGO_MAX_BYTES = 4 * 1024 * 1024;

/** Reads an uploaded image file into a small data URL (PNG keeps transparency). Rejects non-images and oversized files. */
export async function readLogoFile(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp|gif|svg\+xml)$/.test(file.type)) throw new Error("Please choose a PNG, JPG, WebP, GIF or SVG image.");
  if (file.size > LOGO_MAX_BYTES) throw new Error("That image is larger than 4 MB.");
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    return downscaleToDataUrl(img);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error("That image could not be read."));
    im.src = src;
  });
}

export function downscaleToDataUrl(img: HTMLImageElement, max = LOGO_MAX): string {
  const w0 = img.naturalWidth || img.width || max;
  const h0 = img.naturalHeight || img.height || max;
  const k = Math.min(1, max / Math.max(w0, h0));
  const c = canvas(Math.max(1, Math.round(w0 * k)), Math.max(1, Math.round(h0 * k)));
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}

export async function textureFromDataUrl(url: string, repeat = false): Promise<THREE.Texture> {
  const img = await loadImage(url);
  const t = new THREE.Texture(img);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}
