/**
 * Real text-to-image models (photo / illustration quality, like ChatGPT-style pictures).
 * Each service is used only when its key is set in the environment, and they are tried in this order:
 *  1. Cloudflare Workers AI  FLUX.1 schnell (free tier)   CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN
 *  2. OpenRouter image model (paid, optional)              OPENROUTER_API_KEY + OPENROUTER_IMAGE_MODEL
 *  3. Pollinations (keyless, watermark, limits)            only with ENABLE_IMAGE_SERVICES=1
 */
export interface QuickImage {
  mime: string;
  data: string;
  source: string;
}
type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;

const clean = (v?: string) => (v ?? "").trim().replace(/^["']|["']$/g, "").replace(/^[A-Z_]+=/, "");

/** The Cloudflare Account ID is exactly 32 letters/digits. People sometimes paste a whole URL: the ID is picked out of it. */
export function cloudflareAccountId(env: Env): string | null {
  return /[0-9a-f]{32}/i.exec(clean(env.CLOUDFLARE_ACCOUNT_ID))?.[0] ?? null;
}

export function quickImageSources(env: Env = process.env): string[] {
  const out: string[] = [];
  if (clean(env.CLOUDFLARE_ACCOUNT_ID) && clean(env.CLOUDFLARE_API_TOKEN)) out.push("cloudflare");
  if (clean(env.OPENROUTER_API_KEY) && clean(env.OPENROUTER_IMAGE_MODEL)) out.push("openrouter");
  if (env.ENABLE_IMAGE_SERVICES === "1") out.push("pollinations");
  return out;
}

async function withTimeout<T>(ms: number, signal: AbortSignal, run: (s: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  const onAbort = () => ctl.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    return await run(ctl.signal);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
}

const sniff = (b: Buffer): string => (b[0] === 0x89 ? "image/png" : b[0] === 0xff ? "image/jpeg" : b.slice(0, 4).toString() === "RIFF" ? "image/webp" : "");

/** Cloudflare image models, best first. FLUX.2 models take a multipart form; FLUX.1 schnell takes JSON. */
// schnell first: ~77 Neurons/picture = ~130 free pictures a day (FLUX.2 dev/klein cost far more of the 10,000 daily Neurons). Then klein-9b.
export const CLOUDFLARE_MODELS = ["@cf/black-forest-labs/flux-1-schnell", "@cf/black-forest-labs/flux-2-klein-9b"];

export function cloudflareModels(env: Env): string[] {
  const custom = clean(env.CLOUDFLARE_IMAGE_MODELS || env.CLOUDFLARE_IMAGE_MODEL);
  return custom ? custom.split(",").map((m) => m.trim()).filter(Boolean) : CLOUDFLARE_MODELS;
}

async function cloudflareOnce(model: string, prompt: string, env: Env, f: Fetch, signal: AbortSignal, ms: number): Promise<QuickImage> {
  const accountId = cloudflareAccountId(env);
  if (!accountId) throw new Error("CLOUDFLARE_ACCOUNT_ID is not an Account ID. It must be the 32-character ID from the Cloudflare dashboard, not a link");
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`;
  const auth = { Authorization: `Bearer ${clean(env.CLOUDFLARE_API_TOKEN)}` };
  const multipart = /flux-2/i.test(model);
  const r = await withTimeout(ms, signal, (s) => {
    if (multipart) {
      const form = new FormData();
      form.append("prompt", prompt);
      form.append("width", "1024");
      form.append("height", "1024");
      return f(url, { method: "POST", headers: auth, body: form, signal: s }); // content-type (with boundary) is set automatically
    }
    return f(url, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ prompt, steps: 6 }), signal: s });
  });
  if (!r.ok) throw new Error(`Cloudflare ${model.split("/").pop()} ${r.status} ${(await r.text().catch(() => "")).slice(0, 160)}`);
  const ct = r.headers.get("content-type") || "";
  if (ct.startsWith("image/")) return { mime: ct.split(";")[0], data: Buffer.from(await r.arrayBuffer()).toString("base64"), source: `cloudflare:${model.split("/").pop()}` };
  const j = (await r.json()) as { result?: { image?: string }; image?: string };
  const b64 = j?.result?.image ?? j?.image;
  if (!b64) throw new Error(`Cloudflare ${model.split("/").pop()} returned no image`);
  return { mime: sniff(Buffer.from(b64.slice(0, 16), "base64")) || "image/jpeg", data: b64, source: `cloudflare:${model.split("/").pop()}` };
}

async function fromOpenRouter(prompt: string, env: Env, f: Fetch, signal: AbortSignal): Promise<QuickImage | null> {
  const r = await withTimeout(50_000, signal, (s) =>
    f("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${clean(env.OPENROUTER_API_KEY)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: clean(env.OPENROUTER_IMAGE_MODEL), modalities: ["image", "text"], messages: [{ role: "user", content: prompt }] }),
      signal: s,
    }),
  );
  if (!r.ok) throw new Error(`OpenRouter ${r.status} ${(await r.text().catch(() => "")).slice(0, 160)}`);
  const j = (await r.json()) as any;
  const url: string | undefined = j?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
  const m = /^data:(image\/[\w+.-]+);base64,(.+)$/s.exec(url ?? "");
  if (!m) throw new Error("OpenRouter returned no image");
  return { mime: m[1], data: m[2], source: "openrouter" };
}

async function fromPollinations(prompt: string, f: Fetch, signal: AbortSignal): Promise<QuickImage | null> {
  for (const model of ["flux", "turbo"]) {
    try {
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt.slice(0, 380))}?model=${model}&width=1024&height=1024&nologo=true&seed=${Math.floor(Math.random() * 1e9)}`;
      const r = await withTimeout(model === "flux" ? 15_000 : 12_000, signal, (s) => f(url, { signal: s, headers: { "User-Agent": "SAMZ-AI/1.0" } }));
      const mime = (r.headers.get("content-type") || "").split(";")[0];
      if (!r.ok || !/^image\/(png|jpeg|webp)$/.test(mime)) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 5_000) return { mime, data: buf.toString("base64"), source: "pollinations" };
    } catch {
      /* next model */
    }
  }
  return null;
}

