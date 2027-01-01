/** Vector pictures: the text model writes SVG, the browser turns it into PNG/JPG. Needs no image service, so there is no usage limit. */

const STYLE_REFERENCE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe3ff"/><stop offset="1" stop-color="#eaf6ff"/></linearGradient><radialGradient id="fur" cx="0.4" cy="0.35" r="0.8"><stop offset="0" stop-color="#ffb066"/><stop offset="1" stop-color="#e2701f"/></radialGradient><filter id="soft"><feGaussianBlur stdDeviation="14"/></filter></defs><rect width="1024" height="1024" rx="48" fill="url(#bg)"/><circle cx="820" cy="190" r="90" fill="#fff6c9" opacity=".9"/><ellipse cx="512" cy="840" rx="250" ry="34" fill="#12304d" opacity=".25" filter="url(#soft)"/><path d="M330 820 C300 620 380 500 512 500 C644 500 724 620 694 820 Z" fill="url(#fur)"/><path d="M690 760 C800 740 850 650 800 580 C780 650 740 690 690 700 Z" fill="#e2701f"/><circle cx="512" cy="410" r="150" fill="url(#fur)"/><path d="M380 330 L350 200 L470 290 Z" fill="#e2701f"/><path d="M644 330 L674 200 L554 290 Z" fill="#e2701f"/><path d="M385 300 L370 235 L440 285 Z" fill="#ffd3b0"/><path d="M639 300 L654 235 L584 285 Z" fill="#ffd3b0"/><ellipse cx="462" cy="410" rx="26" ry="32" fill="#fff"/><ellipse cx="562" cy="410" rx="26" ry="32" fill="#fff"/><circle cx="466" cy="414" r="16" fill="#1b1b2f"/><circle cx="558" cy="414" r="16" fill="#1b1b2f"/><circle cx="472" cy="406" r="5" fill="#fff"/><circle cx="564" cy="406" r="5" fill="#fff"/><path d="M500 450 L524 450 L512 466 Z" fill="#d6537a"/><path d="M512 466 Q496 486 474 478 M512 466 Q528 486 550 478" stroke="#7a3b1b" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M420 450 L330 436 M420 466 L326 480 M604 450 L694 436 M604 466 L698 480" stroke="#fff" stroke-width="4" stroke-linecap="round"/></svg>`;

export const SVG_SYSTEM_PROMPT = [
  "You are a senior graphic designer who outputs ONLY raw SVG code.",
  "Reply with exactly one complete <svg> element and nothing else: no markdown fences, no explanation.",
  'Use xmlns="http://www.w3.org/2000/svg" and viewBox="0 0 1024 1024" (square) unless the request clearly needs another shape (poster: 0 0 768 1024, banner: 0 0 1280 512).',
  "Quality bar: professional and polished. Use a harmonious 3-5 colour palette, linearGradient/radialGradient fills, soft shadows (feGaussianBlur filters), balanced centred composition, generous margins, crisp shapes. Never leave the canvas empty or flat.",
  'If the request names a word or a name (for example a logo for "Sam"), write EXACTLY that text, spelled exactly as given, using <text> with font-family="Arial, Helvetica, sans-serif", font-weight="800", text-anchor="middle", large and perfectly centred and readable on its background. Add a matching emblem/monogram/shape above or around it.',
  "For logos: a bold simple memorable mark plus the name, on a clean background (a rounded square or circle badge, or plain white). For illustrations: draw the subject recognisably with layered shapes, shading and a simple background.",
  "Keep the file compact: at most about 60 shapes and under 9000 characters, so it is never cut off. For a busy scene (battle, city, fantasy) simplify into big bold shapes, a strong silhouette and a dramatic gradient background.",
  "Never refuse and never answer with words: for ANY request, even a famous character or brand, output an SVG of an original design that fits the description.",
  "Use only inline shapes, paths, gradients and text. No <script>, no <image>, no external links or fonts, no animation.",
  "The drawing must clearly show EXACTLY the subject the user named, large and centred, recognisable at a glance (a network cable: a coiled blue cable with two RJ45 connectors with gold pins; a car: side view with body, windows, wheels; a house: walls, roof, door, windows). Add a soft background and shadow, but never replace the subject with scenery.",
  "Build it in layers: <defs> with gradients and a shadow filter, then the background, then the subject made of several overlapping shapes with highlights and shading, then small details. Use at least 12 shapes for objects.",
  "Everything must be 100% original artwork drawn from scratch: never copy or imitate a real brand logo, trademark, copyrighted character, mascot, celebrity or existing artwork. If the request names one, design an original generic alternative that matches the description instead, without that name or its signature look.",
  "Craft rules: draw with smooth Bezier <path> curves (C/Q commands), not just ellipses and rectangles. Subjects fill about 65-75% of the canvas. Put every subject on a shared ground line with an elliptical soft shadow under it. Give each form 2-3 tones (base, shadow side, highlight) via gradients, plus small details: animals get inner ears, eyes with pupil and white highlight, nose, mouth, whiskers or fur strokes, paws and a tail; objects get highlights, edges, connectors, screws, reflections. Background: a soft gradient with a few subtle decorative shapes, never plain flat colour.",
  "STYLE REFERENCE for the level of craft expected (a different subject; match this polish, do not copy its content):\n" + STYLE_REFERENCE,
  "Follow the user's wording literally and make exactly what they asked for.",
].join("\n");

