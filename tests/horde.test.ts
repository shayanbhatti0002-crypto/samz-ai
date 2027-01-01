import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { IMAGE_NEGATIVE, buildHordePrompt, pickHordeImageModel, cleanHordeText, createHordeProvider, mapHordeModels, pickHordeTextModel } from "../lib/ai/providers/horde";
import { buildImagePrompt, detectIntent, isImageRequestText, extractImageSubject, requestedImageFormat } from "../lib/ai/intent";
import type { ChatMessage } from "../lib/ai/types";

const opts = (onDelta: (t: string) => void = () => {}) => ({ signal: new AbortController().signal, onDelta, timeouts: { connectMs: 5000, idleMs: 5000, totalMs: 20000 } });
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });

/** Tiny fake of the Horde API: records calls and answers by path. */
function fakeHorde(extra: (path: string, method: string, body: any) => Response | undefined = () => undefined) {
  const calls: string[] = [];
  const bodies: Record<string, any> = {};
  const impl = (async (url: string, init: any = {}) => {
    const path = String(url).replace("https://aihorde.net/api/v2", "");
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push(`${method} ${path.split("?")[0]}`);
    bodies[`${method} ${path.split("?")[0]}`] = body;
    const custom = extra(path, method, body);
    if (custom) return custom;
    if (path.startsWith("/status/models")) return json([{ name: "koboldcpp/Llama-3.1-8B-Instruct", count: 3, eta: 5 }, { name: "koboldcpp/Tiny-1B", count: 1 }]);
    if (method === "POST" && path === "/generate/text/async") return json({ id: "t1" }, 202);
    if (path === "/generate/text/status/t1") return json({ done: true, generations: [{ text: " Hello there!\nUser: next", model: "koboldcpp/Llama-3.1-8B-Instruct" }] });
    if (method === "POST" && path === "/interrogate/async") return json({ id: "i1" }, 202);
    if (path === "/interrogate/status/i1") return json({ state: "done", forms: [{ form: "caption", state: "done", result: { caption: "a steel thermos held in a hand" } }] });
    if (method === "POST" && path === "/generate/async") return json({ id: "g1" }, 202);
    if (path === "/generate/check/g1") return json({ done: true });
    if (path === "/generate/status/g1") return json({ generations: [{ img: "AAAA", model: "stable_diffusion" }] });
    return json({ message: "nope" }, 404);
  }) as unknown as typeof fetch;
  return { impl, calls, bodies };
}

