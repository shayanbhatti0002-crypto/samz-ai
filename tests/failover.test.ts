import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEvent, initialStreamState } from "../lib/ai/events";
import { AllProvidersUnavailableError, ProviderError } from "../lib/ai/errors";
import { DEFAULT_FAILOVER_CONFIG, FailoverManager, IDENTITY_RULE, type FailoverConfig } from "../lib/ai/failover-manager";
import { HealthTracker } from "../lib/ai/health";
import { acquire, rateLimit, release } from "../lib/ai/inflight";
import { redact, setLogSink } from "../lib/ai/logger";
import { ModelRegistry, pickBestModel } from "../lib/ai/model-registry";
import { AIProviderManager } from "../lib/ai/provider-manager";
import { createGeminiProvider, toGeminiPayload } from "../lib/ai/providers/gemini";
import { createGroqProvider } from "../lib/ai/providers/groq";
import { createOpenRouterProvider } from "../lib/ai/providers/openrouter";
import { buildImagePrompt, detectIntent, IMAGE_PLACEHOLDER } from "../lib/ai/intent";
import { prepareMessages } from "../lib/ai/attachments";
import { toOpenAIMessages } from "../lib/ai/providers/openai-compat";
import { toApiMessages, type Msg } from "../lib/client/store";
import { RetryManager } from "../lib/ai/retry-manager";
import { SSEParser } from "../lib/ai/response-normalizer";
import { validateChatRequest } from "../lib/ai/validate";
import {
  FRIENDLY_UNAVAILABLE,
  type ChatRequest,
  type ImagePart,
  type ImageRequest,
  type FailoverEvent,
  type Provider,
  type ProviderId,
  type ProviderRequest,
  type StreamOptions,
} from "../lib/ai/types";

setLogSink(() => {}); // keep test output clean

// ---------- helpers ----------
type Behavior = (req: ProviderRequest, opts: StreamOptions) => Promise<string>;

type ImageBehavior = (req: ImageRequest, opts: StreamOptions) => Promise<{ content?: string; images: ImagePart[] }>;
const PNG: ImagePart = { mime: "image/png", data: "iVBORw0KGgo=" };
const makesImage = (content = ""): ImageBehavior => async () => ({ content, images: [PNG] });
const imageFails = (kind: ConstructorParameters<typeof ProviderError>[0], status?: number): ImageBehavior => async () => {
  throw new ProviderError(kind, "img boom SECRET-DETAIL", status);
};

function mockProvider(id: ProviderId, behavior: Behavior, configured = true, image?: ImageBehavior, caps: { vision?: boolean; documents?: boolean } = {}) {
  const calls: Array<{ req: ProviderRequest; signal: AbortSignal }> = [];
  const imageCalls: ImageRequest[] = [];
  const provider: Provider = {
    id,
    label: id,
    capabilities: { imageGeneration: !!image, vision: !!caps.vision, documents: !!caps.documents },
    generateImage: image
      ? async (req, opts) => {
          imageCalls.push(req);
          const r = await image(req, opts);
          return { content: r.content ?? "", images: r.images, provider: id, model: req.model, latencyMs: 1 };
        }
      : undefined,
    isConfigured: () => configured,
    async stream(req, opts) {
      calls.push({ req, signal: opts.signal });
      const content = await behavior(req, opts);
      return { content, provider: id, model: req.model, latencyMs: 1 };
    },
    async listModels() {
      return [{ id: `${id}-live-model`, name: id, provider: id }];
    },
  };
  return { provider, calls, imageCalls };
}

const answers = (text: string): Behavior => async (_r, o) => {
  o.onDelta(text);
  return text;
};
const fails = (kind: ConstructorParameters<typeof ProviderError>[0], status?: number): Behavior => async () => {
  throw new ProviderError(kind, "boom SECRET-DETAIL", status);
};
const hangsUntilAborted: Behavior = (_r, o) =>
  new Promise((_res, rej) => o.signal.addEventListener("abort", () => rej(new ProviderError("aborted", "aborted")), { once: true }));

// these scenarios exercise the generic failover logic with Gemini as the first provider (production now starts with AI Horde)
const FAST: FailoverConfig = { ...DEFAULT_FAILOVER_CONFIG, priority: ["gemini", "openrouter", "groq", "horde"], retryBaseDelayMs: 1 };

function build(
  p: { gemini: Provider; openrouter: Provider; groq: Provider },
  config: FailoverConfig = FAST,
) {
  const health = new HealthTracker();
  const registry = new ModelRegistry(p as Record<ProviderId, Provider>, {});
  const fm = new FailoverManager(p as Record<ProviderId, Provider>, registry, health, new RetryManager(), config);
  return { fm, health, registry };
}

function req(overrides: Partial<ChatRequest> = {}): ChatRequest {
  return {
    requestId: "req-12345678",
    messages: [{ role: "user", content: "Explain artificial intelligence." }],
    settings: { systemPrompt: "SYS-PROMPT" },
    routing: { mode: "auto" },
    ...overrides,
  };
}

async function run(fm: FailoverManager, r: ChatRequest, signal = new AbortController().signal) {
  const events: FailoverEvent[] = [];
  let error: unknown;
  let result;
  try {
    result = await fm.run(r, (e) => events.push(e), signal);
  } catch (e) {
    error = e;
  }
  const state = events.reduce(applyEvent, initialStreamState());
  return { events, state, error, result };
}

