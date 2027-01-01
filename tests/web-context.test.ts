import test from "node:test";
import assert from "node:assert/strict";
import { lookupQuery, searchWeb, webRule } from "../lib/ai/web-context";

const ask = (content: string) => lookupQuery([{ role: "user", content }]);

test("only factual questions are looked up", () => {
  assert.ok(ask("Pakistan ka sab se uncha pahar kon sa hai?"));
  assert.ok(ask("what is the latest iPhone"));
  assert.equal(ask("kese ho bhai?"), "");
  assert.equal(ask("mera naam kya hai?"), "");
  assert.equal(ask("what is wrong with this ```code```"), "");
  assert.equal(ask("thanks, that was great"), "");
});

test("every source is asked, the whole-web one first, and failures give nothing", async () => {
  const seen: string[] = [];
  const fake = (async (url: string) => {
    seen.push(String(url));
    return new Response(JSON.stringify(String(url).includes("tavily")
      ? { results: [{ title: "K2", url: "https://example.com/k2", content: "K2 is tall" }] }
      : { query: { pages: { "1": { title: "K2", extract: "K2 is a mountain", index: 1 } } } }));
  }) as typeof fetch;
  const signal = new AbortController().signal;
  assert.equal((await searchWeb("highest mountain?", signal, fake, "k", ""))[0].url, "https://example.com/k2");
  assert.equal((await searchWeb("highest mountain?", signal, fake, "", ""))[0].url, "https://en.wikipedia.org/wiki/K2");
  assert.equal(seen.length, 3);
  assert.deepEqual(await searchWeb("x?", signal, (async () => { throw new Error("offline"); }) as typeof fetch, "k", ""), []);
  assert.match(webRule([{ title: "K2", url: "https://example.com/k2", text: "tall" }]), /own words/);
});

test("the check says which source works and why one does not", async () => {
  const { checkSources } = await import("../lib/ai/web-context");
  const fake = (async (url: string) => (String(url).includes("tavily") ? new Response("no", { status: 401 }) : Response.json({ query: {} }))) as typeof fetch;
  assert.deepEqual(await checkSources(new AbortController().signal, fake, "bad", ""), { tavily: "error: tavily 401", serper: "key nahi lagi", wikipedia: "0 results" });
});

test("opening words are not searched", () => {
  assert.equal(ask("Dekho online networking kya hai"), "online networking kya hai");
});

test("computer topics search the study sites first; other questions do not", async () => {
  const bodies: string[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes("tavily")) return Response.json({ query: {} });
    const body = String(init?.body);
    bodies.push(body);
    const study = body.includes("include_domains");
    return Response.json({ results: [{ title: "x", url: study ? "https://www.w3schools.com/python" : "https://example.com/a", content: "text" }] });
  }) as typeof fetch;
  const signal = new AbortController().signal;
  assert.equal((await searchWeb("what is a python loop", signal, fake, "k", ""))[0].url, "https://www.w3schools.com/python");
  bodies.length = 0;
  await searchWeb("highest mountain?", signal, fake, "k", "");
  assert.equal(bodies.length, 1);
  assert.ok(ask("what is a for loop code in python"));
});
