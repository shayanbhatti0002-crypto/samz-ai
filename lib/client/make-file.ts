/**
 * Turns what SAMZ wrote (Markdown or CSV) into real files: PDF, Word, Excel, PowerPoint and plain text kinds.
 * Everything happens in the browser; nothing is uploaded.
 */
import { concat, zip } from "./zip";
import { PICTURE_LINE, picturePrompts, stripTheme, themeOf, type DocTheme, type DocPicture, type Pictures } from "./doc-theme";

export type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "para"; text: string }
  | { type: "bullet"; text: string; mark: string }
  | { type: "table"; rows: string[][] }
  | { type: "code"; text: string }
  | { type: "image"; prompt: string };

const plain = (s: string) =>
  s.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)").replace(/(\*\*|__)(.+?)\1/g, "$2").replace(/(^|[^\w*])\*([^*\n]+)\*(?!\w)/g, "$1$2").replace(/`([^`]+)`/g, "$1");
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => plain(c.trim()));

export function parseBlocks(md: string): Block[] {
  const lines = stripTheme(md.replace(/\r/g, "")).split("\n");
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const picture = PICTURE_LINE.exec(line);
    if (picture) {
      out.push({ type: "image", prompt: picture[1].trim() });
    } else if (/^\s*(```|~~~)/.test(line)) {
      const code: string[] = [];
      while (++i < lines.length && !/^\s*(```|~~~)/.test(lines[i])) code.push(lines[i]);
      out.push({ type: "code", text: code.join("\n") });
    } else if (line.includes("|") && /^\s*\|?[\s:|-]*-{2,}[\s:|-]*$/.test(lines[i + 1] ?? "")) {
      const rows = [cells(line)];
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) rows.push(cells(lines[i]));
      i--;
      out.push({ type: "table", rows });
    } else if (/^#{1,6}\s/.test(line)) {
      out.push({ type: "heading", level: line.indexOf(" "), text: plain(line.replace(/^#+\s+/, "")) });
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const n = /^\s*(\d+)[.)]/.exec(line)?.[1];
      out.push({ type: "bullet", mark: n ? `${n}.` : "•", text: plain(line.replace(/^\s*([-*+]|\d+[.)])\s+/, "")) });
    } else if (line.trim() && !/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      out.push({ type: "para", text: plain(line.replace(/^>\s?/, "")) });
    }
  }
  return out;
}

export const hasTable = (md: string) => parseBlocks(md).some((b) => b.type === "table");

const xml = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ud800-\udfff\ufffe\uffff]/gu, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const OFFICE = "application/vnd.openxmlformats-officedocument";
const rels = (list: Array<[string, string]>) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const types = (parts: Array<[string, string]>, jpeg = false) => `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${jpeg ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : ""}<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([p, t]) => `<Override PartName="/${p}" ContentType="${OFFICE}.${t}+xml"/>`).join("")}</Types>`;

