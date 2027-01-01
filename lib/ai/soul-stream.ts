import { SoulStreamFilter } from "../robot/emotion-protocol";
import type { Emit } from "./failover-manager";
import type { FailoverEvent } from "./types";

/**
 * Wraps an event emitter for SoulTalk requests: the hidden emotion tag is removed from the text stream and sent as a
 * separate, validated `emotion` event (before the words it belongs to). Failover-safe: `reset` and `error` clear the
 * filter, so a failed provider's emotion can never leak into the next provider's answer.
 */
export function withSoulFilter(emit: Emit): Emit {
  const filter = new SoulStreamFilter();
  const flush = (r: { text: string; meta: import("../robot/emotion-types").EmotionMeta | null }) => {
    if (r.meta) emit({ type: "emotion", ...r.meta });
    if (r.text) emit({ type: "delta", text: r.text });
  };
  return (e: FailoverEvent) => {
    switch (e.type) {
      case "delta":
        flush(filter.push(e.text));
        return;
      case "reset":
      case "error":
        filter.reset();
        emit(e);
        return;
      case "done":
        flush(filter.end());
        emit(e);
        return;
      default:
        emit(e);
    }
  };
}
