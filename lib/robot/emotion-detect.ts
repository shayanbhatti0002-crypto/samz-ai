/**
 * Emotion detection from real conversation text (no randomness).
 *
 * Used for three things:
 *  1. understanding the USER's mood from their message (emotional memory / empathy),
 *  2. a safety net when the AI forgot to send emotion metadata: read the emotion out of its own reply,
 *  3. choosing a natural reaction (laugh, wave, wink ...) that matches the words.
 *
 * It is a transparent lexicon + punctuation model that understands English, Roman Urdu / Hinglish and emoji. It is
 * intentionally conservative: when nothing clearly matches it answers "idle" with zero confidence and the robot simply
 * stays neutral instead of inventing a feeling.
 */
import { resolveMeta } from "./emotion-mapper";
import type { CueSource, Emotion, EmotionMeta, Reaction } from "./emotion-types";

export interface Detection {
  emotion: Emotion;
  /** 0..100 suggested intensity */
  intensity: number;
  /** 0..1: how sure the detector is (share of the evidence that points to this emotion) */
  confidence: number;
  reaction: Reaction;
  scores: Partial<Record<Emotion, number>>;
}

type Rule = readonly [RegExp, number];

const R = (re: RegExp, w = 1): Rule => [re, w];

/** Word/phrase evidence per emotion. `\b` is fine for Latin script; emoji are matched literally. */
const LEXICON: Readonly<Record<Exclude<Emotion, "idle">, Rule[]>> = {
  happy: [
    R(/\b(happy|glad|great|awesome|amazing|wonderful|fantastic|good news|yay|nice one|well done|congrat\w*|thank(s| you)|thx|love it|perfect|brilliant|delighted|cheers)\b/, 1),
    R(/\b(khush|khushi|mast|maza|mazay?dar|zabardast|badhiya|kamaal|shukriya|shukria|mubarak|bohat acha|bahut accha|acha laga|accha laga)\b/, 1),
    R(/(😊|😄|😁|🙂|😃|😀|🥳|🎉|👍|☺️)/, 1),
    R(/\b(hello|hi there|hey there|salam|assalam\w*|good (morning|evening|afternoon)|welcome back|nice to (see|meet))\b/, 0.6),
  ],
  sad: [
    R(/\b(sad|unhappy|depress\w*|lonely|cry(ing)?|tears|heartbroken|hurt(s|ing)?|miss(ed)? (you|him|her|them|home)|lost (my|a)|grief|hopeless|worthless|down today|feeling low|rough day|bad day|terrible day|sorry to hear|i'm sorry|so sorry)\b/, 1.1),
    R(/\b(udaas|udas|dukhi|dukh|rona|ro raha|ro rahi|bura lag\w*|toot gaya|toot gayi|akela|akeli|tanha|mushkil din|bura din|afsos)\b/, 1.1),
    R(/(😢|😭|😞|😔|☹️|🥺|💔)/, 1.1),
  ],
  angry: [
    R(/\b(angry|furious|mad at|annoy\w*|irritat\w*|hate|stupid|idiot|useless|rubbish|fed up|sick of|disgust\w*|outrageous|unacceptable|shut up|how dare)\b/, 1.1),
    R(/\b(gussa|ghussa|naraz|bakwas|pagal kar|chup kar|bhaad mein|bewakoof|tang aa|tang a gaya|nafrat|jhoot)\b/, 1.1),
    R(/(😡|🤬|😠|👿)/, 1.2),
  ],
  love: [
    R(/\b(love you|i love|adore|miss you|my dear|darling|sweetheart|my heart|so sweet|cuddle|hugs? (you|me)|you mean (a lot|everything))\b/, 1.1),
    R(/\b(pyar|pyaar|mohabbat|muhabbat|ishq|jaan|jaanu|dil se|meri jaan|dil ki|shukar hai tum)\b/, 1.1),
    R(/(❤️|💖|💕|😍|🥰|😘|💗|💞|♥️)/, 1.2),
  ],
  caring: [
    R(/\b(i'?m here (for you|with you)|take care|be careful|don'?t worry|it'?s (ok|okay|alright|fine)|you'?ve got this|you are not alone|you'?re not alone|here for you|proud of you|rest (a bit|now)|drink some water|be gentle|hang in there|i understand|that sounds (hard|tough|rough)|sounds (hard|tough|rough))\b/, 1.1),
    R(/\b(khayal rakho|khayal rakhna|fikar mat|fikr mat|tension mat|sab theek ho jayega|main hoon na|main hun na|hausla rakho|himmat rakho|aap akele nahi|tum akele nahi|samajh sakta hoon|samajh sakti hoon)\b/, 1.1),
    R(/(🤗|🫂|💙|🩵)/, 0.8),
  ],
  excited: [
    R(/\b(omg|can'?t wait|so excited|let'?s go+|finally|yesss+|woohoo+|hooray|incredible|epic|insane|unbelievable|so cool|can you believe|best (day|news))\b/, 1.1),
    R(/\b(bahut excited|maza aa gaya|maza aayega|chalo chalo|chalo shuru|mazay ki baat|kya baat hai)\b/, 1.1),
    R(/(🤩|🔥|🚀|⚡|🙌)/, 1),
  ],
  shy: [
    R(/\b(blush\w*|shy|embarrass\w*|awkward|you flatter|stop it,? you|don'?t look at me|oh stop|aww+)\b/, 1.1),
    R(/\b(sharma|sharam|sharmindah|sharmaa gaya|sharma gayi)\b/, 1.1),
    R(/(😳|🙈|☺|🫣|🥹)/, 1),
  ],
  surprised: [
    R(/\b(wow+|whoa+|no way|seriously|you'?re kidding|can'?t believe|shocked|surprised|unexpected|out of nowhere|oh my god|oh my gosh|i did not expect)\b/, 1.1),
    R(/\b(arre+|are baap|sach mein|kya baat|hairat|hairaan)\b/, 1.1),
    R(/(😲|😮|😯|🤯|😱)/, 1.2),
  ],
  confused: [
    R(/\b(confus\w*|don'?t (understand|get it)|what do you mean|makes no sense|not sure what|huh+|lost me|unclear|no idea|i'?m lost|wait,? what)\b/, 1.1),
    R(/\b(samajh nahi|samjh nahi|samajh mein nahi|kya matlab|matlab|kuch samajh|confuse ho|pata nahi|kya keh rahe)\b/, 1.1),
    R(/(😕|🤨|😵‍💫|🤔)/, 0.9),
  ],
  curious: [
    R(/\b(curious|wonder(ing)?|interesting|tell me more|how come|what if|i'?d love to know|fascinat\w*|show me|explain how|how does)\b/, 0.9),
    R(/\b(kaise hota|kyun hota|batao|bataiye|btao|dikhao|kuch naya|interesting hai|jaan na chahta|jaanna chahta|jaanna chahti)\b/, 0.9),
    R(/(🧐|👀|🔍)/, 0.8),
  ],
  bored: [
    R(/\b(bored|boring|yawn+|nothing to do|so slow|dull|tedious|meh|same old|zzz+|nothing (interesting|new))\b/, 1.1),
    R(/\b(bore|bor ho|bor lag|mann nahi|man nahi|kuch nahi karna|kuch karne ka mann nahi|neend aa rahi)\b/, 1.1),
    R(/(😴|🥱|😑|😐)/, 1),
  ],
  playful: [
    R(/\b(kidding|just joking|joke|tease|teasing|gotcha|got you|silly|goofy|cheeky|prank|bet you|race you|nope,? not telling|oops)\b/, 1),
    R(/\b(mazak|mazaq|nautanki|chalo ji|oye+|abey|abe oye|pagal hai|pagal ho|hehe+|hihi+|kya baat kar raha)\b/, 1),
    R(/(😜|😏|😉|😝|🤪|😛|😎)/, 1.1),
  ],
  calm: [
    R(/\b(relax\w*|breathe|breathing|take it easy|calm\w*|peace(ful)?|one step at a time|slow down|it'?s all good|no rush|steady|gently)\b/, 1),
    R(/\b(shaant|shant|aram se|araam se|sukoon|ittminan|tehr jao|ruk jao zara|dheere)\b/, 1),
    R(/(😌|🧘|☕|🌙)/, 0.8),
  ],
};

/** Laughter is its own signal: it feeds "happy" and picks a laugh reaction. */
const LAUGH = /\b(ha(ha)+h?|hah+a+|ahaha+|lol|lmao|rofl|haha+)\b|😂|🤣|😆/;
const GIGGLE = /\b(hehe+|hihi+|tee ?hee|giggle\w*)\b/;
const WINK = /😉|;\)|;-\)/;
const GREETING = /\b(hello|hi|hey|salam|assalam\w*|namaste|hola|good (morning|evening|afternoon))\b/;
const NEGATION = /\b(not|no|never|isn'?t|aren'?t|wasn'?t|don'?t|doesn'?t|didn'?t|can'?t|won'?t|nahi|nahin|nai|mat|na)\b/;

const POSITIVE: ReadonlySet<Emotion> = new Set<Emotion>(["happy", "love", "excited", "playful", "caring", "calm"]);
const NEGATIVE: ReadonlySet<Emotion> = new Set<Emotion>(["sad", "angry", "bored", "confused"]);

/** Removes code blocks, URLs and markdown noise: they must never be read as feelings. */
export function cleanForDetection(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[*_#>~]+/g, " ");
}

const EMPTY: Detection = { emotion: "idle", intensity: 0, confidence: 0, reaction: "none", scores: {} };

export function detectEmotion(raw: string): Detection {
  const text = cleanForDetection(typeof raw === "string" ? raw : "").slice(0, 4000);
  if (!text.trim()) return EMPTY;
  const lower = text.toLowerCase();
  const scores: Partial<Record<Emotion, number>> = {};
  const add = (e: Emotion, v: number) => {
    scores[e] = (scores[e] ?? 0) + v;
  };

  for (const e of Object.keys(LEXICON) as Array<Exclude<Emotion, "idle">>) {
    for (const [re, weight] of LEXICON[e]) {
      const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
      let hits = 0;
      let m: RegExpExecArray | null;
      while ((m = g.exec(lower)) && hits < 3) {
        hits++;
        // "not happy" / "nahi khush": a negated feeling turns into the opposite instead of counting for itself
        const before = lower.slice(Math.max(0, m.index - 18), m.index);
        if (NEGATION.test(before) && !/(not alone|no worr)/.test(before + m[0])) {
          if (POSITIVE.has(e)) add("sad", weight * 0.6);
          else if (NEGATIVE.has(e)) add("calm", weight * 0.4);
        } else add(e, weight);
        if (m[0].length === 0) g.lastIndex++;
      }
    }
  }

  let reaction: Reaction = "none";
  if (LAUGH.test(lower)) {
    add("happy", 1.2);
    add("playful", 0.3);
    reaction = "natural_laugh";
  } else if (GIGGLE.test(lower)) {
    add("playful", 0.9);
    add("happy", 0.4);
    reaction = "giggle";
  }
  if (WINK.test(lower)) {
    add("playful", 1);
    if (reaction === "none") reaction = "wink";
  }
  if (GREETING.test(lower) && lower.trim().split(/\s+/).length <= 8) {
    add("happy", 0.5);
    if (reaction === "none") reaction = "happy_wave";
  }

  // punctuation & shouting
  const bangs = (text.match(/!/g) ?? []).length;
  const qbang = /\?!|!\?/.test(text);
  const words = text.split(/\s+/).filter((w) => /[A-Za-z]{3,}/.test(w));
  const caps = words.filter((w) => w === w.toUpperCase()).length;
  const shouting = words.length >= 3 && caps / words.length > 0.6;
  if (qbang) add("surprised", 0.5);
  if (/\.{3,}|…/.test(text)) {
    add("sad", 0.15);
    add("bored", 0.15);
  }
  if (bangs >= 2) {
    add("excited", 0.3);
    add("happy", 0.2);
  }
  if (shouting) {
    add("angry", 0.4);
    add("excited", 0.3);
  }

  const ranked = (Object.entries(scores) as Array<[Emotion, number]>).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return EMPTY;
  const [top, topScore] = ranked[0];
  const total = ranked.reduce((n, [, v]) => n + v, 0);
  const confidence = Math.min(1, (topScore / (total + 0.35)) * Math.min(1, 0.45 + topScore / 2));
  let intensity = 38 + 14 * Math.min(topScore, 3) + 4 * Math.min(bangs, 3) + (shouting ? 10 : 0);
  if (top === "calm" || top === "caring") intensity -= 6;
  intensity = Math.round(Math.max(20, Math.min(95, intensity)));
  if (reaction === "natural_laugh" && top !== "happy" && top !== "playful" && top !== "excited") reaction = "none";
  return { emotion: top, intensity, confidence, reaction, scores };
}

/** The user's mood from their message. Same model, but never reports weak guesses. */
export function detectUserMood(text: string): Detection {
  const d = detectEmotion(text);
  return d.confidence >= 0.3 ? d : EMPTY;
}

/** How a friendly companion naturally responds to a feeling (used when the AI itself gave no emotion). */
export function empatheticResponse(userMood: Emotion): Emotion {
  switch (userMood) {
    case "sad": return "caring";
    case "angry": return "calm";
    case "happy": return "happy";
    case "excited": return "excited";
    case "love": return "shy";
    case "shy": return "playful";
    case "confused": return "curious";
    case "curious": return "curious";
    case "bored": return "playful";
    case "playful": return "playful";
    case "calm": return "calm";
    case "surprised": return "surprised";
    case "caring": return "love";
    default: return "idle";
  }
}

/**
 * Safety net for when the AI sent no (valid) emotion tag: read the emotion out of its own reply; if that is unclear,
 * mirror the user's mood the way a friend would (sad -> caring ...); if that is unclear too, return null and the robot
 * simply stays neutral. Never random.
 */
export function fallbackCue(reply: string, userText: string): (EmotionMeta & { source: CueSource }) | null {
  const d = detectEmotion(reply);
  if (d.emotion !== "idle" && d.confidence >= 0.35) {
    return { ...resolveMeta({ emotion: d.emotion, intensity: d.intensity, reaction: d.reaction === "none" ? undefined : d.reaction }), source: "detected" };
  }
  const u = detectUserMood(userText);
  const e = empatheticResponse(u.emotion);
  if (e !== "idle") return { ...resolveMeta({ emotion: e, intensity: Math.round(u.intensity * 0.8) }), source: "empathy" };
  return null;
}