// ---------------------------------------------------------------------------------------------- Word
export function makeDocx(md: string, pictures: Pictures = {}): Uint8Array {
  const th = themeOf(md);
  const run = (t: string, props = "") => `<w:r><w:rPr>${props}</w:rPr><w:t xml:space="preserve">${xml(t)}</w:t></w:r>`;
  const rtl = (t: string) => /^[^A-Za-z]*[\u0591-\u08ff]/.test(t);
  const color = (c: string) => `<w:color w:val="${c}"/>`;
  const shade = (c: string) => `<w:shd w:val="clear" w:color="auto" w:fill="${c}"/>`;
  const para = (t: string, props = color(th.text), pProps = "", lead = "") => `<w:p><w:pPr>${pProps}${rtl(t) ? "<w:bidi/>" : ""}</w:pPr>${lead}${run(t, props + (rtl(t) ? "<w:rtl/>" : ""))}</w:p>`;
  const media: DocPicture[] = [];
  const picture = (p: DocPicture) => {
    media.push(p);
    const n = media.length;
    const k = Math.min(6120000 / p.w, 3960000 / p.h);
    const cx = Math.round(p.w * k), cy = Math.round(p.h * k);
    return `<w:p><w:pPr><w:spacing w:before="120" w:after="200"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${n}" name="Picture ${n}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${n}" name="image${n}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId${n + 1}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 4000"/></a:avLst></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  };
  const body = parseBlocks(md).map((b, index) => {
    if (b.type === "heading") {
      // the document's title gets a full colour band
      if (index === 0) return para(b.text, `<w:b/>${color(th.onPrimary)}<w:sz w:val="48"/>`, `<w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="36" w:space="6" w:color="${th.accent}"/></w:pBdr>${shade(th.primary)}<w:spacing w:before="0" w:after="240" w:line="360" w:lineRule="auto"/><w:jc w:val="center"/>`);
      return para(b.text, `<w:b/>${color(th.heading)}<w:sz w:val="${[32, 32, 30, 26, 24, 24, 24][b.level]}"/>`, `<w:keepNext/><w:pBdr><w:left w:val="single" w:sz="36" w:space="8" w:color="${th.accent}"/></w:pBdr><w:spacing w:before="240" w:after="140"/><w:ind w:left="240"/>`);
    }
    if (b.type === "bullet") return para(b.text, color(th.text), '<w:spacing w:after="80"/><w:ind w:left="567" w:hanging="340"/>', `${run(b.mark, `<w:b/>${color(th.accent)}`)}<w:r><w:tab/></w:r>`);
    if (b.type === "code") return b.text.split("\n").map((l) => para(l, `<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>${color(th.text)}<w:sz w:val="19"/>`, `${shade(th.soft)}<w:spacing w:after="0"/>`)).join("");
    if (b.type === "image") return pictures[b.prompt] ? picture(pictures[b.prompt]) : "";
    if (b.type === "table") {
      const border = ["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="${th.line}"/>`).join("");
      const cols = Math.max(...b.rows.map((r) => r.length));
      return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${border}</w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${'<w:gridCol w:w="2000"/>'.repeat(cols)}</w:tblGrid>${b.rows
        .map((r, i) => `<w:tr>${Array.from({ length: cols }, (_, c) => `<w:tc><w:tcPr>${shade(i === 0 ? th.primary : i % 2 ? th.page : th.soft)}</w:tcPr>${para(r[c] ?? "", i ? color(th.text) : `<w:b/>${color(th.onPrimary)}`)}</w:tc>`).join("")}</w:tr>`)
        .join("")}</w:tbl>${para("")}`;
    }
    return para(b.text, color(th.text), '<w:spacing w:after="140" w:line="288" w:lineRule="auto"/>');
  }).join("");
  const edge = (side: string) => `<w:${side} w:val="single" w:sz="48" w:space="12" w:color="${side === "top" ? th.primary : th.accent}"/>`;
  const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"`;
  return zip([
    ["[Content_Types].xml", types([["word/document.xml", "wordprocessingml.document.main"], ["word/settings.xml", "wordprocessingml.settings"]], media.length > 0)],
    ["_rels/.rels", rels([["officeDocument", "word/document.xml"]])],
    ["word/_rels/document.xml.rels", rels([["settings", "settings.xml"], ...media.map((_, i) => ["image", `media/image${i + 1}.jpeg`] as [string, string])])],
    ["word/settings.xml", `${HEAD}<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:displayBackgroundShape/></w:settings>`],
    ["word/document.xml", `${HEAD}<w:document ${NS}><w:background w:color="${th.page}"/><w:body>${body || para("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/><w:pgBorders w:offsetFrom="page">${edge("top")}${edge("bottom")}</w:pgBorders></w:sectPr></w:body></w:document>`],
    ...media.map((p, i) => [`word/media/image${i + 1}.jpeg`, p.data] as [string, Uint8Array]),
  ]);
}

// ---------------------------------------------------------------------------------------------- Excel
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  const t = text.replace(/\r/g, "").trim();
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ",") { rows[rows.length - 1].push(cell); cell = ""; }
    else if (c === "\n") { rows[rows.length - 1].push(cell); cell = ""; rows.push([]); }
    else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}
