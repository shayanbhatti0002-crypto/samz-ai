/**
 * Text extraction for Office files (docx / xlsx / pptx), done in the browser with JSZip.
 * Nothing is uploaded for parsing: only the extracted text is sent with the chat message.
 */

export const MAX_DOC_CHARS = 40_000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? "";
  });
const stripTags = (s: string) => decode(s.replace(/<[^>]+>/g, ""));
const num = (name: string) => parseInt(/(\d+)\.xml$/.exec(name)?.[1] ?? "0", 10);

function colIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0].toUpperCase() ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export type OfficeKind = "docx" | "xlsx" | "pptx";

export async function extractOfficeText(data: ArrayBuffer | Uint8Array, kind: OfficeKind): Promise<string> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(data);
  const read = async (name: string) => (await zip.file(name)?.async("string")) ?? "";
  let out = "";

  if (kind === "docx") {
    const xml = await read("word/document.xml");
    if (!xml) throw new Error("Not a Word document");
    out = stripTags(
      xml
        .replace(/<w:tab\/>/g, "\t")
        .replace(/<w:br[^>]*\/>/g, "\n")
        .replace(/<\/w:tc>/g, "\t")
        .replace(/<\/w:p>/g, "\n"),
    );
  } else if (kind === "pptx") {
    const slides = Object.keys(zip.files)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
      .sort((x, y) => num(x) - num(y));
    if (!slides.length) throw new Error("Not a PowerPoint file");
    const parts: string[] = [];
    for (const [i, name] of slides.entries()) {
      parts.push(`--- Slide ${i + 1} ---\n${stripTags((await read(name)).replace(/<\/a:p>/g, "\n")).trim()}`);
    }
    out = parts.join("\n\n");
  } else {
    const sheets = Object.keys(zip.files)
      .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
      .sort((x, y) => num(x) - num(y));
    if (!sheets.length) throw new Error("Not an Excel file");
    const sharedXml = await read("xl/sharedStrings.xml");
    const shared = [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => stripTags([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
    const names = [...(await read("xl/workbook.xml")).matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map((m) => decode(m[1]));
    const parts: string[] = [];
    for (const [i, name] of sheets.entries()) {
      const xml = await read(name);
      const rows: string[] = [];
      for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells: string[] = [];
        for (const cm of rm[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const attrs = cm[1];
          const inner = cm[2] ?? "";
          const ref = /\br="([A-Z]+\d+)"/i.exec(attrs)?.[1] ?? "";
          const type = /\bt="(\w+)"/.exec(attrs)?.[1];
          let val = "";
          if (type === "s") val = shared[parseInt(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "-1", 10)] ?? "";
          else if (type === "inlineStr") val = stripTags(inner);
          else if (type === "b") val = /<v>1<\/v>/.test(inner) ? "TRUE" : "FALSE";
          else val = decode(/<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? "");
          const idx = ref ? colIndex(ref) : cells.length;
          while (cells.length < idx) cells.push("");
          cells[idx] = /[",\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
        }
        if (cells.some((c) => c !== "")) rows.push(cells.join(","));
        if (rows.length >= 400) {
          rows.push("... (more rows not shown)");
          break;
        }
      }
      parts.push(`--- Sheet: ${names[i] ?? `Sheet ${i + 1}`} ---\n${rows.join("\n")}`);
    }
    out = parts.join("\n\n");
  }
  return out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function truncateDoc(text: string): { text: string; truncated: boolean } {
  return text.length > MAX_DOC_CHARS ? { text: text.slice(0, MAX_DOC_CHARS) + "\n... [truncated]", truncated: true } : { text, truncated: false };
}
