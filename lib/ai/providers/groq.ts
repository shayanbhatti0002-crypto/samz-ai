import type { ModelInfo, Provider } from "../types";
import { createOpenAICompatProvider } from "./openai-compat";

export interface GroqConfig {
  apiKey?: string;
  fetchImpl?: typeof fetch;
}

export function mapGroqModels(data: any): ModelInfo[] {
  const list: any[] = Array.isArray(data?.data) ? data.data : [];
  return list
    .filter((m) => typeof m?.id === "string" && m.active !== false && !/(whisper|tts|guard|orpheus|playai|embed)/i.test(m.id))
    .map((m) => ({
      id: String(m.id),
      name: String(m.id),
      provider: "groq" as const,
      contextWindow: typeof m.context_window === "number" ? m.context_window : undefined,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function createGroqProvider(cfg: GroqConfig): Provider {
  // Groq serves text/chat models only: capabilities.imageGeneration stays false, so image requests skip it.
  return createOpenAICompatProvider({
    id: "groq",
    label: "Groq",
    apiKey: cfg.apiKey,
    chatUrl: "https://api.groq.com/openai/v1/chat/completions",
    modelsUrl: "https://api.groq.com/openai/v1/models",
    maxOutput: 8192,
    mapModels: mapGroqModels,
    modelsNeedAuth: true,
    fetchImpl: cfg.fetchImpl,
  });
}