/** Tables become sheets; text with no table is read as CSV. */
export function sheetsOf(content: string): string[][][] {
  const tables = parseBlocks(content).flatMap((b) => (b.type === "table" ? [b.rows] : []));
  return tables.length ? tables : [parseCsv(stripTheme(content).split("\n").filter((l) => !PICTURE_LINE.test(l)).join("\n"))];
}
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));
export function makeXlsx(content: string, pictures: Pictures = {}): Uint8Array {
  const sheets = sheetsOf(content);
  const th = themeOf(content);
  const media = picturePrompts(content).flatMap((p) => (pictures[p] ? [pictures[p]] : []));
  const sheet = (rows: string[][], n: number) => {
    const cols = Math.max(1, ...rows.map((r) => r.length));
    const width = (c: number) => Math.min(60, Math.max(14, ...rows.map((r) => (r[c] ?? "").length + 5)));
    return `${HEAD}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheetPr><tabColor rgb="FF${th.primary}"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${Array.from({ length: cols }, (_, c) => `<col min="${c + 1}" max="${c + 1}" width="${width(c)}" customWidth="1"/>`).join("")}</cols><sheetData>${rows
      .map((r, y) => `<row r="${y + 1}" ht="${y ? 21 : 28}" customHeight="1">${Array.from({ length: cols }, (_, x) => {
        const v = r[x] ?? "";
        const at = `r="${colName(x)}${y + 1}"`, style = ` s="${y === 0 ? 1 : y % 2 ? 2 : 3}"`;
        if (/^=/.test(v)) return `<c ${at}${style}><f>${xml(v.slice(1))}</f></c>`;
        // plain numbers only: phone numbers and IDs with a leading zero stay as text
        if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v)) return `<c ${at}${style}><v>${v}</v></c>`;
        return `<c ${at}${style} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      }).join("")}</row>`)
      .join("")}</sheetData>${n === 0 && media.length ? '<drawing r:id="rId1"/>' : ""}</worksheet>`;
  };
  const font = (color: string, bold = false) => `<font>${bold ? "<b/>" : ""}<sz val="${bold ? 12 : 11}"/><color rgb="FF${color}"/><name val="Calibri"/></font>`;
  const solid = (color: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/></patternFill></fill>`;
  const side = (s: string) => `<${s} style="thin"><color rgb="FF${th.line}"/></${s}>`;
  const xf = (f: number, fill: number) => `<xf xfId="0" fontId="${f}" fillId="${fill}" borderId="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>`;
  const styles = `${HEAD}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3">${font("000000")}${font(th.onPrimary, true)}${font(th.text)}</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid(th.primary)}${solid(th.page)}${solid(th.soft)}</fills><borders count="2"><border/><border>${side("left")}${side("right")}${side("top")}${side("bottom")}</border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="4"><xf xfId="0"/>${xf(1, 2)}${xf(2, 3)}${xf(2, 4)}</cellXfs></styleSheet>`;
  // pictures sit to the right of the first table, one under another, so cell addresses (and formulas) don't move
  const left = Math.max(1, ...sheets[0].map((r) => r.length)) + 1;
  let top = 0;
  const anchors = media.map((p, i) => {
    const cx = 3600000, cy = Math.round((cx * p.h) / p.w);
    const row = top;
    top += Math.ceil(cy / 266700) + 1;
    return `<xdr:oneCellAnchor><xdr:from><xdr:col>${left}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="${cx}" cy="${cy}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${i + 1}" name="Picture ${i + 1}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId${i + 1}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>`;
  }).join("");
  const drawing: Array<[string, string | Uint8Array]> = media.length
    ? [
        ["xl/worksheets/_rels/sheet1.xml.rels", rels([["drawing", "../drawings/drawing1.xml"]])],
        ["xl/drawings/drawing1.xml", `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}">${anchors}</xdr:wsDr>`],
        ["xl/drawings/_rels/drawing1.xml.rels", rels(media.map((_, i) => ["image", `../media/image${i + 1}.jpeg`] as [string, string]))],
        ...media.map((p, i) => [`xl/media/image${i + 1}.jpeg`, p.data] as [string, Uint8Array]),
      ]
    : [];
  const extra: Array<[string, string]> = media.length ? [["xl/drawings/drawing1.xml", "drawing"]] : [];
  return zip([
    ["[Content_Types].xml", types([["xl/workbook.xml", "spreadsheetml.sheet.main"], ["xl/styles.xml", "spreadsheetml.styles"], ...sheets.map((_, i) => [`xl/worksheets/sheet${i + 1}.xml`, "spreadsheetml.worksheet"] as [string, string]), ...extra], media.length > 0)],
    ["_rels/.rels", rels([["officeDocument", "xl/workbook.xml"]])],
    ["xl/workbook.xml", `${HEAD}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${REL}"><sheets>${sheets.map((_, i) => `<sheet name="Sheet${i + 1}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", rels([...sheets.map((_, i) => ["worksheet", `worksheets/sheet${i + 1}.xml`] as [string, string]), ["styles", "styles.xml"]])],
    ["xl/styles.xml", styles],
    ...sheets.map((r, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(r, i)] as [string, string]),
    ...drawing,
  ]);
}