describe("AI Horde provider", () => {
  it("is configured only with a key", () => {
    assert.equal(createHordeProvider({ apiKey: "" }).isConfigured(), false);
    assert.equal(createHordeProvider({ apiKey: "k" }).isConfigured(), true);
  });

  it("text: submits, polls, strips a runaway next turn, picks a sensible model", async () => {
    const f = fakeHorde();
    const p = createHordeProvider({ apiKey: "k", fetchImpl: f.impl, pollMs: 1 });
    let delta = "";
    const r = await p.stream({ messages: [{ role: "system", content: "Be kind." }, { role: "user", content: "Hi" }], model: "auto", temperature: 0.7, maxTokens: 4096 }, opts((t) => (delta += t)));
    assert.equal(r.content, "Hello there!");
    assert.equal(delta, "Hello there!");
    assert.equal(r.provider, "horde");
    assert.deepEqual(f.bodies["POST /generate/text/async"].models, ["koboldcpp/Llama-3.1-8B-Instruct"]);
    assert.ok(f.bodies["POST /generate/text/async"].params.max_length <= 512);
    assert.match(f.bodies["POST /generate/text/async"].prompt, /Be kind\.[\s\S]*User: Hi\nSAMZ:$/);
  });

  it("vision: the picture is captioned first and the description reaches the text model", async () => {
    const f = fakeHorde();
    const p = createHordeProvider({ apiKey: "k", fetchImpl: f.impl, pollMs: 1 });
    const msgs: ChatMessage[] = [{ role: "user", content: "What is this?", attachments: [{ kind: "image", mime: "image/jpeg", data: "QkJC", name: "x.jpg" }] }];
    await p.stream({ messages: msgs, model: "auto", temperature: 0.7, maxTokens: 400 }, opts());
    assert.equal(f.bodies["POST /interrogate/async"].source_image, "QkJC");
    assert.deepEqual(f.bodies["POST /interrogate/async"].forms, [{ name: "caption" }]);
    assert.match(f.bodies["POST /generate/text/async"].prompt, /a steel thermos held in a hand/);
    assert.ok(!f.bodies["POST /generate/text/async"].prompt.includes("QkJC"), "raw image data is never put into the prompt");
  });

  it("background picture job: start returns an id at once, status reports the finished image", async () => {
    const f = fakeHorde();
    const p = createHordeProvider({ apiKey: "k", fetchImpl: f.impl, pollMs: 1 });
    const id = await p.startImage("a red car", new AbortController().signal);
    assert.equal(typeof id, "string");
    assert.ok(f.bodies["POST /generate/async"], "job submitted");
    const job = await p.imageStatus(id, new AbortController().signal);
    assert.ok(job.state === "done" ? job.image?.data === "AAAA" : ["queued", "working"].includes(job.state));
  });

  it("image generation returns base64 (inline or downloaded) and never a censored placeholder", async () => {
    const f = fakeHorde();
    const p = createHordeProvider({ apiKey: "k", fetchImpl: f.impl, pollMs: 1 });
    const r = await p.generateImage!({ prompt: "a red car", model: "auto" }, opts());
    assert.equal(r.images?.[0].data, "AAAA");
    assert.ok(f.bodies["POST /generate/async"].prompt.endsWith(`### ${IMAGE_NEGATIVE}`), "negative prompt is sent");
    assert.equal(f.bodies["POST /generate/async"].params.width, 512);
    assert.equal(pickHordeImageModel([{ name: "SDXL 1.0", count: 3 }, { name: "Deliberate", count: 2, eta: 10 }]), "Deliberate");
    const censored = fakeHorde((path) => (path === "/generate/status/g1" ? json({ generations: [{ img: "AAAA", censored: true }] }) : undefined));
    const p2 = createHordeProvider({ apiKey: "k", fetchImpl: censored.impl, pollMs: 1 });
    await assert.rejects(() => p2.generateImage!({ prompt: "x", model: "auto" }, opts()), /no image/i);
  });

  it("a rejected personal key falls back to the anonymous key; a pasted NAME=value key is cleaned", async () => {
    const seen: string[] = [];
    const f = fakeHorde((path, method) => {
      return undefined;
    });
    const impl = (async (url: string, init: any = {}) => {
      seen.push(init.headers?.apikey);
      if (init.headers?.apikey !== "0000000000") return json({ message: "No user matching sent API Key" }, 401);
      return (f.impl as any)(url, init);
    }) as unknown as typeof fetch;
    const p = createHordeProvider({ apiKey: 'AI_HORDE_API_KEY="abc123"', fetchImpl: impl, pollMs: 1 });
    const r = await p.stream({ messages: [{ role: "user", content: "Hi" }], model: "auto", temperature: 0.7, maxTokens: 100 }, opts());
    assert.equal(r.content, "Hello there!");
    assert.equal(seen[0], "abc123", "key was cleaned of the NAME= prefix and quotes");
    assert.ok(seen.includes("0000000000"));
  });

  it("errors are classified: blocked -> auth, no worker -> empty, 429 -> rate_limit", async () => {
    const auth = createHordeProvider({ apiKey: "bad", fetchImpl: fakeHorde((p, m) => (m === "POST" ? json({ message: "Blocked" }, 403) : undefined)).impl, pollMs: 1 });
    await assert.rejects(() => auth.stream({ messages: [{ role: "user", content: "Hi" }], model: "auto", temperature: 0.7, maxTokens: 100 }, opts()), (e: any) => e.kind === "auth");
    const none = createHordeProvider({ apiKey: "k", fetchImpl: fakeHorde((p) => (p === "/generate/text/status/t1" ? json({ is_possible: false }) : undefined)).impl, pollMs: 1 });
    await assert.rejects(() => none.stream({ messages: [{ role: "user", content: "Hi" }], model: "auto", temperature: 0.7, maxTokens: 100 }, opts()), (e: any) => e.kind === "empty");
    const rl = createHordeProvider({ apiKey: "k", fetchImpl: fakeHorde((p, m) => (m === "POST" ? json({ message: "slow down" }, 429) : undefined)).impl, pollMs: 1 });
    await assert.rejects(() => rl.stream({ messages: [{ role: "user", content: "Hi" }], model: "auto", temperature: 0.7, maxTokens: 100 }, opts()), (e: any) => e.kind === "rate_limit");
  });

  it("helpers: prompt keeps newest turns, text is cleaned, model choice prefers 7-34B chat models", () => {
    const long: ChatMessage[] = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `message ${i} ` + "x".repeat(600) }) as ChatMessage);
    const prompt = buildHordePrompt([{ role: "system", content: "S" }, ...long]);
    assert.ok(prompt.length <= 12_100);
    assert.ok(prompt.includes("message 39"));
    assert.ok(!prompt.includes("message 0 "));
    assert.equal(cleanHordeText("SAMZ: Hi\nUser: more"), "Hi");
    assert.equal(pickHordeTextModel([{ name: "a/Tiny-1B", count: 2 }, { name: "a/Qwen2.5-14B-Instruct", count: 2 }, { name: "a/Llama-3-405B-Instruct", count: 1, eta: 200 }]), "a/Qwen2.5-14B-Instruct");
    assert.deepEqual(mapHordeModels([{ name: "m", count: 1 }, { name: "gone", count: 0 }]).map((m) => m.id), ["m"]);
  });
});

