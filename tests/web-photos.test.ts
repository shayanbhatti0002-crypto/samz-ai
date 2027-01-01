import test from "node:test";
import assert from "node:assert/strict";
import { searchPhotos } from "../lib/ai/photo-sources";
import { downloadImage, isPublicUrl } from "../lib/ai/safe-image";
import { isImageRequestText } from "../lib/ai/intent";
import { realRequest } from "../lib/ai/human-photo";
import { stockQuery } from "../lib/ai/stock-query";

const fake = (async (url: string) => {
  const u = String(url);
  if (u.includes("serper")) return Response.json({ images: [{ title: "Babar Azam batting", imageUrl: "https://img.dawn.com/1.jpg", link: "https://www.dawn.com/news/1" }, { title: "Someone else", imageUrl: "https://x.com/2.jpg", link: "https://x.com/2" }] });
  if (u.includes("tavily")) return Response.json({ images: [{ url: "https://cdn.espn.com/b.jpg", description: "Babar Azam at a match" }] });
  return new Response("down", { status: 500 });
}) as typeof fetch;

test("other websites are searched, and only titles with the person's name count", async () => {
  const signal = new AbortController().signal;
  const found = await searchPhotos("babar azam", ["babar", "azam"], signal, fake, { serper: "s", tavily: "t" }, 40, true);
  assert.deepEqual(found.map((p) => p.label), ["dawn.com", "cdn.espn.com"]);
});

test("only public https pictures are downloaded, redirects included", async () => {
  for (const bad of ["http://a.com/x.jpg", "https://127.0.0.1/x", "https://localhost/x", "https://[::1]/x", "https://db.internal/x", "https://2130706433/x"]) assert.equal(isPublicUrl(bad), false, bad);
  const calls: string[] = [];
  const redirect = (async (u: string) => { calls.push(String(u)); return new Response(null, { status: 302, headers: { location: "https://169.254.169.254/x" } }); }) as typeof fetch;
  assert.equal(await downloadImage("https://a.com/x.jpg", new AbortController().signal, 1e6, redirect), null);
  assert.equal(calls.length, 1);
});

test("asking to find a picture is a picture request", () => {
  for (const t of ["lion ki picture dhoond kar do", "find me a picture of K2", "koi picture dhand kr de"]) assert.equal(isImageRequestText(t), true, t);
  assert.equal(stockQuery("lion ki picture dhoond kar do"), "lion");
});

test("'kohe or picture do na' repeats the last thing asked for", () => {
  const chat = (last: string) => [{ role: "user", content: "lion ki picture do" }, { role: "user", content: "Kohe or picture do" }, { role: "user", content: last }];
  for (const t of ["Kohe or picture do na", "koi aur pic bhejo yar", "iski aik or photo do"]) assert.equal(realRequest(chat(t)), "lion ki picture do", t);
  assert.equal(realRequest(chat("car ki picture do")), "car ki picture do");
  assert.equal(stockQuery("Kohe or picture do na"), "");
});
