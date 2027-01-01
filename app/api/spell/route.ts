import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/ai/inflight";
import { logEvent } from "@/lib/ai/logger";
import { getProviderManager } from "@/lib/ai/provider-manager";
import { SPELLING_PROMPT, acceptCorrection } from "@/lib/ai/spelling";
import type { ChatRequest } from "@/lib/ai/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const noStore = { "Cache-Control": "no-store" };

/** POST { text } -> { text } with the spelling fixed; the original comes back when no model could help. */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const body = (await req.json().catch(() => null)) as { text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 300) : "";
  if (!text || !rateLimit(`spell:${ip}`, 30)) return NextResponse.json({ text }, { headers: noStore });
  const request: ChatRequest = {
    requestId: `spell-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    messages: [{ role: "user", content: text }],
    settings: { systemPrompt: SPELLING_PROMPT, temperature: 0, maxTokens: 200 },
    routing: { mode: "auto", priority: ["groq", "gemini", "openrouter", "horde"] },
    forceText: true,
  };
  let out = "";
  const ctl = new AbortController();
  req.signal.addEventListener("abort", () => ctl.abort(), { once: true });
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    await getProviderManager().generate(request, (e) => { if (e.type === "delta") out += e.text; else if (e.type === "reset") out = ""; }, ctl.signal);
  } catch (e) {
    logEvent("spelling_failed", { message: e instanceof Error ? e.message : String(e) });
  } finally {
    clearTimeout(timer);
  }
  return NextResponse.json({ text: acceptCorrection(text, out) }, { headers: noStore });
}