describe("picture requests that name a file type", () => {
  it("'PNG create kro' / 'jpg banao' are picture requests; plain chat is not", () => {
    const u = (t: string): ChatMessage[] => [{ role: "user", content: t }];
    assert.equal(detectIntent(u("Roman Urdu bolo or css nhi PNG create kro na")), "image");
    assert.equal(detectIntent(u("ek jpg banao sher ki")), "image");
    assert.equal(detectIntent(u("how do I convert a png to jpg?")), "text");
    assert.equal(detectIntent(u("css banao button ke liye")), "text");
  });
  it("a subject-less request borrows the previous message as its subject", () => {
    const m: ChatMessage[] = [{ role: "user", content: "ek gussay wala robot red eyes" }, { role: "assistant", content: "ok" }, { role: "user", content: "PNG create kro na" }];
    assert.match(buildImagePrompt(m), /robot red eyes/);
  });
});

describe("messy picture requests", () => {
  const u = (t: string): ChatMessage[] => [{ role: "user", content: t }];
  it("any word order works and the subject is cleaned up", () => {
    for (const t of ["create a cat pictures", "cat pictures create", "cat ka png banao", "billi ki tasveer bana do", "mujhe cat ki jpg chahiye", "give me a picture of a cat"]) {
      assert.equal(detectIntent(u(t)), "image", t);
      assert.match(buildImagePrompt(u(t)), /^(cat|a cat|picture of a cat|of a cat)?[^,]*cat/i, t);
    }
    assert.equal(extractImageSubject("create a cat pictures"), "cat");
    assert.equal(extractImageSubject("billi ki tasveer bana do"), "cat");
    assert.match(buildImagePrompt(u("create a cat pictures")), /^cat, professional quality/);
  });
  it("format: PNG by default, JPG only when asked", () => {
    assert.equal(requestedImageFormat("create a cat pictures"), "png");
    assert.equal(requestedImageFormat("cat ki jpg banao"), "jpeg");
    assert.equal(requestedImageFormat("make a JPEG of a car"), "jpeg");
    assert.equal(requestedImageFormat("png or jpg"), "png");
  });
  it("questions about files are not picture requests", () => {
    assert.equal(detectIntent(u("how do I convert png to jpg")), "text");
    assert.equal(detectIntent(u("I need a png converter tool")), "text");
  });
});

