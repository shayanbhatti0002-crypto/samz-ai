/**
 * Voice for SoulTalk: speech output (TTS) with emotion-driven delivery, and speech-synchronised robot motion.
 *
 * HONESTY NOTE: the only TTS that exists in this project is the browser's built-in speech synthesis. It has NO emotion
 * control - only rate, pitch and volume. So `supportsEmotion` is false and the UI says "tone via pitch & speed". The
 * emotion -> prosody table is real (cheerful = faster and higher, soft = slower and quieter ...), but it is prosody,
 * not an emotional voice model. A future provider (cloud TTS with style support) can implement VoiceProvider and set
 * supportsEmotion = true.
 *
 * The robot has no mouth, so there is no lip sync: instead word-boundary events (where the browser reports them) pulse
 * the robot's speech energy (talk gestures, glow, headphone sway). Where boundaries are not reported a gentle
 * rhythm is used instead.
 */
import { VOICE_PROSODY } from "./emotion-mapper";
import type { Emotion, Reaction, VoiceStyle } from "./emotion-types";

/** Emotion + gesture that go along with a spoken reply (lets the neural voice act the feeling). */
export interface SpeechCue {
  emotion?: Emotion;
  reaction?: Reaction;
  nuance?: string;
}

export interface SpeakHandlers {
  /** Which engine is actually talking: the neural server voice or the browser's built-in one. */
  onEngine?: (engine: "neural" | "browser") => void;
  onStart?: () => void;
  /** A word was spoken (real boundary event, or the fallback rhythm). */
  onWord?: () => void;
  onEnd?: () => void;
}

