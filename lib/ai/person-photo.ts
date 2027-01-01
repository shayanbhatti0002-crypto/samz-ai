import { extractImageSubject } from "./intent";

/**
 * A picture of a real, well-known person must be a real photo: an image model only invents a stranger.
 * The photo is the free one on the person's Wikipedia article.
 */
export interface PersonPhoto { title: string; page: string; image: string; full?: string }

// a drawing or an invented scene is not a photo request; sacred figures are never looked up
const NOT_PHOTO = /\b(cartoon|anime|sketch|painting|drawing|logo|poster|avatar|3d|wearing|riding|holding|flying|playing|eating|with|jesa|jaisa|like)\b/i;
const SACRED = /\b(prophet|nabi|rasool|rasul|hazrat|paigham?bar|sahaba|imam|allah|god)\b|نبی|رسول|حضرت/i;
const HONORIFIC = /\b(quaid[- ]?e[- ]?azam|all?ama|shaheed|sir|dr|mr|mrs|ms|president|prime minister)\b/gi;

export function personName(prompt: string): string {
  const text = prompt.replace(/^\s*generate an image:\s*/i, "");
  if (NOT_PHOTO.test(text) || SACRED.test(text)) return "";
  // Jinnah by his title, however the rest of the sentence is worded
  if (/\bquaid[- ]?e[- ]?azam\b/i.test(text) && !/\b(university|mausoleum|mazar|tomb|house|museum|road|airport)\b/i.test(text)) return "Muhammad Ali Jinnah";
  const name = extractImageSubject(text).replace(/\b(picture|photo|image|pic|pics|tasveer|tasweer|of|ki|ka|ke|koi|kohe|aur|or|ek|do|dedo|dikhao|bhejo|chahiye)\b/gi, " ").replace(/\s+/g, " ").trim();
  // a title used on its own still means one person
  if (/^quaid[- ]?e[- ]?azam$/i.test(name)) return "Muhammad Ali Jinnah";
  if (/^all?ama iqbal$/i.test(name)) return "Muhammad Iqbal";
  const count = name ? name.split(" ").length : 0;
  // "a cat" is a thing, not Cat Stevens; "create a Muhammad Ali Jinnah picture" is still a name
  const thing = count === 1 && /\b(a|an)\s+(?!(picture|photo|image|pic)\b)\w/i.test(text);
  return count > 0 && count <= 7 && !thing ? name : "";
}

