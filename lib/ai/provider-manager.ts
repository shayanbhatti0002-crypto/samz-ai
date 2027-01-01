import { DEFAULT_FAILOVER_CONFIG, FailoverManager, type Emit, type FailoverConfig } from "./failover-manager";
import { HealthTracker } from "./health";
import { ModelRegistry } from "./model-registry";
import { createHordeProvider } from "./providers/horde";
import { createGeminiProvider } from "./providers/gemini";
import { createGroqProvider } from "./providers/groq";
import { createOpenRouterProvider } from "./providers/openrouter";
import { RetryManager } from "./retry-manager";
import {
  PROVIDER_IDS,
  type ChatMessage,
  type ChatRequest,
  type FailoverEvent,
  type GenerationSettings,
  type ModelInfo,
  type NormalizedResponse,
  type Provider,
  type ProviderId,
  type RoutingSettings,
} from "./types";

type Env = Record<string, string | undefined>;

export interface ProviderStatus {
  id: ProviderId;
  label: string;
  configured: boolean;
  health: "ok" | "degraded" | "unconfigured";
  defaultModel: string;
  models: ModelInfo[];
}

/** Central entry point: owns providers, health, registry and the failover manager. */
export class AIProviderManager {
  readonly health: HealthTracker;
  readonly registry: ModelRegistry;
  readonly failover: FailoverManager;

  constructor(
    readonly providers: Record<ProviderId, Provider>,
    env: Env = {},
    config: FailoverConfig = DEFAULT_FAILOVER_CONFIG,
    retry: RetryManager = new RetryManager(),
  ) {
    this.health = new HealthTracker();
    this.registry = new ModelRegistry(providers, env);
    this.failover = new FailoverManager(providers, this.registry, this.health, retry, config);
  }

  static fromEnv(env: Env = process.env, fetchImpl?: typeof fetch): AIProviderManager {
    const providers: Record<ProviderId, Provider> = {
      horde: createHordeProvider({ apiKey: env.AI_HORDE_API_KEY || env.HORDE_API_KEY, fetchImpl, imageSize: Number(env.HORDE_IMAGE_SIZE) || undefined, upscale: env.HORDE_IMAGE_UPSCALE === "1" }),
      // Gemini is switched off on purpose: no key is read, so it is never configured or used.
      gemini: createGeminiProvider({ apiKey: undefined, fetchImpl }),
      openrouter: createOpenRouterProvider({ apiKey: env.OPENROUTER_API_KEY, siteUrl: env.NEXT_PUBLIC_SITE_URL, fetchImpl }),
      groq: createGroqProvider({ apiKey: env.GROQ_API_KEY, fetchImpl }),
    };
    const config: FailoverConfig = { ...DEFAULT_FAILOVER_CONFIG };
    if (env.AI_PROVIDER_PRIORITY) {
      const order = env.AI_PROVIDER_PRIORITY.split(",").map((s) => s.trim()) as ProviderId[];
      config.priority = order.filter((p) => PROVIDER_IDS.includes(p));
    }
    return new AIProviderManager(providers, env, config);
  }

  generate(request: ChatRequest, emit: Emit, signal: AbortSignal): Promise<NormalizedResponse> {
    return this.failover.run(request, emit, signal);
  }

  async status(opts: { refresh?: boolean; signal?: AbortSignal } = {}): Promise<ProviderStatus[]> {
    return Promise.all(
      PROVIDER_IDS.map(async (id) => {
        const p = this.providers[id];
        const configured = p.isConfigured();
        const models = configured ? await this.registry.list(id, { force: opts.refresh, signal: opts.signal }) : [];
        return {
          id,
          label: p.label,
          configured,
          health: configured ? this.health.publicStatus(id) : ("unconfigured" as const),
          defaultModel: this.registry.defaultModel(id),
          models,
        };
      }),
    );
  }
}

let singleton: AIProviderManager | null = null;
export function getProviderManager(): AIProviderManager {
  if (!singleton) singleton = AIProviderManager.fromEnv();
  return singleton;
}

/**
 * Centralised non-streaming helper: resolves with the single final answer,
 * trying Gemini -> OpenRouter -> Groq (or the configured order) automatically.
 * Throws Error("ALL_PROVIDERS_UNAVAILABLE") only if every provider failed.
 */
export async function generateAIResponse(
  messages: ChatMessage[],
  settings: GenerationSettings & { routing?: RoutingSettings } = {},
  signal: AbortSignal = new AbortController().signal,
  manager: AIProviderManager = getProviderManager(),
): Promise<NormalizedResponse> {
  const events: FailoverEvent[] = [];
  const { routing, ...gen } = settings;
  return manager.generate(
    { requestId: "internal", messages, settings: gen, routing: routing ?? { mode: "auto" } },
    (e) => events.push(e),
    signal,
  );
}
