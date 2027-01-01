import { logEvent } from "./logger";
import type { ModelInfo, Provider, ProviderId } from "./types";

type Env = Record<string, string | undefined>;

/** Fallback defaults, overridable via env (GEMINI_MODEL / OPENROUTER_MODEL / GROQ_MODEL). */
export const DEFAULT_MODELS: Record<ProviderId, string> = {
  horde: "auto",
  gemini: "gemini-2.5-flash",
  openrouter: "openrouter/free",
  groq: "llama-3.3-70b-versatile",
};

/** Candidate image models per provider (first = preferred). Overridable via GEMINI_IMAGE_MODEL / OPENROUTER_IMAGE_MODEL. */
export const DEFAULT_IMAGE_MODELS: Partial<Record<ProviderId, string[]>> = {
  horde: ["auto"],
  gemini: ["gemini-2.5-flash-image", "gemini-3.1-flash-image"],
  openrouter: ["google/gemini-2.5-flash-image", "openai/gpt-image-1"],
};

/** Vision-capable models to try first for attached images/PDFs (empty = the provider's normal default is multimodal). Override: OPENROUTER_VISION_MODEL. */
export const DEFAULT_VISION_MODELS: Partial<Record<ProviderId, string[]>> = {
  horde: ["auto"],
  gemini: ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest", "gemini-2.5-flash-lite", "gemini-2.0-flash-lite"],
  openrouter: ["google/gemma-3-27b-it", "google/gemini-2.5-flash"], // the ":free" gemma slug was retired; live free vision models are added after these
};

const ENV_KEYS: Record<ProviderId, string> = {
  horde: "HORDE_MODEL",
  gemini: "GEMINI_MODEL",
  openrouter: "OPENROUTER_MODEL",
  groq: "GROQ_MODEL",
};

const GROQ_PREFERENCE = ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "llama-3.1-8b-instant", "openai/gpt-oss-20b"];

function geminiVersion(id: string): number {
  const m = /gemini-(\d+(?:\.\d+)?)/.exec(id);
  return m ? parseFloat(m[1]) : 0;
}

/** Picks the best live model for a provider, excluding already-tried IDs. */
export function pickBestModel(provider: ProviderId, models: ModelInfo[], exclude: Set<string>): string | null {
  const ids = models.map((m) => m.id).filter((id) => !exclude.has(id));
  if (!ids.length) return null;
  if (provider === "horde") return "auto";
  if (provider === "gemini") {
    const stable = ids.filter((id) => /^gemini-/.test(id) && /flash/.test(id) && !/(lite|preview|exp|thinking|8b|-\d{3}$)/.test(id));
    const pool = stable.length ? stable : ids.filter((id) => /^gemini-/.test(id));
    pool.sort((a, b) => geminiVersion(b) - geminiVersion(a));
    return pool[0] ?? ids[0];
  }
  if (provider === "groq") {
    for (const pref of GROQ_PREFERENCE) if (ids.includes(pref)) return pref;
    return ids[0];
  }
  if (ids.includes("openrouter/free")) return "openrouter/free";
  return ids.find((id) => id.endsWith(":free")) ?? ids[0];
}

export class ModelRegistry {
  private cache = new Map<ProviderId, { at: number; models: ModelInfo[] }>();
  private resolved = new Map<ProviderId, string>();

  constructor(
    private providers: Record<ProviderId, Provider>,
    private env: Env = {},
    private ttlMs = 10 * 60_000,
    private now: () => number = Date.now,
  ) {}

  defaultModel(id: ProviderId): string {
    return this.resolved.get(id) ?? this.env[ENV_KEYS[id]] ?? DEFAULT_MODELS[id];
  }

  visionModels(id: ProviderId): string[] {
    const override = this.env[`${id.toUpperCase()}_VISION_MODEL`];
    return [...new Set([...(override ? [override] : []), ...(DEFAULT_VISION_MODELS[id] ?? [])])];
  }

  /**
   * Vision candidates = the fixed list + models the provider itself currently offers, so a retired or
   * rate-limited model name never leaves a picture unread.
   */
  async visionCandidates(id: ProviderId, signal?: AbortSignal): Promise<string[]> {
    const fixed = this.visionModels(id);
    let live: string[] = [];
    if (id === "horde") return fixed; // pictures go through Horde's caption tool, one route
    if (id === "openrouter") {
      const models = await this.list(id, { signal });
      live = models.filter((m) => m.vision && m.free && m.id !== "openrouter/free").map((m) => m.id).slice(0, 4);
      live.push("openrouter/free"); // the free router picks a vision-capable model when an image is present
    } else if (id === "gemini") {
      const models = await this.list(id, { signal });
      live = models
        .map((m) => m.id)
        .filter((x) => /^gemini-/.test(x) && /flash/.test(x) && !/(preview|exp|thinking|8b|-\d{3}$)/.test(x))
        .sort((a, b) => geminiVersion(b) - geminiVersion(a))
        .slice(0, 4);
    }
    return [...new Set([...fixed, ...live])];
  }

  imageModels(id: ProviderId): string[] {
    const override = this.env[`${id.toUpperCase()}_IMAGE_MODEL`];
    return [...new Set([...(override ? [override] : []), ...(DEFAULT_IMAGE_MODELS[id] ?? [])])];
  }

  /** Live model list (cached). Returns [] if the provider is unconfigured or the list cannot be fetched. */
  async list(id: ProviderId, opts: { force?: boolean; signal?: AbortSignal } = {}): Promise<ModelInfo[]> {
    const provider = this.providers[id];
    if (!provider.isConfigured()) return [];
    const cached = this.cache.get(id);
    if (cached && !opts.force && this.now() - cached.at < this.ttlMs) return cached.models;
    try {
      const models = await provider.listModels(opts.signal);
      this.cache.set(id, { at: this.now(), models });
      return models;
    } catch (e) {
      logEvent("model_list_failed", { provider: id, message: e instanceof Error ? e.message : String(e) });
      return cached?.models ?? [];
    }
  }

  /**
   * Called after an "invalid / unavailable model" error. Refreshes the live list and
   * returns another compatible model from the SAME provider (never a different provider's model).
   */
  async alternative(id: ProviderId, tried: Set<string>, signal?: AbortSignal): Promise<string | null> {
    const models = await this.list(id, { force: true, signal });
    const pick = pickBestModel(id, models, tried);
    if (pick) this.resolved.set(id, pick);
    return pick;
  }

  /** Remember a model that actually worked after a substitution. */
  markWorking(id: ProviderId, model: string): void {
    if (this.resolved.has(id)) this.resolved.set(id, model);
  }
}
