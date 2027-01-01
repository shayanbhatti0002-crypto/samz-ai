import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/ai/inflight";
import { logEvent } from "@/lib/ai/logger";
import { getProviderManager } from "@/lib/ai/provider-manager";
import { SVG_REFINE_PROMPT, SVG_SYSTEM_PROMPT, extractSvg } from "@/lib/ai/svg";
import type { ChatMessage, ChatRequest } from "@/lib/ai/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const noStore = { "Cache-Control": "no-store" };

/** POST { messages } -> { svg }: the text model designs the picture as SVG (fast providers first). */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`svg:${ip}`, 20)) return NextResponse.json({ error: "Too many requests. Please wait a moment." }, { status: 429, headers: noStore });
  let body: { messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStore });
  }
  const users: ChatMessage[] = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m: any) => m && m.role === "user" && typeof m.content === "string")
    .slice(-3)
    .map((m: any) => ({ role: "user", content: String(m.content).slice(0, 2500) }) as ChatMessage);
  if (!users.length) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStore });
  const last = users[users.length - 1].content;
  const clip = (t: string) => (t.length > 900 ? t.slice(0, 900).replace(/\s+\S*$/, "") + "…" : t); // models only need the gist
  const brief = users.length > 1 ? `Earlier request: ${clip(users[users.length - 2].content)}\n\nLatest request (apply it): ${clip(last)}` : clip(last);

  // A stronger code/design model draws noticeably better vectors than the default chat model; override with SVG_GROQ_MODEL.
  const strongModel = process.env.SVG_GROQ_MODEL?.trim() || "moonshotai/kimi-k2-instruct-0905";
  const ask = async (system: string, user: string, maxMs: number, strong = false): Promise<string> => {
    const request: ChatRequest = {
      requestId: `svg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      messages: [{ role: "user", content: user }],
      settings: { systemPrompt: system, temperature: 0.7, maxTokens: 6000 },
      routing: strong
        ? { mode: "manual", provider: "groq", model: strongModel, fallback: false } // strong model only; if it fails the default chain below runs
        : { mode: "auto", priority: ["groq", "openrouter", "horde", "gemini"] },
      forceText: true,
    };
    let out = "";
    const ctl = new AbortController(); // one per call, so a timeout on one pass cannot cancel the next
    req.signal.addEventListener("abort", () => ctl.abort(), { once: true });
    const t = setTimeout(() => ctl.abort(), maxMs);
    try {
      await getProviderManager().generate(request, (e) => { if (e.type === "delta") out += e.text; else if (e.type === "reset") out = ""; }, ctl.signal);
    } finally {
      clearTimeout(t);
    }
    return out;
  };
  let text = "";
  try {
    try {
      text = await ask(SVG_SYSTEM_PROMPT, `Design brief:\n${brief}\n\nReturn only the SVG code.`, 30_000, true);
    } catch (e) {
      if (req.signal.aborted) throw e;
      logEvent("svg_strong_model_failed", { message: e instanceof Error ? e.message : String(e) });
      text = await ask(SVG_SYSTEM_PROMPT, `Design brief:\n${brief}\n\nReturn only the SVG code.`, 30_000); // default model
    }
  } catch (e) {
    logEvent("svg_failed", { message: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "The design service is busy right now." }, { status: 502, headers: noStore });
  }
  let first = extractSvg(text);
  if (!first && !req.signal.aborted) {
    // unusable answer (words, refusal, broken markup): one more try with a simpler instruction
    logEvent("svg_retry", { length: text.length });
    try {
      first = extractSvg(await ask(SVG_SYSTEM_PROMPT, `Design brief:\n${brief}\n\nMake it simpler: bold silhouette, at most 35 shapes, under 6000 characters. Return ONLY the SVG code starting with <svg.`, 25_000));
    } catch {
      /* handled below */
    }
  }
  if (first && !req.signal.aborted) {
    // second pass: the designer reviews and upgrades its own drawing; keep the first one if this fails
    try {
      const better = extractSvg(await ask(SVG_REFINE_PROMPT, `Brief:\n${brief}\n\nCurrent SVG:\n${first.slice(0, 14000)}\n\nReturn only the improved SVG code.`, 18_000, true));
      if (better && better.length > first.length * 0.8) return NextResponse.json({ svg: better, refined: true }, { headers: noStore });
    } catch {
      /* keep the first version */
    }
    return NextResponse.json({ svg: first }, { headers: noStore });
  }
  const svg = first;
  if (!svg) {
    logEvent("svg_unusable", { length: text.length });
    return NextResponse.json({ error: "The design could not be drawn this time." }, { status: 502, headers: noStore });
  }
  return NextResponse.json({ svg }, { headers: noStore });
}
