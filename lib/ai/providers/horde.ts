import { ProviderError, classifyHttp } from "../errors";
import type { ChatAttachment, ChatMessage, ImageRequest, ModelInfo, NormalizedResponse, Provider, ProviderRequest, StreamOptions } from "../types";

/**
 * AI Horde (https://aihorde.net): a community-run, queue based network.
 *  - text:   POST /generate/text/async  -> poll /generate/text/status/{id}
 *  - vision: POST /interrogate/async (caption)  -> the caption is handed to the text model
 *            (Horde has no multimodal chat model, so SAMZ "reads" a picture through its description)
 *  - images: POST /generate/async -> poll /generate/check|status/{id}
 * Nothing streams: a finished answer is delivered in one piece.
 */
const BASE = "https://aihorde.net/api/v2";
const CLIENT_AGENT = "samz-ai:1.0:github.com/samz-ai";
const POLL_MS = 1500;
const MAX_PROMPT_CHARS = 12_000;
const MAX_LENGTH = 512;

export interface HordeConfig {
  apiKey?: string;
  fetchImpl?: typeof fetch;
  /** test hook: poll interval */
  pollMs?: number;
  /** square image size in px (512-1024, default 512); HORDE_IMAGE_SIZE */
  imageSize?: number;
  /** add a 2x RealESRGAN upscale (registered key only, slower); HORDE_IMAGE_UPSCALE=1 */
  upscale?: boolean;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new ProviderError("aborted", "aborted"));
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new ProviderError("aborted", "aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });

/** "70B" / "8b" / "12B" in a model name -> billions of parameters (0 when unknown). */
function sizeB(name: string): number {
  const m = /(\d+(?:\.\d+)?)\s*b\b/i.exec(name.replace(/[-_]/g, " "));
  return m ? parseFloat(m[1]) : 0;
}

/** SD-1.5 class checkpoints that finish quickly and look good; the huge SDXL ones queue for minutes. */
const IMAGE_PREFERENCE = [/deliberate/i, /dreamshaper/i, /realistic\s*vision/i, /icbinp/i, /anything\s*diffusion/i, /epicrealism/i, /^stable_diffusion$/i];

/** Several fast models at once: more eligible workers = shorter queue (one model alone can mean a very long wait). */
export function pickHordeImageModels(data: any, max = 5): string[] {
  const list: any[] = (Array.isArray(data) ? data : []).filter((m) => typeof m?.name === "string" && Number(m.count ?? 0) > 0 && Number(m.eta ?? 0) <= 90 && !/xl|cascade|flux|pony|turbo|lightning/i.test(String(m.name)));
  const rank = (n: string) => {
    const i = IMAGE_PREFERENCE.findIndex((re) => re.test(n));
    return i < 0 ? 99 : i;
  };
  return list
    .sort((a, b) => Number(a.eta ?? 0) - Number(b.eta ?? 0) || Number(b.count) - Number(a.count) || rank(a.name) - rank(b.name))
    .slice(0, max)
    .map((m) => String(m.name));
}

export function pickHordeImageModel(data: any): string | null {
  const list: any[] = (Array.isArray(data) ? data : []).filter((m) => typeof m?.name === "string" && Number(m.count ?? 0) > 0 && Number(m.eta ?? 0) <= 45);
  for (const re of IMAGE_PREFERENCE) {
    const hit = list.find((m) => re.test(String(m.name)));
    if (hit) return String(hit.name);
  }
  return null;
}

/** Appended after "###" (Horde's negative-prompt separator). */
export const IMAGE_NEGATIVE = "blurry, low quality, lowres, watermark, signature, text, logo, deformed, disfigured, bad anatomy, extra limbs, cropped, out of frame, oversaturated";

export function mapHordeModels(data: any): ModelInfo[] {
  const list: any[] = Array.isArray(data) ? data : [];
  return list
    .filter((m) => typeof m?.name === "string" && Number(m.count ?? 0) > 0)
    .map((m) => ({ id: String(m.name), name: String(m.name), provider: "horde" as const, free: true }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Prefers capable but quick chat models (roughly 7-34B, instruct/chat families); the biggest ones queue too long. */
export function pickHordeTextModel(data: any): string | null {
  const list: any[] = (Array.isArray(data) ? data : []).filter((m) => typeof m?.name === "string" && Number(m.count ?? 0) > 0);
  if (!list.length) return null;
  const score = (m: any) => {
    const name = String(m.name);
    const b = sizeB(name);
    let s = 0;
    if (/(llama[-_ ]?3|qwen|mistral|gemma|nemo|command[-_ ]?r|instruct|chat)/i.test(name)) s += 3;
    if (b >= 7 && b <= 34) s += 4;
    else if (b > 34) s += 1;
    if (/(uncensored|erotic|nsfw|roleplay|rp\b|lewd)/i.test(name)) s -= 6;
    const eta = Number(m.eta ?? 0);
    if (eta > 60) s -= 3;
    s += Math.min(2, Number(m.count ?? 0) / 4);
    return s;
  };
  return String([...list].sort((a, b) => score(b) - score(a))[0].name);
}

/** Plain transcript prompt that every Horde text model understands. Oldest turns are dropped first. */
export function buildHordePrompt(messages: ChatMessage[]): string {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content.trim()).filter(Boolean).join("\n\n");
  const turns = messages.filter((m) => m.role !== "system").map((m) => `${m.role === "user" ? "User" : "SAMZ"}: ${m.content.trim()}`);
  const head = system ? `### Instructions\n${system}\n\n### Conversation\n` : "### Conversation\n";
  const tail = "\nSAMZ:";
  let body = turns.join("\n");
  const budget = Math.max(2000, MAX_PROMPT_CHARS - head.length - tail.length);
  if (body.length > budget) {
    // keep whole turns, newest first
    const kept: string[] = [];
    let used = 0;
    for (let i = turns.length - 1; i >= 0; i--) {
      if (used + turns[i].length + 1 > budget && kept.length) break;
      kept.unshift(turns[i].length > budget ? turns[i].slice(-budget) : turns[i]);
      used += turns[i].length + 1;
    }
    body = kept.join("\n");
  }
  return `${head}${body}${tail}`;
}

/** Text the model must not continue with (it would start writing the user's next turn). */
const STOP = ["\nUser:", "\nSAMZ:", "\n### "];

export function cleanHordeText(text: string): string {
  let t = String(text ?? "");
  for (const s of STOP) {
    const i = t.indexOf(s);
    if (i > 0) t = t.slice(0, i);
  }
  return t.replace(/^\s*SAMZ:\s*/i, "").trim();
}

export interface HordeImageJob {
  state: "queued" | "working" | "done" | "failed";
  /** queue position / estimated seconds, when Horde reports them */
  position?: number;
  waitSec?: number;
  image?: { mime: string; data: string };
  error?: string;
}
export type HordeProvider = Provider & {
  /** Starts an image job and returns at once (the browser polls imageStatus). */
  startImage(prompt: string, signal: AbortSignal): Promise<string>;
  imageStatus(id: string, signal: AbortSignal): Promise<HordeImageJob>;
};

export function createHordeProvider(cfg: HordeConfig): HordeProvider {
  // tolerate a pasted "AI_HORDE_API_KEY=abc", quotes or stray whitespace in the Vercel value
  const key = (cfg.apiKey ?? "").trim().replace(/^[A-Za-z_]*API_KEY\s*=\s*/i, "").replace(/^["']|["']$/g, "").trim();
  /** Horde's public anonymous key: slow queue, but it works when the personal key is rejected. */
  const ANON = "0000000000";
  let activeKey = key;
  const doFetch = cfg.fetchImpl ?? fetch;
  const pollMs = cfg.pollMs ?? POLL_MS;
  let modelCache: { at: number; text: any[] } | null = null;

  const headers = (): Record<string, string> => ({ apikey: activeKey, "Client-Agent": CLIENT_AGENT, "Content-Type": "application/json", Accept: "application/json" });

  /** One JSON call with an overall deadline + the caller's abort signal. */
  async function call<T>(method: "GET" | "POST" | "DELETE", path: string, body: unknown, signal: AbortSignal, ms: number): Promise<T> {
    try {
      return await callOnce<T>(method, path, body, signal, ms);
    } catch (e) {
      // "No user matching sent API Key": the personal key is wrong. Carry on anonymously instead of failing every request.
      if (e instanceof ProviderError && e.kind === "auth" && e.status === 401 && activeKey !== ANON) {
        activeKey = ANON;
        return callOnce<T>(method, path, body, signal, ms);
      }
      throw e;
    }
  }

  async function callOnce<T>(method: "GET" | "POST" | "DELETE", path: string, body: unknown, signal: AbortSignal, ms: number): Promise<T> {
    if (signal.aborted) throw new ProviderError("aborted", "aborted");
    const ctl = new AbortController();
    let timedOut = false;
    const onAbort = () => ctl.abort();
    signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, Math.max(1000, ms));
    try {
      const res = await doFetch(`${BASE}${path}`, { method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal });
      const text = await res.text().catch(() => "");
      if (!res.ok) {
        let message = text;
        try {
          const j = JSON.parse(text);
          message = j?.message ?? text;
          if (j?.errors && typeof j.errors === "object") message += ` ${JSON.stringify(j.errors)}`; // Horde lists the rejected fields here
        } catch {
          /* keep raw text */
        }
        // Horde uses 401 (bad key), 403 (blocked / no kudos), 429 (too many requests), 503 (maintenance)
        throw classifyHttp(res.status, String(message).slice(0, 300));
      }
      try {
        return JSON.parse(text) as T;
      } catch {
        throw new ProviderError("stream", "Invalid JSON from AI Horde");
      }
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      if (signal.aborted) throw new ProviderError("aborted", "aborted");
      if (timedOut) throw new ProviderError("timeout", "Timed out");
      throw new ProviderError("network", e instanceof Error ? e.message : String(e));
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    }
  }

  /** Polls until `isDone` says so. Cancels the queued job (best effort) when giving up. */
  async function waitFor<T>(
    statusPath: string,
    cancelPath: string | null,
    isDone: (s: any) => boolean,
    opts: StreamOptions,
    label: string,
  ): Promise<T> {
    const deadline = Date.now() + opts.timeouts.totalMs;
    try {
      for (;;) {
        const left = deadline - Date.now();
        if (left <= 0) throw new ProviderError("timeout", `${label}: queue too long`);
        const s = await call<any>("GET", statusPath, undefined, opts.signal, Math.min(10_000, left));
        if (s?.faulted) throw new ProviderError("server", `${label}: the worker failed`);
        if (s?.is_possible === false) throw new ProviderError("empty", `${label}: no worker is available right now`);
        if (isDone(s)) return s as T;
        await sleep(Math.min(pollMs, Math.max(100, left)), opts.signal);
      }
    } catch (e) {
      if (cancelPath) void call("DELETE", cancelPath, undefined, new AbortController().signal, 4000).catch(() => {});
      throw e;
    }
  }

  async function textModels(signal: AbortSignal): Promise<any[]> {
    if (modelCache && Date.now() - modelCache.at < 5 * 60_000) return modelCache.text;
    const data = await call<any[]>("GET", "/status/models?type=text&min_count=1", undefined, signal, 8000);
    modelCache = { at: Date.now(), text: Array.isArray(data) ? data : [] };
    return modelCache.text;
  }

  /** Short description of one attached picture (the "vision" step). */
  async function caption(att: ChatAttachment, opts: StreamOptions, ms: number): Promise<string> {
    const started = await call<{ id?: string }>("POST", "/interrogate/async", { source_image: att.data, forms: [{ name: "caption" }] }, opts.signal, 15_000);
    if (!started?.id) throw new ProviderError("server", "Picture reading did not start");
    const sub: StreamOptions = { ...opts, timeouts: { ...opts.timeouts, totalMs: ms } };
    const status = await waitFor<any>(`/interrogate/status/${started.id}`, `/interrogate/status/${started.id}`, (s) => s?.state === "done", sub, "Picture reading");
    const forms: any[] = Array.isArray(status?.forms) ? status.forms : [];
    const text = forms.map((f) => f?.result?.caption).find((c) => typeof c === "string" && c.trim());
    if (!text) throw new ProviderError("empty", "No picture description returned");
    return String(text).trim();
  }

  /** Replaces attached images with their descriptions so any text model can answer about them. */
  async function describeAttachments(messages: ChatMessage[], opts: StreamOptions): Promise<ChatMessage[]> {
    const out: ChatMessage[] = [];
    for (const m of messages) {
      const images = (m.attachments ?? []).filter((a) => a.kind === "image");
      if (!images.length) {
        out.push(m.attachments ? { role: m.role, content: m.content } : m);
        continue;
      }
      const lines: string[] = [];
      let n = 0;
      for (const img of images.slice(0, 2)) {
        n += 1;
        const text = await caption(img, opts, Math.floor(opts.timeouts.totalMs * 0.45));
        lines.push(`[Attached image${img.name ? ` "${img.name}"` : ` ${n}`}. Automatic description: "${text}". This description comes from a basic picture-captioning tool and can miss fine detail or any written text, so say so if the user asks about something it does not cover.]`);
      }
      out.push({ role: m.role, content: `${m.content}\n\n${lines.join("\n")}`.trim() });
    }
    return out;
  }

  async function startImage(prompt: string, signal: AbortSignal, model?: string): Promise<string> {
      let imageModel: string | null = model && model !== "auto" ? model : null;
      let pool: string[] = [];
      if (!imageModel) {
        try {
          const list = await call<any[]>("GET", "/status/models?type=image&min_count=1", undefined, signal, 6000);
          imageModel = pickHordeImageModel(list);
          pool = pickHordeImageModels(list);
        } catch (e) {
          if (e instanceof ProviderError && e.kind === "aborted") throw e;
        }
      }
      const size = Math.min(1024, Math.max(512, Number(cfg.imageSize) || 512));
      const body: Record<string, unknown> = {
        prompt: `${prompt.slice(0, 380)} ### ${IMAGE_NEGATIVE}`,
        params: {
          width: size,
          height: size,
          steps: 20,
          n: 1,
          sampler_name: "k_euler_a",
          cfg_scale: 7.5,
          karras: true,
          ...(cfg.upscale && activeKey !== ANON ? { post_processing: ["RealESRGAN_x2plus"] } : {}),
        },
        nsfw: false,
        censor_nsfw: true,
        r2: true,
        slow_workers: true,
        trusted_workers: false,
      };
      if (pool.length) body.models = pool;
      else if (imageModel) body.models = [imageModel];
      let submit: { id?: string } | undefined;
      try {
        submit = await call<{ id?: string }>("POST", "/generate/async", body, signal, 15_000);
      } catch (e) {
        if (!(e instanceof ProviderError) || !["bad_request", "invalid_model", "auth", "unknown"].includes(e.kind)) throw e;
        // Horde rejected the detailed request (a field or model it does not accept): retry with the plainest request that always works
        submit = await call<{ id?: string }>("POST", "/generate/async", { prompt: body.prompt, params: { width: 512, height: 512, steps: 25, n: 1 }, nsfw: false, r2: true }, signal, 15_000);
      }
      if (!submit?.id) throw new ProviderError("server", "AI Horde did not accept the image request");
    return submit.id;
  }

  return {
    id: "horde",
    label: "AI Horde",
    // "vision" = pictures are read through a caption; PDFs are not supported
    capabilities: { imageGeneration: true, vision: true, documents: false },
    isConfigured: () => key.length > 0,

    async listModels(signal) {
      const data = await textModels(signal ?? new AbortController().signal);
      return mapHordeModels(data);
    },

    async stream(req: ProviderRequest, opts: StreamOptions): Promise<NormalizedResponse> {
      const started = Date.now();
      let messages = req.messages;
      if (messages.some((m) => m.attachments?.some((a) => a.kind === "image"))) messages = await describeAttachments(messages, opts);

      let model = req.model && req.model !== "auto" ? req.model : null;
      if (!model) {
        try {
          model = pickHordeTextModel(await textModels(opts.signal));
        } catch (e) {
          if (e instanceof ProviderError && e.kind === "aborted") throw e;
          model = null; // let Horde choose
        }
      }

      const body: Record<string, unknown> = {
        prompt: buildHordePrompt(messages),
        params: {
          max_context_length: 4096,
          max_length: Math.max(16, Math.min(req.maxTokens, MAX_LENGTH)),
          temperature: Math.min(1.5, Math.max(0.2, req.temperature)),
          top_p: 0.92,
          rep_pen: 1.1,
          stop_sequence: STOP,
        },
        trusted_workers: false,
        slow_workers: true,
      };
      if (model) body.models = [model];

      const submit = await call<{ id?: string }>("POST", "/generate/text/async", body, opts.signal, 15_000);
      if (!submit?.id) throw new ProviderError("server", "AI Horde did not accept the request");
      // whatever the picture step used up is taken off the queue time
      const left = Math.max(8000, opts.timeouts.totalMs - (Date.now() - started));
      const textOpts: StreamOptions = { ...opts, timeouts: { ...opts.timeouts, totalMs: left } };
      const done = await waitFor<any>(`/generate/text/status/${submit.id}`, `/generate/text/status/${submit.id}`, (s) => s?.done === true, textOpts, "Text");
      const gen = (Array.isArray(done?.generations) ? done.generations : [])[0];
      const content = cleanHordeText(gen?.text ?? "");
      if (!content) throw new ProviderError("empty", "AI Horde returned an empty answer");
      opts.onDelta(content);
      return { content, provider: "horde", model: String(gen?.model || model || "auto"), finishReason: "stop", latencyMs: Date.now() - started };
    },

    startImage,
    async imageStatus(id: string, signal: AbortSignal): Promise<HordeImageJob> {
      // /check is the light, frequently-pollable endpoint; /status (full images, strictly rate limited) only once it is done
      const ck = await call<any>("GET", `/generate/check/${id}`, undefined, signal, 15_000);
      if (ck?.faulted) return { state: "failed", error: "AI Horde could not finish the image" };
      if (ck?.done !== true) {
        return { state: ck?.processing > 0 ? "working" : "queued", position: Number(ck?.queue_position ?? 0) || undefined, waitSec: Number(ck?.wait_time ?? 0) || undefined };
      }
      const st = await call<any>("GET", `/generate/status/${id}`, undefined, signal, 15_000);
      const gen = (Array.isArray(st?.generations) ? st.generations : [])[0];
      if (!gen?.img || gen.censored) return { state: "failed", error: "AI Horde returned no image" };
      let data: string;
      let mime = "image/webp";
      if (/^https?:\/\//i.test(String(gen.img))) {
        const res = await doFetch(String(gen.img), { signal });
        if (!res.ok) throw new ProviderError("network", `Image download failed (${res.status})`);
        mime = (res.headers.get("content-type") || mime).split(";")[0];
        data = Buffer.from(await res.arrayBuffer()).toString("base64");
      } else data = String(gen.img);
      return { state: "done", image: { mime, data } };
    },
    async generateImage(req: ImageRequest, opts: StreamOptions): Promise<NormalizedResponse> {
      const started = Date.now();
      const id = await startImage(req.prompt, opts.signal, req.model);
      const submit = { id };
      await waitFor<any>(`/generate/check/${submit.id}`, `/generate/status/${submit.id}`, (s) => s?.done === true, opts, "Image");
      const status = await call<any>("GET", `/generate/status/${submit.id}`, undefined, opts.signal, 15_000);
      const gen = (Array.isArray(status?.generations) ? status.generations : [])[0];
      if (!gen?.img || gen.censored) throw new ProviderError("empty", "AI Horde returned no image");
      let data: string;
      let mime = "image/webp";
      if (/^https?:\/\//i.test(String(gen.img))) {
        const res = await doFetch(String(gen.img), { signal: opts.signal }).catch((e) => {
          throw new ProviderError("network", e instanceof Error ? e.message : String(e));
        });
        if (!res.ok) throw new ProviderError("network", `Image download failed (${res.status})`);
        mime = (res.headers.get("content-type") || mime).split(";")[0];
        data = Buffer.from(await res.arrayBuffer()).toString("base64");
      } else {
        data = String(gen.img);
      }
      return { content: "", images: [{ mime, data }], provider: "horde", model: String(gen.model || "horde"), latencyMs: Date.now() - started };
    },
  };
}
