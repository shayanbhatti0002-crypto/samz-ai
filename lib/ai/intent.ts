import { wantsSelfMade } from "./human-photo";
import { attachmentNeeds } from "./attachments";
import type { ChatMessage } from "./types";

export type Intent = "text" | "image" | "vision";

/** Stored/sent in place of an assistant image so history stays text-only for every provider. */
export const IMAGE_PLACEHOLDER = "[Generated image]";

const NOUN =
  /\b(images?|pictures?|pics?|photos?|photographs?|illustrations?|artworks?|logos?|posters?|wallpapers?|paintings?|drawings?|sketch(?:es)?|avatars?|icons?|banners?|thumbnails?|png|jpe?g|webp|gif|wallpaper|tasv?e+er|tasveer|tasvir|tasweer|photu|pikchar)\b/i;
const VERB =
  /\b(generate|create|make|draw|design|paint|render|produce|imagine|give\s+me|show\s+me|get\s+me|i\s+(?:need|want)|need|want|chahiye|chahiyea|chahie|dikhao|dikha\s*do|de\s*do|dedo|banao|bnao|bana|banado|bnado|bana\s*do|bana\s*de|bana\s*den|banwao|banwa|bnwao|generate\s*kr|gen\s*kr)\b/i;
// "draw / paint a sunset" has no noun, but is clearly a picture request (unless it is about text-like output)
const STRONG_VERB = /^\s*(?:please\s+|can you\s+|could you\s+)?(?:draw|paint|sketch|illustrate)\b/i;
const FILE_TOOL = /\b(convert(?:er|ing)?|compress\w*|resiz\w*|extensions?|file\s+size|api|library|npm|software|app)\b/i;
const NOT_PICTURE = /\b(conclusions?|inferences?|lines?|tables?|charts?|graphs?|diagrams?|flow\s*charts?|uml|erd|schema|ascii|code|function|plot)\b/i;
const URDU_NOUN = /(تصویر|فوٹو|لوگو|پوسٹر)/;
const URDU_VERB = /(بنا|بناؤ|بناو|جنریٹ)/;
const DIRECT = /\b(text[- ]to[- ]image|image\s*generat\w*|generate\s+an?\s+image|ai\s+(?:art|image|picture))\b/i;
// advice / explanation questions are not generation requests
const ADVICE = /\b(how\s+(?:to|do|can|should)|difference\s+between|vs\.?|kaise|kese|kaisay|tutorial|steps?\s+to|what\s+is|what's|why|explain|describe|analy[sz]e|meaning)\b/i;
const FOLLOWUP =
  /\b(make\s+it|change|add|remove|edit|regenerate|another|again|redo|more|less|isko|isme|usme|dobara|ek\s*aur|aur\s*banao|aur\s*(?:dikha\w*|do|bhejo)|d(?:u|oo)sri|next|new\s+one|phir\s*se|badal|hata|bigger|smaller|darker|brighter)\b/i;

const lastOf = (messages: ChatMessage[], role: ChatMessage["role"]) => [...messages].reverse().find((m) => m.role === role);

// "lion ki picture dhoond kar do", "find me a picture of K2"
const FIND_PIC = /\b(picture|pic|pics|photo|foto|image|tasveer|tasweer)s?\b.{0,40}?\b(dh(?:oo|u|a)ndh?\w*|search\s*(?:kar|kr)\w*)\b|\b(dh(?:oo|u|a)ndh?|find|search)\b.{0,40}?\b(picture|pic|pics|photo|foto|image|tasveer|tasweer)s?\b/i;
// "picture do Quaid e Azam ke", "koi aur photo bhejo", "tasveer dikhao"
const ASK_PIC = /\b(picture|picutre|pictur|pic|pics|photo|foto|image|tasveer|tasweer)s?\b.{0,40}?\b(do|dy|dedo|de\s+do|dikhao|dikha\s*do|bhejo|bhej\s*do|chahiye|chaiye)\b|\b(dikhao|bhejo)\b.{0,40}?\b(picture|pic|photo|image|tasveer)\b|\b(aur|koi|kohe)\b.{0,20}?\b(picture|pic|photo|image|tasveer)s?\b/i;

export function isImageRequestText(text: string): boolean {
  // "do" is also English: questions and file or app talk stay with the chat model
  if (text.length < 160 && (ASK_PIC.test(text) || FIND_PIC.test(text)) && !ADVICE.test(text) && !/\b(how|why|do\s+(you|i|we|not)|pdf|docx|word|excel|pptx?|upload|button|code|website|app|samjha\w*|batao)\b/i.test(text)) return true;
  // "PDF bana do with pictures" is a document request: the pictures are made while the file is built
  if (/\b(pdfs?|docx|word\s+(?:file|doc\w*)|xlsx?|excel|pptx?|powerpoint|presentation)\b/i.test(text) && !/\b(logo|icon)\b/i.test(text)) return false;
  if (DIRECT.test(text) && !/^\s*(how|what|why)\b/i.test(text)) return true;
  if (ADVICE.test(text)) return false;
  if (FILE_TOOL.test(text) && !/\b(generate|create|draw|design|paint|render|banao|bana)\b/i.test(text)) return false;
  if (NOUN.test(text) && VERB.test(text)) return true;
  if (STRONG_VERB.test(text) && !NOT_PICTURE.test(text)) return true;
  if (URDU_NOUN.test(text) && URDU_VERB.test(text)) return true;
  if (isBarePictureRequest(text)) return true;
  return false;
}

// "Cat and dog picture", "red car photo", "lion ki tasveer": a short noun phrase ending in a picture word is a request, no verb needed
const PIC_WORD = /\b(images?|pictures?|pics?|photos?|illustrations?|wallpapers?|tasv?e+er|tasveer|tasvir|tasweer|photu|pikchar)\s*[.!]*\s*$/i;
const NOT_REQUEST = /\b(is|are|was|were|my|this|that|these|those|attached|above|below|why|not|nahi|nhi|wrong|blurry|bad)\b|[?]/i;
function isBarePictureRequest(text: string): boolean {
  const t = text.trim();
  if (t.length < 4 || t.length > 70 || t.split(/\s+/).length > 9) return false;
  return PIC_WORD.test(t) && !NOT_REQUEST.test(t) && !NOT_PICTURE.test(t) && !FILE_TOOL.test(t) && !ADVICE.test(t);
}

function previousAssistantMadeImage(messages: ChatMessage[]): boolean {
  const lastUserIdx = messages.map((m) => m.role).lastIndexOf("user");
  for (let i = lastUserIdx - 1; i >= 0; i--) {
    if (messages[i].role === "assistant") return messages[i].content.startsWith(IMAGE_PLACEHOLDER);
  }
  return false;
}

/** Decides what the latest user message needs, so the request goes only to providers that can do it. */
export function detectIntent(messages: ChatMessage[]): Intent {
  const last = lastOf(messages, "user");
  if (!last) return "text";
  if (isImageRequestText(last.content)) return "image";
  // "khud banao" after a picture request, even one whose search found nothing
  if (wantsSelfMade(last.content) && messages.some((m) => m.role === "user" && isImageRequestText(m.content))) return "image";
  const needs = attachmentNeeds(messages);
  if (needs.image || needs.pdf) return "vision"; // a file is attached: only providers that can read it
  if (last.content.length < 200 && previousAssistantMadeImage(messages) && FOLLOWUP.test(last.content) && !ADVICE.test(last.content)) return "image";
  return "text";
}

/** Logos, badges, posters, cartoons and anything with a name/text on it are designed as vector art (exact text, no image-service limits). */
const DESIGN = /\b(logos?|icons?|badges?|emblems?|monograms?|stickers?|posters?|banners?|thumbnails?|clip\s*art|vectors?|flat|minimal(?:ist)?|cartoons?|avatars?|name|names|text|lettering|typography|calligraphy|mascots?|illustrations?)\b/i;
const PHOTO = /\b(photo\s*realistic|photorealistic|realistic|photograph\w*|photo|dslr|4k|8k|hyper\s*realistic|cinematic)\b/i;
export function isDesignRequest(text: string): boolean {
  if (/\b(logos?|badges?|emblems?|monograms?|stickers?|icons?|posters?|banners?)\b/i.test(text)) return true;
  return DESIGN.test(text) && !PHOTO.test(text);
}

/** Words that must be spelled exactly (logos, names, posters): a real image model cannot do that, so these are drawn as vector art. */
export function needsExactText(text: string): boolean {
  return /\b(logos?|badges?|emblems?|monograms?|posters?|banners?|names?|text|lettering|typography|calligraphy|stickers?|icons?|thumbnails?)\b/i.test(text);
}

/** "jpg" / "jpeg" in the request -> JPEG, anything else (including no mention) -> PNG. */
export function requestedImageFormat(text: string): "png" | "jpeg" {
  return /\bjpe?g\b/i.test(text) && !/\bpng\b/i.test(text) ? "jpeg" : "png";
}

const REQUEST_WORDS = new Set(
  (
    "please plz pls can could you would will me my mujhe mujhey meri mera ek ik a an the of for to in on with and or aur ya ki ka ke ko se me mein " +
    "create make generate draw design paint render produce imagine banao bnao bana banado bnado do de den dedo kro karo kr kar karna krna krdo kardo karen " +
    "image images picture pictures pic pics photo photos photograph photographs illustration illustrations artwork artworks tasveer tasvir tasweer photu pikchar " +
    "png jpg jpeg webp gif file format roman urdu bolo bol hindi english in na nhi nahi koi bas bs just only simple good best professional " +
    "want need chahiye chahie give show get dikhao dikha text based css html code"
  ).split(" "),
);

/** Common Roman-Urdu subjects -> English, so the image model understands them. */
const URDU_SUBJECTS: Record<string, string> = {
  billi: "cat", bili: "cat", kutta: "dog", kutay: "dog", sher: "lion", sheer: "lion", gulab: "rose", phool: "flower", ghar: "house", gari: "car", gaari: "car",
  pahad: "mountain", pahar: "mountain", samundar: "ocean", darya: "river", aasman: "sky", asman: "sky", chand: "moon", suraj: "sun", sooraj: "sun",
  larka: "boy", ladka: "boy", larki: "girl", ladki: "girl", ghoda: "horse", chidiya: "bird", pakshi: "bird", machli: "fish", darakht: "tree", ped: "tree",
  hathi: "elephant", sheraz: "lion", jungle: "forest", baagh: "garden", bagh: "garden", masjid: "mosque", jahaz: "ship", tara: "star", sitara: "star",
};

/** What the person actually wants a picture OF (request words, file types and filler removed). */
export function extractImageSubject(text: string): string {
  const words = text
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .filter((w) => !REQUEST_WORDS.has(w.toLowerCase()))
    .map((w) => URDU_SUBJECTS[w.toLowerCase()] ?? w);
  return words.join(" ").trim();
}

/** Turns a subject into a clean, professional prompt (no provider-specific syntax; Horde adds its own negative prompt). */
/** Image models only read the first ~75 tokens: long descriptions are cut at a natural break (about 300 characters). */
export function compactSubject(text: string, max = 300): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const at = Math.max(cut.lastIndexOf(","), cut.lastIndexOf("."));
  return (at > max * 0.5 ? cut.slice(0, at) : cut.slice(0, cut.lastIndexOf(" "))).trim();
}

