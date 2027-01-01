import type { ImagePart } from "../ai/types";
import { needsExactText, requestedImageFormat } from "../ai/intent";
import { findPerson, looksNamed } from "../ai/person-photo";
import { morePhotos, realRequest, remember, seenPhotos, wantsSelfMade } from "../ai/human-photo";
import { svgToImage } from "./image-format";

export interface PictureProgress {
  stage: "starting" | "queued" | "working" | "finishing";
  position?: number;
  waitSec?: number;
  elapsedSec: number;
  /** 0-100, never goes backwards */
  percent: number;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((res, rej) => {
    if (signal.aborted) return rej(new DOMException("aborted", "AbortError"));
    const t = setTimeout(res, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); rej(new DOMException("aborted", "AbortError")); }, { once: true });
  });

/**
 * Creates a picture in the background: start a job, then poll until it is ready.
 * Takes as long as the image network needs (up to `maxMs`), so it never hits a server time limit.
 */
/** A real AI picture is worth waiting for: the free AI Horde queue can take many minutes, so it is given up to 45 minutes (Stop cancels it). Vector art is only the last resort. */
const PATIENT_MS = 45 * 60_000;
class NoNewPhoto extends Error {}
let lastSource: ImagePart["source"];
/** Where the last picture came from, when a small chip should say so. */
export const pictureSource = () => lastSource;

async function rasterPicture(
  messages: Array<{ role: string; content: string }>,
  signal: AbortSignal,
  onProgress: (p: PictureProgress) => void,
  maxMs = 150_000,
): Promise<ImagePart> {
  const t0 = Date.now();
  const el = () => Math.round((Date.now() - t0) / 1000);
  onProgress({ stage: "starting", elapsedSec: 0, percent: 2 });
  let best = 2;
  // The server runs ONE way of making the picture per request (best Cloudflare model first). When that way really fails it says "next",
  // and the next one is asked for: nothing is cut short for time, and the AI Horde queue is used only after the others failed.
  let attempt = 0;
  let jobId = "";
  for (let tries = 0; ; tries++) {
    if (tries > 12) throw new Error("Could not start the picture");
    const start = await fetch("/api/image", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: messages.slice(-6), attempt }), signal }).catch((e) => {
      if (signal.aborted) throw e;
      return null;
    });
    const j = (await start?.json().catch(() => ({}))) as { id?: string; error?: string; state?: string; mime?: string; data?: string; next?: number } | undefined;
    if (start?.ok && j?.state === "done" && j.data) return { mime: j.mime || "image/png", data: j.data };
    if (start?.ok && j?.state === "next" && typeof j.next === "number") {
      attempt = j.next;
      continue;
    }
    if (start?.ok && j?.id) {
      jobId = j.id;
      break;
    }
    // network error or a platform time-out (no JSON): that attempt failed, try the next one. A clear refusal from the server stops here.
    if (!start || (start.status >= 500 && !j?.error)) {
      attempt++;
      continue;
    }
    throw new Error(j?.error || "Could not start the picture");
  }
  let transient = 0;
  while (Date.now() - t0 < maxMs) {
    await sleep(2500, signal);
    const r = await fetch(`/api/image?id=${encodeURIComponent(jobId)}`, { signal, cache: "no-store" }).catch(() => null);
    const j = (await r?.json().catch(() => null)) as { state?: string; position?: number; waitSec?: number; mime?: string; data?: string; transient?: boolean; error?: string } | null;
    if (!j || j.transient) {
      if (++transient > 12) throw new Error("Lost connection to the picture service");
      continue;
    }
    transient = 0;
    if (j.state === "failed") throw new Error(j.error || "Picture failed");
    if (j.state === "done" && j.data) return { mime: j.mime || "image/webp", data: j.data };
    // Horde reports the seconds left: percent = elapsed / (elapsed + left); without it, an easing curve that approaches 90%
    const e = el();
    const est = j.waitSec && j.waitSec > 0 ? (e / (e + j.waitSec)) * 95 : (1 - Math.exp(-e / 45)) * 90;
    best = Math.max(best, Math.min(96, Math.round(est)));
    onProgress({ stage: j.state === "working" ? "working" : "queued", position: j.position, waitSec: j.waitSec, elapsedSec: e, percent: best });
  }
  throw new Error("The picture is taking too long");
}

