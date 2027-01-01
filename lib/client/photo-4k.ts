import type { ImagePart } from "../ai/types";

/**
 * The 4K copy of a picture (3840 pixels on the long side), used both on screen and for Download. It is made
 * in the browser and kept in memory only: it is far too big to store with the chat.
 */
const made = new Map<string, Promise<Blob>>();
let queue: Promise<unknown> = Promise.resolve();

export function make4k(part: ImagePart): Promise<Blob> {
  let blob = made.get(part.data);
  if (!blob) {
    // one at a time: several at once could run a phone out of memory
    blob = queue.then(() => enlarge(part));
    queue = blob.catch(() => made.delete(part.data));
    made.set(part.data, blob);
  }
  return blob;
}

async function enlarge(part: ImagePart): Promise<Blob> {
  const stored = `data:${part.mime};base64,${part.data}`;
  const type = part.mime === "image/png" ? "image/png" : "image/jpeg"; // PNG stays PNG when that was asked for
  const load = async (src: string) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = src;
    await img.decode();
    return img;
  };
  // the big original may be refused or too slow; the picture in the chat always works
  const big = part.source?.full;
  const img = big ? await Promise.race([load(big), new Promise<never>((_, no) => setTimeout(() => no(new Error("slow")), 15_000))]).catch(() => load(stored)) : await load(stored);
  const k = 3840 / Math.max(img.naturalWidth, img.naturalHeight);
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, c.width, c.height);
  if (k > 1) await sharpenPixels(g, c.width, c.height);
  return new Promise<Blob>((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error("too big"))), type, 0.95));
}

export async function download4k(part: ImagePart, name: string): Promise<void> {
  const blob = await make4k(part);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name.replace(/\.\w+$/, blob.type === "image/png" ? ".png" : ".jpg");
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** A gentle sharpening, so an enlarged photo does not look soft. It pauses often, so the loading animation keeps moving. */
async function sharpenPixels(g: CanvasRenderingContext2D, w: number, h: number) {
  const src = g.getImageData(0, 0, w, h);
  const out = new ImageData(new Uint8ClampedArray(src.data), w, h);
  const row = w * 4;
  for (let i = row; i < src.data.length - row; i += 4) {
    if (i % (row * 100) === 0) await new Promise((r) => setTimeout(r));
    for (let j = i; j < i + 3; j++) out.data[j] = src.data[j] * 1.6 - (src.data[j - 4] + src.data[j + 4] + src.data[j - row] + src.data[j + row]) * 0.15;
  }
  g.putImageData(out, 0, 0);
}
