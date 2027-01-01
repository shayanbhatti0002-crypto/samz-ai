import { postJSON } from "../http";
import { parseOpenRouterImageResponse } from "../response-normalizer";
import type { ModelInfo, Provider } from "../types";
import { createOpenAICompatProvider } from "./openai-compat";

export interface OpenRouterConfig {
  apiKey?: string;
  siteUrl?: string;
  fetchImpl?: typeof fetch;
}

export function mapOpenRouterModels(data: any): ModelInfo[] {
  const list: any[] = Array.isArray(data?.data) ? data.data : [];
  const models = list
    .filter((m) => {
      const out = m?.architecture?.output_modalities;
      return typeof m?.id === "string" && (!Array.isArray(out) || out.includes("text"));
    })
    .map((m) => ({
      id: String(m.id),
      name: String(m.name ?? m.id),
      provider: "openrouter" as const,
      contextWindow: typeof m.context_length === "number" ? m.context_length : undefined,
      free: String(m.id).endsWith(":free") || (m?.pricing?.prompt === "0" && m?.pricing?.completion === "0"),
      vision: Array.isArray(m?.architecture?.input_modalities) ? m.architecture.input_modalities.includes("image") : undefined,
    }));
  // free routers first, then free models, then the rest alphabetically
  models.sort((a, b) => Number(b.id === "openrouter/free") - Number(a.id === "openrouter/free") || Number(!!b.free) - Number(!!a.free) || a.name.localeCompare(b.name));
  return models;
}

export function createOpenRouterProvider(cfg: OpenRouterConfig): Provider {
  const key = cfg.apiKey ?? "";
  const base = createOpenAICompatProvider({
    id: "openrouter",
    label: "OpenRouter",
    apiKey: cfg.apiKey,
    chatUrl: "https://openrouter.ai/api/v1/chat/completions",
    modelsUrl: "https://openrouter.ai/api/v1/models",
    maxOutput: 16384,
    extraHeaders: { "X-Title": "SAMZ AI", ...(cfg.siteUrl ? { "HTTP-Referer": cfg.siteUrl } : {}) },
    mapModels: mapOpenRouterModels,
    modelsNeedAuth: false,
    fetchImpl: cfg.fetchImpl,
  });
  return {
    ...base,
    capabilities: { imageGeneration: true, vision: true, documents: true },
    async generateImage(req, opts) {
      const started = Date.now();
      const data = await postJSON<any>({
        url: "https://openrouter.ai/api/v1/images",
        headers: { Authorization: `Bearer ${key}`, "X-Title": "SAMZ AI", ...(cfg.siteUrl ? { "HTTP-Referer": cfg.siteUrl } : {}) },
        body: { model: req.model, prompt: req.prompt },
        signal: opts.signal,
        timeouts: opts.timeouts,
        fetchImpl: cfg.fetchImpl,
      });
      return parseOpenRouterImageResponse(data, req.model, started);
    },
  };
}