/** The text model designs the picture as SVG; the browser renders it to PNG/JPG. No image service, no limits. */
async function vectorPicture(messages: Array<{ role: string; content: string }>, signal: AbortSignal, onProgress: (p: PictureProgress) => void, floor: number): Promise<ImagePart> {
  const t0 = Date.now();
  const tick = () => {
    const e = Math.round((Date.now() - t0) / 1000);
    onProgress({ stage: "working", elapsedSec: e, percent: Math.min(96, Math.max(floor, Math.round(floor + (96 - floor) * (1 - Math.exp(-e / 14))))) });
  };
  tick();
  const timer = setInterval(tick, 1000);
  try {
    let lastErr = "The design service is busy";
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch("/api/svg", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: messages.slice(-4) }), signal });
      const j = (await r.json().catch(() => ({}))) as { svg?: string; error?: string };
      if (r.ok && j.svg) {
        try {
          return await svgToImage(j.svg, requestedImageFormat(messages[messages.length - 1]?.content ?? ""));
        } catch (e) {
          lastErr = e instanceof Error ? e.message : lastErr;
        }
      } else lastErr = j.error || lastErr;
    }
    throw new Error(lastErr);
  } finally {
    clearInterval(timer);
  }
}

/** Clears up a downloaded photo: a smooth enlargement of small ones and a gentle sharpening. */
async function sharpen(part: ImagePart): Promise<ImagePart> {
  const img = new Image();
  img.src = `data:${part.mime};base64,${part.data}`;
  await img.decode();
  const long = Math.max(img.naturalWidth, img.naturalHeight);
  const k = Math.min(1600 / long, Math.max(1, Math.min(1.6, 1280 / long)));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, c.width, c.height);
  const src = g.getImageData(0, 0, c.width, c.height);
  const out = new ImageData(new Uint8ClampedArray(src.data), c.width, c.height);
  const row = c.width * 4;
  for (let i = row; i < src.data.length - row; i += 4) {
    for (let j = i; j < i + 3; j++) out.data[j] = src.data[j] * 2 - (src.data[j - 4] + src.data[j + 4] + src.data[j - row] + src.data[j + row]) / 4;
  }
  g.putImageData(out, 0, 0);
  return { mime: "image/jpeg", data: tagSource(c.toDataURL("image/jpeg", 0.92).split(",")[1]) };
}

/** Records where the photo came from inside the file (a JPEG comment): nothing is drawn on the picture. */
function tagSource(base64: string): string {
  const jpeg = atob(base64);
  const note = "Photo found on the web";
  const length = note.length + 2;
  return btoa(jpeg.slice(0, 2) + String.fromCharCode(0xff, 0xfe, length >> 8, length & 0xff) + note + jpeg.slice(2));
}

/** A photo found on the web or in a free library. With `name`, only other websites' photos of that person. */
async function webPhoto(prompt: string, signal: AbortSignal, strict = false, fresh = false, name?: string): Promise<ImagePart> {
  const r = await fetch("/api/stock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt, strict, name, skip: fresh ? seenPhotos().slice(-600) : [] }), signal });
  const j = (await r.json().catch(() => ({}))) as { mime?: string; data?: string; error?: string; source?: ImagePart["source"] };
  if (!r.ok || !j.mime || !j.data) throw new Error(j.error || "No free photo found");
  lastSource = j.source ?? { label: "Web photo" };
  const part = { mime: j.mime, data: j.data };
  if (fresh && lastSource.url) remember(lastSource.url);
  return sharpen(part).catch(() => part);
}

/**
 * A real photo when a well-known person is asked for; null for everything else.
 * Wikipedia confirms who it is, then other websites are searched first; Wikipedia and Wikimedia are the fallback.
 * The Wikipedia lookup runs on the phone, so a server that Wikipedia refuses cannot stop it.
 */
async function personPhoto(prompt: string, signal: AbortSignal, fresh: boolean): Promise<ImagePart | null> {
  const stop = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  const found = await findPerson(prompt, stop, fetch.bind(globalThis));
  if (!found) return null;
  try {
    return await webPhoto(found.title, stop, false, fresh, found.title);
  } catch (e) {
    if (signal.aborted) throw e;
  }
  const main = { image: found.image, full: found.full, page: found.page };
  const all = [main, ...(await morePhotos(found.title, stop).catch(() => []))];
  const seen = seenPhotos();
  // in chat only a photo never shown before; a document may use the main one
  const pick = fresh ? all.find((p) => !seen.includes(p.image)) : main;
  if (!pick) throw new NoNewPhoto("Is shakhs ki saari online pictures dikha chuka hun");
  const r = await fetch(pick.image, { signal: stop });
  if (!r.ok) throw new Error(`photo ${r.status}`);
  const blob = await r.blob();
  const url = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(new Error("photo could not be read"));
    reader.readAsDataURL(blob);
  });
  if (fresh) remember(pick.image);
  lastSource = { label: pick === main ? "Wikipedia" : "Wikimedia", url: pick.page, full: pick.full };
  return { mime: blob.type || "image/jpeg", data: url.slice(url.indexOf(",") + 1) };
}

