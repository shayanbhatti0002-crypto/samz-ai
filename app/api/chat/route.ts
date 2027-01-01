import { NextRequest } from "next/server";
import { AllProvidersUnavailableError, ProviderError } from "@/lib/ai/errors";
import { acquire, rateLimit, release } from "@/lib/ai/inflight";
import { logEvent } from "@/lib/ai/logger";
import { publicEvent } from "@/lib/ai/public";
import { getProviderManager } from "@/lib/ai/provider-manager";
import { DEFAULT_SYSTEM_PROMPT } from "@/lib/ai/failover-manager";
import { lookupQuery, searchWeb, webRule } from "@/lib/ai/web-context";
import { withSoulFilter } from "@/lib/ai/soul-stream";
import { FRIENDLY_UNAVAILABLE, type FailoverEvent } from "@/lib/ai/types";
import { validateChatRequest } from "@/lib/ai/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (event: FailoverEvent, status: number) =>
  new Response(JSON.stringify(event) + "\n", {
    status,
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" },
  });

export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(ip)) {
    return json({ type: "error", code: "RATE_LIMITED", message: "Too many requests. Please wait a moment and try again." }, 429);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ type: "error", code: "INVALID_REQUEST", message: "Invalid request." }, 400);
  }
  const parsed = validateChatRequest(body);
  if (!parsed.ok) return json({ type: "error", code: "INVALID_REQUEST", message: "Invalid request." }, 400);
  const request = parsed.value;

  if (!acquire(request.requestId)) {
    return json({ type: "error", code: "DUPLICATE", message: "This message is already being answered." }, 409);
  }

  // One AbortController drives every provider request: client disconnect / Stop cancels them all.
  const abort = new AbortController();
  req.signal.addEventListener("abort", () => abort.abort(), { once: true });
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const rawSend = (e: FailoverEvent) => {
        try {
          controller.enqueue(encoder.encode(JSON.stringify(publicEvent(e)) + "\n"));
        } catch {
          /* client went away */
        }
      };
      // SoulTalk: the hidden emotion tag never reaches the browser as text; it arrives as a validated `emotion` event.
      const send = request.mode === "soultalk" ? withSoulFilter(rawSend) : rawSend;
      try {
        // a factual question, typed or asked in SoulTalk, also gets what the web says, so the better answer can be given
        const query = lookupQuery(request.messages);
        const hits = query ? await searchWeb(query, abort.signal) : [];
        if (hits.length) request.settings.systemPrompt = `${request.settings.systemPrompt?.trim() || DEFAULT_SYSTEM_PROMPT}\n\n${webRule(hits, request.mode === "soultalk")}`;
        await getProviderManager().generate(request, send, abort.signal);
      } catch (e) {
        if (e instanceof AllProvidersUnavailableError) {
          /* failover manager already emitted the single friendly error */
        } else if (e instanceof ProviderError && e.kind === "aborted") {
          /* user pressed Stop */
        } else {
          logEvent("chat_internal_error", { message: e instanceof Error ? e.message : String(e) });
          send({ type: "error", code: "INTERNAL", message: FRIENDLY_UNAVAILABLE });
        }
      } finally {
        release(request.requestId);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
