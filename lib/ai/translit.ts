/**
 * Roman Urdu -> Urdu script, used ONLY to feed the voice (the chat text stays Roman Urdu).
 * Neural TTS pronounces Urdu script far more exactly than Latin letters ("kya haal hai" can be read half-English).
 */
const ARABIC = /[\u0600-\u06FF]/g;
const cache = new Map<string, string>();

export const TRANSLIT_MODEL_DEFAULT = "gemini-2.5-flash-lite";

const SYSTEM =
  "You convert Roman Urdu / Hinglish text into natural Urdu written in Urdu (Nastaliq/Arabic) script, for a text-to-speech engine. " +
  "Rules: keep the exact meaning and tone; write English loanwords in Urdu script the way Pakistanis pronounce them (e.g. app -> ایپ); " +
  "keep digits as digits; keep laughter and interjections as sounds (hahaha -> ہاہاہا, hehe -> ہیہی, uff -> اُف, hmm -> ہمم, arre -> ارے, aww -> آوو); keep punctuation (use ، and ۔ and ؟); do not translate, add, explain or shorten anything. Output ONLY the Urdu text.";

export async function toUrduScript(text: string, o: { apiKey: string; model?: string; signal?: AbortSignal; fetchImpl?: typeof fetch; baseUrl?: string }): Promise<string | null> {
  const hit = cache.get(text);
  if (hit) return hit;
  const doFetch = o.fetchImpl ?? fetch;
  const base = o.baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
  try {
    const res = await doFetch(`${base}/models/${encodeURIComponent(o.model ?? TRANSLIT_MODEL_DEFAULT)}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": o.apiKey },
      signal: o.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 1024 },
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const out = (json.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
    const arabicChars = (out.match(ARABIC) ?? []).length;
    // sanity: must really be Urdu script and not wildly longer than the input
    if (!out || arabicChars < Math.min(3, text.length / 2) || out.length > text.length * 3 + 40) return null;
    if (cache.size > 300) cache.clear();
    cache.set(text, out);
    return out;
  } catch {
    return null;
  }
}
