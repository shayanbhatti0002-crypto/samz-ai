/** Prevents the same requestId (e.g. a double-click or client retry) from running twice. Best-effort per server instance. */
const active = new Map<string, number>();
const STALE_MS = 3 * 60_000;

export function acquire(id: string, now: number = Date.now()): boolean {
  for (const [k, t] of active) if (now - t > STALE_MS) active.delete(k);
  if (active.has(id)) return false;
  active.set(id, now);
  return true;
}

export function release(id: string): void {
  active.delete(id);
}

/** Tiny in-memory sliding-window rate limiter (per IP). Best-effort on serverless. */
const hits = new Map<string, number[]>();
export function rateLimit(key: string, limit = 40, windowMs = 60_000, now: number = Date.now()): boolean {
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    hits.set(key, arr);
    return false;
  }
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) hits.clear();
  return true;
}