// ---------------------------------------------------------------------------------------------- PowerPoint
export interface Slide { title: string; lines: string[]; picture?: string }
/** Every # or ## heading starts a slide; long ones continue on the next. */
export function slidesOf(md: string): Slide[] {
  const slides: Slide[] = [];
  let cur: Slide | null = null;
  const add = (line: string) => {
    if (!cur) slides.push((cur = { title: "Overview", lines: [] }));
    else if (cur.lines.length >= 7) slides.push((cur = { title: cur.title, lines: [] }));
    cur.lines.push(line);
  };
  for (const b of parseBlocks(md)) {
    if (b.type === "heading" && b.level <= 2) slides.push((cur = { title: b.text, lines: [] }));
    else if (b.type === "table") b.rows.forEach((r) => add(r.join("  |  ")));
    else if (b.type === "code") b.text.split("\n").forEach(add);
    else if (b.type === "image") {
      if (!cur || (cur as Slide).picture) slides.push((cur = { title: (cur as Slide | null)?.title ?? "Overview", lines: [] }));
      (cur as Slide).picture = b.prompt;
    } else add(b.text);
  }
  return slides.length ? slides : [{ title: "SAMZ AI", lines: [] }];
}
export function makePptx(md: string, pictures: Pictures = {}): Uint8Array {
  const slides = slidesOf(md);
  const th = themeOf(md);
  const media: DocPicture[] = [];
  const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${REL}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
  const tree = (shapes: string) => `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld>`;
  const box = (id: number, x: number, y: number, w: number, h: number, paras: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
  const text = (t: string, size: number, color: string, bold = false) => `<a:p><a:pPr><a:spcAft><a:spcPts val="900"/></a:spcAft></a:pPr><a:r><a:rPr lang="en-US" sz="${size}" b="${bold ? 1 : 0}"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:rPr><a:t>${xml(t)}</a:t></a:r></a:p>`;
  const rect = (id: number, x: number, y: number, w: number, h: number, color: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Shape ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
  const photo = (id: number, x: number, y: number, maxW: number, maxH: number, p: DocPicture) => {
    const k = Math.min(maxW / p.w, maxH / p.h);
    const w = Math.round(p.w * k), h = Math.round(p.h * k);
    return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Picture ${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${x + Math.round((maxW - w) / 2)}" y="${y + Math.round((maxH - h) / 2)}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 5000"/></a:avLst></a:prstGeom><a:ln w="38100"><a:solidFill><a:srgbClr val="${th.accent}"/></a:solidFill></a:ln></p:spPr></p:pic>`;
  };
  const used: number[] = []; // picture number of each slide, 0 = none
  const slide = (s: Slide, i: number) => {
    const pic = s.picture ? pictures[s.picture] : undefined;
    used[i] = pic ? media.push(pic) : 0;
    const cover = i === 0 && s.lines.length <= 2;
    const wide = pic ? 5943600 : 10820400;
    const shapes = cover
      ? rect(2, 685800, 4114800, 1828800, 91440, th.accent) +
        box(3, 685800, 1371600, wide, 2651760, text(s.title, 4400, th.onPrimary, true)) +
        box(4, 685800, 4389120, wide, 1600200, s.lines.map((l) => text(l, 2000, th.onPrimary)).join("") || "<a:p/>") +
        (pic ? photo(5, 7040880, 914400, 4572000, 5029200, pic) : "")
      : rect(2, 0, 0, 12192000, 182880, th.primary) +
        rect(3, 685800, 1463040, 1371600, 73152, th.accent) +
        box(4, 685800, 457200, 10820400, 1005840, text(s.title, 3400, th.heading, true)) +
        box(5, 685800, 1737360, wide, 4572000, s.lines.map((l) => text(`▪  ${l}`, 2000, th.text)).join("") || "<a:p/>") +
        (pic ? photo(6, 6949440, 1737360, 4663440, 4389120, pic) : "");
    return `${HEAD}<p:sld ${NS}>${tree(shapes).replace("<p:cSld>", `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${cover ? th.primary : th.page}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`)}</p:sld>`;
  };
  const slideXml = slides.map(slide);
  const clrMap = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
  const colors = [["dk1", "000000"], ["lt1", "FFFFFF"], ["dk2", "1F2A44"], ["lt2", "EEF2FF"], ["accent1", "1F4FBF"], ["accent2", "0AA5E9"], ["accent3", "6366F1"], ["accent4", "14B8A6"], ["accent5", "F59E0B"], ["accent6", "EF4444"], ["hlink", "1F4FBF"], ["folHlink", "6366F1"]];
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const font = '<a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/>';
  const theme = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="SAMZ"><a:themeElements><a:clrScheme name="SAMZ">${colors.map(([n, v]) => `<a:${n}><a:srgbClr val="${v}"/></a:${n}>`).join("")}</a:clrScheme><a:fontScheme name="SAMZ"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="SAMZ"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${`<a:ln w="9525">${fill}</a:ln>`.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${"<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
  return zip([
    ["[Content_Types].xml", types([["ppt/presentation.xml", "presentationml.presentation.main"], ["ppt/slideMasters/slideMaster1.xml", "presentationml.slideMaster"], ["ppt/slideLayouts/slideLayout1.xml", "presentationml.slideLayout"], ["ppt/theme/theme1.xml", "theme"], ...slides.map((_, i) => [`ppt/slides/slide${i + 1}.xml`, "presentationml.slide"] as [string, string])], media.length > 0)],
    ["_rels/.rels", rels([["officeDocument", "ppt/presentation.xml"]])],
    ["ppt/presentation.xml", `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`],
    ["ppt/_rels/presentation.xml.rels", rels([["slideMaster", "slideMasters/slideMaster1.xml"], ...slides.map((_, i) => ["slide", `slides/slide${i + 1}.xml`] as [string, string])])],
    ["ppt/slideMasters/slideMaster1.xml", `${HEAD}<p:sldMaster ${NS}>${tree("")}${clrMap}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>`],
    ["ppt/slideMasters/_rels/slideMaster1.xml.rels", rels([["slideLayout", "../slideLayouts/slideLayout1.xml"], ["theme", "../theme/theme1.xml"]])],
    ["ppt/slideLayouts/slideLayout1.xml", `${HEAD}<p:sldLayout ${NS} type="blank">${tree("")}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`],
    ["ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels([["slideMaster", "../slideMasters/slideMaster1.xml"]])],
    ["ppt/theme/theme1.xml", theme],
    ...slideXml.flatMap((s, i) => [[`ppt/slides/slide${i + 1}.xml`, s], [`ppt/slides/_rels/slide${i + 1}.xml.rels`, rels([["slideLayout", "../slideLayouts/slideLayout1.xml"], ...(used[i] ? [["image", `../media/image${used[i]}.jpeg`] as [string, string]] : [])])]] as Array<[string, string]>),
    ...media.map((p, i) => [`ppt/media/image${i + 1}.jpeg`, p.data] as [string, Uint8Array]),
  ]);
}

// ---------------------------------------------------------------------------------------------- PDF
const FANCY: Record<string, string> = { "\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "\u2013": "-", "\u2014": "-", "\u2026": "...", "\u2022": "\u00b7", "\u00a0": " ", "\u2192": "->" };
const latin = (s: string) => s.replace(/[\u2018\u2019\u201c\u201d\u2013\u2014\u2026\u2022\u00a0\u2192]/g, (c) => FANCY[c]).replace(/[\p{Extended_Pictographic}\ufe0f\u200d]/gu, "");
/** The built-in PDF fonts only hold Latin letters; Urdu, Hindi and the like are drawn as pictures instead. */
export const needsPicturePdf = (md: string) => /[^\u0000-\u00ff]/.test(latin(stripTheme(md).split("\n").filter((l) => !PICTURE_LINE.test(l)).join("\n")));

type Font = 1 | 2 | 3;
/** What goes on a page; `y` is measured from the top, in points. */
type Op =
  | { op: "rect"; x: number; y: number; w: number; h: number; color: string }
  | { op: "text"; x: number; y: number; text: string; size: number; font: Font; color: string; width: number }
  | { op: "image"; x: number; y: number; w: number; h: number; picture: DocPicture };

/** Designs the pages once; the two PDF writers below only draw the result. */
function design(md: string, th: DocTheme, pictures: Pictures, wrap: (text: string, size: number, font: number, width: number) => string[]): Op[][] {
  const pages: Op[][] = [];
  let ops: Op[] = [];
  let y = 0;
  const newPage = () => {
    ops = [
      { op: "rect", x: 0, y: 0, w: 595, h: 842, color: th.page },
      { op: "rect", x: 0, y: 0, w: 595, h: 9, color: th.primary },
      { op: "rect", x: 0, y: 833, w: 595, h: 9, color: th.accent },
    ];
    pages.push(ops);
    ops.push({ op: "text", x: 290, y: 820, text: String(pages.length), size: 9, font: 1, color: th.heading, width: 20 });
    y = 48;
  };
  const room = (h: number) => { if (y + h > 800 && y > 48) newPage(); };
  const write = (lines: string[], x: number, size: number, font: Font, color: string, width: number) => {
    for (const t of lines) {
      room(size * 1.5);
      ops.push({ op: "text", x, y: y + size, text: t, size, font, color, width });
      y += size * 1.5;
    }
  };
  newPage();
  parseBlocks(md).forEach((b, index) => {
    if (b.type === "heading" && index === 0) {
      const lines = wrap(b.text, 24, 2, 500);
      const h = lines.length * 36 + 44;
      ops.push({ op: "rect", x: 0, y: 0, w: 595, h, color: th.primary }, { op: "rect", x: 0, y: h, w: 595, h: 6, color: th.accent });
      y = 24;
      write(lines, 46, 24, 2, th.onPrimary, 503);
      y = h + 28;
    } else if (b.type === "heading") {
      const size = [16, 18, 16, 13.5, 12, 12, 12][b.level];
      const lines = wrap(b.text, size, 2, 480);
      y += 8;
      room(lines.length * size * 1.5 + 40);
      ops.push({ op: "rect", x: 46, y: y + 2, w: 4, h: lines.length * size * 1.5 - 4, color: th.accent });
      write(lines, 58, size, 2, th.heading, 490);
      y += 8;
    } else if (b.type === "para") {
      write(wrap(b.text, 11, 1, 500), 46, 11, 1, th.text, 503);
      y += 8;
    } else if (b.type === "bullet") {
      room(17);
      if (b.mark === "•") ops.push({ op: "rect", x: 50, y: y + 6, w: 5, h: 5, color: th.accent });
      else ops.push({ op: "text", x: 48, y: y + 11, text: b.mark, size: 11, font: 2, color: th.accent, width: 18 });
      write(wrap(b.text, 11, 1, 480), 68, 11, 1, th.text, 480);
      y += 3;
    } else if (b.type === "code") {
      for (const line of b.text.split("\n")) {
        for (const t of wrap(line || " ", 9, 3, 488)) {
          room(14);
          ops.push({ op: "rect", x: 46, y, w: 503, h: 14, color: th.soft }, { op: "text", x: 52, y: y + 10, text: t, size: 9, font: 3, color: th.text, width: 490 });
          y += 14;
        }
      }
      y += 10;
    } else if (b.type === "image") {
      const p = pictures[b.prompt];
      if (!p) return;
      const k = Math.min(503 / p.w, 280 / p.h);
      const w = p.w * k, h = p.h * k;
      room(h + 18);
      const x = 46 + (503 - w) / 2;
      ops.push({ op: "rect", x: x - 3, y: y - 3, w: w + 6, h: h + 6, color: th.accent }, { op: "image", x, y, w, h, picture: p });
      y += h + 18;
    } else {
      const cols = Math.max(...b.rows.map((r) => r.length));
      const cw = 503 / cols;
      const size = cols > 5 ? 8.5 : 10.5;
      b.rows.forEach((r, i) => {
        const cells = Array.from({ length: cols }, (_, c) => wrap(r[c] ?? "", size, i ? 1 : 2, cw - 14));
        const h = Math.max(...cells.map((c) => c.length)) * size * 1.4 + 10;
        room(h);
        ops.push({ op: "rect", x: 46, y, w: 503, h, color: i === 0 ? th.primary : i % 2 ? th.page : th.soft }, { op: "rect", x: 46, y: y + h - 0.6, w: 503, h: 0.6, color: th.line });
        cells.forEach((lines, c) => lines.forEach((t, n) => ops.push({ op: "text", x: 53 + c * cw, y: y + 5 + size + n * size * 1.4, text: t, size, font: i ? 1 : 2, color: i ? th.text : th.onPrimary, width: cw - 14 })));
        y += h;
      });
      y += 14;
    }
  });
  // an Urdu or Arabic document reads from the right: mirror the layout (bars, bullets, table columns)
  if (/^[^A-Za-z]*[\u0591-\u08ff]/.test(stripTheme(md))) for (const list of pages) for (const o of list) o.x = 595 - o.x - (o.op === "text" ? o.width : o.w);
  return pages;
}
function wrapWith(measure: (t: string, size: number, font: number) => number) {
  return (text: string, size: number, font: number, width: number) => {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(/\s+/).filter(Boolean)) {
      let w = word;
      if (line && measure(`${line} ${w}`, size, font) <= width) { line += ` ${w}`; continue; }
      if (line) lines.push(line);
      while (w.length > 1 && measure(w, size, font) > width) {
        let n = w.length - 1;
        while (n > 1 && measure(w.slice(0, n), size, font) > width) n--;
        lines.push(w.slice(0, n));
        w = w.slice(n);
      }
      line = w;
    }
    return line ? [...lines, line] : lines.length ? lines : [""];
  };
}
type Page = { content: Uint8Array; images: DocPicture[] };
function assemble(pages: Page[]): Uint8Array {
  const enc = new TextEncoder();
  const objects: Uint8Array<ArrayBufferLike>[] = [];
  const add = (body: string | Uint8Array<ArrayBufferLike>) => objects.push(typeof body === "string" ? enc.encode(body) : body);
  const stream = (dict: string, data: Uint8Array) => concat([enc.encode(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, enc.encode("\nendstream")]);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add(""); // the page tree, once the page numbers are known
  for (const f of ["Helvetica", "Helvetica-Bold", "Courier"]) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f} /Encoding /WinAnsiEncoding >>`);
  const kids: number[] = [];
  for (const p of pages) {
    const refs = p.images.map((im, i) => {
      add(stream(`/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, im.data));
      return `/Im${i} ${objects.length} 0 R`;
    });
    const xobject = refs.length ? `/XObject << ${refs.join(" ")} >>` : "";
    add(stream("", p.content));
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> ${xobject} >> /Contents ${objects.length} 0 R >>`);
    kids.push(objects.length);
  }
  objects[1] = enc.encode(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`);
  const parts = [enc.encode("%PDF-1.4\n")];
  let at = parts[0].length;
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    const chunk = concat([enc.encode(`${i + 1} 0 obj\n`), o, enc.encode("\nendobj\n")]);
    offsets.push(at);
    parts.push(chunk);
    at += chunk.length;
  });
  parts.push(enc.encode(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF`));
  return concat(parts);
}
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
const pdfColor = (hex: string) => [0, 2, 4].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");
function textPdf(md: string, pictures: Pictures): Uint8Array {
  // average Helvetica advance widths are close enough for wrapping
  const measure = (t: string, size: number, font: number) => [...t].reduce((n, c) => n + (font === 3 ? 0.6 : /[il.,:;|'!]/.test(c) ? 0.27 : /[mwMW@]/.test(c) ? 0.86 : /[A-Z]/.test(c) ? 0.69 : c === " " ? 0.28 : 0.54), 0) * size * (font === 2 ? 1.06 : 1);
  const wrap = wrapWith(measure);
  const pages = design(md, themeOf(md), pictures, (t, size, font, width) => wrap(latin(t), size, font, width));
  return assemble(pages.map((ops) => {
    const images: DocPicture[] = [];
    const content = ops.map((o) => {
      if (o.op === "rect") return `${pdfColor(o.color)} rg ${o.x.toFixed(1)} ${(842 - o.y - o.h).toFixed(1)} ${o.w.toFixed(1)} ${o.h.toFixed(1)} re f`;
      if (o.op === "image") return `q ${o.w.toFixed(1)} 0 0 ${o.h.toFixed(1)} ${o.x.toFixed(1)} ${(842 - o.y - o.h).toFixed(1)} cm /Im${images.push(o.picture) - 1} Do Q`;
      return `BT /F${o.font} ${o.size} Tf ${pdfColor(o.color)} rg ${o.x.toFixed(1)} ${(842 - o.y).toFixed(1)} Td (${latin(o.text).replace(/[\\()]/g, "\\$&")}) Tj ET`;
    }).join("\n");
    return { content: bytes(content), images };
  }));
}
/** Any language: the browser draws each page and it goes into the PDF as a picture. */
async function picturePdf(md: string, pictures: Pictures): Promise<Uint8Array> {
  const K = 2;
  const canvas = document.createElement("canvas");
  canvas.width = 595 * K;
  canvas.height = 842 * K;
  const g = canvas.getContext("2d")!;
  const setFont = (size: number, font: number) => (g.font = `${font === 2 ? "700 " : ""}${size * K}px ${font === 3 ? "monospace" : '"Noto Nastaliq Urdu", system-ui, sans-serif'}`);
  const measure = (t: string, size: number, font: number) => { setFont(size, font); return g.measureText(t).width / K; };
  const designed = design(md, themeOf(md), pictures, wrapWith(measure));
  const loaded = new Map<DocPicture, ImageBitmap>();
  for (const p of Object.values(pictures)) loaded.set(p, await createImageBitmap(new Blob([p.data as BlobPart], { type: "image/jpeg" })));
  return assemble(designed.map((ops) => {
    for (const o of ops) {
      if (o.op === "rect") { g.fillStyle = `#${o.color}`; g.fillRect(o.x * K, o.y * K, o.w * K, o.h * K); }
      else if (o.op === "image") g.drawImage(loaded.get(o.picture)!, o.x * K, o.y * K, o.w * K, o.h * K);
      else {
        setFont(o.size, o.font);
        const rtl = /^[^A-Za-z]*[\u0591-\u08ff]/.test(o.text);
        g.direction = rtl ? "rtl" : "ltr";
        g.textAlign = rtl ? "right" : "left";
        g.fillStyle = `#${o.color}`;
        g.fillText(o.text, (rtl ? o.x + o.width : o.x) * K, o.y * K);
      }
    }
    const data = Uint8Array.from(atob(canvas.toDataURL("image/jpeg", 0.92).split(",")[1]), (c) => c.charCodeAt(0));
    return { content: bytes("q 595 0 0 842 0 0 cm /Im0 Do Q"), images: [{ data, w: canvas.width, h: canvas.height }] };
  }));
}
export const makePdf = (md: string, pictures: Pictures = {}) => textPdf(md, pictures);
export { picturePdf };

