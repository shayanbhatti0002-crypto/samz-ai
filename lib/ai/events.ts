import type { EmotionMeta } from "../robot/emotion-types";
import type { FailoverEvent, ImagePart } from "./types";

export interface StreamState {
  content: string;
  images: ImagePart[];
  status: string | null;
  done: Extract<FailoverEvent, { type: "done" }> | null;
  error: Extract<FailoverEvent, { type: "error" }> | null;
  /** SoulTalk: validated emotion of the current answer (null until the AI sends one). */
  emotion: EmotionMeta | null;
}

export const initialStreamState = (): StreamState => ({ content: "", images: [], status: null, done: null, error: null, emotion: null });

/**
 * Shared reducer used by the UI (and the tests): turns the event stream into ONE answer.
 * `reset` discards any partial text from a failed provider, so two answers can never be concatenated.
 */
export function applyEvent(state: StreamState, e: FailoverEvent): StreamState {
  switch (e.type) {
    case "model_log":
      return state;
    case "status":
      return { ...state, status: e.message };
    case "delta":
      return { ...state, content: state.content + e.text, status: null };
    case "image":
      return { ...state, images: [...state.images, { mime: e.mime, data: e.data }], status: null };
    case "emotion":
      return { ...state, emotion: { emotion: e.emotion, intensity: e.intensity, reaction: e.reaction, voiceStyle: e.voiceStyle, ...(e.nuance ? { nuance: e.nuance } : {}) } };
    case "reset":
      return { ...state, content: "", images: [], emotion: null, status: "Finding the best available response..." };
    case "done":
      return { ...state, done: e, status: null };
    case "error":
      return { ...state, error: e, status: null };
  }
}
