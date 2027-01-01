import type { ImagePart } from "../ai/types";

/**
 * Re-encodes a generated picture as PNG (default) or JPG in the browser, so the person always gets the
 * file type they asked for whatever the image provider returned (Horde sends WebP).
 */
export async function convertImage(img: ImagePart, format: "png" | "jpeg"): Promise<ImagePart> {
  const want = format === "jpeg" ? "image/jpeg" : "image/png";
  if (img.mime === want || typeof document === "undefined") return img;
  try {
    const el = new Image();
    el.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      el.onload = () => resolve();
      el.onerror = () => reject(new Error("decode"));
      el.src = `data:${img.mime};base64,${img.data}`;
    });
    const canvas = document.createElement("canvas");
    canvas.width = el.naturalWidth || 512;
    canvas.height = el.naturalHeight || 512;
    const ctx = canvas.getContext("2d");
    if (!ctx) return img;
    if (format === "jpeg") {
      ctx.fillStyle = "#ffffff"; // JPG has no transparency
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(el, 0, 0);
    const url = canvas.toDataURL(want, format === "jpeg" ? 0.93 : undefined);
    const data = url.slice(url.indexOf(",") + 1);
    return data ? { mime: want, data } : img;
  } catch {
    return img; // keep the original rather than lose the picture
  }
}

/** Draws SVG source onto a canvas and returns it as a PNG/JPG picture (1024 px on the long side). */
export async function svgToImage(svg: string, format: "png" | "jpeg"): Promise<ImagePart> {
  const vb = /viewBox\s*=\s*"([\d.\s-]+)"/i.exec(svg)?.[1].trim().split(/\s+/).map(Number);
  const vw = vb && vb[2] > 0 ? vb[2] : 1024;
  const vh = vb && vb[3] > 0 ? vb[3] : 1024;
  const scale = 1024 / Math.max(vw, vh);
  const w = Math.round(vw * scale);
  const h = Math.round(vh * scale);
  // give the root element a pixel size so every browser rasterises it at full resolution
  const sized = svg.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => `<svg ${attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "")} width="${w}" height="${h}">`);
  const el = new Image();
  await new Promise<void>((resolve, reject) => {
    el.onload = () => resolve();
    el.onerror = () => reject(new Error("The design could not be drawn"));
    el.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
  });
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available");
  if (format === "jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.drawImage(el, 0, 0, w, h);
  const mime = format === "jpeg" ? "image/jpeg" : "image/png";
  const url = canvas.toDataURL(mime, format === "jpeg" ? 0.93 : undefined);
  return { mime, data: url.slice(url.indexOf(",") + 1) };
}