/** The request with its spelling put right; unchanged when that cannot be done quickly. */
async function spellChecked(text: string, signal: AbortSignal): Promise<string> {
  if (!text || text.length > 300) return text;
  try {
    const r = await fetch("/api/spell", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal: AbortSignal.any([signal, AbortSignal.timeout(7_000)]) });
    const j = (await r.json()) as { text?: unknown };
    return r.ok && typeof j.text === "string" && j.text ? j.text : text;
  } catch (e) {
    if (signal.aborted) throw e;
    return text;
  }
}

/**
 * Makes the picture. Logos, posters, names and cartoons are designed as vector art first (exact text, no limits);
 * photo-style pictures go to the image services first. Whichever fails, the other way is tried.
 */
export async function createPicture(
  messages: Array<{ role: string; content: string }>,
  signal: AbortSignal,
  onProgress: (p: PictureProgress) => void,
  /** pictures for documents: always a real image model (Cloudflare FLUX first) before any drawn art, and never a long queue */
  photo = false,
): Promise<ImagePart> {
  let last = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  // spelling is put right first, so the search (and the picture) gets the right name
  if (!photo) {
    const fixed = await spellChecked(last, signal);
    if (fixed !== last) {
      const at = messages.map((m) => m.role).lastIndexOf("user");
      messages = messages.map((m, i) => (i === at ? { ...m, content: fixed } : m));
      last = fixed;
    }
  }
  const self = !photo && wantsSelfMade(last);
  if (!photo) {
    const subject = realRequest(messages);
    if (subject !== last) {
      const at = messages.map((m) => m.role).lastIndexOf("user");
      messages = messages.map((m, i) => (i === at ? { ...m, content: subject } : m));
      last = subject;
    }
  }
  lastSource = undefined;
  let floor = 2;
  const wrap = (p: PictureProgress) => {
    floor = Math.max(floor, p.percent);
    onProgress({ ...p, percent: floor });
  };
  const isAbort = (e: unknown) => signal.aborted || (e instanceof DOMException && e.name === "AbortError");
  // real people first: a generated face would be a made-up stranger under their name
  let invented = false;
  try {
    const person = self ? null : await personPhoto(last, signal, !photo);
    if (person) return person;
    invented = looksNamed(last);
  } catch (e) {
    if (signal.aborted || e instanceof NoNewPhoto) throw e;
    invented = looksNamed(last);
  }
  // everything else is searched online first; it is made only when asked to ("khud banao") or when it needs exact lettering
  if (!photo && !self && !needsExactText(last)) {
    try {
      return await webPhoto(last, signal, false, true);
    } catch (e) {
      if (isAbort(e)) throw e;
      throw new Error('Nayi online picture nahi mili. AI se chahiye to "khud banao" likho');
    }
  }
  if (!photo && needsExactText(last)) {
    try {
      return await vectorPicture(messages, signal, wrap, floor);
    } catch (e) {
      if (isAbort(e)) throw e;
    }
    return rasterPicture(messages, signal, wrap, PATIENT_MS);
  }
  if (invented) lastSource = { label: "AI banayi" };
  try {
    return await rasterPicture(messages, signal, wrap, photo ? 90_000 : PATIENT_MS);
  } catch (e) {
    if (isAbort(e)) throw e;
  }
  // no image model answered: a free web photo (labelled as one) beats drawn art; logos and lettering still need drawing
  if (!self && !needsExactText(last)) {
    try {
      const found = await webPhoto(last, signal);
      return found;
    } catch (e) {
      if (isAbort(e)) throw e;
    }
  }
  return vectorPicture(messages, signal, wrap, floor);
}
