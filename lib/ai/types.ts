export type ProviderId = "horde" | "openrouter" | "groq" | "gemini";
import type { Emotion, Reaction, VoiceStyle } from "../robot/emotion-types";

/** Order = default priority (fastest streaming first; AI Horde is a slow queue, so it stays a backup and is used for pictures/vision). Gemini is kept only as an inert slot (no key is read for it any more). */
export const PROVIDER_IDS: ProviderId[] = ["groq", "openrouter", "horde", "gemini"];

export type Role = "system" | "user" | "assistant";

export interface ChatAttachment {
  kind: "image" | "pdf";
  mime: string;
  /** base64, no data: prefix */
  data: string;
  name?: string;
}

export interface ChatMessage {
  role: Role;
  content: string;
  /** User messages only. Providers that cannot read them never receive them (see attachments.ts). */
  attachments?: ChatAttachment[];
}

export interface GenerationSettings {
  systemPrompt?: string;
  temperature?: number;
  maxTokens?: number;
}

export interface RoutingSettings {
  /** auto = configured priority + failover. manual = chosen provider first. */
  mode: "auto" | "manual";
  provider?: ProviderId;
  model?: string;
  /** Manual mode only: whether other providers may answer if the chosen one fails. */
  fallback?: boolean;
  /** Custom provider order for failover. */
  priority?: ProviderId[];
  /** Per-provider preferred model IDs (manual configuration). */
  models?: Partial<Record<ProviderId, string>>;
}

/** "soultalk" = the emotional companion personality (adds the SoulTalk prompt + emotion metadata). */
export type ChatMode = "normal" | "soultalk";

export interface ChatRequest {
  requestId: string;
  /** Omitted = normal. */
  mode?: ChatMode;
  /** SoulTalk only: the user's local hour and how long since they last talked. */
  local?: { hour: number; awayHours?: number };
  messages: ChatMessage[];
  settings: GenerationSettings;
  routing: RoutingSettings;
  /** Server-side only: skip intent detection and answer in text. */
  forceText?: boolean;
}

export interface Timeouts {
  /** Max time to receive response headers. */
  connectMs: number;
  /** Max silence between streamed chunks. */
  idleMs: number;
  /** Max total duration of one attempt. */
  totalMs: number;
}

export interface ProviderRequest {
  messages: ChatMessage[];
  model: string;
  temperature: number;
  maxTokens: number;
}

export interface ImagePart {
  mime: string;
  /** base64 (no data: prefix) */
  data: string;
  /** Where a picture that SAMZ did not simply generate came from; shown as a small chip next to Download. */
  source?: { label: string; url?: string; full?: string };
}

export interface ImageRequest {
  prompt: string;
  model: string;
}

export interface ProviderCapabilities {
  imageGeneration: boolean;
  /** Can read attached images. */
  vision: boolean;
  /** Can read attached PDFs. */
  documents: boolean;
}

export interface NormalizedResponse {
  content: string;
  images?: ImagePart[];
  provider: ProviderId;
  model: string;
  finishReason?: string;
  latencyMs: number;
}

export interface StreamOptions {
  signal: AbortSignal;
  onDelta: (text: string) => void;
  timeouts: Timeouts;
}

export interface ModelInfo {
  id: string;
  name: string;
  provider: ProviderId;
  contextWindow?: number;
  free?: boolean;
  /** Accepts images as input (when the provider says so). */
  vision?: boolean;
}

export interface Provider {
  id: ProviderId;
  label: string;
  capabilities: ProviderCapabilities;
  isConfigured(): boolean;
  stream(req: ProviderRequest, opts: StreamOptions): Promise<NormalizedResponse>;
  /** Only providers with capabilities.imageGeneration implement this (non-streaming). */
  generateImage?(req: ImageRequest, opts: StreamOptions): Promise<NormalizedResponse>;
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>;
}

export type FailoverEvent =
  | { type: "status"; message: string }
  | { type: "delta"; text: string }
  | { type: "image"; mime: string; data: string }
  | { type: "reset" }
  | { type: "model_log"; phase: "try" | "fail"; provider: string; model: string; kind?: string; status?: number }
  | { type: "emotion"; emotion: Emotion; intensity: number; reaction: Reaction; voiceStyle: VoiceStyle; nuance?: string }
  | {
      type: "done";
      provider: ProviderId;
      providerLabel: string;
      model: string;
      requestedModel?: string;
      substituted: boolean;
      usedFallback: boolean;
      latencyMs: number;
    }
  | {
      type: "error";
      code: "ALL_PROVIDERS_UNAVAILABLE" | "INVALID_REQUEST" | "RATE_LIMITED" | "DUPLICATE" | "INTERNAL";
      message: string;
    };

export const FRIENDLY_IMAGE_UNAVAILABLE =
  "I couldn't create that image right now. Please try again in a moment.";

export const FRIENDLY_UNAVAILABLE =
  "SAMZ AI is temporarily unavailable right now. Please try again in a moment.";
