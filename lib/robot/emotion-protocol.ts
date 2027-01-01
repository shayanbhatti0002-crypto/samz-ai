/**
 * The SoulTalk wire protocol between the AI and the robot.
 *
 * The AI starts every reply with ONE hidden control tag, then writes its normal natural answer:
 *
 *   [[soul:{"emotion":"happy","intensity":90,"reaction":"natural_laugh","voiceStyle":"cheerful"}]]Hahaha! Tum bhi na!
 *
 * Why a tag instead of a JSON envelope around the text? Streaming. The reply text stays plain (no JSON escaping), the
 * user's tokens flow immediately, and the emotion is known BEFORE the first visible word, so the robot can react in
 * sync. A full JSON envelope ({"text": "...", "emotion": ...}) is still understood as a fallback.
 *
 * This file is pure (no I/O): validation, normalisation and the streaming filter that guarantees the tag/JSON never
 * reaches the chat bubble. It runs on the server (route.ts wraps the event stream) and is unit-tested.
 */
import { profileFor } from "./emotion-mapper";
import { normalizeNuance } from "./nuances";
import { EMOTIONS, REACTIONS, VOICE_STYLES, isEmotion, isReaction, isVoiceStyle, type Emotion, type EmotionMeta, type Reaction, type VoiceStyle } from "./emotion-types";

export const SOUL_TAG_OPEN = "[[soul:";
export const SOUL_TAG_CLOSE = "]]";
const MAX_TAG_LENGTH = 600;

export function buildSoulTag(meta: EmotionMeta): string {
  const payload: Record<string, unknown> = { emotion: meta.emotion, intensity: meta.intensity, reaction: meta.reaction, voiceStyle: meta.voiceStyle };
  if (meta.nuance) payload.nuance = meta.nuance;
  return `${SOUL_TAG_OPEN}${JSON.stringify(payload)}${SOUL_TAG_CLOSE}`;
}

// ------------------------------------------------------------------------------------------------ validation

export interface ValidationResult {
  ok: boolean;
  /** Normalised metadata (every field valid) or null when the emotion itself is unusable. */
  meta: EmotionMeta | null;
  /** Human-readable notes about anything that had to be repaired or dropped (for logs/tests; never shown to users). */
  issues: string[];
}

const slug = (v: unknown) => String(v).trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

const EMOTION_ALIASES: Record<string, Emotion> = {
  neutral: "idle", none: "idle", normal: "idle", default: "idle",
  joy: "happy", joyful: "happy", pleased: "happy", glad: "happy", cheerful: "happy", delighted: "happy", laughing: "happy", amused: "happy", content: "happy", proud: "happy", grateful: "happy",
  sadness: "sad", unhappy: "sad", down: "sad", melancholy: "sad", sorrow: "sad", sorry: "sad", upset: "sad", disappointed: "sad", lonely: "sad", empathetic: "caring",
  anger: "angry", mad: "angry", annoyed: "angry", frustrated: "angry", irritated: "angry", furious: "angry", serious: "angry",
  loving: "love", affection: "love", affectionate: "love", romantic: "love", adoring: "love", fond: "love", warm: "love",
  care: "caring", compassion: "caring", compassionate: "caring", supportive: "caring", concerned: "caring", worried: "caring", gentle: "caring", comforting: "caring", empathy: "caring", kind: "caring",
  excitement: "excited", thrilled: "excited", enthusiastic: "excited", hyped: "excited", energetic: "excited", eager: "excited",
  shyness: "shy", embarrassed: "shy", bashful: "shy", blushing: "shy", awkward: "shy", flustered: "shy",
  surprise: "surprised", shocked: "surprised", astonished: "surprised", amazed: "surprised", startled: "surprised",
  confusion: "confused", puzzled: "confused", perplexed: "confused", uncertain: "confused", unsure: "confused",
  curiosity: "curious", interested: "curious", inquisitive: "curious", intrigued: "curious", thoughtful: "curious",
  boredom: "bored", tired: "bored", sleepy: "bored", unimpressed: "bored", dull: "bored",
  playfulness: "playful", teasing: "playful", mischievous: "playful", silly: "playful", joking: "playful", cheeky: "playful", fun: "playful", flirty: "playful",
  relaxed: "calm", peaceful: "calm", serene: "calm", soothing: "calm", steady: "calm", composed: "calm",
};

