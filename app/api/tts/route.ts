import { NextRequest } from "next/server";
import { rateLimit } from "@/lib/ai/inflight";
import { EMOTIONS, REACTIONS, isVoiceStyle, type Emotion, type Reaction } from "@/lib/robot/emotion-types";
import { TTS_MAX_CHARS, synthesize } from "@/lib/ai/tts";
import { normalizeNuance } from "@/lib/robot/nuances";
import { toUrduScript } from "@/lib/ai/translit";
import { detectSpeechLang, isRomanUrdu } from "@/lib/robot/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const fail = (status: number, code: string) =>
  new Response(JSON.stringify({ error: code }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** POST { text, style?, intensity?, voice? } -> audio/wav. 503 means "not configured": the client falls back to the browser voice. */
export async function POST(req: NextRequest) {
  const key = process.env.GOOGLE_GEMINI_API_KEY || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
  if (!key) return fail(503, "TTS_NOT_CONFIGURED");
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`tts:${ip}`, 60, 60_000)) return fail(429, "RATE_LIMITED");

  let body: { text?: unknown; style?: unknown; intensity?: unknown; voice?: unknown; emotion?: unknown; reaction?: unknown; nuance?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail(400, "INVALID_REQUEST");
  }
  const text = typeof body.text === "string" ? body.text.trim().slice(0, TTS_MAX_CHARS) : "";
  if (!text) return fail(400, "INVALID_REQUEST");
  const style = isVoiceStyle(body.style) ? body.style : "neutral";
  const intensity = typeof body.intensity === "number" && Number.isFinite(body.intensity) ? Math.min(100, Math.max(0, body.intensity)) : 50;
  const emotion = (EMOTIONS as readonly unknown[]).includes(body.emotion) ? (body.emotion as Emotion) : undefined;
  const reaction = (REACTIONS as readonly unknown[]).includes(body.reaction) ? (body.reaction as Reaction) : undefined;
  const nuance = normalizeNuance(body.nuance) ?? undefined;
  const models = process.env.GEMINI_TTS_MODEL ? process.env.GEMINI_TTS_MODEL.split(",").map((s) => s.trim()).filter(Boolean) : undefined;

  // Roman Urdu is converted to Urdu script for the voice only (chat text is untouched): much more exact pronunciation.
  let spoken = text;
  let lang: string | undefined;
  if (isRomanUrdu(text)) {
    const urdu = await toUrduScript(text, { apiKey: key, model: process.env.GEMINI_TRANSLIT_MODEL || undefined, signal: req.signal });
    if (urdu) spoken = urdu;
    lang = "ur-PK";
  } else {
    const l = detectSpeechLang(text, "");
    if (l) lang = l;
  }

  try {
    const wav = await synthesize({ text: spoken, lang, emotion, reaction, nuance, style, intensity, voice: typeof body.voice === "string" ? body.voice : process.env.SAMZ_TTS_VOICE, apiKey: key, models, signal: req.signal });
    return new Response(new Blob([wav as BlobPart], { type: "audio/wav" }), { status: 200, headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
  } catch {
    return fail(502, "TTS_FAILED");
  }
}
