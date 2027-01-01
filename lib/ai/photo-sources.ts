import { isAbout } from "./stock-query";

/**
 * Photos from the whole web (Serper = Google Images, Tavily) and from free photo libraries.
 * Serper, Tavily, Pexels and Pixabay need their own free key; Wikimedia Commons and Openverse need none.
 */
export interface Found { image: string; full?: string; label: string; page: string; title: string; tags?: Array<{ name?: string }>; thumb?: string }
export type Keys = { pexels?: string; pixabay?: string; serper?: string; tavily?: string };

// a key pasted with spaces or quotes around it is still the same key
const cleanKey = (k?: string) => k?.trim().replace(/^["']+|["']+$/g, "") || undefined;
export const envKeys = (): Keys => ({ pexels: cleanKey(process.env.PEXELS_API_KEY), pixabay: cleanKey(process.env.PIXABAY_API_KEY), serper: cleanKey(process.env.SERPER_API_KEY), tavily: cleanKey(process.env.TAVILY_API_KEY) });

/** "https://www.dawn.com/news/1" -> "dawn.com" */
const site = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "Web"; }
};
const UA = { "User-Agent": "SAMZ-AI/1.0 (https://samz-ai.vercel.app)" };

async function getJson<T>(f: typeof fetch, url: string, signal: AbortSignal, headers: Record<string, string> = UA): Promise<T> {
  const r = await f(url, { signal, headers });
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`);
  return (await r.json()) as T;
}

async function serper(q: string, key: string, signal: AbortSignal, f: typeof fetch): Promise<Found[]> {
  const r = await f("https://google.serper.dev/images", { method: "POST", signal, headers: { "Content-Type": "application/json", "X-API-KEY": key }, body: JSON.stringify({ q, num: 40, safe: "active" }) });
  if (!r.ok) throw new Error(`serper ${r.status}`);
  const j = (await r.json()) as { images?: Array<{ title?: string; imageUrl?: string; thumbnailUrl?: string; link?: string }> };
  return (j.images ?? []).flatMap((i) => (i.imageUrl && i.link ? [{ image: i.imageUrl, full: i.imageUrl, thumb: i.thumbnailUrl, label: site(i.link), page: i.link, title: i.title ?? "" }] : []));
}

async function tavily(q: string, key: string, signal: AbortSignal, f: typeof fetch): Promise<Found[]> {
  const r = await f("https://api.tavily.com/search", { method: "POST", signal, headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ query: q, max_results: 5, include_images: true, include_image_descriptions: true }) });
  if (!r.ok) throw new Error(`tavily ${r.status}`);
  const j = (await r.json()) as { images?: Array<{ url?: string; description?: string }> };
  return (j.images ?? []).flatMap((i) => (i.url ? [{ image: i.url, full: i.url, label: site(i.url), page: i.url, title: i.description ?? "" }] : []));
}

async function pexels(q: string, key: string, signal: AbortSignal, f: typeof fetch): Promise<Found[]> {
  const j = await getJson<{ photos?: Array<{ url: string; alt?: string; src: { original?: string; large2x?: string; large: string } }> }>(f, `https://api.pexels.com/v1/search?${new URLSearchParams({ query: q, per_page: "80" })}`, signal, { Authorization: key });
  return (j.photos ?? []).map((p) => ({ image: p.src.large2x || p.src.large, full: p.src.original, label: "Pexels", page: p.url, title: p.alt ?? "" }));
}

async function pixabay(q: string, key: string, signal: AbortSignal, f: typeof fetch): Promise<Found[]> {
  const j = await getJson<{ hits?: Array<{ pageURL: string; tags?: string; largeImageURL: string }> }>(f, `https://pixabay.com/api/?${new URLSearchParams({ key, q, image_type: /cartoon|anime|sketch|drawing|painting|avatar|illustration|sticker/i.test(q) ? "all" : "photo", safesearch: "true", per_page: "80" })}`, signal);
  return (j.hits ?? []).map((h) => ({ image: h.largeImageURL, full: h.largeImageURL, label: "Pixabay", page: h.pageURL, title: h.tags ?? "" }));
}

async function commons(q: string, signal: AbortSignal, f: typeof fetch): Promise<Found[]> {
  type Page = { title: string; index?: number; imageinfo?: Array<{ url?: string; thumburl?: string; descriptionurl?: string; mime?: string }> };
  const j = await getJson<{ query?: { pages?: Record<string, Page> } }>(f, `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", generator: "search", gsrnamespace: "6", gsrsearch: `filetype:bitmap ${q}`, gsrlimit: "50", prop: "imageinfo", iiprop: "url|mime", iiurlwidth: "1280" })}`, signal);
  return Object.values(j.query?.pages ?? {})
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .flatMap((p) => {
      const i = p.imageinfo?.[0];
      return i?.thumburl && i.descriptionurl && /jpeg|png|webp/.test(i.mime ?? "") ? [{ image: i.thumburl, full: i.url, label: "Wikimedia", page: i.descriptionurl, title: p.title.replace(/^File:|\.\w+$/g, "") }] : [];
    });
}

async function openverse(q: string, signal: AbortSignal, f: typeof fetch): Promise<Found[]> {
  const j = await getJson<{ results?: Array<{ id?: string; title?: string; foreign_landing_url?: string; tags?: Array<{ name?: string }> }> }>(f, `https://api.openverse.org/v1/images/?${new URLSearchParams({ q, license: "cc0,pdm", page_size: "20", mature: "false" })}`, signal);
  return (j.results ?? [])
    .filter((r) => r.id && /^[0-9a-f-]{36}$/i.test(r.id))
    .map((r) => ({ image: `https://api.openverse.org/v1/images/${r.id}/thumb/?full_size=true`, label: "Openverse", page: r.foreign_landing_url ?? "", title: r.title ?? "", tags: r.tags }));
}

/**
 * Asks every source at once and takes the matches in turns (web first), so one website does not fill the list.
 * With `wanted` words only photos whose title or tags name all of them count. A source that fails or has no key
 * is simply skipped. `webOnly` leaves the free libraries out (used for real people).
 */
export async function searchPhotos(q: string, wanted: string[], signal: AbortSignal, f: typeof fetch = fetch, keys: Keys = envKeys(), per = 3, webOnly = false): Promise<Found[]> {
  const settled = await Promise.allSettled([
    keys.serper ? serper(q, keys.serper, signal, f) : Promise.resolve([]),
    keys.tavily ? tavily(q, keys.tavily, signal, f) : Promise.resolve([]),
    !webOnly && keys.pexels ? pexels(q, keys.pexels, signal, f) : Promise.resolve([]),
    !webOnly && keys.pixabay ? pixabay(q, keys.pixabay, signal, f) : Promise.resolve([]),
    webOnly ? Promise.resolve([]) : commons(q, signal, f),
    webOnly ? Promise.resolve([]) : openverse(q, signal, f),
  ]);
  const lists = settled.map((l) => (l.status === "fulfilled" ? l.value.filter((p) => !wanted.length || isAbout(wanted, p)).slice(0, per) : []));
  const mixed: Found[] = [];
  for (let i = 0; i < per; i++) for (const list of lists) if (list[i]) mixed.push(list[i]);
  return mixed;
}
