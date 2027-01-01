/**
 * Neural speech (server side): Gemini TTS through the same GOOGLE_GEMINI_API_KEY the chat already uses.
 * Why: browser voices are English-first. Urdu / Hindi / Roman-Urdu / Hinglish sound robotic or are read with English
 * phonetics. Gemini TTS detects the language itself, reads Roman Urdu like a native speaker would, and takes the
 * emotion as a plain-language instruction. Output is raw 16-bit PCM @ 24 kHz mono, wrapped into WAV for <audio>.
 */
import type { Emotion, Reaction, VoiceStyle } from "../robot/emotion-types";
import { NUANCES, normalizeNuance, type Nuance } from "../robot/nuances";

export const TTS_MAX_CHARS = 700;
export const DEFAULT_TTS_MODELS = ["gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];
export const DEFAULT_TTS_VOICE = "Charon";
/** Prebuilt Gemini voices (names only - no secrets). */
/** SAMZ is a man: only male Gemini voices are offered (Charon = deep and composed, the default). */
export const TTS_VOICES = ["Charon", "Puck", "Orus", "Fenrir", "Algenib", "Achird", "Alnilam", "Schedar"] as const;

const STYLE_HINT: Record<VoiceStyle, string> = {
  neutral: "in a natural, relaxed, friendly tone",
  cheerful: "cheerfully, with a smile in the voice",
  soft: "softly and gently, a little slower",
  firm: "firmly and seriously, calm but strong",
  warm: "warmly and caringly, like a close friend",
  energetic: "with high energy and excitement",
  relaxed: "slowly and calmly, relaxed",
  expressive: "playfully and expressively, with lively intonation",
};

/** Full-blooded acting direction per emotion (the voice should ACT the feeling, like a drama voice actor, not just change speed). */
export const EMOTION_DIRECTION: Record<Emotion, string> = {
  idle: "in a natural, relaxed, friendly conversational tone",
  happy: "genuinely happy, bright and smiling, with warmth and a little laughter in the voice",
  sad: "sad and heavy-hearted: slow, low and quiet, voice a little shaky or breaking, with small sighs",
  angry: "really angry and upset: sharp, louder, clipped and forceful words, frustrated and hurt, but never abusive",
  love: "deeply loving and tender: soft, intimate, slow and affectionate, a gentle smile in the voice, like speaking to someone you adore",
  caring: "caring and comforting: gentle, reassuring, warm and slow, like consoling a close friend",
  excited: "very excited: fast, high-pitched, breathless with joy, big energy",
  shy: "shy and bashful: quiet, hesitant, a bit giggly, words trailing off",
  surprised: "astonished: a sudden jump in pitch, wide-eyed, a small gasp, then words tumbling out",
  confused: "puzzled and unsure: hesitant, slower, questioning rising intonation, with small 'hmm' pauses",
  curious: "curious and eager: bright, interested, lifting intonation",
  bored: "bored and lazy: flat, drawn-out vowels, low energy, a tired sigh",
  playful: "playful and teasing: smirking, sing-song, mischievous, light laughter",
  calm: "calm and soothing: steady, soft, unhurried",
};

/** One-shot reactions that have a sound. Only used with models that understand inline audio tags (Gemini 3.x TTS). */
export const REACTION_TAG: Partial<Record<Reaction, string>> = {
  natural_laugh: "[laughs]",
  giggle: "[giggles]",
  sigh: "[sighs]",
  gasp: "[gasps]",
};

export interface TtsCue {
  emotion?: Emotion;
  /** Exact human feeling (see nuances.ts); wins over the broad emotion. */
  nuance?: string;
  reaction?: Reaction;
  /** Model understands [laughs] / [sighs] style tags. */
  tags?: boolean;
}

/** The director's note that goes in front of the text. The text itself is never altered (an optional sound tag is put before it). */
export function buildTtsPrompt(text: string, style: VoiceStyle, intensity: number, cue: TtsCue = {}): string {
  const strength = intensity >= 70 ? "strongly and unmistakably" : intensity >= 35 ? "clearly" : "subtly";
  const nName = normalizeNuance(cue.nuance);
  const nuance: Nuance | undefined = nName ? NUANCES[nName] : undefined;
  const direction = nuance ? nuance.direction : cue.emotion && cue.emotion !== "idle" ? EMOTION_DIRECTION[cue.emotion] : (STYLE_HINT[style] ?? STYLE_HINT.neutral);
  const tag = cue.tags ? ((cue.reaction && REACTION_TAG[cue.reaction]) || nuance?.tag) : undefined;
  return [
    "Read the transcript below aloud as a native Pakistani speaker from Karachi would, like a real person in a heartfelt conversation.",
    "The speaker is a young adult man: a clear, confident, composed male voice (never a female or childlike voice). Speak about yourself with masculine grammar exactly as written.",
    "The text is Urdu (or Hindi). Pronounce it exactly as a native speaker would, never with an English accent. English loanwords are pronounced the way Pakistanis say them.",
    "Sound human: relaxed pace, natural pauses at commas, real breaths, rising and falling intonation. Not a news reader, not robotic.",
    `Emotion: perform it ${strength} - ${direction}. Let the feeling really show in pitch, pace, volume and breath, like a voice actor in a drama. Written laughter (ہاہاہا, ہیہی) must be actually laughed, sighs (اُف, ہمم) actually sighed. Do not read these instructions aloud.`,
    "",
    "Transcript:",
    tag ? `${tag} ${text}` : text,
  ].join("\n");
}

/** Wraps raw PCM16 mono into a WAV container. */
export function pcmToWav(pcm: Uint8Array, sampleRate = 24000, channels = 1): Uint8Array {
  const bytesPerSample = 2;
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  w(0, "RIFF");
  v.setUint32(4, 36 + pcm.length, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * channels * bytesPerSample, true);
  v.setUint16(32, channels * bytesPerSample, true);
  v.setUint16(34, bytesPerSample * 8, true);
  w(36, "data");
  v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

/** Reads the sample rate out of a mime like "audio/L16;codec=pcm;rate=24000". */
export function rateFromMime(mime: string | undefined): number {
  const m = /rate=(\d{4,6})/i.exec(mime ?? "");
  return m ? Number(m[1]) : 24000;
}

export function pickVoiceName(v: unknown): string {
  return typeof v === "string" && (TTS_VOICES as readonly string[]).includes(v) ? v : DEFAULT_TTS_VOICE;
}

interface GeminiAudioResponse {
  candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }>;
}

/** Extracts base64 PCM from a generateContent response; null when the model returned no audio. */
export function parseTtsResponse(json: unknown): { pcm: Uint8Array; rate: number } | null {
  const parts = (json as GeminiAudioResponse)?.candidates?.[0]?.content?.parts ?? [];
  for (const p of parts) {
    const d = p.inlineData;
    if (d?.data) return { pcm: Uint8Array.from(Buffer.from(d.data, "base64")), rate: rateFromMime(d.mimeType) };
  }
  return null;
}

export interface TtsInput {
  text: string;
  style: VoiceStyle;
  intensity: number;
  voice?: string;
  emotion?: Emotion;
  reaction?: Reaction;
  nuance?: string;
  /** BCP-47 of the text (ur-PK / hi-IN). Forces the right pronunciation; omit for English. */
  lang?: string;
  apiKey: string;
  models?: string[];
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
}

/** Tries each model in order; returns WAV bytes. Throws with a short reason when all fail. */
export async function synthesize(i: TtsInput): Promise<Uint8Array> {
  const doFetch = i.fetchImpl ?? fetch;
  const base = i.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
  const models = i.models?.length ? i.models : DEFAULT_TTS_MODELS;
  let lastErr = "no model";
  for (const model of models) {
    try {
      const send = (withLang: boolean) =>
        doFetch(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": i.apiKey },
          signal: i.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: buildTtsPrompt(i.text, i.style, i.intensity, { emotion: i.emotion, reaction: i.reaction, nuance: i.nuance, tags: /(^|[^\d])3\./.test(model) }) }] }],
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                ...(withLang && i.lang ? { languageCode: i.lang } : {}),
                voiceConfig: { prebuiltVoiceConfig: { voiceName: pickVoiceName(i.voice) } },
              },
            },
          }),
        });
      let res = await send(true);
      if (res.status === 400 && i.lang) res = await send(false); // this model does not accept the language code: let it auto-detect
      if (!res.ok) {
        lastErr = `${model}: HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) break; // bad key: other models will not help
        continue;
      }
      const audio = parseTtsResponse(await res.json());
      if (!audio || audio.pcm.length < 200) {
        lastErr = `${model}: empty audio`;
        continue;
      }
      return pcmToWav(audio.pcm, audio.rate);
    } catch (e) {
      if (i.signal?.aborted) throw e;
      lastErr = `${model}: ${(e as Error).message}`;
    }
  }
  throw new Error(lastErr);
}