/** How many letters must change to turn one word into the other. */
function distance(a: string, b: string): number {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** The article must really be about the name asked for, allowing other spellings (Jinna, Jinnah). */
export function sameName(name: string, title: string): boolean {
  const words = (s: string) => s.replace(HONORIFIC, " ").toLowerCase().match(/\p{L}{3,}/gu) ?? [];
  const asked = words(name);
  const found = words(title);
  // with two or more words one spelling mistake per word is forgiven; a single word must be exact, or "horse" would be Mr Morse
  const many = (name.match(/\p{L}{3,}/gu)?.length ?? 0) > 1;
  const near = (a: string, t: string) => t.startsWith(a.slice(0, 4)) || a.startsWith(t) || (many && a.length > 3 && distance(a, t) <= (a.length > 6 ? 2 : 1));
  const hits = asked.filter((a) => found.some((t) => (many ? near(a, t) : t === a))).length;
  return asked.length > 0 && hits >= Math.min(2, asked.length);
}

/** True when the request clearly names somebody (a title, or two capitalised words), not a thing. */
export function looksNamed(prompt: string): boolean {
  const name = personName(prompt);
  return !!name && (new RegExp(HONORIFIC.source, "i").test(name) || (name.match(/\b\p{Lu}\p{Ll}+/gu)?.length ?? 0) >= 2);
}

/** `trace` collects what was seen at each step, so a miss can say where it stopped. */
export async function findPerson(prompt: string, signal: AbortSignal, f: typeof fetch = fetch, trace: string[] = []): Promise<PersonPhoto | null> {
  const name = personName(prompt);
  if (!name) return null;
  // from the browser Wikipedia needs origin=* (and no custom headers); from the server it wants a User-Agent
  const inBrowser = typeof window !== "undefined";
  const headers: Record<string, string> = inBrowser ? {} : { "User-Agent": "SAMZ-AI/1.0 (https://samz-ai.vercel.app)" };
  const cors: Record<string, string> = inBrowser ? { origin: "*" } : {};
  const api = async <T>(host: string, params: Record<string, string>): Promise<T> => {
    const r = await f(`https://${host}/w/api.php?${new URLSearchParams({ ...cors, format: "json", ...params })}`, { headers, signal });
    if (!r.ok) throw new Error(`${host} ${r.status}`);
    const j = (await r.json()) as T & { error?: { code?: string } };
    if (j.error) throw new Error(`${host} ${j.error.code}`);
    return j;
  };
  // titles in front of a name confuse the search ("Quaid-e-Azam" also names a university)
  const bare = name.replace(HONORIFIC, " ").replace(/\s+/g, " ").trim() || name;
  type Page = { title: string; index?: number; thumbnail?: { source: string }; original?: { source: string }; pageprops?: { wikibase_item?: string } };
  // first the title search (it forgives typing mistakes such as "jinna"), then the full text search
  const ways: Array<[string, Record<string, string>]> = [
    ["title", { generator: "prefixsearch", gpssearch: bare, gpslimit: "5" }],
    ["text", { generator: "search", gsrsearch: bare, gsrlimit: "5" }],
  ];
  const single = bare.split(" ").length === 1;
  let asked = name;
  for (let n = 0; n <= ways.length; n++) {
    if (n === ways.length) {
      // nothing fitted: ask Wikipedia how the name is really spelled, and search once more with that
      const hint = await api<{ query?: { searchinfo?: { suggestion?: string } } }>("en.wikipedia.org", { action: "query", list: "search", srsearch: bare, srinfo: "suggestion", srlimit: "1" });
      const fixed = hint.query?.searchinfo?.suggestion;
      if (!fixed) break;
      asked = fixed;
      ways.push(["spelling", { generator: "search", gsrsearch: fixed, gsrlimit: "5" }]);
    }
    if (n >= ways.length || n > 2) break;
    const [label, way] = ways[n];
    const found = await api<{ query?: { pages?: Record<string, Page> } }>("en.wikipedia.org", { action: "query", redirects: "1", prop: "pageimages|pageprops", piprop: "thumbnail|original", pithumbsize: "1280", pilimit: "5", pilicense: "free", ppprop: "wikibase_item", ...way });
    const pages = Object.values(found.query?.pages ?? {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const named = (single ? pages.slice(0, 1) : pages).filter((p) => sameName(asked, p.title));
    const usable = named.filter((p) => p.pageprops?.wikibase_item && p.thumbnail?.source.startsWith("https://upload.wikimedia.org/"));
    trace.push(`${label}: ${pages.length} mile [${pages.slice(0, 3).map((p) => p.title).join(", ")}], naam ${named.length}, photo ${usable.length}`);
    if (!usable.length) continue;
    // only articles about a human being (Wikidata "instance of" Q5), so places and things still go to the image models
    type Claim = { mainsnak?: { datavalue?: { value?: { id?: string } } } };
    const data = await api<{ entities?: Record<string, { claims?: { P31?: Claim[] } }> }>("www.wikidata.org", { action: "wbgetentities", ids: usable.map((p) => p.pageprops!.wikibase_item!).join("|"), props: "claims" });
    const human = usable.find((p) => data.entities?.[p.pageprops!.wikibase_item!]?.claims?.P31?.some((c) => c.mainsnak?.datavalue?.value?.id === "Q5"));
    if (human) return { title: human.title, image: human.thumbnail!.source, full: human.original?.source, page: `https://en.wikipedia.org/wiki/${encodeURIComponent(human.title.replace(/ /g, "_"))}` };
    trace.push(`${label}: insaan wala article nahi`);
  }
  return null;
}