describe("bare picture requests", () => {
  it("a short noun phrase ending in a picture word is an image request; statements and questions are not", () => {
    for (const t of ["Cat and dog picture", "red car photo", "lion ki tasveer", "sunset wallpaper"]) assert.equal(isImageRequestText(t), true, t);
    for (const t of ["my picture is blurry", "what is a picture?", "this photo is nice", "hello"]) assert.equal(isImageRequestText(t), false, t);
  });
});

describe("long picture prompts", () => {
  it("a very long description is shortened at a natural break, keeps its subject and drops the request words", () => {
    const long = "Create a hyper realistic image of a black sports car on a futuristic luxury city street at night. " + "Glowing neon blue and purple lights reflecting beautifully on the glossy car body, aggressive aerodynamic design, sharp LED headlights, wet reflective road, skyscrapers in the background, cinematic atmosphere, dramatic lighting, premium automotive photography, extremely detailed textures, realistic reflections, low-angle camera shot, professional DSLR quality, breathtaking composition, 4K photorealistic, no text, no watermark. PNG banao";
    const p = buildImagePrompt([{ role: "user", content: long }]);
    assert.ok(p.length <= 330, `length ${p.length}`);
    assert.match(p, /black sports car/);
    assert.ok(!/png banao|create/i.test(p));
  });
});

import { extractSvg } from "../lib/ai/svg";
import { isDesignRequest } from "../lib/ai/intent";
describe("vector pictures", () => {
  it("extracts and sanitises model SVG", () => {
    const raw = 'Here you go:\n```svg\n<svg viewBox="0 0 1024 1024"><script>alert(1)</script><rect width="1024" height="1024" fill="#123" onclick="x()"/><circle cx="512" cy="400" r="200" fill="#4af"/><text x="512" y="800" text-anchor="middle">SAM</text><image href="http://evil/x.png"/><path d="M0 0L10 10" stroke="#fff" stroke-width="3" fill="none"/><path d="M20 20L90 90" stroke="#fff" stroke-width="3"/></svg>\n```';
    const svg = extractSvg(raw)!;
    assert.ok(svg.includes("xmlns="));
    assert.ok(!/script|onclick|<image|evil/i.test(svg));
    assert.ok(svg.includes(">SAM</text>"));
    assert.equal(extractSvg("sorry, no"), null);
  });
  it("logos, names and cartoons are designed; photos are not", () => {
    for (const t of ["Ek logo banao attractive sa Sam name ka png ma", "cartoon cat", "poster for eid", "make a sticker"]) assert.equal(isDesignRequest(t), true, t);
    for (const t of ["Create a cat picture", "Cat and dog picture", "realistic photo of a lion"]) assert.equal(isDesignRequest(t), false, t);
  });
});

import { repairTruncatedSvg } from "../lib/ai/svg";
describe("cut-off svg", () => {
  it("is repaired by closing open tags", () => {
    const cut = '<svg viewBox="0 0 1024 1024"><defs><linearGradient id="a"><stop offset="0" stop-color="#f00"/></linearGradient></defs><g><rect width="1024" height="1024" fill="url(#a)"/><circle cx="500" cy="500" r="200" fill="#fa0"/><path d="M0 0 L10 10" stroke="#000" stroke-width="2"/><circle cx="3';
    const fixed = extractSvg(cut)!;
    assert.ok(fixed && fixed.endsWith("</svg>") && fixed.includes("</g>"));
    assert.equal(repairTruncatedSvg("no svg here"), null);
  });
});
