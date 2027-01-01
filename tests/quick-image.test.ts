import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { cloudflareAccountId, generateQuickImage, quickImageAttempts, quickImageSources, runQuickAttempt } from "../lib/ai/quick-image";

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(8000, 1)]);
const sig = new AbortController().signal;
const ID = "0123456789abcdef0123456789abcdef";

describe("quick image services", () => {
  it("is used only for services whose keys are set", () => {
    assert.deepEqual(quickImageSources({}), []);
    assert.deepEqual(quickImageSources({ CLOUDFLARE_ACCOUNT_ID: ID, CLOUDFLARE_API_TOKEN: "t", OPENROUTER_API_KEY: "k", OPENROUTER_IMAGE_MODEL: "m" }), ["cloudflare", "openrouter"]);
    assert.deepEqual(quickImageSources({ ENABLE_IMAGE_SERVICES: "1" }), ["pollinations"]);
  });
  it("Cloudflare: reads the base64 image from the JSON result", async () => {
    let url = "";
    const fetchImpl = (async (u: string) => {
      url = String(u);
      return new Response(JSON.stringify({ success: true, result: { image: JPG.toString("base64") } }), { headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const img = await generateQuickImage("a cat", sig, { env: { CLOUDFLARE_ACCOUNT_ID: ID, CLOUDFLARE_API_TOKEN: "tok" }, fetchImpl });
    assert.match(img?.source ?? "", /^cloudflare:/);
    assert.match(url, /accounts\/0123456789abcdef0123456789abcdef\/ai\/run\/@cf\/black-forest-labs\/flux-1-schnell/); // cheapest-per-picture model first
  });
  it("Cloudflare: if schnell fails (e.g. daily limit), klein-9b is tried next", async () => {
    const asked: string[] = [];
    const reasons: string[] = [];
    const fetchImpl = (async (u: string, init: RequestInit) => {
      const m = String(u).split("/").pop()!;
      asked.push(`${m}:${init.body instanceof FormData ? "multipart" : "json"}`);
      return m === "flux-2-klein-9b" ? new Response(JSON.stringify({ result: { image: JPG.toString("base64") } })) : new Response("quota", { status: 429 });
    }) as unknown as typeof fetch;
    const img = await generateQuickImage("a cat", sig, { env: { CLOUDFLARE_ACCOUNT_ID: ID, CLOUDFLARE_API_TOKEN: "t" }, fetchImpl, log: (_s, m) => reasons.push(m) });
    assert.deepEqual(asked, ["flux-1-schnell:json", "flux-2-klein-9b:multipart"]);
    assert.equal(img?.source, "cloudflare:flux-2-klein-9b");
    assert.equal(reasons.length, 1);
  });
  it("falls through to the next service when one fails, and reports why", async () => {
    const reasons: string[] = [];
    const dataUrl = `data:image/jpeg;base64,${JPG.toString("base64")}`;
    const fetchImpl = (async (u: string) =>
      String(u).includes("cloudflare") ? new Response("nope", { status: 401 }) : new Response(JSON.stringify({ choices: [{ message: { images: [{ image_url: { url: dataUrl } }] } }] }), { headers: { "content-type": "application/json" } })) as unknown as typeof fetch;
    const img = await generateQuickImage("a cat", sig, { env: { CLOUDFLARE_ACCOUNT_ID: ID, CLOUDFLARE_API_TOKEN: "t", OPENROUTER_API_KEY: "k", OPENROUTER_IMAGE_MODEL: "m" }, fetchImpl, log: (s, m) => reasons.push(`${s}:${m}`) });
    assert.equal(img?.source, "openrouter");
    assert.match(reasons[0], /^cloudflare:Cloudflare flux-1-schnell 401/);
  });
  it("returns null with nothing configured", async () => {
    assert.equal(await generateQuickImage("x", sig, { env: {} }), null);
  });
});

describe("one attempt per request", () => {
  it("lists every Cloudflare model separately, best first, then the other services", () => {
    assert.deepEqual(quickImageAttempts({ CLOUDFLARE_ACCOUNT_ID: ID, CLOUDFLARE_API_TOKEN: "t", ENABLE_IMAGE_SERVICES: "1" }), [
      "cloudflare|@cf/black-forest-labs/flux-1-schnell",
      "cloudflare|@cf/black-forest-labs/flux-2-klein-9b",
      "pollinations",
    ]);
    assert.deepEqual(quickImageAttempts({}), []);
  });
  it("runQuickAttempt runs only the model it was given and throws when that one fails", async () => {
    const asked: string[] = [];
    const fetchImpl = (async (u: string) => {
      asked.push(String(u).split("/").pop()!);
      return new Response("quota", { status: 429 });
    }) as unknown as typeof fetch;
    await assert.rejects(runQuickAttempt("cloudflare|@cf/black-forest-labs/flux-1-schnell", "cat", sig, { env: { CLOUDFLARE_ACCOUNT_ID: ID, CLOUDFLARE_API_TOKEN: "t" }, fetchImpl }), /429/);
    assert.deepEqual(asked, ["flux-1-schnell"]);
  });
});

describe("Cloudflare account id", () => {
  const id = "0123456789abcdef0123456789abcdef";
  it("accepts a plain id and finds it inside a pasted link; rejects a bare URL", () => {
    assert.equal(cloudflareAccountId({ CLOUDFLARE_ACCOUNT_ID: id }), id);
    assert.equal(cloudflareAccountId({ CLOUDFLARE_ACCOUNT_ID: `CLOUDFLARE_ACCOUNT_ID=${id}` }), id);
    assert.equal(cloudflareAccountId({ CLOUDFLARE_ACCOUNT_ID: `https://dash.cloudflare.com/${id}/ai` }), id);
    assert.equal(cloudflareAccountId({ CLOUDFLARE_ACCOUNT_ID: "https://api.cloudflare.com/" }), null);
  });
  it("a wrong id is reported clearly instead of calling Cloudflare", async () => {
    const reasons: string[] = [];
    let called = false;
    const fetchImpl = (async () => { called = true; return new Response("x"); }) as unknown as typeof fetch;
    await generateQuickImage("cat", new AbortController().signal, { env: { CLOUDFLARE_ACCOUNT_ID: "https://api.cloudflare.com/", CLOUDFLARE_API_TOKEN: "t" }, fetchImpl, log: (_s, m) => reasons.push(m) });
    assert.equal(called, false);
    assert.match(reasons[0], /not an Account ID/);
  });
});