// ---------------------------------------------------------------------------------------------- what was asked
/** The kind of file a message asks SAMZ to make ("pdf bana do", "make an Excel file"), or null. */
export function askedFile(text: string): "pdf" | "docx" | "xlsx" | "pptx" | null {
  const t = text.toLowerCase();
  if (!/\b(bana\w*|bna\w*|make|create|generate|export|convert|save|download|chahiye|chahie|de ?do|dedo|give|need|want)\b|بنا/.test(t)) return null;
  if (/\b(summar\w*|samjha\w*|explain|read|par?h\w*|kya hai|what is|how (to|do))\b/.test(t)) return null;
  const kinds: Array<[RegExp, "pdf" | "docx" | "xlsx" | "pptx"]> = [[/\bpdf\b|پی ڈی ایف/, "pdf"], [/\b(excel|xlsx?|spreadsheet)\b/, "xlsx"], [/\b(word|docx?)( file| document)?\b/, "docx"], [/\b(pptx?|powerpoint|slides?|presentation)\b/, "pptx"]];
  // "is PDF ko Word bana do": the last kind named is the one wanted
  let best: { at: number; kind: "pdf" | "docx" | "xlsx" | "pptx" } | null = null;
  for (const [re, kind] of kinds) {
    const at = t.search(re);
    if (at >= 0 && (!best || at > best.at)) best = { at, kind };
  }
  return best?.kind ?? null;
}

