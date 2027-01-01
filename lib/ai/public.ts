import type { FailoverEvent, ProviderId } from "./types";

/**
 * White-label switch. Default (unset/false): users only ever see "SAMZ AI" — no provider or model names
 * in the UI, in /api/models, or in the chat event stream. Set NEXT_PUBLIC_SHOW_PROVIDER_INFO=true to show them.
 */
export const SHOW_PROVIDER_INFO = process.env.NEXT_PUBLIC_SHOW_PROVIDER_INFO === "true";

/** Strips provider/model details from events before they leave the server. */
export function publicEvent(e: FailoverEvent): FailoverEvent {
  if (!SHOW_PROVIDER_INFO && e.type === "model_log") return { ...e, provider: "SAMZ AI", model: "samz-ai" };
  if (SHOW_PROVIDER_INFO || e.type !== "done") return e;
  return {
    ...e,
    provider: "samz" as unknown as ProviderId,
    providerLabel: "SAMZ AI",
    model: "samz-ai",
    requestedModel: undefined,
    substituted: false,
  };
}
