import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/ai/inflight";
import { logEvent } from "@/lib/ai/logger";
import { spokenText, type Heard } from "@/lib/client/heard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const noStore = { "Cache-Control": "no-store" };
const MAX_BYTES = 4 * 1024 * 1024;

/** GET -> { available }: whether speech can be transcribed with automatic language detection (needs GROQ_API_KEY). */
export async function GET() {
  return NextResponse.json({ available: !!process.env.GROQ_API_KEY }, { headers: noStore });
}

/** POST audio bytes -> { text }. No language is sent, so the model writes whatever language was spoken. */
export async function POST(req: NextRequest) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return NextResponse.json({ text: null }, { status: 503, headers: noStore });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  // live previews get their own, smaller allowance so they can never use up the one for finished sentences
  const partial = req.nextUrl.searchParams.has("partial");
  if (!rateLimit(`${partial ? "sttp" : "stt"}:${ip}`, partial ? 40 : 30)) return NextResponse.json({ text: null }, { status: 429, headers: noStore });
  const audio = await req.arrayBuffer();
  if (!audio.byteLength || audio.byteLength > MAX_BYTES) return NextResponse.json({ text: null }, { status: 400, headers: noStore });
  const type = (req.headers.get("content-type") || "audio/webm").split(";")[0];
  const ext = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : "webm";
  const form = new FormData();
  form.append("file", new Blob([audio], { type }), `speech.${ext}`);
  // the quick model types the live preview; the finished sentence gets the more accurate one
  form.append("model", partial ? "whisper-large-v3-turbo" : "whisper-large-v3");
  // no sample sentence: it pushed the model into writing words and a language that were never spoken
  form.append("temperature", "0");
  form.append("response_format", "verbose_json");
  try {
    const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) {
      logEvent("transcribe_failed", { status: res.status });
      return NextResponse.json({ text: null }, { status: 502, headers: noStore });
    }
    const json = (await res.json()) as Heard;
    return NextResponse.json({ text: spokenText(json), language: json.language ?? null }, { headers: noStore });
  } catch (e) {
    logEvent("transcribe_failed", { message: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ text: null }, { status: 502, headers: noStore });
  }
}