/** Pulls the <svg>…</svg> out of a model answer and removes anything that could run code or load something external. */
/** A long answer can be cut off mid-way: keep everything up to the last complete element and close the open tags. */
export function repairTruncatedSvg(text: string): string | null {
  const start = text.search(/<svg\b/i);
  if (start < 0 || /<\/svg>/i.test(text.slice(start))) return null;
  let body = text.slice(start);
  const cut = Math.max(body.lastIndexOf("/>"), body.lastIndexOf("</"));
  if (cut < 0) return null;
  body = body.slice(0, body.indexOf(">", cut) + 1);
  const opens = (body.match(/<g(?:\s[^>]*)?>/gi) ?? []).filter((t) => !t.endsWith("/>")).length - (body.match(/<\/g>/gi) ?? []).length;
  const defsOpen = /<defs\b/i.test(body) && !/<\/defs>/i.test(body);
  return body + (defsOpen ? "</defs>" : "") + "</g>".repeat(Math.max(0, opens)) + "</svg>";
}

export function extractSvg(text: string): string | null {
  const clean = text.replace(/```(?:svg|xml|html)?/gi, "");
  const m = /<svg[\s\S]*<\/svg>/i.exec(clean) ?? (() => { const r = repairTruncatedSvg(clean); return r ? [r] : null; })();
  if (!m) return null;
  let svg = m[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/<image\b[^>]*>(?:<\/image>)?/gi, "")
    .replace(/<(animate|animateTransform|animateMotion|set)\b[\s\S]*?(?:\/>|<\/\1>)/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, "");
  if (!/xmlns\s*=/.test(svg.slice(0, 300))) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox\s*=/i.test(svg.slice(0, 400))) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 1024 1024"');
  if (svg.length < 200 || svg.length > 120_000) return null;
  // must contain at least a few drawn elements
  if ((svg.match(/<(path|rect|circle|ellipse|polygon|polyline|line|text|g)\b/gi) ?? []).length < 3) return null;
  return svg;
}

export const SVG_REFINE_PROMPT =
  "You are a senior graphic designer who outputs ONLY raw SVG code. You will receive an SVG and the original brief. Return ONE improved, complete SVG: keep the same subject and any exact text, but make it clearly more professional: richer gradients and shading, more anatomical/structural detail with smooth Bezier outlines, better proportions and composition, highlights, a soft ground shadow and a more attractive background. No markdown, no explanation, no <script>, no <image>, no external links. Everything must stay original artwork.";
