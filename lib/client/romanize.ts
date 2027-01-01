/** The browser's speech recognition writes Urdu in Urdu script and Hindi in Devanagari; SAMZ types both as Roman Urdu. */
const NON_LATIN = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF\u0900-\u097F]/;

export const needsRoman = (text: string): boolean => NON_LATIN.test(text);

/** Latin-letter version of a spoken sentence. Text that is already Latin (English) is returned untouched; on failure the original stays. */
export async function romanize(text: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  if (!needsRoman(text)) return text;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 7000);
  try {
    const res = await fetchImpl("/api/romanize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal: ctl.signal });
    const out = res.ok ? ((await res.json()) as { text?: unknown }).text : null;
    return typeof out === "string" && out.trim() && !needsRoman(out) ? out.trim() : text;
  } catch {
    return text;
  } finally {
    clearTimeout(timer);
  }
}