// ---------------------------------------------------------------------------------------------- one door
const TEXT_MIME: Record<string, string> = { txt: "text/plain", md: "text/markdown", csv: "text/csv", html: "text/html", json: "application/json", css: "text/css", js: "text/javascript", xml: "application/xml", svg: "image/svg+xml" };
export const extension = (name: string) => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() ?? "txt";
export const safeName = (name: string) => name.replace(/[\u0000-\u001f\\/:*?"<>|]+/g, "").replace(/^\.+/, "").trim().slice(0, 80) || "samz-file.txt";

export function buildFile(name: string, content: string, pictures: Pictures = {}): { name: string; data: Uint8Array; mime: string } {
  let file = safeName(name);
  const ext = extension(file);
  // the old binary formats can't be written; the modern ones open in the same apps
  if (["doc", "xls", "ppt"].includes(ext)) file += "x";
  const enc = new TextEncoder();
  switch (extension(file)) {
    case "pdf": return { name: file, data: makePdf(content, pictures), mime: "application/pdf" };
    case "docx": return { name: file, data: makeDocx(content, pictures), mime: `${OFFICE}.wordprocessingml.document` };
    case "xlsx": return { name: file, data: makeXlsx(content, pictures), mime: `${OFFICE}.spreadsheetml.sheet` };
    case "pptx": return { name: file, data: makePptx(content, pictures), mime: `${OFFICE}.presentationml.presentation` };
    // a byte-order mark makes Excel read Urdu correctly
    case "csv": return { name: file, data: enc.encode(`\ufeff${stripTheme(content)}`), mime: "text/csv" };
    default: return { name: file, data: enc.encode(content), mime: TEXT_MIME[ext] ?? "text/plain" };
  }
}

export async function saveFile(name: string, content: string, pictures: Pictures = {}) {
  const pdfInPictures = extension(safeName(name)) === "pdf" && needsPicturePdf(content);
  const f = pdfInPictures ? { name: safeName(name), data: await picturePdf(content, pictures), mime: "application/pdf" } : buildFile(name, content, pictures);
  const url = URL.createObjectURL(new Blob([f.data as BlobPart], { type: f.mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
