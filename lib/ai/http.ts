import { ProviderError, classifyHttp, parseRetryAfter } from "./errors";
import { SSEParser } from "./response-normalizer";
import type { Timeouts } from "./types";

export interface SSERequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
  timeouts: Timeouts;
  fetchImpl?: typeof fetch;
}

type TimeoutKind = "connect" | "idle" | "total";

/**
 * POSTs a streaming request and feeds each SSE `data:` payload to `onData`.
 * - honours the caller's AbortSignal (user pressing Stop cancels the network request)
 * - enforces connect / idle / total timeouts
 * - converts every failure into a classified ProviderError
 */
export async function fetchSSE(req: SSERequest, onData: (data: string) => void): Promise<void> {
  const doFetch = req.fetchImpl ?? fetch;
  if (req.signal.aborted) throw new ProviderError("aborted", "Request aborted");

  const ctl = new AbortController();
  const state: { timeout: TimeoutKind | null } = { timeout: null };
  const onParentAbort = () => ctl.abort();
  req.signal.addEventListener("abort", onParentAbort, { once: true });

  const fire = (kind: TimeoutKind) => {
    if (!state.timeout) state.timeout = kind;
    ctl.abort();
  };
  let phaseTimer = setTimeout(() => fire("connect"), req.timeouts.connectMs);
  const totalTimer = setTimeout(() => fire("total"), req.timeouts.totalMs);

  const mapError = (e: unknown, fallback: "network" | "stream"): ProviderError => {
    if (e instanceof ProviderError) return e;
    if (req.signal.aborted) return new ProviderError("aborted", "Request aborted");
    if (state.timeout) return new ProviderError("timeout", `Timed out (${state.timeout})`);
    return new ProviderError(fallback, e instanceof Error ? e.message : String(e));
  };

  try {
    let res: Response;
    try {
      res = await doFetch(req.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...req.headers },
        body: JSON.stringify(req.body),
        signal: ctl.signal,
      });
    } catch (e) {
      throw mapError(e, "network");
    }
    clearTimeout(phaseTimer);

    if (!res.ok) {
      let text = "";
      try {
        text = (await res.text()).slice(0, 2000);
      } catch {
        /* ignore */
      }
      throw classifyHttp(res.status, text, parseRetryAfter(res.headers.get("retry-after")));
    }
    if (!res.body) throw new ProviderError("empty", "Response had no body");

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SSEParser();
    phaseTimer = setTimeout(() => fire("idle"), req.timeouts.idleMs);

    for (;;) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch (e) {
        throw mapError(e, "stream");
      }
      clearTimeout(phaseTimer);
      if (chunk.done) break;
      phaseTimer = setTimeout(() => fire("idle"), req.timeouts.idleMs);
      for (const data of parser.feed(decoder.decode(chunk.value, { stream: true }))) onData(data);
    }
    for (const data of parser.flush()) onData(data);
  } finally {
    clearTimeout(phaseTimer);
    clearTimeout(totalTimer);
    req.signal.removeEventListener("abort", onParentAbort);
    ctl.abort(); // release the connection
  }
}

export async function fetchJSON<T>(
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
  fetchImpl?: typeof fetch,
): Promise<T> {
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await (fetchImpl ?? fetch)(url, { headers, signal: ctl.signal });
    if (!res.ok) throw classifyHttp(res.status, await res.text().catch(() => ""));
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export interface JSONRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal;
  timeouts: Timeouts;
  fetchImpl?: typeof fetch;
}

/** Non-streaming POST (used for image generation). Same abort/timeout/classification rules as fetchSSE. */
export async function postJSON<T>(req: JSONRequest): Promise<T> {
  if (req.signal.aborted) throw new ProviderError("aborted", "Request aborted");
  const ctl = new AbortController();
  const state = { timedOut: false };
  const onParentAbort = () => ctl.abort();
  req.signal.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => {
    state.timedOut = true;
    ctl.abort();
  }, req.timeouts.totalMs);
  try {
    const res = await (req.fetchImpl ?? fetch)(req.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...req.headers },
      body: JSON.stringify(req.body),
      signal: ctl.signal,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw classifyHttp(res.status, text.slice(0, 2000), parseRetryAfter(res.headers.get("retry-after")));
    }
    const text = await res.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ProviderError("stream", "Invalid JSON from provider");
    }
  } catch (e) {
    if (e instanceof ProviderError) throw e;
    if (req.signal.aborted) throw new ProviderError("aborted", "Request aborted");
    if (state.timedOut) throw new ProviderError("timeout", "Timed out");
    throw new ProviderError("network", e instanceof Error ? e.message : String(e));
  } finally {
    clearTimeout(timer);
    req.signal.removeEventListener("abort", onParentAbort);
    ctl.abort();
  }
}
