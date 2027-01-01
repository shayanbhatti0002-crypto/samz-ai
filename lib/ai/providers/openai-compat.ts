import { fetchJSON, fetchSSE } from "../http";
import { assertNonEmpty, parseOpenAIChunk } from "../response-normalizer";
import type { ChatMessage, ModelInfo, NormalizedResponse, Provider, ProviderId, ProviderRequest, StreamOptions } from "../types";

export interface OpenAICompatConfig {
  id: ProviderId;
  label: string;
  apiKey?: string;
  chatUrl: string;
  modelsUrl: string;
  maxOutput: number;
  extraHeaders?: Record<string, string>;
  /** Maps the raw /models response to ModelInfo[]. */
  mapModels: (data: any) => ModelInfo[];
  /** Whether /models requires the key. */
  modelsNeedAuth: boolean;
  fetchImpl?: typeof fetch;
}

/** Plain string content normally; a content-parts array only for messages that carry attachments. */
export function toOpenAIMessages(messages: ChatMessage[]) {
  return messages.map((m) => {
    if (!m.attachments?.length) return { role: m.role, content: m.content };
    const parts: any[] = [{ type: "text", text: m.content }];
    for (const a of m.attachments) {
      const url = `data:${a.mime};base64,${a.data}`;
      if (a.kind === "image") parts.push({ type: "image_url", image_url: { url } });
      else parts.push({ type: "file", file: { filename: a.name || "document.pdf", file_data: url } });
    }
    return { role: m.role, content: parts };
  });
}

/** Shared adapter for OpenAI-style chat completions (OpenRouter and Groq). */
export function createOpenAICompatProvider(cfg: OpenAICompatConfig): Provider {
  const key = cfg.apiKey ?? "";
  const authHeaders = (): Record<string, string> => ({ Authorization: `Bearer ${key}`, ...(cfg.extraHeaders ?? {}) });

  return {
    id: cfg.id,
    label: cfg.label,
    capabilities: { imageGeneration: false, vision: false, documents: false },
    isConfigured: () => key.length > 0,

    async stream(req: ProviderRequest, opts: StreamOptions): Promise<NormalizedResponse> {
      const started = Date.now();
      let content = "";
      let finishReason: string | undefined;
      await fetchSSE(
        {
          url: cfg.chatUrl,
          headers: authHeaders(),
          body: {
            model: req.model,
            messages: toOpenAIMessages(req.messages),
            stream: true,
            temperature: req.temperature,
            max_tokens: Math.min(req.maxTokens, cfg.maxOutput),
          },
          signal: opts.signal,
          timeouts: opts.timeouts,
          fetchImpl: cfg.fetchImpl,
        },
        (data) => {
          const chunk = parseOpenAIChunk(data);
          if (!chunk) return;
          if (chunk.finishReason) finishReason = chunk.finishReason;
          if (chunk.text) {
            content += chunk.text;
            opts.onDelta(chunk.text);
          }
        },
      );
      assertNonEmpty(content);
      return { content, provider: cfg.id, model: req.model, finishReason, latencyMs: Date.now() - started };
    },

    async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
      const data = await fetchJSON<any>(cfg.modelsUrl, cfg.modelsNeedAuth ? authHeaders() : {}, signal, 8000, cfg.fetchImpl);
      return cfg.mapModels(data);
    },
  };
}
