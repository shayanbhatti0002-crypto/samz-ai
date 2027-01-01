import type { ChatAttachment, ChatMessage } from "./types";

/** Only attachments of the most recent message that has them, within this many trailing messages, are sent to a model. */
const WINDOW = 6;

/** Index of the message whose attachments will be sent, or -1. */
export function selectAttachmentIndex(messages: ChatMessage[]): number {
  for (let i = messages.length - 1; i >= Math.max(0, messages.length - WINDOW); i--) {
    if (messages[i].role === "user" && messages[i].attachments?.length) return i;
  }
  return -1;
}

export function attachmentNeeds(messages: ChatMessage[]): { image: boolean; pdf: boolean } {
  const idx = selectAttachmentIndex(messages);
  const list = idx >= 0 ? messages[idx].attachments ?? [] : [];
  return { image: list.some((a) => a.kind === "image"), pdf: list.some((a) => a.kind === "pdf") };
}

const label = (a: ChatAttachment) => `${a.kind === "pdf" ? "PDF" : "image"}${a.name ? ` "${a.name}"` : ""}`;

/**
 * Prepares history for ONE provider. Attachments that provider can't read (or that are older than the
 * window) become short text notes, so the model never gets a payload it can't handle and history stays intact.
 */
export function prepareMessages(messages: ChatMessage[], allow: { vision: boolean; documents: boolean }): ChatMessage[] {
  const keepIdx = selectAttachmentIndex(messages);
  return messages.map((m, i) => {
    if (!m.attachments?.length) return m;
    const kept: ChatAttachment[] = [];
    const notes: string[] = [];
    for (const a of m.attachments) {
      const readable = i === keepIdx && (a.kind === "image" ? allow.vision : allow.documents);
      if (readable) kept.push(a);
      else notes.push(i === keepIdx ? `[Attached ${label(a)} — could not be viewed]` : `[Attached ${label(a)}]`);
    }
    const content = notes.length ? `${m.content}\n\n${notes.join("\n")}` : m.content;
    return kept.length ? { ...m, content, attachments: kept } : { role: m.role, content };
  });
}
