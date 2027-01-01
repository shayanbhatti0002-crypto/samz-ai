import { ProviderError, classifyHttp } from "./errors";
import type { ImagePart, NormalizedResponse } from "./types";

/** Incremental Server-Sent-Events parser. Handles CRLF, comments and split chunks. */
export class SSEParser {
  private buffer = "";

  feed(text: string): string[] {
    this.buffer += text;
    const out: string[] = [];
    const boundary = /\r?\n\r?\n/;
    for (;;) {
      const m = boundary.exec(this.buffer);
      if (!m) break;
      const raw = this.buffer.slice(0, m.index);
      this.buffer = this.buffer.slice(m.index + m[0].length);
      const data = this.parseEvent(raw);
      if (data !== null) out.push(data);
    }
    return out;
  }

  flush(): string[] {
    const rest = this.buffer.trim();
    this.buffer = "";
    if (!rest) return [];
    const data = this.parseEvent(rest);
    return data === null ? [] : [data];
  }

  private parseEvent(raw: string): string | null {
    const dataLines: string[] = [];
    for (const line of raw.split(/\r?\n/)) {
      if (!line || line.startsWith(":")) continue; // comment / keep-alive
      if (line.startsWith("data:")) dataLines.push(line.slice(5).replace(/^ /, ""));
    }
    return dataLines.length ? dataLines.join("\n") : null;
  }
}

export interface ParsedChunk {
  text: string;
  finishReason?: string;
}

/** OpenAI-compatible chunk (OpenRouter, Groq). Throws ProviderError on in-stream errors. */
export function parseOpenAIChunk(data: string): ParsedChunk | null {
  if (data.trim() === "[DONE]") return null;
  let obj: any;
  try {
    obj = JSON.parse(data);
  } catch {
    return null; // ignore malformed keep-alive fragments
  }
  if (obj?.error) {
    const code = Number(obj.error.code);
    const msg = String(obj.error.message ?? "stream error");
    if (Number.isFinite(code) && code >= 400) throw classifyHttp(code, msg);
    throw new ProviderError("stream", `Provider stream error: ${msg}`);
  }
  const choice = obj?.choices?.[0];
  if (!choice) return null;
  if (choice.finish_reason === "error") throw new ProviderError("stream", "Provider ended stream with error");
  const text = typeof choice.delta?.content === "string" ? choice.delta.content : "";
  return { text, finishReason: choice.finish_reason ?? undefined };
}

/** Gemini streamGenerateContent (alt=sse) chunk. */
export function parseGeminiChunk(data: string): ParsedChunk | null {
  let obj: any;
  try {
    obj = JSON.parse(data);
  } catch {
    return null;
  }
  if (obj?.error) {
    const status = Number(obj.error.code);
    throw Number.isFinite(status) && status >= 400
      ? classifyHttp(status, String(obj.error.message ?? ""))
      : new ProviderError("stream", "Gemini stream error");
  }
  if (obj?.promptFeedback?.blockReason) {
    throw new ProviderError("empty", `Prompt blocked: ${obj.promptFeedback.blockReason}`);
  }
  const cand = obj?.candidates?.[0];
  if (!cand) return null;
  const parts: any[] = cand.content?.parts ?? [];
  const text = parts
    .filter((p) => typeof p?.text === "string" && !p.thought)
    .map((p) => p.text as string)
    .join("");
  return { text, finishReason: cand.finishReason ?? undefined };
}

export function assertNonEmpty(content: string): void {
  if (!content || !content.trim()) throw new ProviderError("empty", "Provider returned an empty response");
}

/** Gemini generateContent (non-streaming) response with IMAGE output. Accepts camelCase and snake_case. */
export function parseGeminiImageResponse(data: any, model: string, startedAt: number): NormalizedResponse {
  if (data?.error) throw classifyHttp(Number(data.error.code) || 500, String(data.error.message ?? ""));
  if (data?.promptFeedback?.blockReason) throw new ProviderError("empty", `Prompt blocked: ${data.promptFeedback.blockReason}`);
  const parts: any[] = data?.candidates?.[0]?.content?.parts ?? [];
  const images: ImagePart[] = [];
  let text = "";
  for (const p of parts) {
    const inline = p?.inlineData ?? p?.inline_data;
    if (inline?.data) images.push({ mime: String(inline.mimeType ?? inline.mime_type ?? "image/png"), data: String(inline.data) });
    else if (typeof p?.text === "string" && !p.thought) text += p.text;
  }
  if (images.length === 0) throw new ProviderError("empty", "No image in response");
  return { content: text.trim(), images, provider: "gemini", model, latencyMs: Date.now() - startedAt };
}

/** OpenRouter POST /api/v1/images response: { data: [{ b64_json, media_type }] }. */
export function parseOpenRouterImageResponse(data: any, model: string, startedAt: number): NormalizedResponse {
  if (data?.error) throw classifyHttp(Number(data.error.code) || 500, String(data.error.message ?? ""));
  const images: ImagePart[] = [];
  for (const item of Array.isArray(data?.data) ? data.data : []) {
    if (typeof item?.b64_json === "string" && item.b64_json) {
      images.push({ mime: String(item.media_type ?? "image/png"), data: item.b64_json });
    } else if (typeof item?.url === "string") {
      const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(item.url);
      if (m) images.push({ mime: m[1], data: m[2] });
    }
  }
  if (images.length === 0) throw new ProviderError("empty", "No image in response");
  return { content: "", images, provider: "openrouter", model, latencyMs: Date.now() - startedAt };
}