const REACTION_ALIASES: Record<string, Reaction> = {
  laugh: "natural_laugh", laughing: "natural_laugh", laughter: "natural_laugh", lol: "natural_laugh", haha: "natural_laugh",
  giggling: "giggle", chuckle: "giggle", chuckling: "giggle",
  thumbsup: "thumbs_up", thumbs_up_gesture: "thumbs_up", thumb_up: "thumbs_up", like: "thumbs_up",
  wave: "happy_wave", waving: "happy_wave", hello: "happy_wave", greet: "happy_wave", greeting: "happy_wave",
  cheering: "cheer", celebrate: "cheer", celebration: "cheer", fist_pump: "cheer", jump: "cheer",
  nodding: "nod", agree: "nod", yes: "nod",
  shake: "shake_head", no: "shake_head", disagree: "shake_head", head_shake: "shake_head",
  shrugging: "shrug", dunno: "shrug",
  hug: "open_arms", open_arm: "open_arms", embrace: "open_arms", welcome: "open_arms", comfort: "open_arms",
  heart: "hand_on_chest", hand_on_heart: "hand_on_chest", hand_to_chest: "hand_on_chest", touched: "hand_on_chest",
  blush: "fidget", shy: "fidget", fidgeting: "fidget", look_away: "fidget",
  winking: "wink", wink_wink: "wink",
  gasping: "gasp", surprise: "gasp", surprised: "gasp", startle: "gasp",
  tilt: "head_tilt", tilt_head: "head_tilt", curious_tilt: "head_tilt",
  sighing: "sigh", exhale: "sigh",
  thinking: "think", ponder: "think", hmm: "think", chin: "think",
};

const VOICE_ALIASES: Record<string, VoiceStyle> = {
  default: "neutral", normal: "neutral", plain: "neutral",
  happy: "cheerful", bright: "cheerful", joyful: "cheerful", upbeat: "cheerful", sunny: "cheerful",
  gentle: "soft", quiet: "soft", sad: "soft", whisper: "soft", low: "soft", tender: "soft",
  stern: "firm", serious: "firm", angry: "firm", strong: "firm", determined: "firm",
  caring: "warm", kind: "warm", loving: "warm", friendly: "warm", comforting: "warm",
  excited: "energetic", lively: "energetic", enthusiastic: "energetic", fast: "energetic", loud: "energetic",
  calm: "relaxed", slow: "relaxed", soothing: "relaxed", chill: "relaxed",
  playful: "expressive", animated: "expressive", dramatic: "expressive", teasing: "expressive",
};

const INTENSITY_WORDS: Record<string, number> = { very_low: 15, low: 30, mild: 35, light: 35, medium: 55, moderate: 55, high: 80, strong: 80, very_high: 92, intense: 92, max: 100, maximum: 100 };

export function normalizeEmotionName(v: unknown): Emotion | null {
  if (typeof v !== "string") return null;
  const s = slug(v);
  if (isEmotion(s)) return s;
  return EMOTION_ALIASES[s] ?? null;
}

export function normalizeReaction(v: unknown): Reaction | null {
  if (typeof v !== "string") return null;
  const s = slug(v);
  if (isReaction(s)) return s;
  return REACTION_ALIASES[s] ?? null;
}

export function normalizeVoiceStyle(v: unknown): VoiceStyle | null {
  if (typeof v !== "string") return null;
  const s = slug(v);
  if (isVoiceStyle(s)) return s;
  return VOICE_ALIASES[s] ?? null;
}

/** Accepts 0..100, 0..1 fractions ("0.8"), "90%", and words ("high"). Returns null when it is not a usable number. */
export function normalizeIntensity(v: unknown): number | null {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") {
    const w = slug(v);
    if (w in INTENSITY_WORDS) return INTENSITY_WORDS[w];
    n = Number.parseFloat(v.replace("%", ""));
  } else return null;
  if (!Number.isFinite(n)) return null;
  if (n > 0 && n < 1) n *= 100; // 0.8 -> 80
  return Math.max(0, Math.min(100, Math.round(n)));
}

