import { isSkin, THEMES, type SkinId } from "./themes";
import { IMAGE_PLACEHOLDER } from "@/lib/ai/intent";
import type { ChatMessage, ChatMode, ImagePart, ProviderId, RoutingSettings } from "@/lib/ai/types";
import { buildSoulTag } from "@/lib/robot/emotion-protocol";
import type { EmotionMeta } from "@/lib/robot/emotion-types";
import type { Attachment, Doc } from "./files";

export type { Attachment, Doc };

export interface Msg {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Assistant only: generated images (base64). */
  images?: ImagePart[];
  /** User only: attached images/PDFs sent to the model (data is dropped from storage on save). */
  attachments?: Attachment[];
  /** User only: text extracted from attached documents/code files. */
  docs?: Doc[];
  createdAt: number;
  /** Assistant only: which provider/model answered (shown subtly). */
  provider?: string;
  model?: string;
  note?: string;
  /** SoulTalk, assistant only: the validated emotion this reply was sent with (also the emotional memory of the chat). */
  emotion?: EmotionMeta;
  failed?: boolean;
  stopped?: boolean;
}

export interface Chat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Msg[];
}

export interface Settings {
  theme: "dark" | "light";
  /** The chosen look (see themes.ts). */
  skin: SkinId;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  routing: RoutingSettings;
  /** Conversation mode. */
  mode: ChatMode;
  /** SoulTalk: speak the companion's replies aloud. */
  soulVoice: boolean;
  /** Set once the speaker button became "on by default", so an older saved "off" is not mistaken for a choice. */
  voiceDefaultOn?: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  skin: "wave",
  systemPrompt: "",
  temperature: 0.7,
  maxTokens: 4096,
  routing: { mode: "auto", fallback: true, priority: ["groq", "openrouter", "horde"], models: {} },
  mode: "normal",
  soulVoice: true,
  voiceDefaultOn: true,
};

const CHATS_KEY = "samz.chats.v1";
const SETTINGS_KEY = "samz.settings.v1";

export const uid = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export function loadChats(): Chat[] {
  try {
    const raw = localStorage.getItem(CHATS_KEY);
    return raw ? (JSON.parse(raw) as Chat[]) : [];
  } catch {
    return [];
  }
}

const IMAGE_STORAGE_BUDGET = 2_500_000; // base64 chars kept in localStorage (browser quota is ~5 MB total)

/** Keeps the newest images within a storage budget; older ones are dropped from the saved copy only. */
export function withImageBudget(chats: Chat[], budget = IMAGE_STORAGE_BUDGET): Chat[] {
  const withImgs: Array<{ id: string; t: number; size: number }> = [];
  for (const c of chats)
    for (const m of c.messages) if (m.images?.length) withImgs.push({ id: m.id, t: m.createdAt, size: m.images.reduce((n, i) => n + i.data.length, 0) });
  withImgs.sort((a, b) => b.t - a.t);
  const keep = new Set<string>();
  let used = 0;
  for (const m of withImgs) {
    if (used + m.size <= budget) {
      keep.add(m.id);
      used += m.size;
    }
  }
  return chats.map((c) => ({
    ...c,
    messages: c.messages.map((m) => (m.images?.length && !keep.has(m.id) ? { ...m, images: undefined, note: "Image isn't kept after reload" } : m)),
  }));
}

/** Saved copy never contains attachment bytes (only names), so large photos/PDFs can't fill the browser quota. */
function lightweight(chats: Chat[], keepDocText: boolean): Chat[] {
  return chats.map((c) => ({
    ...c,
    messages: c.messages.map((m) => ({
      ...m,
      images: keepDocText ? m.images : undefined,
      attachments: m.attachments?.map((a) => ({ ...a, data: "" })),
      docs: m.docs?.map((d) => (keepDocText ? d : { ...d, text: "" })),
    })),
  }));
}

export function saveChats(chats: Chat[]): void {
  try {
    localStorage.setItem(CHATS_KEY, JSON.stringify(lightweight(withImageBudget(chats), true)));
  } catch {
    try {
      localStorage.setItem(CHATS_KEY, JSON.stringify(lightweight(chats, false))); // quota hit: keep history, drop heavy parts
    } catch {
      /* storage full / unavailable */
    }
  }
}

const DEFAULT_FILE_PROMPT = "Please look at the attached file(s) and tell me what is in them.";
const MAX_PAYLOAD_DOC_CHARS = 180_000;