// Real-adapter helpers: fake fetch that returns SSE bodies
function sseBody(chunks: string[], failAfter = -1): Response {
  const enc = new TextEncoder();
  let i = 0;
  const stream = new ReadableStream<Uint8Array>({
    pull(ctrl) {
      if (failAfter >= 0 && i >= failAfter) {
        ctrl.error(new Error("connection reset"));
        return;
      }
      if (i >= chunks.length) return ctrl.close();
      ctrl.enqueue(enc.encode(chunks[i++]));
    },
  });
  return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } });
}
const geminiChunk = (t: string) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })}\r\n\r\n`;
const oaChunk = (t: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: t } }] })}\n\n`;

// ---------- the 10 required scenarios ----------
describe("Failover scenarios", () => {
  it("TEST 1: Gemini works -> Gemini answer, other providers untouched", async () => {
    const g = mockProvider("gemini", answers("Gemini answer"));
    const o = mockProvider("openrouter", answers("OR answer"));
    const q = mockProvider("groq", answers("Groq answer"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, req());
    assert.equal(r.state.content, "Gemini answer");
    assert.equal(r.state.done?.provider, "gemini");
    assert.equal(r.state.done?.usedFallback, false);
    assert.equal(o.calls.length + q.calls.length, 0);
  });

  it("TEST 2: Gemini fails (503) -> OpenRouter answers automatically", async () => {
    const g = mockProvider("gemini", fails("server", 503));
    const o = mockProvider("openrouter", answers("OR answer"));
    const q = mockProvider("groq", answers("Groq answer"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, req());
    assert.equal(r.state.content, "OR answer");
    assert.equal(r.state.done?.provider, "openrouter");
    assert.equal(r.state.done?.usedFallback, true);
    assert.equal(g.calls.length, 2, "one bounded retry on transient 5xx, then failover");
    assert.equal(q.calls.length, 0);
  });

  it("TEST 3: Gemini + OpenRouter fail -> Groq answers", async () => {
    const g = mockProvider("gemini", fails("network"));
    const o = mockProvider("openrouter", fails("server", 502));
    const q = mockProvider("groq", answers("Groq answer"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, req());
    assert.equal(r.state.content, "Groq answer");
    assert.equal(r.state.done?.provider, "groq");
    assert.equal(r.events.filter((e) => e.type === "done").length, 1);
  });

  it("TEST 4: Gemini rate limit (real adapter, HTTP 429) -> OpenRouter, no retry on 429", async () => {
    let geminiFetches = 0;
    const gemini = createGeminiProvider({
      apiKey: "k",
      fetchImpl: async () => {
        geminiFetches++;
        return new Response("RESOURCE_EXHAUSTED", { status: 429, headers: { "retry-after": "5" } });
      },
    });
    const o = mockProvider("openrouter", answers("OR answer"));
    const q = mockProvider("groq", answers("Groq answer"));
    const { fm, health } = build({ gemini, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, req());
    assert.equal(r.state.done?.provider, "openrouter");
    assert.equal(geminiFetches, 1);
    assert.ok(health.isCoolingDown("gemini"), "rate-limited provider enters cool-down");
  });

  it("TEST 5: Gemini timeout (real adapter, hanging connection) -> OpenRouter", async () => {
    const gemini = createGeminiProvider({
      apiKey: "k",
      fetchImpl: (_u, init) =>
        new Promise((_res, rej) => init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))),
    });
    const o = mockProvider("openrouter", answers("OR answer"));
    const q = mockProvider("groq", answers("Groq answer"));
    const config: FailoverConfig = {
      ...FAST,
      timeouts: { ...FAST.timeouts, gemini: { connectMs: 40, idleMs: 40, totalMs: 100 } },
    };
    const { fm } = build({ gemini, openrouter: o.provider, groq: q.provider }, config);
    const t0 = Date.now();
    const r = await run(fm, req());
    assert.equal(r.state.done?.provider, "openrouter");
    assert.ok(Date.now() - t0 < 1500);
  });

  it("TEST 6: all providers unavailable -> exactly one friendly message, no raw errors", async () => {
    const g = mockProvider("gemini", fails("server", 500));
    const o = mockProvider("openrouter", fails("rate_limit", 429));
    const q = mockProvider("groq", fails("auth", 401));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, req());
    assert.ok(r.error instanceof AllProvidersUnavailableError);
    const errs = r.events.filter((e) => e.type === "error");
    assert.equal(errs.length, 1);
    assert.equal((errs[0] as any).message, FRIENDLY_UNAVAILABLE);
    assert.equal(r.events.filter((e) => e.type === "done").length, 0);
    assert.ok(!JSON.stringify(r.events).includes("SECRET-DETAIL"), "raw provider error never reaches the client");
    assert.equal(q.calls.length, 1, "permanent auth error is not retried");
  });

  it("TEST 7: multi-turn context + system prompt identical across providers", async () => {
    const g = mockProvider("gemini", fails("server", 503));
    const o = mockProvider("openrouter", fails("empty"));
    const q = mockProvider("groq", answers("Groq answer"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const history: ChatRequest["messages"] = [
      { role: "user", content: "My name is Shayan." },
      { role: "assistant", content: "Nice to meet you, Shayan." },
      { role: "user", content: "What is my name?" },
    ];
    await run(fm, req({ messages: history }));
    for (const c of [g.calls[0], o.calls[0], q.calls[0]]) {
      assert.deepEqual(c.req.messages, [{ role: "system", content: `SYS-PROMPT\n\n${IDENTITY_RULE}` }, ...history]);
    }
  });

  it("TEST 8: Stop cancels the active provider request and no further provider is tried", async () => {
    const g = mockProvider("gemini", hangsUntilAborted);
    const o = mockProvider("openrouter", answers("OR answer"));
    const q = mockProvider("groq", answers("Groq answer"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const ctl = new AbortController();
    const pending = run(fm, req(), ctl.signal);
    await new Promise((r) => setTimeout(r, 25));
    ctl.abort();
    const r = await pending;
    assert.ok(r.error instanceof ProviderError && (r.error as ProviderError).kind === "aborted");
    assert.equal(g.calls[0].signal.aborted, true, "active provider request was cancelled");
    assert.equal(o.calls.length + q.calls.length, 0, "no fallback after the user pressed stop");
    assert.equal(r.events.filter((e) => e.type === "error" || e.type === "done").length, 0);
  });

  it("TEST 9: stream breaks midway (real adapter) -> partial text replaced by ONE complete answer", async () => {
    const gemini = createGeminiProvider({
      apiKey: "k",
      fetchImpl: async () => sseBody([geminiChunk("Half an ans"), geminiChunk("wer that dies")], 2),
    });
    const o = mockProvider("openrouter", answers("The complete fallback answer."));
    const q = mockProvider("groq", answers("Groq answer"));
    const { fm } = build({ gemini, openrouter: o.provider, groq: q.provider }, { ...FAST, maxRetries: 0 });
    const r = await run(fm, req());
    const types = r.events.map((e) => e.type);
    assert.ok(types.includes("reset"), "incomplete output is cleared");
    assert.ok(types.indexOf("reset") < types.lastIndexOf("delta"));
    assert.equal(r.state.content, "The complete fallback answer.");
    assert.equal(r.events.filter((e) => e.type === "done").length, 1);
  });

  it("TEST 10: switching providers keeps history; manual mode respects choice and fallback flag", async () => {
    const g = mockProvider("gemini", answers("G"));
    const o = mockProvider("openrouter", answers("O"));
    const q = mockProvider("groq", fails("server", 500));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const history: ChatRequest["messages"] = [
      { role: "user", content: "one" },
      { role: "assistant", content: "two" },
      { role: "user", content: "three" },
    ];
    // manual groq, fallback allowed -> groq tried first, then gemini by priority
    const a = await run(fm, req({ messages: history, routing: { mode: "manual", provider: "groq", model: "llama-x", fallback: true } }));
    assert.equal(q.calls[0].req.model, "llama-x");
    assert.equal(a.state.done?.provider, "gemini");
    assert.deepEqual(g.calls[0].req.messages.slice(1), history);
    // manual groq, fallback disabled -> never leaves groq
    const g2 = mockProvider("gemini", answers("G"));
    const o2 = mockProvider("openrouter", answers("O"));
    const q2 = mockProvider("groq", fails("server", 500));
    const { fm: fm2 } = build({ gemini: g2.provider, openrouter: o2.provider, groq: q2.provider });
    const b = await run(fm2, req({ routing: { mode: "manual", provider: "groq", fallback: false } }));
    assert.ok(b.error instanceof AllProvidersUnavailableError);
    assert.equal(g2.calls.length + o2.calls.length, 0);
  });
});

// ---------- extra reliability checks ----------
describe("Reliability details", () => {
  it("empty response triggers fallback", async () => {
    const g = mockProvider("gemini", async () => {
      throw new ProviderError("empty", "empty");
    });
    const o = mockProvider("openrouter", answers("OR"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: mockProvider("groq", answers("Q")).provider });
    assert.equal((await run(fm, req())).state.done?.provider, "openrouter");
  });

  it("invalid model: same provider retried once with a live, compatible model (reported, not silent)", async () => {
    const models: string[] = [];
    const g = mockProvider("gemini", async (r, o) => {
      models.push(r.model);
      if (r.model === "gemini-old") throw new ProviderError("invalid_model", "404", 404);
      o.onDelta("ok");
      return "ok";
    });
    const { fm } = build({ gemini: g.provider, openrouter: mockProvider("openrouter", answers("O")).provider, groq: mockProvider("groq", answers("Q")).provider });
    const r = await run(fm, req({ routing: { mode: "auto", models: { gemini: "gemini-old" } } }));
    assert.deepEqual(models, ["gemini-old", "gemini-live-model"]);
    assert.equal(r.state.done?.provider, "gemini");
    assert.equal(r.state.done?.substituted, true);
    assert.equal(r.state.done?.requestedModel, "gemini-old");
  });

  it("unconfigured providers are skipped; cooling-down providers go last in auto mode", async () => {
    const g = mockProvider("gemini", answers("G"), false);
    const o = mockProvider("openrouter", answers("O"));
    const q = mockProvider("groq", answers("Q"));
    const { fm, health } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    assert.deepEqual(fm.plan({ mode: "auto" }).map((p) => p.id), ["openrouter", "groq"]);
    health.recordFailure("openrouter", "rate_limit", 60_000);
    assert.deepEqual(fm.plan({ mode: "auto" }).map((p) => p.id), ["groq", "openrouter"]);
  });

  it("deadline: does not start new attempts when time is nearly out", async () => {
    const g = mockProvider("gemini", fails("timeout"));
    const o = mockProvider("openrouter", answers("O"));
    const { fm } = build(
      { gemini: g.provider, openrouter: o.provider, groq: mockProvider("groq", answers("Q")).provider },
      { ...FAST, deadlineMs: 3000, minAttemptMs: 4000 },
    );
    const r = await run(fm, req());
    assert.ok(r.error instanceof AllProvidersUnavailableError);
  });

  it("OpenRouter + Groq adapters stream OpenAI-style SSE across chunk boundaries and CRLF", async () => {
    const body = ': OPENROUTER PROCESSING\n\n' + oaChunk("Hel") + 'data: {"choices":[{"delta":{"con' ;
    const rest = 'tent":"lo"}}]}\r\n\r\ndata: [DONE]\n\n';
    const mk = () => async () => sseBody([body, rest]);
    for (const p of [createOpenRouterProvider({ apiKey: "k", fetchImpl: mk() }), createGroqProvider({ apiKey: "k", fetchImpl: mk() })]) {
      let seen = "";
      const res = await p.stream(
        { messages: [{ role: "user", content: "hi" }], model: "m", temperature: 0.5, maxTokens: 100 },
        { signal: new AbortController().signal, onDelta: (t) => (seen += t), timeouts: { connectMs: 1000, idleMs: 1000, totalMs: 2000 } },
      );
      assert.equal(res.content, "Hello");
      assert.equal(seen, "Hello");
    }
  });

  it("OpenRouter in-stream error object is classified, not shown", async () => {
    const p = createOpenRouterProvider({
      apiKey: "k",
      fetchImpl: async () => sseBody([oaChunk("part"), `data: ${JSON.stringify({ error: { code: 503, message: "overloaded" } })}\n\n`]),
    });
    await assert.rejects(
      p.stream({ messages: [{ role: "user", content: "x" }], model: "m", temperature: 1, maxTokens: 50 }, {
        signal: new AbortController().signal,
        onDelta: () => {},
        timeouts: { connectMs: 500, idleMs: 500, totalMs: 1000 },
      }),
      (e: any) => e instanceof ProviderError && e.kind === "server",
    );
  });

  it("HTTP status classification", async () => {
    const kinds: Record<number, string> = { 429: "rate_limit", 500: "server", 502: "server", 503: "server", 504: "server", 401: "auth", 404: "invalid_model" };
    for (const [status, kind] of Object.entries(kinds)) {
      const p = createGroqProvider({ apiKey: "k", fetchImpl: async () => new Response("x", { status: Number(status) }) });
      await assert.rejects(
        p.stream({ messages: [{ role: "user", content: "x" }], model: "m", temperature: 1, maxTokens: 50 }, {
          signal: new AbortController().signal,
          onDelta: () => {},
          timeouts: { connectMs: 500, idleMs: 500, totalMs: 1000 },
        }),
        (e: any) => e.kind === kind,
        `status ${status}`,
      );
    }
  });

  it("Gemini payload: system -> systemInstruction, assistant -> model, same-role turns merged", () => {
    const { system, contents } = toGeminiPayload([
      { role: "system", content: "S" },
      { role: "user", content: "a" },
      { role: "user", content: "b" },
      { role: "assistant", content: "c" },
    ]);
    assert.equal(system, "S");
    assert.deepEqual(contents.map((c) => c.role), ["user", "model"]);
    assert.equal(contents[0].parts.length, 2);
  });

  it("SSE parser, request validation, in-flight dedupe, redaction, model picking", () => {
    const p = new SSEParser();
    assert.deepEqual([...p.feed("data: a\r"), ...p.feed("\n\r\ndata: b\n\n")], ["a", "b"]);

    const good = { requestId: "abcdefgh1234", messages: [{ role: "user", content: "hi" }], routing: { mode: "auto" } };
    assert.equal(validateChatRequest(good).ok, true);
    assert.equal(validateChatRequest({ ...good, messages: [{ role: "system", content: "x" }] }).ok, false);
    assert.equal(validateChatRequest({ ...good, settings: { temperature: 9 } }).ok, false);
    assert.equal(validateChatRequest({ ...good, routing: { mode: "manual", provider: "evil" } }).ok, false);
    assert.equal(validateChatRequest({ ...good, routing: { mode: "manual", provider: "groq", model: "a b;rm" } }).ok, false);

    assert.equal(acquire("dup-request-1"), true);
    assert.equal(acquire("dup-request-1"), false);
    release("dup-request-1");
    assert.equal(acquire("dup-request-1"), true);
    release("dup-request-1");

    assert.equal(rateLimit("ip", 2, 1000, 0), true);
    assert.equal(rateLimit("ip", 2, 1000, 1), true);
    assert.equal(rateLimit("ip", 2, 1000, 2), false);

    assert.ok(!redact("key=AIzaSyA1234567890abcdefghijklmnop and Bearer sk-or-v1-abcdefghijkl").includes("AIza"));
    assert.equal(pickBestModel("groq", [{ id: "x", name: "x", provider: "groq" }, { id: "openai/gpt-oss-120b", name: "", provider: "groq" }], new Set()), "openai/gpt-oss-120b");
    assert.equal(
      pickBestModel("gemini", ["gemini-2.5-flash-lite", "gemini-3.0-flash", "gemini-2.5-flash", "gemini-3.5-pro"].map((id) => ({ id, name: id, provider: "gemini" as const })), new Set()),
      "gemini-3.0-flash",
    );
  });

  it("AIProviderManager.fromEnv reports configured providers without leaking keys", async () => {
    // Gemini is switched off: its key is ignored; Groq (fast) is first by default, AI Horde stays a backup
    const m = AIProviderManager.fromEnv({ AI_HORDE_API_KEY: "horde-test-key-value", GOOGLE_GEMINI_API_KEY: "AIza-test-key-value", GROQ_API_KEY: "" }, async () => new Response("{}", { status: 500 }));
    const s = await m.status();
    assert.deepEqual(s.map((x) => [x.id, x.configured]), [["groq", false], ["openrouter", false], ["horde", true], ["gemini", false]]);
    assert.ok(!JSON.stringify(s).includes("horde-test-key-value"));
    assert.ok(!JSON.stringify(s).includes("AIza-test-key-value"));
  });
});


// ---------- capability routing (image generation) ----------
describe("Capability routing", () => {
  const imgReq = (text = "Generate an image of a red car", extra: Partial<ChatRequest> = {}) => req({ messages: [{ role: "user", content: text }], ...extra });

  it("intent detection: English, Roman Urdu/Hinglish, Urdu script; ignores advice/questions", () => {
    const yes = [
      "Generate an image of a cat",
      "create a logo for my startup",
      "draw a sunset over mountains",
      "mujhe ek tasveer banao sher ki",
      "ek logo bana do EvoTech ke liye",
      "poster design kar ke banao",
      "ek تصویر بناؤ",
      "text to image: neon city",
    ];
    const no = [
      "Explain artificial intelligence.",
      "How to make a logo in Photoshop?",
      "image kaise banate hain",
      "What is an image in Docker?",
      "Write a python function to resize an image",
      "describe this picture",
      "draw conclusions from this data",
      "draw a flowchart of login steps",
    ];
    for (const t of yes) assert.equal(detectIntent([{ role: "user", content: t }]), "image", t);
    for (const t of no) assert.equal(detectIntent([{ role: "user", content: t }]), "text", t);
  });

  it("edit follow-up after an image stays an image request and keeps the earlier prompt", () => {
    const msgs: ChatRequest["messages"] = [
      { role: "user", content: "Generate an image of a red car" },
      { role: "assistant", content: IMAGE_PLACEHOLDER },
      { role: "user", content: "make it blue" },
    ];
    assert.equal(detectIntent(msgs), "image");
    assert.match(buildImagePrompt(msgs), /red car[\s\S]*make it blue/);
    // without a previous image the same sentence is plain text
    assert.equal(detectIntent([{ role: "user", content: "make it blue" }]), "text");
  });

  it("IMG 1: image request -> Gemini makes it; no text stream and no Groq call", async () => {
    const g = mockProvider("gemini", answers("TEXT"), true, makesImage("Here you go"));
    const o = mockProvider("openrouter", answers("O"), true, makesImage());
    const q = mockProvider("groq", answers("Q"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, imgReq());
    assert.equal(r.state.images.length, 1);
    assert.equal(r.state.content, "Here you go");
    assert.equal(r.state.done?.provider, "gemini");
    assert.equal(g.calls.length + o.calls.length + q.calls.length, 0, "text streaming is never used for images");
    assert.match(g.imageCalls[0].prompt, /^red car, professional quality/, "request words are stripped and a professional style is added");
  });

  it("IMG 2: Gemini image fails -> OpenRouter makes it; Groq (text-only) is never tried", async () => {
    const g = mockProvider("gemini", answers("G"), true, imageFails("server", 503));
    const o = mockProvider("openrouter", answers("O"), true, makesImage());
    const q = mockProvider("groq", answers("Q"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, imgReq());
    assert.equal(r.state.done?.provider, "openrouter");
    assert.equal(r.state.done?.usedFallback, true);
    assert.equal(r.state.images.length, 1);
    assert.equal(q.calls.length, 0);
    assert.equal(r.events.filter((e) => e.type === "done").length, 1);
  });

  it("IMG 3: Gemini answers without an image (refusal/empty) -> OpenRouter", async () => {
    const g = mockProvider("gemini", answers("G"), true, async () => ({ content: "I can't", images: [] }));
    const o = mockProvider("openrouter", answers("O"), true, makesImage());
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: mockProvider("groq", answers("Q")).provider });
    const r = await run(fm, imgReq());
    assert.equal(r.state.done?.provider, "openrouter");
    assert.equal(r.state.content, "", "the failed provider's text is not shown");
  });

  it("IMG 4: no image-capable provider configured -> answered in TEXT by Groq (no error shown)", async () => {
    const g = mockProvider("gemini", answers("G"), false, makesImage());
    const o = mockProvider("openrouter", answers("O"), false, makesImage());
    const q = mockProvider("groq", answers("Here is a description of the image..."));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, imgReq());
    assert.equal(r.events.filter((e) => e.type === "error").length, 0);
    assert.equal(r.state.content, "Here is a description of the image...");
    assert.equal(r.state.done?.provider, "groq");
    assert.equal(r.state.images.length, 0);
    const sys = q.calls[0].req.messages[0].content;
    assert.match(sys, /image creation is temporarily unavailable/);
  });

  it("IMG 5: every image provider fails -> same request answered in text (Gemini text), never an error", async () => {
    const g = mockProvider("gemini", answers("Text answer about the car"), true, imageFails("server", 503));
    const o = mockProvider("openrouter", answers("O"), true, imageFails("auth", 401));
    const q = mockProvider("groq", answers("Q"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, imgReq());
    assert.equal(r.error, undefined);
    assert.equal(r.events.filter((e) => e.type === "error").length, 0);
    assert.equal(r.events.filter((e) => e.type === "done").length, 1);
    assert.equal(r.events.filter((e) => e.type === "image").length, 0);
    assert.equal(r.state.content, "Text answer about the car");
    assert.ok(!JSON.stringify(r.events).includes("SECRET-DETAIL"));
    assert.equal(g.calls.length, 1, "text fallback used the normal chain");
  });

  it("IMG 5b: image fails everywhere AND first text provider fails -> next text provider answers", async () => {
    const g = mockProvider("gemini", fails("server", 503), true, imageFails("server", 500));
    const o = mockProvider("openrouter", fails("rate_limit", 429), true, imageFails("server", 500));
    const q = mockProvider("groq", answers("Groq text answer"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, imgReq());
    assert.equal(r.state.content, "Groq text answer");
    assert.equal(r.events.filter((e) => e.type === "error").length, 0);
  });

  it("IMG 5c: only if literally everything is down does the user see the single friendly message", async () => {
    const g = mockProvider("gemini", fails("server", 503), true, imageFails("server", 500));
    const o = mockProvider("openrouter", fails("server", 503), true, imageFails("server", 500));
    const q = mockProvider("groq", fails("server", 503));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, imgReq());
    const errs = r.events.filter((e) => e.type === "error");
    assert.equal(errs.length, 1);
    assert.equal((errs[0] as any).message, FRIENDLY_UNAVAILABLE);
  });

  it("IMG 6: manual Groq with fallback OFF + image request still goes to a capable provider; text still obeys the choice", async () => {
    const g = mockProvider("gemini", answers("G"), true, makesImage());
    const q = mockProvider("groq", answers("Q"));
    const { fm } = build({ gemini: g.provider, openrouter: mockProvider("openrouter", answers("O")).provider, groq: q.provider });
    const routing = { mode: "manual" as const, provider: "groq" as const, fallback: false };
    const img = await run(fm, imgReq("create a poster of a lion", { routing }));
    assert.equal(img.state.done?.provider, "gemini");
    const txt = await run(fm, req({ routing }));
    assert.equal(txt.state.done?.provider, "groq");
    assert.equal(g.calls.length, 0);
  });

  it("IMG 7: invalid image model -> same provider tries its next candidate model", async () => {
    const used: string[] = [];
    const g = mockProvider("gemini", answers("G"), true, async (r) => {
      used.push(r.model);
      if (r.model === "gemini-2.5-flash-image") throw new ProviderError("invalid_model", "404", 404);
      return { images: [PNG] };
    });
    const { fm } = build({ gemini: g.provider, openrouter: mockProvider("openrouter", answers("O")).provider, groq: mockProvider("groq", answers("Q")).provider });
    const r = await run(fm, imgReq());
    assert.equal(used.length, 2);
    assert.equal(r.state.done?.provider, "gemini");
  });

  it("IMG 8: Stop cancels an in-flight image request and nothing else is tried", async () => {
    const g = mockProvider("gemini", answers("G"), true, (_r, o) => new Promise((_res, rej) => o.signal.addEventListener("abort", () => rej(new ProviderError("aborted", "a")), { once: true })));
    const o = mockProvider("openrouter", answers("O"), true, makesImage());
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: mockProvider("groq", answers("Q")).provider });
    const ctl = new AbortController();
    const pending = run(fm, imgReq(), ctl.signal);
    await new Promise((r) => setTimeout(r, 20));
    ctl.abort();
    const r = await pending;
    assert.ok(r.error instanceof ProviderError && (r.error as ProviderError).kind === "aborted");
    assert.equal(o.imageCalls.length, 0);
  });

  it("plain text questions are unaffected (Gemini streams as before)", async () => {
    const g = mockProvider("gemini", answers("Gemini text"), true, makesImage());
    const { fm } = build({ gemini: g.provider, openrouter: mockProvider("openrouter", answers("O")).provider, groq: mockProvider("groq", answers("Q")).provider });
    const r = await run(fm, req());
    assert.equal(r.state.content, "Gemini text");
    assert.equal(g.imageCalls.length, 0);
  });

  it("real Gemini adapter: sends responseModalities and parses camelCase + snake_case inline data", async () => {
    let body: any;
    const camel = createGeminiProvider({
      apiKey: "k",
      fetchImpl: async (_u, init) => {
        body = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }, { inlineData: { mimeType: "image/png", data: "AAA=" } }] } }] }), { status: 200 });
      },
    });
    const opts = { signal: new AbortController().signal, onDelta: () => {}, timeouts: { connectMs: 1000, idleMs: 1000, totalMs: 1000 } };
    const a = await camel.generateImage!({ prompt: "cat", model: "m" }, opts);
    assert.deepEqual(body.generationConfig.responseModalities, ["TEXT", "IMAGE"]);
    assert.equal(a.images?.[0].data, "AAA=");
    assert.equal(a.content, "ok");
    const snake = createGeminiProvider({
      apiKey: "k",
      fetchImpl: async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inline_data: { mime_type: "image/jpeg", data: "BBB=" } }] } }] }), { status: 200 }),
    });
    const b = await snake.generateImage!({ prompt: "cat", model: "m" }, opts);
    assert.equal(b.images?.[0].mime, "image/jpeg");
    const noImg = createGeminiProvider({ apiKey: "k", fetchImpl: async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "sorry" }] } }] }), { status: 200 }) });
    await assert.rejects(noImg.generateImage!({ prompt: "x", model: "m" }, opts), (e: any) => e.kind === "empty");
  });

  it("real OpenRouter adapter: /images endpoint, parses b64_json; 429 and timeout are classified; Groq has no image capability", async () => {
    let url = "";
    const ok = createOpenRouterProvider({
      apiKey: "k",
      fetchImpl: async (u) => {
        url = String(u);
        return new Response(JSON.stringify({ data: [{ b64_json: "CCC=", media_type: "image/webp" }] }), { status: 200 });
      },
    });
    const opts = { signal: new AbortController().signal, onDelta: () => {}, timeouts: { connectMs: 1000, idleMs: 1000, totalMs: 1000 } };
    const r = await ok.generateImage!({ prompt: "cat", model: "google/gemini-2.5-flash-image" }, opts);
    assert.equal(url, "https://openrouter.ai/api/v1/images");
    assert.deepEqual(r.images, [{ mime: "image/webp", data: "CCC=" }]);

    const limited = createOpenRouterProvider({ apiKey: "k", fetchImpl: async () => new Response("slow down", { status: 429 }) });
    await assert.rejects(limited.generateImage!({ prompt: "x", model: "m" }, opts), (e: any) => e.kind === "rate_limit");

    const hang = createOpenRouterProvider({ apiKey: "k", fetchImpl: (_u, init) => new Promise((_s, rej) => init?.signal?.addEventListener("abort", () => rej(new DOMException("a", "AbortError")))) });
    await assert.rejects(hang.generateImage!({ prompt: "x", model: "m" }, { ...opts, timeouts: { connectMs: 30, idleMs: 30, totalMs: 30 } }), (e: any) => e.kind === "timeout");

    const groq = createGroqProvider({ apiKey: "k" });
    assert.equal(groq.capabilities.imageGeneration, false);
    assert.equal(groq.generateImage, undefined);
  });

  it("reducer: reset clears images too (one complete answer only)", () => {
    let s = initialStreamState();
    s = applyEvent(s, { type: "image", mime: "image/png", data: "X" });
    s = applyEvent(s, { type: "reset" });
    assert.equal(s.images.length, 0);
  });
});


