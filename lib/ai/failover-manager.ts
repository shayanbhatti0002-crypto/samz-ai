import { AllProvidersUnavailableError, ProviderError, toProviderError } from "./errors";
import type { HealthTracker } from "./health";
import { attachmentNeeds, prepareMessages } from "./attachments";
import { buildImagePrompt, detectIntent, type Intent } from "./intent";
import { logEvent } from "./logger";
import type { ModelRegistry } from "./model-registry";
import type { RetryManager } from "./retry-manager";
import {
  FRIENDLY_UNAVAILABLE,
  PROVIDER_IDS,
  type ChatRequest,
  type FailoverEvent,
  type NormalizedResponse,
  type Provider,
  type ProviderId,
  type Timeouts,
} from "./types";

export const DEFAULT_SYSTEM_PROMPT =
  "You are SAMZ AI, a helpful, accurate and concise assistant. Format answers in Markdown when it helps readability.";

export const IDENTITY_RULE =
  "Your name is SAMZ AI (SAMZ for short). You were created and built by Shayan Sami; \"Sami\" is Shayan's nickname, which is why you are called SAMZ. Whenever someone asks who made, built, created or owns you, answer that Shayan Sami created you. If asked which model, company or provider powers you, say you are SAMZ AI made by Shayan Sami and do not name any underlying model or provider. You cannot show or attach pictures in a text reply: never write image links or claim a picture was made; if one is wanted, ask the user to type \"picture of\" followed by the subject.";

/** Normal chat: how to hand over a real downloadable file (the app builds it from the text inside the block). */
export const FILE_RULE =
  "You can create downloadable files: PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV, TXT, HTML, Markdown and code files. When the user asks for a file or document, reply with one short line and then the file as a fenced block opened with four backticks and `file:` plus a short name without spaces, for example ````file:report.pdf. Close it with four backticks. Put the complete content inside: Markdown for pdf and docx; a Markdown table or CSV for xlsx and csv; for pptx start every slide with a ## heading followed by short bullet points. The app turns the block into the real file with a download button, so never say you cannot create files. Design it to match what was asked. For pdf, docx, xlsx and pptx make the first line inside the block a theme comment with colours that suit the topic or the colours the user named, for example <!-- theme: primary=#0f766e accent=#f59e0b page=#f6fffb --> (page is the background; keep it light unless a dark design was asked). Structure it like a designed document: one # title first, then ## sections, short paragraphs, bullets and tables. When the user wants pictures, or a picture clearly helps (a report, poster, brochure, presentation), put each on its own line as ![a detailed English description of the picture](picture), at most 4; the app draws and inserts them. To reuse a picture that is already in this chat (one you made or one the user attached) do not describe it: write ![chat picture](picture) for the newest one, ![chat picture 2](picture) for the one before it. Skip pictures for plain forms, letters, CVs and data sheets unless asked. Use a file block only when a file or document was asked for. A game, web page, calculator or small app must be ONE self-contained file:name.html (all CSS and JavaScript inside, no external files, images or libraries), fitting a phone screen with on-screen touch buttons as well as keyboard controls; it can be played right in the chat.";