/** Builds the API message list: attachments only on the newest message that has them; documents inlined as text. */
export function toApiMessages(history: Msg[], opts: { soul?: boolean } = {}): ChatMessage[] {
  const usable = history.filter((m) => !m.failed && (m.content.trim() || m.images?.length || m.attachments?.length || m.docs?.length));
  let lastAtt = -1;
  usable.forEach((m, i) => {
    if (m.attachments?.some((a) => a.data)) lastAtt = i;
  });
  // keep total inlined document text bounded: drop the oldest documents first
  let docChars = usable.reduce((n, m) => n + (m.docs?.reduce((k, d) => k + d.text.length, 0) ?? 0), 0);
  const dropDocs = new Set<string>();
  for (const m of usable) {
    if (docChars <= MAX_PAYLOAD_DOC_CHARS) break;
    if (m.docs?.length) {
      dropDocs.add(m.id);
      docChars -= m.docs.reduce((k, d) => k + d.text.length, 0);
    }
  }
  return usable.map((m, i) => {
    if (m.role === "assistant") {
      const base = m.images?.length ? `${IMAGE_PLACEHOLDER}${m.content ? `\n${m.content}` : ""}` : m.content;
      // SoulTalk: replay the hidden tag so the model keeps the same format and remembers its own emotional trajectory
      return { role: "assistant", content: opts.soul && m.emotion ? `${buildSoulTag(m.emotion)}${base}` : base };
    }
    const hasFiles = !!(m.attachments?.length || m.docs?.length);
    let content = m.content.trim() || (hasFiles ? DEFAULT_FILE_PROMPT : "");
    for (const d of m.docs ?? []) {
      content += dropDocs.has(m.id) || !d.text ? `\n\n[Attached file "${d.name}" omitted]` : `\n\nAttached file "${d.name}":\n\`\`\`\n${d.text}\n\`\`\``;
    }
    const msg: ChatMessage = { role: "user", content };
    const atts = i === lastAtt ? m.attachments?.filter((a) => a.data) : undefined;
    if (atts?.length) msg.attachments = atts.map((a) => ({ kind: a.kind, mime: a.mime, data: a.data, name: a.name }));
    else if (m.attachments?.length) msg.content += `\n\n${m.attachments.map((a) => `[Attached ${a.kind === "pdf" ? "PDF" : "image"} "${a.name}"]`).join("\n")}`;
    return msg;
  });
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const s = JSON.parse(raw) as Partial<Settings>;
    const routing = { ...DEFAULT_SETTINGS.routing, ...(s.routing ?? {}) };
    // The old default put the slow AI Horde queue first (long "thinking"). Saved settings that still hold exactly that old default are moved to the fast order; a custom order is left alone.
    if (routing.priority?.join() === "horde,openrouter,groq") routing.priority = DEFAULT_SETTINGS.routing.priority;
    // settings saved before themes existed only know dark or light
    const skin = isSkin(s.skin) ? s.skin : s.theme === "light" ? "sky" : DEFAULT_SETTINGS.skin;
    const theme = THEMES.find((t) => t.id === skin)!.mode;
    const soulVoice = s.voiceDefaultOn ? (s.soulVoice ?? true) : true;
    return { ...DEFAULT_SETTINGS, ...s, skin, theme, routing, soulVoice, voiceDefaultOn: true };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function groupChats(chats: Chat[], now = Date.now()): Array<{ label: string; items: Chat[] }> {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const t0 = startOfToday.getTime();
  const day = 86_400_000;
  const groups = { Today: [] as Chat[], "Previous 7 days": [] as Chat[], Older: [] as Chat[] };
  for (const c of [...chats].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (c.updatedAt >= t0) groups.Today.push(c);
    else if (c.updatedAt >= t0 - 7 * day) groups["Previous 7 days"].push(c);
    else groups.Older.push(c);
  }
  return Object.entries(groups)
    .filter(([, items]) => items.length)
    .map(([label, items]) => ({ label, items }));
}

export function chatToMarkdown(chat: Chat): string {
  const lines = [`# ${chat.title}`, ""];
  for (const m of chat.messages) {
    lines.push(`**${m.role === "user" ? "You" : "SAMZ AI"}** — ${new Date(m.createdAt).toLocaleString()}`, "", m.content || (m.images?.length ? "(generated image)" : "") || (m.attachments?.length || m.docs?.length ? "(attached files)" : ""), ...(m.attachments?.map((a) => `- attached: ${a.name}`) ?? []), ...(m.docs?.map((d) => `- attached: ${d.name}`) ?? []), "");
  }
  return lines.join("\n");
}

export function download(filename: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.replace(/[^\w.-]+/g, "_");
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export type { ProviderId };
