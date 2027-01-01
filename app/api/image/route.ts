import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/ai/inflight";
import { logEvent } from "@/lib/ai/logger";
import { buildImagePrompt } from "@/lib/ai/intent";
import { quickImageAttempts, runQuickAttempt } from "@/lib/ai/quick-image";
import { getProviderManager } from "@/lib/ai/provider-manager";
import type { HordeProvider } from "@/lib/ai/providers/horde";
import type { ChatMessage } from "@/lib/ai/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const horde = () => getProviderManager().providers.horde as HordeProvider;
const noStore = { "Cache-Control": "no-store" };

/**
 * POST { messages, attempt? } runs ONE way of making the picture per request (attempt 0 = best Cloudflare model, 1 = next, ... then OpenRouter / Pollinations, then the AI Horde queue).
 *  - { state: "done", mime, data }  : the picture is ready
 *  - { state: "next", next }        : this attempt really failed; the browser asks again with attempt = next
 *  - { id }                         : an AI Horde job was started (the browser polls GET ?id=)
 * Each attempt gets the whole server time limit, so nothing is cut short just to reach the next one.
 */
export async function POST(req: NextRequest) {
  // The AI Horde switches on by itself when AI_HORDE_API_KEY is set (or with ENABLE_IMAGE_SERVICES=1).
  const hordeOn = process.env.ENABLE_IMAGE_SERVICES === "1" || !!process.env.AI_HORDE_API_KEY?.trim();
  const attempts = quickImageAttempts();
  if (!attempts.length && !hordeOn) return NextResponse.json({ error: "No image service is configured.", disabled: true }, { status: 503, headers: noStore });
  let body: { messages?: unknown; attempt?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStore });
  }
  const attempt = Number.isInteger(body.attempt) && (body.attempt as number) >= 0 && (body.attempt as number) < 20 ? (body.attempt as number) : 0;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(attempt === 0 ? `img:${ip}` : `img-step:${ip}`, attempt === 0 ? 12 : 60)) return NextResponse.json({ error: "Too many picture requests. Please wait a moment." }, { status: 429, headers: noStore });
  const messages: ChatMessage[] = (Array.isArray(body.messages) ? body.messages : [])
    .slice(-6)
    .flatMap((m: any) => (m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" ? [{ role: m.role, content: m.content.slice(0, 2000) } as ChatMessage] : []));
  if (!messages.length) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStore });
  const prompt = buildImagePrompt(messages);

  if (attempt < attempts.length) {
    try {
      const img = await runQuickAttempt(attempts[attempt], prompt, req.signal);
      return NextResponse.json({ state: "done", mime: img.mime, data: img.data, source: img.source }, { headers: noStore });
    } catch (e) {
      // the reason is only logged (never sent to the person); the browser just moves on to the next attempt
      const m = (e instanceof Error ? e.message : String(e)).replace(/bearer\s+\S+/gi, "").slice(0, 160);
      logEvent("quick_image_failed", { source: attempts[attempt].split("|")[0], message: m });
      return NextResponse.json({ state: "next", next: attempt + 1 }, { headers: noStore });
    }
  }
  if (!hordeOn) return NextResponse.json({ error: "The image service did not answer.", disabled: true }, { status: 503, headers: noStore });
  try {
    const id = await horde().startImage(prompt, req.signal);
    return NextResponse.json({ id }, { headers: noStore });
  } catch (e) {
    logEvent("image_job_start_failed", { message: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "Picture service refused the request" }, { status: 502, headers: noStore });
  }
}

/** GET ?id=... -> { state, position?, waitSec?, mime?, data? } */
export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!/^[\w-]{8,64}$/.test(id)) return NextResponse.json({ error: "Invalid id." }, { status: 400, headers: noStore });
  try {
    const job = await horde().imageStatus(id, req.signal);
    return NextResponse.json({ state: job.state, position: job.position, waitSec: job.waitSec, error: job.error, mime: job.image?.mime, data: job.image?.data }, { headers: noStore });
  } catch (e) {
    // a hiccup while polling is not a failure: the browser just asks again
    return NextResponse.json({ state: "queued", transient: true, error: e instanceof Error ? e.message : "poll failed" }, { headers: noStore });
  }
}
