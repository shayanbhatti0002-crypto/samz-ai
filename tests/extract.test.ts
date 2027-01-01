import assert from "node:assert/strict";
import { describe, it } from "node:test";
import JSZip from "jszip";
import { extractOfficeText, truncateDoc, MAX_DOC_CHARS } from "../lib/client/extract";

async function zipOf(files: Record<string, string>): Promise<Uint8Array> {
  const z = new JSZip();
  for (const [name, body] of Object.entries(files)) z.file(name, body);
  return z.generateAsync({ type: "uint8array" });
}

describe("Office text extraction", () => {
  it("docx: paragraphs, entities, tabs", async () => {
    const xml = `<w:document><w:body><w:p><w:r><w:t>Hello &amp; welcome</w:t></w:r></w:p><w:p><w:r><w:t>Line &lt;2&gt;</w:t></w:r><w:r><w:tab/><w:t>after tab</w:t></w:r></w:p></w:body></w:document>`;
    const out = await extractOfficeText(await zipOf({ "word/document.xml": xml }), "docx");
    assert.equal(out, "Hello & welcome\nLine <2>\tafter tab");
  });

  it("xlsx: shared strings, numbers, empty cells keep their column, csv quoting, sheet names", async () => {
    const files = {
      "xl/workbook.xml": `<workbook><sheets><sheet name="Sales" sheetId="1"/><sheet name="Two" sheetId="2"/></sheets></workbook>`,
      "xl/sharedStrings.xml": `<sst><si><t>Item</t></si><si><t>a, b</t></si><si><r><t>Rich</t></r><r><t>Text</t></r></si></sst>`,
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2"><v>42</v></c><c r="B2" t="b"><v>1</v></c><c r="C2" t="s"><v>2</v></c></row></sheetData></worksheet>`,
      "xl/worksheets/sheet2.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>inline</t></is></c></row></sheetData></worksheet>`,
    };
    const out = await extractOfficeText(await zipOf(files), "xlsx");
    assert.equal(out, '--- Sheet: Sales ---\nItem,,"a, b"\n42,TRUE,RichText\n\n--- Sheet: Two ---\ninline');
  });

  it("pptx: slides in numeric order", async () => {
    const slide = (t: string) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`;
    const out = await extractOfficeText(await zipOf({ "ppt/slides/slide10.xml": slide("Ten"), "ppt/slides/slide2.xml": slide("Two"), "ppt/slides/slide1.xml": slide("One") }), "pptx");
    assert.equal(out, "--- Slide 1 ---\nOne\n\n--- Slide 2 ---\nTwo\n\n--- Slide 3 ---\nTen");
  });

  it("wrong file type is rejected; long text is truncated", async () => {
    await assert.rejects(extractOfficeText(await zipOf({ "x.txt": "hi" }), "docx"));
    const t = truncateDoc("a".repeat(MAX_DOC_CHARS + 50));
    assert.equal(t.truncated, true);
    assert.ok(t.text.endsWith("[truncated]"));
  });
});
