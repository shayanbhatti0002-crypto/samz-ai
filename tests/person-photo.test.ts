import test from "node:test";
import assert from "node:assert/strict";
import { findPerson, personName, sameName } from "../lib/ai/person-photo";

test("plain requests for a named person give a name; scenes, things and sacred figures do not", () => {
  assert.match(personName("Create a picture of Quaid-e-Azam Mohammed Ali jinna"), /jinna/i);
  assert.equal(personName("create a picture of a cat"), "");
  assert.equal(personName("cartoon of Allama Iqbal"), "");
  assert.equal(personName("picture of Hazrat Ali"), "");
});

test("spelling differences still match, other articles do not", () => {
  assert.ok(sameName("Quaid-e-Azam Mohammed Ali jinna", "Muhammad Ali Jinnah"));
  assert.ok(!sameName("Quaid-e-Azam Mohammed Ali jinna", "Quaid-i-Azam University"));
});

test("only a human's article is used", async () => {
  const fake = (human: boolean) => (async (url: string) =>
    new Response(JSON.stringify(String(url).includes("wikidata")
      ? { entities: { Q1: { claims: { P31: [{ mainsnak: { datavalue: { value: { id: human ? "Q5" : "Q515" } } } }] } } } }
      : { query: { pages: { "1": { title: "Muhammad Ali Jinnah", index: 1, thumbnail: { source: "https://upload.wikimedia.org/j.jpg" }, pageprops: { wikibase_item: "Q1" } } } } }))) as typeof fetch;
  const signal = new AbortController().signal;
  assert.equal((await findPerson("picture of Muhammad Ali Jinnah", signal, fake(true)))?.title, "Muhammad Ali Jinnah");
  assert.equal(await findPerson("picture of Muhammad Ali Jinnah", signal, fake(false)), null);
});

test("'create a <name> picture' is still a request for that person", () => {
  assert.match(personName("Create a Quaid-e-Azam Muhammad Ali Jinnah picture"), /Jinnah/);
});

test("a named person is told apart from a thing, with the exact messages sent from the phone", async () => {
  const { looksNamed } = await import("../lib/ai/person-photo");
  assert.ok(looksNamed("Create a Quaid-e-Azam Mohammed Ali jinna picture"));
  assert.ok(looksNamed("Create a Quaid-e-Azam Muhammad Ali jinna picture"));
  assert.ok(!looksNamed("create a picture of a red car"));
});

test("misspelled names still match, single words do not stretch", () => {
  assert.ok(sameName("Mohamad Ali Jina", "Muhammad Ali Jinnah"));
  assert.ok(sameName("Alama Iqbaal", "Muhammad Iqbal"));
  assert.ok(!sameName("horse", "Samuel Morse"));
});

test("a wrong spelling is corrected with Wikipedia's suggestion and searched again", async () => {
  const fake = (async (url: string) => {
    const u = decodeURIComponent(String(url).replace(/\+/g, " "));
    if (u.includes("wikidata")) return Response.json({ entities: { Q1: { claims: { P31: [{ mainsnak: { datavalue: { value: { id: "Q5" } } } }] } } } });
    if (u.includes("srinfo=suggestion")) return Response.json({ query: { searchinfo: { suggestion: "lionel messi" } } });
    if (u.includes("gsrsearch=lionel messi")) return Response.json({ query: { pages: { "1": { title: "Lionel Messi", index: 1, thumbnail: { source: "https://upload.wikimedia.org/m.jpg" }, pageprops: { wikibase_item: "Q1" } } } } });
    return Response.json({ query: {} });
  }) as typeof fetch;
  assert.equal((await findPerson("picture of Lionl Mesy", new AbortController().signal, fake))?.title, "Lionel Messi");
});
