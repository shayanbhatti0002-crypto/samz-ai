/** Pictures of humans come from the web, never from an image model, and a repeat request gets a different photo. */
const HUMAN = /\b(man|men|woman|women|boy|girl|child|kid|baby|person|people|human|student|teacher|doctor|engineer|aadmi|admi|mard|larka|larke|larki|larkiyan|ladka|ladke|ladki|bacha|bachay|bache|bachi|insaan|insan|aurat|portrait)s?\b/i;
const ART = /\b(cartoon|anime|sketch|painting|drawing|logo|poster|avatar|3d|illustration|sticker|icon)\b/i;
export const wantsHumanPhoto = (text: string) => HUMAN.test(text) && !ART.test(text);

/** Only these words ask for an AI-made picture; everything else is searched online. */
export const wantsSelfMade = (text: string) => /\b(khud|yourself)\b|\bai\s+se\b/i.test(text) && /\b(bana\w*|bna\w*|make|draw|create|generate)\b/i.test(text);

// words that only ask for "one more", with nothing new to search for
const MORE = /\b(khud|yourself|ai|tum|tu|it|banao|bana|bnao|make|draw|create|generate|kro|karo|wagera|another|again|more|next|different|new|one|aur|or|ek|dobara|phir|se|dusri|doosri|naya|nayi|picture|pic|photo|image|do|de|dikhao|dikha|bhejo|koi|kuch|pics|pictures|photos|images|tasveer|tasweer|chahiye|chaiye|dedo|kohe|kohi|koe|koy|na|nah|yar|yaar|bhai|acha|achi|aisi|esi|wesi|waisi|iski|uski|isi|usi|ki|ka|ke|wali|wala|aik|mazeed|dhoond|dhoondh|dhund|dhundh|dhand|dhandh|dhoondo|dhundo|search|find|internet|google|website|send|show|give|me|please|plz)\b/gi;

/** "aur ek do" repeats the last request that named something. */
export function realRequest(messages: Array<{ role: string; content: string }>): string {
  const asked = messages.filter((m) => m.role === "user").map((m) => m.content).reverse();
  return asked.find((t) => t.replace(MORE, " ").replace(/[^\p{L}\p{N}]/gu, "")) ?? asked[0] ?? "";
}

const KEY = "samz-seen-photos";
export function seenPhotos(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; }
}
export function remember(url: string) {
  try { localStorage.setItem(KEY, JSON.stringify([...seenPhotos().filter((u) => u !== url), url].slice(-600))); } catch { /* storage off */ }
}

const NOT_PORTRAIT = /mausoleum|mazar|tomb|grave|stamp|coin|note|university|college|airport|road|park|statue|bust|signature|letter|book|house|museum|map|logo|plaque|building/i;

/** More free photos of one person from Wikimedia Commons; the file name must carry the person's name. */
export async function morePhotos(name: string, signal: AbortSignal): Promise<Array<{ image: string; full?: string; page: string }>> {
  const params = new URLSearchParams({ origin: "*", action: "query", format: "json", generator: "search", gsrnamespace: "6", gsrsearch: `filetype:bitmap "${name}"`, gsrlimit: "50", prop: "imageinfo", iiprop: "url|mime", iiurlwidth: "1280" });
  type Page = { title: string; index?: number; imageinfo?: Array<{ url?: string; thumburl?: string; descriptionurl?: string; mime?: string }> };
  const found: Page[] = [];
  for (let offset = 0; offset < 200; offset += 50) {
    params.set("gsroffset", String(offset));
    const r = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`, { signal }).catch(() => null);
    if (!r?.ok) break;
    const j = (await r.json()) as { query?: { pages?: Record<string, Page> }; continue?: unknown };
    found.push(...Object.values(j.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0)));
    if (!j.continue) break;
  }
  const words = name.toLowerCase().split(" ").filter((w) => w.length > 2);
  const last = words[words.length - 1] ?? "";
  return found
    .flatMap((p) => {
      const i = p.imageinfo?.[0];
      const ok = i?.thumburl && /jpeg|png|webp/.test(i.mime ?? "") && p.title.toLowerCase().includes(last) && !NOT_PORTRAIT.test(p.title);
      return ok ? [{ image: i!.thumburl!, full: i!.url, page: i!.descriptionurl ?? "" }] : [];
    });
}
