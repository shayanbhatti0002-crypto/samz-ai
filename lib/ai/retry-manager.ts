import { ProviderError, RETRYABLE_KINDS, toProviderError } from "./errors";

export interface RetryOptions {
  maxRetries: number;
  baseDelayMs: number;
  signal: AbortSignal;
  /** Called before each retry (e.g. to emit a UI reset). */
  onRetry?: (err: ProviderError, attempt: number) => void;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new ProviderError("aborted", "aborted"));
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new ProviderError("aborted", "aborted"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Bounded retry for transient errors (5xx / network) on the SAME provider.
 * Rate limits, timeouts and auth/model errors are never retried here: the
 * failover manager moves on to the next provider immediately. No infinite loops.
 */
export class RetryManager {
  async run<T>(fn: (attempt: number) => Promise<T>, opts: RetryOptions): Promise<T> {
    let attempt = 0;
    for (;;) {
      try {
        return await fn(attempt);
      } catch (e) {
        const err = toProviderError(e);
        if (err.kind === "aborted" || opts.signal.aborted) throw new ProviderError("aborted", "aborted");
        if (!RETRYABLE_KINDS.has(err.kind) || attempt >= opts.maxRetries) throw err;
        attempt += 1;
        opts.onRetry?.(err, attempt);
        const delay = opts.baseDelayMs * 2 ** (attempt - 1) * (0.75 + Math.random() * 0.5);
        await sleep(delay, opts.signal);
      }
    }
  }
}