export interface VoiceProvider {
  readonly id: string;
  readonly label: string;
  /** True only if the provider can render emotional styles itself (not just pitch/rate). */
  readonly supportsEmotion: boolean;
  /** Reports word boundaries (real lip/speech sync) or only a fallback rhythm. */
  readonly supportsWordSync: () => boolean;
  available(): boolean;
  speak(text: string, style: VoiceStyle, intensity: number, handlers?: SpeakHandlers, cue?: SpeechCue): void;
  cancel(): void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Prosody for a style at an intensity (weak feelings stay close to a neutral voice). */
export function prosodyFor(style: VoiceStyle, intensity: number): { rate: number; pitch: number; volume: number } {
  const p = VOICE_PROSODY[style] ?? VOICE_PROSODY.neutral;
  const k = 0.35 + 0.65 * clamp(intensity / 100, 0, 1);
  return { rate: clamp(1 + (p.rate - 1) * k, 0.6, 1.5), pitch: clamp(1 + (p.pitch - 1) * k, 0.5, 1.6), volume: clamp(1 + (p.volume - 1) * k, 0.3, 1) };
}

/** Markdown / code / links / emoji -> text that sounds natural when read aloud. */
export function speechText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s{0,3}#{1,6}\s*/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/[*_~>|]+/g, "")
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Splits into sentence-sized chunks: browsers cut off long utterances, and short ones start faster. */
export function splitSentences(text: string, max = 220): string[] {
  const parts = text.match(/[^.!?؟۔।\n]+[.!?؟۔।]*\s*/g) ?? [text];
  const out: string[] = [];
  let cur = "";
  const pieces: string[] = [];
  for (const p of parts) {
    if (p.length <= max) {
      pieces.push(p);
      continue;
    }
    // one endless sentence: break at word boundaries so engines don't cut the utterance off
    let buf = "";
    for (const w of p.split(/(?<=\s)/)) {
      if ((buf + w).length > max && buf) {
        pieces.push(buf);
        buf = w;
      } else buf += w;
    }
    if (buf) pieces.push(buf);
  }
  for (const p of pieces) {
    if ((cur + p).length > max && cur) {
      out.push(cur.trim());
      cur = p;
    } else cur += p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

const ARABIC_SCRIPT = /[\u0600-\u06FF]/;
const DEVANAGARI = /[\u0900-\u097F]/;

/** Distinctive Roman-Urdu / Hinglish words (no words that are also common English words). */
const ROMAN_URDU_WORDS = new Set(
  ("hai hain nahi nahin nhi kya kyun kyu aap tum tumhe mujhe mera meri mere apna apni hum humein yeh yaar bhai behen bohat bohot bahut acha achha accha theek thik " +
    "kaise kaisa kaisi kahan kab kuch koi lekin magar aur abhi bilkul shukriya mashallah inshallah chalo chalein karo karna karta karti kar raha rahi rahe " +
    "hoon hun tha thi the gaya gayi liye wala wali samajh baat batao bolo bol sunao dekho zaroor zyada bas sahi galat dost khush udaas pyaar").split(" "),
);

/** True when Latin-script text is Roman Urdu / Hinglish (at least 2 distinct marker words and ~15% of the words). */
export function isRomanUrdu(text: string): boolean {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  if (words.length < 3) return false;
  const hits = new Set<string>();
  let count = 0;
  for (const w of words) {
    if (ROMAN_URDU_WORDS.has(w)) {
      hits.add(w);
      count++;
    }
  }
  return hits.size >= 2 && count / words.length >= 0.15;
}

/** Language for speech output. Urdu script -> ur-PK, Devanagari -> hi-IN, Roman Urdu/Hinglish -> hi-IN (closest voice), else the browser language. */
export function detectSpeechLang(text: string, fallback = "en-US"): string {
  if (ARABIC_SCRIPT.test(text)) return "ur-PK";
  if (DEVANAGARI.test(text)) return "hi-IN";
  if (isRomanUrdu(text)) return "hi-IN";
  return fallback;
}

const LANG_FALLBACKS: Record<string, string[]> = {
  ur: ["ur-PK", "ur-IN", "ur", "hi-IN", "hi", "en-IN"],
  hi: ["hi-IN", "hi", "ur-PK", "en-IN"],
};

const MALE_VOICE = /\b(male|david|mark|george|guy|ravi|prabhat|hemant|madhur|asad|salman|daniel|alex|fred|rishi|aaron|arthur|ryan|christopher|eric|roger|brian|andrew|davis|jason|tony|james|thomas|oliver|jorge|diego)\b/i;
const FEMALE_VOICE = /\b(female|zira|hazel|susan|samantha|karen|veena|lekha|kalpana|heera|swara|neerja|aria|jenny|michelle|sonia|libby|uzma|tessa|moira|fiona|victoria|allison|ava|emma|catherine|linda|sara|zariyah|kore|aoede)\b/i;

/** Scores a browser voice for a wanted language: better language match first, then natural/neural/online voices. */
export function scoreVoice(v: { name: string; lang: string }, lang: string): number {
  const want = lang.toLowerCase();
  const base = want.split("-")[0];
  const chain = (LANG_FALLBACKS[base] ?? [lang]).map((l) => l.toLowerCase());
  const vl = v.lang.toLowerCase().replace("_", "-");
  let score = 0;
  const idx = chain.findIndex((l) => vl === l);
  if (vl === want) score += 100;
  else if (idx >= 0) score += 90 - idx * 10;
  else if (vl.split("-")[0] === base) score += 60;
  else return -1;
  if (/natural|neural|online|wavenet/i.test(v.name)) score += 25;
  if (/google|microsoft|apple|siri|enhanced|premium/i.test(v.name)) score += 10;
  // SAMZ is a man: prefer male browser voices, and only fall back to a female one when nothing else exists
  if (FEMALE_VOICE.test(v.name)) score = Math.max(1, score - 45);
  else if (MALE_VOICE.test(v.name)) score += 30;
  return score;
}

export function pickBestVoice<T extends { name: string; lang: string }>(voices: T[], lang: string): T | undefined {
  let best: T | undefined;
  let bestScore = -1;
  for (const v of voices) {
    const sc = scoreVoice(v, lang);
    if (sc > bestScore) {
      best = v;
      bestScore = sc;
    }
  }
  return best;
}

export class BrowserSpeechProvider implements VoiceProvider {
  readonly id = "browser-speech";
  readonly label = "Browser voice";
  readonly supportsEmotion = false;
  private boundarySeen = false;
  private token = 0;
  private fallbackTimer: ReturnType<typeof setInterval> | undefined;

  supportsWordSync = () => this.boundarySeen;

  available(): boolean {
    return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
  }

  private pickVoice(lang: string): SpeechSynthesisVoice | undefined {
    return pickBestVoice(window.speechSynthesis.getVoices(), lang);
  }

  speak(text: string, style: VoiceStyle, intensity: number, h: SpeakHandlers = {}): void {
    if (!this.available()) return;
    const clean = speechText(text);
    this.cancel();
    if (!clean) {
      h.onEnd?.();
      return;
    }
    const my = ++this.token;
    const synth = window.speechSynthesis;
    const { rate, pitch, volume } = prosodyFor(style, intensity);
    const lang = detectSpeechLang(clean, navigator.language || "en-US");
    const slow = /^(ur|hi)/i.test(lang) ? 0.93 : 1;
    const chunks = splitSentences(clean);
    this.boundarySeen = false;
    let started = false;
    const finish = () => {
      if (my !== this.token) return;
      this.stopFallback();
      h.onEnd?.();
    };
    chunks.forEach((chunk, i) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.lang = lang;
      u.rate = rate * slow;
      u.pitch = Math.max(0.5, pitch * 0.88); // a slightly deeper, male register
      u.volume = volume;
      const v = this.pickVoice(lang);
      if (v) u.voice = v;
      u.onstart = () => {
        if (my !== this.token) return;
        if (!started) {
          started = true;
          h.onEngine?.("browser");
          h.onStart?.();
        }
        this.startFallback(h);
      };
      u.onboundary = (e) => {
        if (my !== this.token || (e.name && e.name !== "word")) return;
        this.boundarySeen = true;
        h.onWord?.();
      };
      u.onerror = () => finish();
      if (i === chunks.length - 1) u.onend = finish;
      synth.speak(u);
    });
  }

  /** Until a real word boundary is seen, keep a soft rhythm going so the robot visibly "talks". */
  private startFallback(h: SpeakHandlers) {
    this.stopFallback();
    this.fallbackTimer = setInterval(() => {
      if (!this.boundarySeen) h.onWord?.();
    }, 280);
  }
  private stopFallback() {
    if (this.fallbackTimer) clearInterval(this.fallbackTimer);
    this.fallbackTimer = undefined;
  }

  cancel(): void {
    this.token++;
    this.stopFallback();
    if (this.available()) window.speechSynthesis.cancel();
  }
}

/** Natural neural voice from the server (/api/tts). Needs the Gemini key; anything that goes wrong hands over to the browser voice. */
export class NeuralSpeechProvider {
  readonly id = "neural-tts";
  readonly label = "Natural voice";
  private token = 0;
  private ctl: AbortController | null = null;
  private audio: HTMLAudioElement | null = null;
  private rhythm: ReturnType<typeof setInterval> | undefined;
  private disabledUntil = 0;
  private fallback = new BrowserSpeechProvider();

  /** Can the neural voice be tried right now (server configured, not in a failure cool-down)? */
  usable(): boolean {
    return typeof window !== "undefined" && typeof Audio !== "undefined" && typeof fetch !== "undefined" && Date.now() >= this.disabledUntil;
  }

  /** Call from a click/tap: unlocks audio playback on Safari/iOS, which only allows sound after a user gesture. */
  prime(): void {
    if (typeof Audio === "undefined") return;
    try {
      const a = (this.audio ??= new Audio());
      // 1 sample of silence (WAV)
      a.src = "data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACA";
      void a.play().catch(() => undefined);
    } catch {
      /* not allowed yet - harmless */
    }
  }

  private async fetchChunk(text: string, style: VoiceStyle, intensity: number, signal: AbortSignal, cue?: SpeechCue): Promise<string> {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, style, intensity, emotion: cue?.emotion, reaction: cue?.reaction, nuance: cue?.nuance }),
      signal,
    });
    if (!res.ok) {
      this.disabledUntil = res.status === 503 ? Date.now() + 10 * 60_000 : Date.now() + 30_000;
      throw new Error(`tts ${res.status}`);
    }
    return URL.createObjectURL(await res.blob());
  }

  private play(url: string, my: number, h: SpeakHandlers, onFirst: () => void): Promise<boolean> {
    return new Promise((resolve) => {
      const a = (this.audio ??= new Audio());
      const done = (ok: boolean) => {
        this.stopRhythm();
        a.onended = a.onerror = null;
        URL.revokeObjectURL(url);
        resolve(ok);
      };
      a.onended = () => done(true);
      a.onerror = () => done(false);
      a.src = url;
      a.play()
        .then(() => {
          if (my !== this.token) return done(true);
          onFirst();
          this.stopRhythm();
          this.rhythm = setInterval(() => h.onWord?.(), 260);
        })
        .catch(() => done(false));
    });
  }

  /** Some voice exists: the neural one, or at least the browser's. */
  available(): boolean {
    return this.usable() || this.fallback.available();
  }

  speak(text: string, style: VoiceStyle, intensity: number, h: SpeakHandlers = {}, cue?: SpeechCue): void {
    if (!this.usable()) {
      this.cancel();
      this.fallback.speak(text, style, intensity, h);
      return;
    }
    const clean = speechText(text);
    this.cancel();
    if (!clean) {
      h.onEnd?.();
      return;
    }
    const my = ++this.token;
    const ctl = new AbortController();
    this.ctl = ctl;
    const chunks = splitSentences(clean, 240);
    const jobs: Array<Promise<string | null>> = [];
    const job = (i: number) => {
      if (i < chunks.length) jobs[i] ??= this.fetchChunk(chunks[i], style, intensity, ctl.signal, i === 0 ? cue : cue && { emotion: cue.emotion, nuance: cue.nuance }).catch(() => null);
      return jobs[i];
    };
    let started = false;
    const onFirst = () => {
      if (started) return;
      started = true;
      h.onEngine?.("neural");
      h.onStart?.();
    };
    void (async () => {
      job(0);
      job(1);
      for (let i = 0; i < chunks.length; i++) {
        const url = await job(i);
        if (my !== this.token) return;
        job(i + 2);
        const ok = url ? await this.play(url, my, h, onFirst) : false;
        if (my !== this.token) return;
        if (!ok) {
          // neural failed here: finish the rest with the browser voice instead of going silent
          this.fallback.speak(chunks.slice(i).join(" "), style, intensity, h);
          return;
        }
      }
      h.onEnd?.();
    })();
  }

  private stopRhythm() {
    if (this.rhythm) clearInterval(this.rhythm);
    this.rhythm = undefined;
  }

  cancel(): void {
    this.token++;
    this.ctl?.abort();
    this.ctl = null;
    this.stopRhythm();
    try {
      this.audio?.pause();
    } catch {
      /* nothing playing */
    }
    this.fallback.cancel();
  }
}
