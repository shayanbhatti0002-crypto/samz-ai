import type { ChatRequest, FailoverEvent } from "@/lib/ai/types";
import { FRIENDLY_UNAVAILABLE } from "@/lib/ai/types";

/**
 * Sends one chat request and reports NDJSON events. All failures are mapped to a single
 * friendly `error` event; technical details never reach the UI.
 */
export async function streamChat(payload: ChatRequest, signal: AbortSignal, onEvent: (e: FailoverEvent) => void): Promise<void> {
  let finished = false;
  const emit = (e: FailoverEvent) => {
    if (e.type === "done" || e.type === "error") finished = true;
    onEvent(e);
  };
  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.body) throw new Error("no body");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        try {
          emit(JSON.parse(line) as FailoverEvent);
        } catch {
          /* ignore malformed line */
        }
      }
    }
    if (!finished && !signal.aborted) {
      // connection to our own backend dropped before a complete answer
      emit({ type: "reset" });
      emit({ type: "error", code: "INTERNAL", message: FRIENDLY_UNAVAILABLE });
    }
  } catch {
    if (signal.aborted) return;
    if (!finished) {
      emit({ type: "reset" });
      emit({ type: "error", code: "INTERNAL", message: FRIENDLY_UNAVAILABLE });
    }
  }
}