/** Validates untrusted emotion metadata. Never throws. Repairs what it can; only an unusable emotion yields `meta: null`. */
export function validateEmotionMeta(raw: unknown): ValidationResult {
  const issues: string[] = [];
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { ok: false, meta: null, issues: ["metadata is not an object"] };
  const o = raw as Record<string, unknown>;

  const emotion = normalizeEmotionName(o.emotion ?? o.mood ?? o.feeling);
  if (!emotion) return { ok: false, meta: null, issues: [`unknown emotion: ${JSON.stringify(o.emotion ?? null)}`] };
  if (o.emotion !== emotion) issues.push(`emotion "${String(o.emotion)}" normalised to "${emotion}"`);
  const profile = profileFor(emotion);

  let intensity = normalizeIntensity(o.intensity ?? o.strength);
  if (intensity === null) {
    if (o.intensity !== undefined) issues.push("intensity invalid, using the emotion's default");
    intensity = profile.defaultIntensity;
  } else if (o.intensity !== intensity) issues.push(`intensity normalised to ${intensity}`);

  let reaction = normalizeReaction(o.reaction ?? o.gesture);
  if (!reaction) {
    if (o.reaction !== undefined && o.reaction !== null && o.reaction !== "") issues.push(`unknown reaction ${JSON.stringify(o.reaction)}, using the default`);
    reaction = profile.defaultReaction;
  }

  let voiceStyle = normalizeVoiceStyle(o.voiceStyle ?? o.voice_style ?? o.voice);
  if (!voiceStyle) {
    if (o.voiceStyle !== undefined && o.voiceStyle !== null && o.voiceStyle !== "") issues.push(`unknown voiceStyle ${JSON.stringify(o.voiceStyle)}, using the default`);
    voiceStyle = profile.voice;
  }
  const meta: EmotionMeta = { emotion, intensity, reaction, voiceStyle };
  const nuance = normalizeNuance(o.nuance);
  if (nuance) meta.nuance = nuance;
  else if (o.nuance !== undefined && o.nuance !== null && o.nuance !== "") issues.push(`unknown nuance ${JSON.stringify(o.nuance)}, ignored`);
  return { ok: true, meta, issues };
}