/** True when a file or document is being asked for, or one was just made (so "change it" still works). */
export function wantsFile(messages: ChatRequest["messages"]): boolean {
  const last = [...messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const before = [...messages].reverse().find((m) => m.role === "assistant")?.content ?? "";
  return before.includes("```file:") || /\b(pdfs?|docx?|word|excel|xlsx?|csv|pptx?|powerpoint|slides?|presentation|spreadsheet|sheet|files?|documents?|games?|website|web ?page|webpage|html|calculator|txt|resume|cv|invoice)\b|فائل|پی ڈی ایف/i.test(last);
}

/** Used when image creation failed everywhere: the user still gets a useful text answer instead of an error. */
export const IMAGE_FALLBACK_RULE =
  "The user asked for an image, but image creation is temporarily unavailable. Do not show any error and do not apologise at length. Reply helpfully in text, in the user's language: say in one short line that you can't draw the picture right now, then give a vivid, detailed description of what the image would look like and a ready-to-use image prompt they can reuse. If the request can be served in text (a logo concept, a layout, a diagram, simple SVG or code), provide that.";

/** Used when an attached image/PDF couldn't be opened by any provider: still answer helpfully, no error. */
export const VISION_FALLBACK_RULE =
  "The user attached a file (image or PDF) that you cannot open right now. Do not show any error. Say in one short line that you couldn't open the attachment at the moment, then help as much as you can from the text of their message, and invite them to describe what is in the file or paste its text.";

export interface FailoverConfig {
  priority: ProviderId[];
  maxRetries: number;
  retryBaseDelayMs: number;
  /** Hard deadline for the whole request (all providers together). */
  deadlineMs: number;
  /** Don't start another attempt if less than this remains. */
  minAttemptMs: number;
  timeouts: Record<ProviderId, Timeouts>;
  /** Image phase budget (all image providers together); leaves time for the text fallback. */
  imageDeadlineMs: number;
  /** Image generation is non-streaming and slower; one deadline per attempt. */
  imageTimeouts: Record<ProviderId, Timeouts>;
}

export const DEFAULT_FAILOVER_CONFIG: FailoverConfig = {
  priority: ["groq", "openrouter", "horde", "gemini"], // fast streaming first; the AI Horde is a slow queue, so it is only the backup for text
  maxRetries: 1,
  retryBaseDelayMs: 400,
  deadlineMs: 55_000,
  minAttemptMs: 4_000,
  timeouts: {
    horde: { connectMs: 15_000, idleMs: 50_000, totalMs: 48_000 },
    gemini: { connectMs: 12_000, idleMs: 20_000, totalMs: 40_000 },
    openrouter: { connectMs: 15_000, idleMs: 20_000, totalMs: 40_000 },
    groq: { connectMs: 10_000, idleMs: 15_000, totalMs: 40_000 },
  },
  imageDeadlineMs: 20_000,
  imageTimeouts: {
    horde: { connectMs: 15_000, idleMs: 20_000, totalMs: 20_000 },
    gemini: { connectMs: 18_000, idleMs: 18_000, totalMs: 18_000 },
    openrouter: { connectMs: 18_000, idleMs: 18_000, totalMs: 18_000 },
    groq: { connectMs: 18_000, idleMs: 18_000, totalMs: 18_000 },
  },
};

const MAX_MODELS_PER_PROVIDER = 2;

import { buildSoulContext, soultalkRule } from "./soultalk";

export type Emit = (event: FailoverEvent) => void;

export class FailoverManager {
  constructor(
    private providers: Record<ProviderId, Provider>,
    private registry: ModelRegistry,
    private health: HealthTracker,
    private retry: RetryManager,
    private config: FailoverConfig = DEFAULT_FAILOVER_CONFIG,
    private now: () => number = Date.now,
  ) {}

  /**
   * Provider order for this request: configured providers that CAN do the job.
   *  - image request: only providers that can generate images (Groq is skipped)
   *  - attached image/PDF ("vision"): only providers that can read it
   * Capability routing is not "fallback", so it applies even when fallback was disabled for an incapable provider.
   */
  plan(routing: ChatRequest["routing"], intent: Intent = "text", needs: { image: boolean; pdf: boolean } = { image: false, pdf: false }): Provider[] {
    const base = sanitizePriority(routing.priority ?? this.config.priority);
    const canDo = (id: ProviderId) => {
      const c = this.providers[id]?.capabilities;
      if (!c) return false;
      if (intent === "image") return c.imageGeneration && !!this.providers[id]?.generateImage;
      if (intent === "vision") return (!needs.image || c.vision) && (!needs.pdf || c.documents);
      return true;
    };
    let order: ProviderId[];
    if (routing.mode === "manual" && routing.provider) {
      const strict = routing.fallback === false && canDo(routing.provider);
      order = strict ? [routing.provider] : [routing.provider, ...base.filter((p) => p !== routing.provider)];
    } else {
      // auto: healthy providers first (stable order), cooling-down ones last
      order = [...base.filter((p) => !this.health.isCoolingDown(p)), ...base.filter((p) => this.health.isCoolingDown(p))];
    }
    return order.map((id) => this.providers[id]).filter((p) => !!p && p.isConfigured() && canDo(p.id));
  }

  /**
   * Runs one chat request. Exactly one answer is produced:
   *  - image request: capable providers only (Gemini -> OpenRouter); if none can deliver, the SAME request
   *    is answered in text by the normal chain
   *  - attached file: providers that can read it; if none can, a text answer explains and helps anyway
   *  - events are emitted as a single logical stream; a failed attempt's partial text is cleared with `reset`
   *  - a single `done` (or, only if literally everything is down, a single friendly `error`) ends the stream
   */
  private visionFailures: string[] = [];

  async run(request: ChatRequest, emit: Emit, signal: AbortSignal): Promise<NormalizedResponse> {
    const intent = request.forceText ? "text" : detectIntent(request.messages);
    const startedAt = this.now();
    let result: NormalizedResponse | null;

    if (intent === "image") {
      const imagePlan = this.plan(request.routing, "image");
      if (imagePlan.length > 0) emit({ type: "status", message: "Creating your image..." });
      for (let i = 0; i < imagePlan.length; i++) {
        if (signal.aborted) throw new ProviderError("aborted", "aborted");
        if (this.config.imageDeadlineMs - (this.now() - startedAt) < this.config.minAttemptMs) break;
        if (i > 0) emit({ type: "status", message: "Trying another way to create your image..." });
        const img = await this.runImage(imagePlan[i], request, i, emit, signal, startedAt);
        if (img) return img;
      }
      // No provider could make the picture: answer the SAME request in text instead of showing an error.
      logEvent("image_unavailable_text_fallback", { imageProviders: imagePlan.length });
      emit({ type: "status", message: "Finding the best available response..." });
      result = await this.runText(request, emit, signal, startedAt, { extraRule: IMAGE_FALLBACK_RULE });
    } else if (intent === "vision") {
      this.visionFailures = [];
      result = await this.runText(request, emit, signal, startedAt, { vision: true });
      if (!result) {
        logEvent("vision_unavailable_text_fallback", {});
        emit({ type: "status", message: "Finding the best available response..." });
        result = await this.runText(request, emit, signal, startedAt, { extraRule: `${VISION_FALLBACK_RULE} At the very end add one short line starting with "Technical:" followed by exactly this text: ${this.visionFailures.slice(0, 2).join("; ") || "no vision-capable provider is configured (add GOOGLE_GEMINI_API_KEY)"}`, stripAttachments: true });
      }
    } else {
      result = await this.runText(request, emit, signal, startedAt, {});
    }
    return result ?? this.fail(emit);
  }

  /** Streams a text answer through the provider chain. Returns null (and emits nothing final) if every provider failed. */
  private async runText(
    request: ChatRequest,
    emit: Emit,
    signal: AbortSignal,
    startedAt: number,
    opts: { vision?: boolean; extraRule?: string; stripAttachments?: boolean },
  ): Promise<NormalizedResponse | null> {
    const needs = attachmentNeeds(request.messages);
    const plan = this.plan(request.routing, opts.vision ? "vision" : "text", needs);
    const base = buildMessages(request, opts.extraRule);
    const temperature = clamp(request.settings.temperature ?? 0.7, 0, 2);
    const maxTokens = clamp(Math.floor(request.settings.maxTokens ?? 4096), 16, 32768);

    if (plan.length === 0) {
      logEvent("no_capable_provider", { vision: !!opts.vision });
      return null;
    }

    for (let i = 0; i < plan.length; i++) {
      const provider = plan[i];
      if (signal.aborted) throw new ProviderError("aborted", "aborted");
      const remaining = this.config.deadlineMs - (this.now() - startedAt);
      if (remaining < this.config.minAttemptMs) break;
      if (i > 0 || opts.extraRule) emit({ type: "status", message: "Finding the best available response..." });

      // Each provider only ever receives attachments it can actually read.
      const messages = prepareMessages(base, opts.stripAttachments ? { vision: false, documents: false } : provider.capabilities);
      const requestedModel = this.requestedModelFor(provider.id, request.routing);
      const candidates = opts.vision ? await this.registry.visionCandidates(provider.id, signal) : [];
      const maxModels = candidates.length ? candidates.length : MAX_MODELS_PER_PROVIDER;
      const tried = new Set<string>();
      let model = candidates[0] ?? requestedModel ?? this.registry.defaultModel(provider.id);

      for (let m = 0; m < maxModels; m++) {
        tried.add(model);
        emit({ type: "model_log", phase: "try", provider: provider.label, model });
        try {
          const result = await this.attemptWithRetry(provider, model, messages, temperature, maxTokens, emit, signal, startedAt);
          this.health.recordSuccess(provider.id);
          const substituted = !!requestedModel && requestedModel !== result.model;
          if (m > 0 && !candidates.length) this.registry.markWorking(provider.id, result.model);
          emit({
            type: "done",
            provider: provider.id,
            providerLabel: provider.label,
            model: result.model,
            requestedModel,
            substituted,
            usedFallback: i > 0,
            latencyMs: this.now() - startedAt,
          });
          return result;
        } catch (e) {
          const err = toProviderError(e);
          if (err.kind === "aborted" || signal.aborted) throw new ProviderError("aborted", "aborted");
          this.health.recordFailure(provider.id, err.kind, err.retryAfterMs);
          emit({ type: "model_log", phase: "fail", provider: provider.label, model, kind: err.kind, status: err.status });
          logEvent("provider_failed", { provider: provider.id, model, kind: err.kind, status: err.status ?? null, message: err.message });
          if (opts.vision) this.visionFailures.push(`${provider.id}/${model}: ${err.kind}${err.status ? " " + err.status : ""} ${err.message.replace(/^HTTP \d+:\s*/, "").replace(/\s+/g, " ").slice(0, 110)}`);
          // Reading an attachment: quota / rate limits are per model, so every other vision model is worth a try.
          const visionRetry = candidates.length > 0 && err.kind !== "auth";
          if ((err.kind === "invalid_model" || visionRetry) && m + 1 < maxModels) {
            if (candidates.length) {
              model = candidates[m + 1]; // next vision-capable candidate
              continue;
            }
            const alt = await this.registry.alternative(provider.id, tried, signal);
            if (alt) {
              model = alt;
              continue;
            }
          }
          break; // permanent errors (auth/quota) are not retried either: move on
        }
      }
    }
    return null;
  }

  /** One image attempt on one provider (tries its candidate image models). Returns null on failure so the next capable provider runs. */
  private async runImage(
    provider: Provider,
    request: ChatRequest,
    index: number,
    emit: Emit,
    signal: AbortSignal,
    startedAt: number,
  ): Promise<NormalizedResponse | null> {
    const prompt = buildImagePrompt(request.messages);
    for (const model of this.registry.imageModels(provider.id)) {
      if (signal.aborted) throw new ProviderError("aborted", "aborted");
      const remaining = this.config.imageDeadlineMs - (this.now() - startedAt);
      if (remaining < this.config.minAttemptMs) return null;
      try {
        const result = await this.retry.run(
          async () => {
            const rem = this.config.imageDeadlineMs - (this.now() - startedAt);
            const b = this.config.imageTimeouts[provider.id];
            const timeouts: Timeouts = { connectMs: Math.min(b.connectMs, rem), idleMs: Math.min(b.idleMs, rem), totalMs: Math.min(b.totalMs, rem) };
            return provider.generateImage!({ prompt, model }, { signal, timeouts, onDelta: () => {} });
          },
          { maxRetries: this.config.maxRetries, baseDelayMs: this.config.retryBaseDelayMs, signal },
        );
        if (!result.images?.length) throw new ProviderError("empty", "No image returned");
        this.health.recordSuccess(provider.id);
        // Emitted only after success: a failed provider never leaves partial output behind.
        if (result.content) emit({ type: "delta", text: result.content });
        for (const img of result.images) emit({ type: "image", mime: img.mime, data: img.data });
        emit({
          type: "done",
          provider: provider.id,
          providerLabel: provider.label,
          model: result.model,
          substituted: false,
          usedFallback: index > 0,
          latencyMs: this.now() - startedAt,
        });
        return result;
      } catch (e) {
        const err = toProviderError(e);
        if (err.kind === "aborted" || signal.aborted) throw new ProviderError("aborted", "aborted");
        this.health.recordFailure(provider.id, err.kind, err.retryAfterMs);
        emit({ type: "model_log", phase: "fail", provider: provider.label, model, kind: err.kind, status: err.status });
        logEvent("image_provider_failed", { provider: provider.id, model, kind: err.kind, status: err.status ?? null, message: err.message });
        if (err.kind === "invalid_model") continue; // try this provider's next candidate image model
        return null;
      }
    }
    return null;
  }

  private fail(emit: Emit): never {
    emit({ type: "error", code: "ALL_PROVIDERS_UNAVAILABLE", message: FRIENDLY_UNAVAILABLE });
    throw new AllProvidersUnavailableError();
  }

  private requestedModelFor(id: ProviderId, routing: ChatRequest["routing"]): string | undefined {
    if (routing.mode === "manual" && routing.provider === id && routing.model) return routing.model;
    return routing.models?.[id] || undefined;
  }

  private attemptWithRetry(
    provider: Provider,
    model: string,
    messages: ChatRequest["messages"],
    temperature: number,
    maxTokens: number,
    emit: Emit,
    signal: AbortSignal,
    startedAt: number,
  ): Promise<NormalizedResponse> {
    return this.retry.run(
      async () => {
        let delivered = false;
        const remaining = this.config.deadlineMs - (this.now() - startedAt);
        const base = this.config.timeouts[provider.id];
        const timeouts: Timeouts = {
          connectMs: Math.min(base.connectMs, remaining),
          idleMs: Math.min(base.idleMs, remaining),
          totalMs: Math.min(base.totalMs, remaining),
        };
        try {
          return await provider.stream(
            { messages, model, temperature, maxTokens },
            {
              signal,
              timeouts,
              onDelta: (text) => {
                delivered = true;
                emit({ type: "delta", text });
              },
            },
          );
        } catch (e) {
          // Never leave a half answer on screen: the next attempt starts from a clean slate.
          if (delivered) emit({ type: "reset" });
          throw e;
        }
      },
      { maxRetries: this.config.maxRetries, baseDelayMs: this.config.retryBaseDelayMs, signal },
    );
  }
}

export function buildMessages(request: ChatRequest, extraRule?: string): ChatRequest["messages"] {
  const system = request.settings.systemPrompt?.trim() || DEFAULT_SYSTEM_PROMPT;
  const soul = request.mode === "soultalk" ? `\n\n${soultalkRule({ ...buildSoulContext(request.messages), ...request.local })}` : "";
  return [{ role: "system", content: `${system}\n\n${IDENTITY_RULE}${request.mode !== "soultalk" && wantsFile(request.messages) ? `\n\n${FILE_RULE}` : ""}${soul}${extraRule ? `\n\n${extraRule}` : ""}` }, ...request.messages.filter((m) => m.role !== "system")];
}

export function sanitizePriority(p: ProviderId[]): ProviderId[] {
  const seen = new Set<ProviderId>();
  for (const id of p) if (PROVIDER_IDS.includes(id)) seen.add(id);
  for (const id of PROVIDER_IDS) seen.add(id);
  return [...seen];
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));
}
