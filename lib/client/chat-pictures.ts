import { createContext } from "react";

interface Picture { mime: string; data: string }
interface Message { images?: Picture[]; attachments?: Array<{ kind: string; mime: string; data?: string }> }

/** The pictures of a chat (made by SAMZ or attached by the user), newest first. */
export function chatPictures(messages: Message[]): Picture[] {
  return [...messages].reverse().flatMap((m) => [
    ...(m.images ?? []),
    ...(m.attachments ?? []).flatMap((a) => (a.kind === "image" && a.data ? [{ mime: a.mime, data: a.data }] : [])),
  ]);
}

/** Lets a file card reach the pictures that came before it. */
export const ChatPictures = createContext<() => Picture[]>(() => []);

/** "chat picture" is the newest one, "chat picture 2" the one before it. Returns -1 for a picture that must be made. */
export function chatPictureIndex(description: string): number {
  const m = /^chat picture(?:\s+([1-9]))?$/i.exec(description.trim());
  return m ? Number(m[1] ?? 1) - 1 : -1;
}
