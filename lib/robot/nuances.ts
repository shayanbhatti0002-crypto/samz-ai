/**
 * Fine-grained human feelings ("nuances"). The robot's body animation keeps using the 14 base emotions; a nuance sits on
 * top of one of them and tells the VOICE exactly how to act the feeling (jealous, heartbroken, relieved, nervous ...).
 * Pure data + a validator: shared by the server prompt, the /api/tts route and the tests.
 */
import type { Emotion } from "./emotion-types";

export interface Nuance {
  /** Closest base emotion (drives the robot's face and body). */
  base: Emotion;
  /** Acting direction for the neural voice. */
  direction: string;
  /** Optional non-word sound (only used by TTS models that understand inline tags). */
  tag?: string;
}

export const NUANCES = {
  // love & warmth
  affectionate: { base: "love", direction: "affectionate and tender: soft, slow, a smile in the voice, speaking to someone dear" },
  adoring: { base: "love", direction: "adoring and melting: breathy, soft and sweet, full of love" },
  longing: { base: "love", direction: "longing and wistful: slow, soft, a little ache in the voice, missing someone" },
  grateful: { base: "caring", direction: "deeply grateful and moved: warm, sincere, slightly emotional" },
  sympathetic: { base: "caring", direction: "sympathetic and compassionate: gentle, low, slow, sharing the other person's pain" },
  protective: { base: "caring", direction: "protective and reassuring: steady, soft but strong, 'I am here for you'" },
  nostalgic: { base: "calm", direction: "nostalgic and dreamy: slow, soft, smiling through memory with a hint of sadness" },
  // joy
  joyful: { base: "happy", direction: "joyful and glowing: bright, smiling, light and free" },
  delighted: { base: "happy", direction: "delighted: lifted pitch, a happy gasp, bubbling warmth" },
  amused: { base: "happy", direction: "amused and chuckling: light laughter while speaking", tag: "[chuckles]" },
  laughing: { base: "happy", direction: "laughing out loud while speaking: real, breaking laughter between words", tag: "[laughs]" },
  proud: { base: "happy", direction: "proud and confident: chest-out, warm, satisfied" },
  relieved: { base: "calm", direction: "deeply relieved: a long exhale first, then loosened, lighter, grateful voice", tag: "[exhales]" },
  hopeful: { base: "curious", direction: "hopeful: soft, bright, careful optimism, rising gently" },
  ecstatic: { base: "excited", direction: "ecstatic and overjoyed: loud, fast, squealing with happiness" },
  eager: { base: "excited", direction: "eager and impatient: quick, bright, leaning forward" },
  // sadness
  melancholy: { base: "sad", direction: "melancholy: slow, soft, quietly sad, long pauses" },
  heartbroken: { base: "sad", direction: "heartbroken: trembling, cracking voice, very quiet, holding back tears", tag: "[sighs]" },
  crying: { base: "sad", direction: "crying while speaking: sobbing, choked and breaking, tears in the voice", tag: "[sobs]" },
  lonely: { base: "sad", direction: "lonely and small: quiet, hollow, a little distant" },
  disappointed: { base: "sad", direction: "disappointed: deflated, heavy, a sigh in the voice", tag: "[sighs]" },
  guilty: { base: "sad", direction: "guilty and remorseful: low, hesitant, apologetic, ashamed" },
  hurt: { base: "sad", direction: "deeply hurt: wounded, quiet, voice tightening, 'how could you'" },
  grieving: { base: "sad", direction: "grieving: very slow, hollow, heavy with loss" },
  pain: { base: "sad", direction: "in real pain: tight and strained, breathing sharply through clenched teeth, the voice cracking and hurting", tag: "[groans]" },
  sorry: { base: "caring", direction: "sincerely sorry: soft, humble, sincere apology" },
  // anger family
  annoyed: { base: "angry", direction: "annoyed and irritated: clipped, impatient, a groan in the voice", tag: "[groans]" },
  frustrated: { base: "angry", direction: "frustrated: tense, strained, exasperated, almost at the end of patience" },
  furious: { base: "angry", direction: "furious: loud, fierce, sharp and fast, shaking with anger (but never abusive)" },
  sulking: { base: "angry", direction: "sulking and pouting: sullen, quiet, short answers, hurt-annoyed" },
  jealous: { base: "angry", direction: "jealous and possessive-hurt: tight, sharp, sarcastic edge, wounded pride" },
  sarcastic: { base: "playful", direction: "dryly sarcastic: flat, exaggerated, eyebrow-raised mockery (lighthearted)" },
  disgusted: { base: "angry", direction: "disgusted: a repulsed 'ugh', scrunched, drawn-out words", tag: "[ugh]" },
  // fear & unease
  nervous: { base: "shy", direction: "nervous and jittery: fast, uneven, small breaths, fidgety" },
  anxious: { base: "confused", direction: "anxious and worried: tight, quick, shallow breaths, uneasy" },
  scared: { base: "surprised", direction: "frightened: trembling, whispery, quick breaths", tag: "[gasps]" },
  embarrassed: { base: "shy", direction: "embarrassed and blushing: quiet, stumbling, nervous giggle" },
  awkward: { base: "shy", direction: "awkward: hesitant, stop-start, uncomfortable little laugh" },
  // shy / romantic / playful
  blushing: { base: "shy", direction: "blushing and flustered: soft, giggly, words tumbling shyly" },
  flirty: { base: "playful", direction: "sweetly flirty and teasing: low, smiling, playful warmth (tasteful, never explicit)" },
  teasing: { base: "playful", direction: "mischievous teasing: sing-song, grinning, playful" },
  mischievous: { base: "playful", direction: "mischievous and sneaky: whispery, giggly, up to something" },
  begging: { base: "shy", direction: "pleading and cute-begging: soft, drawn-out, 'pleeease'" },
  // surprise & thought
  amazed: { base: "surprised", direction: "amazed and in awe: breathless, wide-eyed, slow wonder" },
  shocked: { base: "surprised", direction: "shocked: stunned, sudden gasp, speechless, then disbelief", tag: "[gasps]" },
  skeptical: { base: "confused", direction: "skeptical and doubtful: slow, raised-eyebrow, 'really? is that so?'" },
  thoughtful: { base: "curious", direction: "thoughtful and pondering: slow, 'hmm', musing aloud" },
  determined: { base: "calm", direction: "determined and resolute: firm, steady, low and serious" },
  confident: { base: "happy", direction: "confident and assured: strong, clear, smooth" },
  // low energy
  sleepy: { base: "bored", direction: "sleepy: drowsy, slurred and slow, a yawn", tag: "[yawns]" },
  tired: { base: "bored", direction: "exhausted: heavy, slow, low, worn out", tag: "[sighs]" },
  overwhelmed: { base: "confused", direction: "overwhelmed: fast then breaking off, deep breaths, 'it's too much'" },
  serene: { base: "calm", direction: "serene and peaceful: very soft, slow, deeply relaxed" },
} as const satisfies Record<string, Nuance>;

