import type { ErrorKind } from "./errors";
import type { ProviderId } from "./types";

interface State {
  consecutiveFailures: number;
  openUntil: number;
  lastKind?: ErrorKind;
  lastSuccessAt?: number;
}

export type PublicHealth = "ok" | "degraded";

/**
 * Lightweight in-memory circuit breaker. A provider in cool-down is tried LAST
 * (never skipped entirely), so a request still gets every chance to succeed.
 */
export class HealthTracker {
  private states = new Map<ProviderId, State>();
  constructor(private now: () => number = Date.now) {}

  private get(id: ProviderId): State {
    let s = this.states.get(id);
    if (!s) {
      s = { consecutiveFailures: 0, openUntil: 0 };
      this.states.set(id, s);
    }
    return s;
  }

  recordSuccess(id: ProviderId): void {
    const s = this.get(id);
    s.consecutiveFailures = 0;
    s.openUntil = 0;
    s.lastKind = undefined;
    s.lastSuccessAt = this.now();
  }

  recordFailure(id: ProviderId, kind: ErrorKind, retryAfterMs?: number): void {
    if (kind === "aborted" || kind === "invalid_model" || kind === "bad_request") return; // not provider health
    const s = this.get(id);
    s.consecutiveFailures += 1;
    s.lastKind = kind;
    let cooldown = 0;
    if (kind === "rate_limit") cooldown = Math.min(retryAfterMs ?? 30_000, 120_000);
    else if (kind === "auth" || kind === "quota") cooldown = 10 * 60_000;
    else if (s.consecutiveFailures >= 3) cooldown = 30_000;
    if (cooldown > 0) s.openUntil = Math.max(s.openUntil, this.now() + cooldown);
  }

  isCoolingDown(id: ProviderId): boolean {
    return this.get(id).openUntil > this.now();
  }

  publicStatus(id: ProviderId): PublicHealth {
    return this.isCoolingDown(id) ? "degraded" : "ok";
  }
}
