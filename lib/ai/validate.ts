import { PROVIDER_IDS, type ChatAttachment, type ChatMessage, type ChatRequest, type ProviderId, type RoutingSettings } from "./types";

type Result = { ok: true; value: ChatRequest } | { ok: false; error: string };

const MODEL_ID = /^[\w./:@+\-]{1,200}$/;
const MAX_MESSAGES = 100;
const MAX_TOTAL_CHARS = 250_000;
const MAX_ATTACH_PER_MSG = 4;
const MAX_ATTACH_B64_TOTAL = 4_000_000; // keeps the request under Vercel's ~4.5 MB body limit
const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isProvider = (v: unknown): v is ProviderId => typeof v === "string" && (PROVIDER_IDS as string[]).includes(v);

/** Strict validation of the /api/chat body. Never trusts the client. */
export function validateChatRequest(body: unknown): Result {
  if (!isObj(body)) return { ok: false, error: "Body must be an object" };

  const requestId = body.requestId;
  if (typeof requestId !== "string" || !/^[\w-]{8,64}$/.test(requestId)) return { ok: false, error: "Invalid requestId" };

  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > MAX_MESSAGES)
    return { ok: false, error: "messages must be a non-empty array (max 100)" };
  const messages: ChatMessage[] = [];
  let total = 0;
  let b64Total = 0;
  for (const m of body.messages) {
    if (!isObj(m) || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string")
      return { ok: false, error: "Invalid message" };
    if (!m.content.trim()) return { ok: false, error: "Empty message" };
    total += m.content.length;
    const msg: ChatMessage = { role: m.role, content: m.content };
    if (m.attachments !== undefined) {
      if (m.role !== "user" || !Array.isArray(m.attachments) || m.attachments.length > MAX_ATTACH_PER_MSG) return { ok: false, error: "Invalid attachments" };
      const list: ChatAttachment[] = [];
      for (const a of m.attachments) {
        if (!isObj(a) || typeof a.data !== "string" || typeof a.mime !== "string" || !a.data) return { ok: false, error: "Invalid attachment" };
        const okMime = a.kind === "image" ? IMAGE_MIMES.has(a.mime) : a.kind === "pdf" && a.mime === "application/pdf";
        if (!okMime || !B64.test(a.data)) return { ok: false, error: "Invalid attachment" };
        b64Total += a.data.length;
        if (b64Total > MAX_ATTACH_B64_TOTAL) return { ok: false, error: "Attachments too large" };
        list.push({ kind: a.kind as "image" | "pdf", mime: a.mime, data: a.data, name: typeof a.name === "string" ? a.name.replace(/[^\w .()-]/g, "").slice(0, 120) : undefined });
      }
      if (list.length) msg.attachments = list;
    }
    messages.push(msg);
  }
  if (total > MAX_TOTAL_CHARS) return { ok: false, error: "Conversation too long" };
  if (messages[messages.length - 1].role !== "user") return { ok: false, error: "Last message must be from the user" };

  const s = isObj(body.settings) ? body.settings : {};
  const settings: ChatRequest["settings"] = {};
  if (s.systemPrompt !== undefined) {
    if (typeof s.systemPrompt !== "string" || s.systemPrompt.length > 8000) return { ok: false, error: "Invalid systemPrompt" };
    settings.systemPrompt = s.systemPrompt;
  }
  if (s.temperature !== undefined) {
    if (typeof s.temperature !== "number" || !(s.temperature >= 0 && s.temperature <= 2)) return { ok: false, error: "Invalid temperature" };
    settings.temperature = s.temperature;
  }
  if (s.maxTokens !== undefined) {
    if (typeof s.maxTokens !== "number" || !Number.isInteger(s.maxTokens) || s.maxTokens < 16 || s.maxTokens > 32768)
      return { ok: false, error: "Invalid maxTokens" };
    settings.maxTokens = s.maxTokens;
  }

  const r = isObj(body.routing) ? body.routing : { mode: "auto" };
  const routing: RoutingSettings = { mode: r.mode === "manual" ? "manual" : "auto" };
  if (routing.mode === "manual") {
    if (!isProvider(r.provider)) return { ok: false, error: "Manual mode needs a valid provider" };
    routing.provider = r.provider;
    if (r.model !== undefined && r.model !== "") {
      if (typeof r.model !== "string" || !MODEL_ID.test(r.model)) return { ok: false, error: "Invalid model id" };
      routing.model = r.model;
    }
    routing.fallback = r.fallback !== false;
  }
  if (r.priority !== undefined) {
    if (!Array.isArray(r.priority) || !r.priority.every(isProvider)) return { ok: false, error: "Invalid priority" };
    routing.priority = r.priority as ProviderId[];
  }
  if (r.models !== undefined) {
    if (!isObj(r.models)) return { ok: false, error: "Invalid models" };
    const models: Partial<Record<ProviderId, string>> = {};
    for (const [k, v] of Object.entries(r.models)) {
      if (!isProvider(k)) continue;
      if (v === "" || v === undefined) continue;
      if (typeof v !== "string" || !MODEL_ID.test(v)) return { ok: false, error: "Invalid model id" };
      models[k] = v;
    }
    routing.models = models;
  }

  const value: ChatRequest = { requestId, messages, settings, routing };
  if (body.mode === "soultalk") value.mode = "soultalk"; // anything else is a normal chat
  const l = body.local;
  if (value.mode && isObj(l) && typeof l.hour === "number" && Number.isInteger(l.hour) && l.hour >= 0 && l.hour < 24) {
    const away = typeof l.awayHours === "number" && Number.isFinite(l.awayHours) && l.awayHours >= 0 ? l.awayHours : undefined;
    value.local = { hour: l.hour, awayHours: away };
  }
  return { ok: true, value };
}