/**
 * One "attempt" = one model / service. The picture route runs ONE attempt per request, so no attempt is cut short by a shared time budget:
 * each gets the whole server time limit, and the next attempt starts only when the previous one has really failed.
 */
export function quickImageAttempts(env: Env = process.env): string[] {
  const out: string[] = [];
  for (const source of quickImageSources(env)) {
    if (source === "cloudflare") for (const m of cloudflareModels(env)) out.push(`cloudflare|${m}`);
    else out.push(source);
  }
  return out;
}

/** Runs one attempt; throws when it fails (the message says why). `ms` = time this attempt may take (default: the whole 60 s server limit). */
export async function runQuickAttempt(attempt: string, prompt: string, signal: AbortSignal, opts: { env?: Env; fetchImpl?: Fetch; ms?: number } = {}): Promise<QuickImage> {
  const env = opts.env ?? process.env;
  const f = opts.fetchImpl ?? fetch;
  const ms = opts.ms ?? 56_000;
  const [source, model] = attempt.split("|");
  if (source === "cloudflare") return cloudflareOnce(model, prompt, env, f, signal, ms);
  const img = source === "openrouter" ? await fromOpenRouter(prompt, env, f, signal) : await fromPollinations(prompt, f, signal);
  if (!img) throw new Error(`${source} returned no image`);
  return img;
}

/** Tries every attempt in turn (used by the diag page and tests); returns null when none produced an image. `log` receives the reasons. */
export async function generateQuickImage(prompt: string, signal: AbortSignal, opts: { env?: Env; fetchImpl?: Fetch; log?: (source: string, message: string) => void } = {}): Promise<QuickImage | null> {
  const started = Date.now();
  for (const attempt of quickImageAttempts(opts.env ?? process.env)) {
    const left = 56_000 - (Date.now() - started); // the diag page runs in ONE request, so it must stay inside the server limit
    if (signal.aborted || left < 5_000) return null;
    try {
      return await runQuickAttempt(attempt, prompt, signal, { env: opts.env, fetchImpl: opts.fetchImpl, ms: left });
    } catch (e) {
      opts.log?.(attempt.split("|")[0], e instanceof Error ? e.message : String(e));
    }
  }
  return null;
}
