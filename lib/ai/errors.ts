export type ErrorKind =
  | "rate_limit"
  | "timeout"
  | "server"
  | "network"
  | "auth"
  | "quota"
  | "invalid_model"
  | "empty"
  | "stream"
  | "bad_request"
  | "aborted"
  | "unknown";

export class ProviderError extends Error {
  constructor(
    public readonly kind: ErrorKind,
    message: string,
    public readonly status?: number,
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export class AllProvidersUnavailableError extends Error {
  constructor() {
    super("ALL_PROVIDERS_UNAVAILABLE");
    this.name = "AllProvidersUnavailableError";
  }
}

/** Errors that will never succeed on retry (until config changes). */
export const PERMANENT_KINDS: ReadonlySet<ErrorKind> = new Set(["auth", "quota"]);

/** Errors worth one quick retry on the SAME provider before failing over. */
export const RETRYABLE_KINDS: ReadonlySet<ErrorKind> = new Set(["server", "network"]);

export function classifyHttp(status: number, body: string, retryAfterMs?: number): ProviderError {
  const snippet = `HTTP ${status}: ${body.slice(0, 300)}`;
  if (status === 429) return new ProviderError("rate_limit", snippet, status, retryAfterMs);
  if (status === 408) return new ProviderError("timeout", snippet, status);
  if (status >= 500 || status === 529) return new ProviderError("server", snippet, status);
  if (status === 401 || status === 403) return new ProviderError("auth", snippet, status);
  if (status === 402) return new ProviderError("quota", snippet, status);
  if (status === 404) return new ProviderError("invalid_model", snippet, status);
  if (status === 400) {
    if (/model/i.test(body) && /(not found|invalid|unsupported|does not exist|decommission|not available|no endpoints)/i.test(body)) {
      return new ProviderError("invalid_model", snippet, status);
    }
    return new ProviderError("bad_request", snippet, status);
  }
  return new ProviderError("unknown", snippet, status);
}

export function parseRetryAfter(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const secs = Number(value);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  return undefined;
}

export function toProviderError(e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  return new ProviderError("unknown", msg);
}
