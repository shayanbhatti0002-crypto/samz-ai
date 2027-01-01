import { test } from "node:test";
import assert from "node:assert/strict";
import { askedFile, buildFile, parseCsv, slidesOf } from "../lib/client/make-file";
import { wantsFile } from "../lib/ai/failover-manager";
import { picturePrompts, themeOf } from "../lib/client/doc-theme";
import { isImageRequestText } from "../lib/ai/intent";

test("every file type gets the right container", () => {
  const md = "# Report\n\nHello **world**\n\n| Name | Marks |\n|---|---|\n| Ali | 90 |";
  for (const ext of ["docx", "xlsx", "pptx"]) assert.equal(new TextDecoder().decode(buildFile(`a.${ext}`, md).data.slice(0, 2)), "PK");
  assert.equal(new TextDecoder().decode(buildFile("a.pdf", md).data.slice(0, 5)), "%PDF-");
  assert.equal(buildFile("../x.doc", md).name, "x.docx");
  assert.deepEqual(parseCsv('a,"b, c"\n1,"say ""hi"""'), [["a", "b, c"], ["1", 'say "hi"']]);
  assert.deepEqual(slidesOf("# One\n- a\n## Two\n- b").map((s) => s.title), ["One", "Two"]);
});

test("the file instructions are sent only when a file is wanted", () => {
  const ask = (content: string) => wantsFile([{ role: "user", content }]);
  assert.ok(ask("iski pdf bana do"));
  assert.ok(ask("make an Excel sheet of marks"));
  assert.ok(!ask("hello, kaise ho?"));
});

test("asking for a file in words names the kind", () => {
  assert.equal(askedFile("pdf bana do"), "pdf");
  assert.equal(askedFile("Excel file banao"), "xlsx");
  assert.equal(askedFile("is pdf ko word bana do"), "docx");
  assert.equal(askedFile("make a presentation on water"), "pptx");
  assert.equal(askedFile("pdf kya hai"), null);
  assert.equal(askedFile("is pdf ko summarize kar do"), null);
});

test("files carry the asked colours and the generated pictures", () => {
  const md = '<!-- theme: primary=#047857 accent=#f59e0b page=#f6fffb -->\n# Cricket\n\n![a cricket stadium](picture)\n\n## Teams\n| Team | Wins |\n|---|---|\n| A | 3 |';
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const pictures = { "a cricket stadium": { data: jpeg, w: 800, h: 450 } };
  assert.deepEqual(picturePrompts(md), ["a cricket stadium"]);
  assert.equal(themeOf(md).primary, "047857");
  for (const ext of ["pdf", "docx", "xlsx", "pptx"]) {
    const out = Buffer.from(buildFile(`a.${ext}`, md, pictures).data).toString("latin1");
    assert.ok(out.includes(ext === "pdf" ? "/DCTDecode" : "media/image1.jpeg"), ext);
    assert.ok(!out.includes("theme:"), ext);
    // a picture that could not be made is simply left out
    assert.ok(buildFile(`a.${ext}`, md).data.length > 500, ext);
  }
});

test("asking for a document with pictures is not a picture request", () => {
  assert.equal(isImageRequestText("cricket pr pdf bana do pictures ke sath"), false);
  assert.equal(isImageRequestText("ek cat ki picture banao"), true);
});