/** Parses the text inside a tag (JSON, tolerant of single quotes / trailing commas) and validates it. */
export function parseSoulPayload(payload: string): ValidationResult {
  const text = payload.trim();
  if (!text) return { ok: false, meta: null, issues: ["empty payload"] };
  for (const candidate of [text, text.replace(/'/g, '"').replace(/,\s*([}\]])/g, "$1")]) {
    try {
      return validateEmotionMeta(JSON.parse(candidate));
    } catch {
      /* try the next repair */
    }
  }
  // "happy|80" or "happy" style shorthand
  const short = /^([a-z_ -]+?)\s*(?:[|,:]\s*(\d{1,3}))?$/i.exec(text);
  if (short) return validateEmotionMeta({ emotion: short[1], intensity: short[2] });
  return { ok: false, meta: null, issues: ["payload is not valid JSON"] };
}

// ------------------------------------------------------------------------------------------------ whole-text parsing

export interface SoulExtraction {
  /** The reply without any control tag / envelope. */
  text: string;
  meta: EmotionMeta | null;
  issues: string[];
}

/** One-shot version of the stream filter (used for stored text and tests). */
export function extractSoul(full: string): SoulExtraction {
  const f = new SoulStreamFilter();
  const a = f.push(full);
  const b = f.end();
  return { text: a.text + b.text, meta: a.meta ?? b.meta ?? null, issues: [...a.issues, ...b.issues] };
}

/** Removes control tags from text that is only displayed (e.g. an older stored message). */
export const stripSoulTags = (text: string): string => extractSoul(text).text;

// ------------------------------------------------------------------------------------------------ streaming filter

export interface FilterOutput {
  /** Clean text that may be shown to the user now. */
  text: string;
  /** Set once, the first time valid metadata is seen. */
  meta: EmotionMeta | null;
  issues: string[];
}

type Mode = "start" | "text" | "tag" | "json";

const OPEN_RE = /\[\[\s*soul\s*:/i;
/** A tail that could still grow into "[[soul:" ("[", "[[", "[[so", "[[ soul " ...). */
const PARTIAL_OPEN_RE = /\[(?:\[(?:\s*(?:s(?:o(?:u(?:l\s*)?)?)?)?)?)?$/i;
const ENVELOPE_TEXT_RE = /^\{\s*"(?:text|reply|message|response|content)"\s*:/i;
const ENVELOPE_META_RE = /^\{\s*"(?:emotion|mood|intensity|reaction|voiceStyle|nuance)"\s*:/i;
const TEXT_KEYS = ["text", "reply", "message", "response", "content"];

/**
 * Incremental filter: feed it the provider's text chunks, get back only what the user may see.
 *  - handles tags split across chunks ("[[so" + "ul:{...}]]"),
 *  - never lets a half-written tag flash in the UI (a possible tag prefix is held back until it is resolved),
 *  - supports the JSON-envelope fallback and streams its "text" value live,
 *  - ignores tags anywhere in the reply (leading, trailing, repeated) and keeps the first valid metadata.
 * reset() clears all state: used when a provider fails mid-stream and another one starts over.
 */
export class SoulStreamFilter {
  private mode: Mode = "start";
  private buf = "";
  private meta: EmotionMeta | null = null;
  private jsonEmitted = 0;
  private sawText = false;

  reset(): void {
    this.mode = "start";
    this.buf = "";
    this.meta = null;
    this.jsonEmitted = 0;
    this.sawText = false;
  }

  push(chunk: string): FilterOutput {
    const out: FilterOutput = { text: "", meta: null, issues: [] };
    if (!chunk) return out;
    this.buf += chunk;
    this.run(out, false);
    return out;
  }

  /** Call once when the stream is complete: flushes held-back text and resolves unfinished tags. */
  end(): FilterOutput {
    const out: FilterOutput = { text: "", meta: null, issues: [] };
    this.run(out, true);
    return out;
  }

  get hasMeta(): boolean {
    return this.meta !== null;
  }

  // ---- internals

  private accept(res: ValidationResult, out: FilterOutput): void {
    out.issues.push(...res.issues);
    if (res.ok && res.meta && !this.meta) {
      this.meta = res.meta;
      out.meta = res.meta;
    }
  }

  private emit(out: FilterOutput, text: string): void {
    if (!text) return;
    if (!this.sawText) {
      text = text.replace(/^\s+/, ""); // no leading blank space where the tag used to be
      if (!text) return;
      this.sawText = true;
    }
    out.text += text;
  }

  private run(out: FilterOutput, final: boolean): void {
    for (let guard = 0; guard < 64; guard++) {
      if (this.mode === "start") {
        if (!this.stepStart(out, final)) return;
      } else if (this.mode === "text") {
        if (!this.stepText(out, final)) return;
      } else if (this.mode === "tag") {
        if (!this.stepTag(out, final)) return;
      } else if (!this.stepJson(out, final)) return;
    }
  }

  private stepStart(out: FilterOutput, final: boolean): boolean {
    const s = this.buf.replace(/^\s+/, "");
    if (!s) {
      if (final) this.buf = "";
      return false;
    }
    if (OPEN_RE.test(s.slice(0, 24)) && /^\[\[/.test(s)) {
      this.mode = "text"; // the generic text step finds and consumes the tag
      return true;
    }
    if (!final && PARTIAL_OPEN_RE.test(s) && s.length < 12 && /^\[/.test(s)) return false; // might still become a tag
    if (/^(```(?:json)?\s*)?\{/i.test(s) || (/^```(?:json)?\s*$/i.test(s) && !final)) {
      const body = s.replace(/^```(?:json)?\s*/i, "");
      if (!body) return final ? this.toText() : false;
      if (ENVELOPE_TEXT_RE.test(body) || ENVELOPE_META_RE.test(body)) {
        this.mode = "json";
        this.buf = body;
        return true;
      }
      if (!final && body.length < 36 && /^\{\s*"?[A-Za-z_]*"?\s*:?\s*$/.test(body.slice(0, 36))) return false; // too early to tell
    }
    return this.toText();
  }

  private toText(): boolean {
    this.mode = "text";
    return true;
  }

  private stepText(out: FilterOutput, final: boolean): boolean {
    const m = OPEN_RE.exec(this.buf);
    if (m) {
      this.emit(out, this.buf.slice(0, m.index).replace(/[ \t]+$/, ""));
      this.buf = this.buf.slice(m.index + m[0].length);
      this.mode = "tag";
      return true;
    }
    if (final) {
      // a dangling "[[so" at the very end is a cut-off tag: drop it; a lone "[" is real text
      const tail = PARTIAL_OPEN_RE.exec(this.buf);
      const keep = tail && tail[0].startsWith("[[") ? this.buf.slice(0, tail.index) : this.buf;
      this.emit(out, keep);
      this.buf = "";
      return false;
    }
    const tail = PARTIAL_OPEN_RE.exec(this.buf);
    const cut = tail ? tail.index : this.buf.length;
    this.emit(out, this.buf.slice(0, cut));
    this.buf = this.buf.slice(cut);
    return false;
  }

  private stepTag(out: FilterOutput, final: boolean): boolean {
    const lead = this.buf.replace(/^\s+/, "");
    // Normal case: the payload is a JSON object. Find where it ends by brace matching, so a forgotten "]]" cannot hold
    // the answer back. After it we accept an optional "]]".
    if (lead.startsWith("{")) {
      const end = balancedObjectEnd(lead);
      if (end >= 0) {
        const rest = lead.slice(end + 1);
        const closing = /^\s*\]\]?/.exec(rest);
        if (!closing && rest.trim() === "" && !final) return false; // the "]]" may still be on its way
        if (/^\s*\]$/.test(rest) && !final) return false; // half of the "]]"
        this.accept(parseSoulPayload(lead.slice(0, end + 1)), out);
        this.buf = rest.replace(/^\s*\]\]?[ \t]*\r?\n?/, "");
        this.mode = "text";
        return true;
      }
    } else {
      // shorthand payloads such as [[soul:happy|80]]
      const close = this.buf.indexOf(SOUL_TAG_CLOSE);
      if (close >= 0) {
        this.accept(parseSoulPayload(this.buf.slice(0, close)), out);
        this.buf = this.buf.slice(close + SOUL_TAG_CLOSE.length).replace(/^[ \t]*\r?\n?/, "");
        this.mode = "text";
        return true;
      }
    }
    if (this.buf.length > MAX_TAG_LENGTH) {
      // Not a real tag. Never swallow the whole answer: drop a leading JSON object if there is one, keep the rest as text.
      out.issues.push("tag never closed");
      this.buf = lead.startsWith("{") ? "" : this.buf;
      this.mode = "text";
      return true;
    }
    if (final) {
      out.issues.push("tag was cut off at the end of the stream");
      this.buf = "";
    }
    return false;
  }

  private stepJson(out: FilterOutput, final: boolean): boolean {
    // stream the "text" field as it grows
    for (const key of TEXT_KEYS) {
      const part = partialJsonString(this.buf, key);
      if (part !== null) {
        if (part.length > this.jsonEmitted) {
          this.emit(out, part.slice(this.jsonEmitted));
          this.jsonEmitted = part.length;
        }
        break;
      }
    }
    const closed = this.tryParseEnvelope();
    if (closed) {
      this.accept(validateEmotionMeta(closed), out);
      const full = TEXT_KEYS.map((k) => closed[k]).find((v) => typeof v === "string") as string | undefined;
      if (full !== undefined && full.length > this.jsonEmitted) this.emit(out, full.slice(this.jsonEmitted));
      this.buf = "";
      this.jsonEmitted = 0;
      this.mode = "text";
      return false;
    }
    if (final) {
      out.issues.push("JSON envelope was cut off");
      this.buf = "";
      this.jsonEmitted = 0;
      this.mode = "text";
    }
    return false;
  }

  private tryParseEnvelope(): Record<string, unknown> | null {
    const body = this.buf.replace(/\s*```\s*$/, "").trim();
    if (!body.endsWith("}")) return null;
    try {
      const v = JSON.parse(body);
      return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}

/** Index of the "}" that closes the JSON object starting at s[0] (string/escape aware), or -1 while it is still open. */
export function balancedObjectEnd(s: string): number {
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return -1;
}

/**
 * Decodes the (possibly unfinished) string value of `"key": "..."` from a partial JSON document.
 * Returns null when the key has not appeared yet.
 */
export function partialJsonString(json: string, key: string): string | null {
  const m = new RegExp(`"${key}"\\s*:\\s*"`, "i").exec(json);
  if (!m) return null;
  let i = m.index + m[0].length;
  let out = "";
  while (i < json.length) {
    const c = json[i];
    if (c === '"') return out;
    if (c === "\\") {
      const n = json[i + 1];
      if (n === undefined) return out; // escape cut by the chunk boundary
      if (n === "u") {
        const hex = json.slice(i + 2, i + 6);
        if (hex.length < 4 || !/^[0-9a-f]{4}$/i.test(hex)) return out;
        out += String.fromCharCode(parseInt(hex, 16));
        i += 6;
        continue;
      }
      out += n === "n" ? "\n" : n === "t" ? "\t" : n === "r" ? "" : n;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

export { EMOTIONS, REACTIONS, VOICE_STYLES };