export type NuanceName = keyof typeof NUANCES;
export const NUANCE_NAMES = Object.keys(NUANCES) as NuanceName[];

const ALIASES: Record<string, NuanceName> = {
  love: "affectionate", loving: "affectionate", tender: "affectionate", missing: "longing", miss_you: "longing",
  thankful: "grateful", empathetic: "sympathetic", empathy: "sympathetic", happy: "joyful", joy: "joyful", glad: "joyful",
  funny: "amused", laugh: "laughing", laughter: "laughing", lol: "laughing", sad: "melancholy", sadness: "melancholy",
  broken_heart: "heartbroken", dard: "pain", painful: "pain", hurting: "pain", agony: "pain", suffering: "pain", in_pain: "pain", ouch: "pain", sobbing: "crying", cry: "crying", tears: "crying", alone: "lonely", regret: "guilty",
  angry: "furious", anger: "furious", rage: "furious", irritated: "annoyed", mad: "furious", envy: "jealous", envious: "jealous",
  afraid: "scared", fear: "scared", fearful: "scared", worried: "anxious", worry: "anxious", shy: "blushing", flirt: "flirty",
  playful: "teasing", surprised: "amazed", awe: "amazed", doubtful: "skeptical", pondering: "thoughtful", exhausted: "tired",
  calm: "serene", peaceful: "serene", apologetic: "sorry", apology: "sorry", excited: "eager", thrilled: "ecstatic",
};

export function normalizeNuance(v: unknown): NuanceName | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (s in NUANCES) return s as NuanceName;
  return ALIASES[s] ?? null;
}
