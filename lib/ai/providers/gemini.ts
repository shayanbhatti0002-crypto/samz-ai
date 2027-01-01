import { fetchJSON, fetchSSE, postJSON } from "../http";
import { assertNonEmpty, parseGeminiChunk, parseGeminiImageResponse } from "../response-normalizer";
import type { ChatMessage, ModelInfo, NormalizedResponse, Provider, ProviderRequest, StreamOptions } from "../types";

export interface GeminiConfig {
  apiKey?: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const DEFAULT_BASE = "https://generativelanguage.googleapis.com/v1beta";
export const GEMINI_MAX_OUTPUT = 16384;

/** Converts chat history to Gemini's format: system -> systemInstruction, assistant -> model, merged same-role turns. */
export function toGeminiPayload(messages: ChatMessage[]) {
  const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
  type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
  const contents: Array<{ role: "user" | "model"; parts: Part[] }> = [];
  for (const m of messages) {
    if (m.role === "system") continue;
    const role = m.role === "assistant" ? "model" : "user";
    const parts: Part[] = [{ text: m.content }, ...(m.attachments ?? []).map((a) => ({ inlineData: { mimeType: a.mime, data: a.data } }))];
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts.push(...parts);
    else contents.push({ role, parts });
  }
  return { system, contents };
}

export function createGeminiProvider(cfg: GeminiConfig): Provider {
  const base = cfg.baseUrl ?? DEFAULT_BASE;
  const key = cfg.apiKey ?? "";

  return {
    id: "gemini",
    label: "Google Gemini",
    capabilities: { imageGeneration: true, vision: true, documents: true },
    isConfigured: () => key.length > 0,

    async generateImage(req, opts) {
      const started = Date.now();
      const data = await postJSON<any>({
        url: `${base}/models/${encodeURIComponent(req.model)}:generateContent`,
        headers: { "x-goog-api-key": key },
        body: { contents: [{ role: "user", parts: [{ text: req.prompt }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"] } },
        signal: opts.signal,
        timeouts: opts.timeouts,
        fetchImpl: cfg.fetchImpl,
      });
      return parseGeminiImageResponse(data, req.model, started);
    },

    async stream(req: ProviderRequest, opts: StreamOptions): Promise<NormalizedResponse> {
      const started = Date.now();
      const { system, contents } = toGeminiPayload(req.messages);
      const body: Record<string, unknown> = {
        contents,
        generationConfig: {
          temperature: req.temperature,
          maxOutputTokens: Math.min(req.maxTokens, GEMINI_MAX_OUTPUT),
        },
      };
      if (system) body.systemInstruction = { parts: [{ text: system }] };

      let content = "";
      let finishReason: string | undefined;
      await fetchSSE(
        {
          url: `${base}/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse`,
          headers: { "x-goog-api-key": key },
          body,
          signal: opts.signal,
          timeouts: opts.timeouts,
          fetchImpl: cfg.fetchImpl,
        },
        (data) => {
          const chunk = parseGeminiChunk(data);
          if (!chunk) return;
          if (chunk.finishReason) finishReason = chunk.finishReason;
          if (chunk.text) {
            content += chunk.text;
            opts.onDelta(chunk.text);
          }
        },
      );
      assertNonEmpty(content);
      return { content, provider: "gemini", model: req.model, finishReason, latencyMs: Date.now() - started };
    },

    async listModels(signal?: AbortSignal): Promise<ModelInfo[]> {
      const data = await fetchJSON<{ models?: any[] }>(`${base}/models?pageSize=1000`, { "x-goog-api-key": key }, signal, 8000, cfg.fetchImpl);
      return (data.models ?? [])
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
        .map((m) => ({
          id: String(m.name).replace(/^models\//, ""),
          name: String(m.displayName ?? m.name),
          provider: "gemini" as const,
          contextWindow: typeof m.inputTokenLimit === "number" ? m.inputTokenLimit : undefined,
        }))
        .filter((m) => /^(gemini|gemma)/.test(m.id) && !/(embedding|tts|image|live|audio|robotics|computer-use|aqa|imagen|veo)/i.test(m.id));
    },
  };
}
