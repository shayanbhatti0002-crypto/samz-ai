import test from "node:test";
import assert from "node:assert/strict";
import { searchPhotos } from "../lib/ai/photo-sources";

const fake = (async (url: string) => {
  const u = String(url);
  if (u.includes("pexels")) return Response.json({ photos: [{ url: "https://pexels.com/p/1", alt: "A red car on a road", src: { large: "https://images.pexels.com/1.jpg" } }] });
  if (u.includes("commons")) return Response.json({ query: { pages: { "1": { title: "File:Red car.jpg", index: 1, imageinfo: [{ thumburl: "https://upload.wikimedia.org/1.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Red_car.jpg", mime: "image/jpeg" }] } } } });
  return new Response("down", { status: 500 });
}) as typeof fetch;

test("libraries are searched together, keyed ones first, and a broken one is skipped", async () => {
  const signal = new AbortController().signal;
  assert.deepEqual((await searchPhotos("red car", ["red", "car"], signal, fake, { pexels: "k" })).map((p) => p.label), ["Pexels", "Wikimedia"]);
  assert.deepEqual((await searchPhotos("red car", ["red", "car"], signal, fake, {})).map((p) => p.label), ["Wikimedia"]);
  assert.deepEqual(await searchPhotos("blue horse", ["blue", "horse"], signal, fake, { pexels: "k" }), []);
});