export function professionalImagePrompt(subject: string): string {
  const s = compactSubject(subject.trim() || "a beautiful scene");
  if (s.length > 150) return `${s}, high quality`; // already a detailed description: do not bury it under extra words
  if (/\b(logo|icon|badge|emblem)\b/i.test(s)) return `${s}, clean modern vector design, flat minimal style, centered, solid white background, crisp edges, professional branding quality`;
  if (/\b(poster|banner|wallpaper|thumbnail)\b/i.test(s)) return `${s}, professional graphic design, balanced composition, bold clean typography-free layout, vibrant harmonious colors, high resolution`;
  return `${s}, professional quality, highly detailed, sharp focus, balanced composition, natural lighting, rich colors, high resolution`;
}

/** Prompt for image models. For an edit follow-up ("make it blue") the earlier image request is included. */
export function buildImagePrompt(messages: ChatMessage[]): string {
  const users = messages.filter((m) => m.role === "user");
  const last = users[users.length - 1]?.content ?? "";
  const prev = users.length >= 2 ? users[users.length - 2].content : "";
  if (isImageRequestText(last) || !previousAssistantMadeImage(messages)) {
    let subject = extractImageSubject(last);
    // "PNG create kro na" has no subject: the earlier message carries it
    if (subject.split(/\s+/).filter(Boolean).length < 1 && prev) subject = extractImageSubject(prev.slice(0, 500)) || prev.slice(0, 300);
    return professionalImagePrompt(subject);
  }
  // edit follow-up: earlier request + the change
  const base = extractImageSubject(prev.slice(0, 600)) || prev.slice(0, 300);
  return professionalImagePrompt(`${base} (${last.slice(0, 200)})`);
}
