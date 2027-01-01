import { extractOfficeText, truncateDoc, type OfficeKind } from "./extract";

export interface Attachment {
  kind: "image" | "pdf";
  name: string;
  mime: string;
  /** base64 without the data: prefix. Empty after a page reload (only the name is kept). */
  data: string;
}

export interface Doc {
  name: string;
  text: string;
  truncated?: boolean;
}

export type Processed = { ok: true; attachment?: Attachment; doc?: Doc } | { ok: false; reason: string };

export const MAX_ATTACH_BASE64 = 3_400_000; // whole request must stay under Vercel's ~4.5 MB body limit
const MAX_PDF_BYTES = 2_400_000;
const MAX_TEXT_BYTES = 600_000;
const MAX_IMAGE_SIDE = 1600;

const extOf = (name: string) => (/\.([^.]+)$/.exec(name.toLowerCase())?.[1] ?? "");

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

async function loadBitmap(file: File): Promise<{ draw: CanvasImageSource; w: number; h: number }> {
  if (typeof createImageBitmap === "function") {
    try {
      const b = await createImageBitmap(file);
      return { draw: b, w: b.width, h: b.height };
    } catch {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("decode"));
      i.src = url;
    });
    return { draw: img, w: img.naturalWidth, h: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Downscales and re-encodes as JPEG so phone photos (often 5-10 MB) fit in the request. */
async function compressImage(file: File): Promise<Attachment> {
  const { draw, w, h } = await loadBitmap(file);
  const encode = async (maxSide: number, quality: number) => {
    const scale = Math.min(1, maxSide / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(draw, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (!blob) throw new Error("encode");
    return blobToBase64(blob);
  };
  let data = await encode(MAX_IMAGE_SIDE, 0.82);
  if (data.length > 1_200_000) data = await encode(1200, 0.7);
  return { kind: "image", name: file.name || "image.jpg", mime: "image/jpeg", data };
}

/** Turns one picked file into either a model attachment (image/PDF) or extracted text. Never throws. */
export async function processFile(file: File): Promise<Processed> {
  const name = file.name || "file";
  const ext = extOf(name);
  const type = file.type || "";
  try {
    if (type.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "gif", "bmp"].includes(ext)) {
      if (/hei[cf]/i.test(type + ext)) return { ok: false, reason: `"${name}" is a HEIC photo, which browsers can't read. Please use JPG or PNG (or take a screenshot).` };
      return { ok: true, attachment: await compressImage(file) };
    }
    if (type === "application/pdf" || ext === "pdf") {
      if (file.size > MAX_PDF_BYTES) return { ok: false, reason: `"${name}" is larger than 2.4 MB. Try a smaller PDF or paste the part you need.` };
      return { ok: true, attachment: { kind: "pdf", name, mime: "application/pdf", data: await blobToBase64(file) } };
    }
    if (["docx", "xlsx", "pptx"].includes(ext)) {
      const text = (await extractOfficeText(await file.arrayBuffer(), ext as OfficeKind)).trim();
      if (!text) return { ok: false, reason: `"${name}" has no readable text.` };
      return { ok: true, doc: { name, ...truncateDoc(text) } };
    }
    if (["doc", "xls", "ppt", "rtf", "odt", "pages", "numbers", "key"].includes(ext)) {
      return { ok: false, reason: `"${name}" is an old/closed format. Please save it as DOCX, XLSX, PPTX or PDF and try again.` };
    }
    if (/^(audio|video)\//.test(type) || ["zip", "rar", "7z", "exe", "apk", "dmg", "iso", "mp3", "mp4", "mov", "wav"].includes(ext)) {
      return { ok: false, reason: `"${name}" can't be read (audio, video and archives aren't supported).` };
    }
    // Everything else: try it as text/code (txt, md, csv, json, source code, logs...).
    if (file.size > MAX_TEXT_BYTES) return { ok: false, reason: `"${name}" is larger than 600 KB.` };
    const text = new TextDecoder("utf-8", { fatal: false }).decode(await file.arrayBuffer());
    const bad = (text.match(/[\u0000�]/g) ?? []).length;
    if (!text.trim() || bad > Math.max(3, text.length * 0.02)) return { ok: false, reason: `"${name}" isn't a readable text file.` };
    return { ok: true, doc: { name, ...truncateDoc(text) } };
  } catch {
    return { ok: false, reason: `Couldn't read "${name}". Please try another file.` };
  }
}
