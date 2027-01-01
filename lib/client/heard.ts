/** What the speech model returns with response_format=verbose_json. */
export interface Heard {
  text?: string;
  language?: string;
  segments?: Array<{ text?: string; no_speech_prob?: number; avg_logprob?: number }>;
}

/** The words that were really spoken: parts the model itself marks as noise and unsure (its usual made-up "thank you") are dropped. */
export function spokenText(h: Heard): string {
  if (!h.segments?.length) return (h.text ?? "").trim();
  return h.segments
    .filter((s) => !((s.no_speech_prob ?? 0) > 0.6 && (s.avg_logprob ?? 0) < -0.5))
    .map((s) => s.text ?? "")
    .join("")
    .trim();
}

/** Urdu and Hindi are shown as Roman Urdu; every other language stays in its own letters. */
export const writeInRoman = (language: string | null | undefined): boolean => !language || /^(urdu|hindi|ur|hi|punjabi|pa|sindhi|sd)$/i.test(language);