// ---------- attachments (images / PDFs) ----------
describe("Attachments and file routing", () => {
  const IMG = { kind: "image" as const, mime: "image/jpeg", data: "QUJD", name: "photo.jpg" };
  const PDF = { kind: "pdf" as const, mime: "application/pdf", data: "QUJD", name: "doc.pdf" };
  const withFile = (att: typeof IMG | typeof PDF, text = "What is in this?"): ChatRequest =>
    req({ messages: [{ role: "user", content: text, attachments: [att] }] });
  const seesFiles = (c?: { req: ProviderRequest }) => !!c?.req.messages.some((m) => m.attachments?.length);

  it("an attached image routes to vision-capable providers only; Groq never receives it", async () => {
    const g = mockProvider("gemini", answers("It is a cat"), true, undefined, { vision: true, documents: true });
    const q = mockProvider("groq", answers("Q"));
    const { fm } = build({ gemini: g.provider, openrouter: mockProvider("openrouter", answers("O"), true, undefined, { vision: true }).provider, groq: q.provider });
    const r = await run(fm, withFile(IMG));
    assert.equal(r.state.content, "It is a cat");
    assert.ok(seesFiles(g.calls[0]), "Gemini received the image");
    assert.equal(q.calls.length, 0);
  });

  it("Gemini fails on an image -> OpenRouter (vision model) answers; Groq still untouched", async () => {
    const g = mockProvider("gemini", fails("server", 503), true, undefined, { vision: true, documents: true });
    const o = mockProvider("openrouter", answers("OR sees it"), true, undefined, { vision: true, documents: true });
    const q = mockProvider("groq", answers("Q"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, withFile(IMG));
    assert.equal(r.state.done?.provider, "openrouter");
    assert.ok(seesFiles(o.calls[0]));
    assert.equal(o.calls[0].req.model, "google/gemma-3-27b-it", "OpenRouter uses a vision-capable model, not its text default");
    assert.equal(q.calls.length, 0);
  });

  it("OpenRouter vision model unavailable -> next vision candidate on the same provider", async () => {
    const models: string[] = [];
    const g = mockProvider("gemini", fails("server", 503), true, undefined, { vision: true });
    const o = mockProvider("openrouter", async (r, o2) => {
      models.push(r.model);
      if (r.model === "google/gemma-3-27b-it") throw new ProviderError("invalid_model", "404", 404);
      o2.onDelta("ok");
      return "ok";
    }, true, undefined, { vision: true });
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: mockProvider("groq", answers("Q")).provider });
    const r = await run(fm, withFile(IMG));
    assert.deepEqual(models, ["google/gemma-3-27b-it", "google/gemini-2.5-flash"]);
    assert.equal(r.state.done?.provider, "openrouter");
  });

  it("nobody can open the file -> answered in TEXT by Groq without the attachment and WITHOUT an error", async () => {
    const g = mockProvider("gemini", fails("server", 500), true, undefined, { vision: true });
    const o = mockProvider("openrouter", fails("server", 500), true, undefined, { vision: true });
    const q = mockProvider("groq", answers("I couldn't open the file, but tell me what it shows."));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, withFile(IMG));
    assert.equal(r.events.filter((e) => e.type === "error").length, 0);
    assert.equal(r.state.done?.provider, "groq");
    assert.ok(!seesFiles(q.calls[0]), "Groq never receives attachment bytes");
    assert.match(q.calls[0].req.messages[0].content, /cannot open right now/);
    assert.match(q.calls[0].req.messages[1].content, /could not be viewed/);
  });

  it("a PDF needs a provider with document support", async () => {
    const g = mockProvider("gemini", answers("G"), false, undefined, { vision: true, documents: true });
    const o = mockProvider("openrouter", answers("img-only"), true, undefined, { vision: true, documents: false });
    const q = mockProvider("groq", answers("text fallback"));
    const { fm } = build({ gemini: g.provider, openrouter: o.provider, groq: q.provider });
    const r = await run(fm, withFile(PDF));
    assert.equal(o.calls.length, 1, "only the text fallback reached the image-only provider");
    assert.ok(!seesFiles(o.calls[0]), "the PDF bytes were never sent to a provider that can't read PDFs");
    assert.match(o.calls[0].req.messages[0].content, /cannot open right now/);
    assert.equal(r.events.filter((e) => e.type === "error").length, 0);
    assert.equal(q.calls.length, 0);
  });

  it("older attachments become text notes; only the newest message's file is sent", () => {
    const msgs: ChatRequest["messages"] = [
      { role: "user", content: "first", attachments: [IMG] },
      { role: "assistant", content: "ok" },
      { role: "user", content: "second", attachments: [{ ...IMG, name: "b.jpg" }] },
    ];
    const out = prepareMessages(msgs, { vision: true, documents: true });
    assert.equal(out[0].attachments, undefined);
    assert.match(out[0].content, /\[Attached image "photo.jpg"\]/);
    assert.equal(out[2].attachments?.length, 1);
    assert.equal(prepareMessages(msgs, { vision: false, documents: false })[2].attachments, undefined);
  });

  it("follow-up question after an image (no new file) still counts as vision", () => {
    const msgs: ChatRequest["messages"] = [
      { role: "user", content: "what is this", attachments: [IMG] },
      { role: "assistant", content: "a cat" },
      { role: "user", content: "what colour is it?" },
    ];
    assert.equal(detectIntent(msgs), "vision");
    assert.equal(detectIntent([{ role: "user", content: "generate an image of a dog", attachments: [IMG] }]), "image");
  });

  it("adapters: Gemini inlineData, OpenAI-style image_url / file parts, plain strings otherwise", () => {
    const g = toGeminiPayload([{ role: "user", content: "look", attachments: [IMG, PDF] }]);
    assert.deepEqual(g.contents[0].parts[1], { inlineData: { mimeType: "image/jpeg", data: "QUJD" } });
    assert.equal(g.contents[0].parts.length, 3);
    const o: any = toOpenAIMessages([{ role: "system", content: "s" }, { role: "user", content: "look", attachments: [IMG, PDF] }]);
    assert.equal(o[0].content, "s");
    assert.equal(o[1].content[1].image_url.url, "data:image/jpeg;base64,QUJD");
    assert.equal(o[1].content[2].file.file_data, "data:application/pdf;base64,QUJD");
    assert.equal(o[1].content[2].file.filename, "doc.pdf");
  });

  it("validation: accepts good attachments, rejects bad mime / base64 / assistant attachments / oversize", () => {
    const base = { requestId: "abcdefgh1234", routing: { mode: "auto" } };
    const ok = (a: any, role = "user") => validateChatRequest({ ...base, messages: [{ role: "user", content: "x", attachments: role === "user" ? [a] : undefined }, ...(role === "assistant" ? [{ role: "assistant", content: "y", attachments: [a] }, { role: "user", content: "z" }] : [])] }).ok;
    assert.equal(ok({ kind: "image", mime: "image/jpeg", data: "QUJD", name: "a b.jpg" }), true);
    assert.equal(ok({ kind: "pdf", mime: "application/pdf", data: "QUJD" }), true);
    assert.equal(ok({ kind: "image", mime: "image/svg+xml", data: "QUJD" }), false);
    assert.equal(ok({ kind: "pdf", mime: "image/png", data: "QUJD" }), false);
    assert.equal(ok({ kind: "image", mime: "image/png", data: "not base64!!" }), false);
    assert.equal(ok({ kind: "image", mime: "image/png", data: "A".repeat(4_100_000) }), false);
    assert.equal(ok({ kind: "image", mime: "image/png", data: "QUJD" }, "assistant"), false);
  });

  it("client payload: attachments only on the newest file message; documents inlined; empty text gets a default prompt", () => {
    const mk = (over: Partial<Msg>): Msg => ({ id: Math.random().toString(36), role: "user", content: "", createdAt: 1, ...over });
    const history: Msg[] = [
      mk({ content: "old", attachments: [{ ...IMG, name: "old.jpg" }] }),
      mk({ role: "assistant", content: "seen" }),
      mk({ content: "", attachments: [IMG], docs: [{ name: "notes.txt", text: "hello doc" }] }),
    ];
    const api = toApiMessages(history);
    assert.equal(api[0].attachments, undefined);
    assert.match(api[0].content, /\[Attached image "old.jpg"\]/);
    assert.equal(api[2].attachments?.length, 1);
    assert.match(api[2].content, /Please look at the attached file/);
    assert.match(api[2].content, /Attached file "notes.txt"[\s\S]*hello doc/);
    // after a reload the bytes are gone: no empty attachment is sent
    const reloaded = toApiMessages([mk({ content: "hi", attachments: [{ ...IMG, data: "" }] })]);
    assert.equal(reloaded[0].attachments, undefined);
  });
});
