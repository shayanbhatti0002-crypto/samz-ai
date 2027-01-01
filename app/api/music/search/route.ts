import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

interface Hit {
  id: string;
  title: string;
}

/** Official API when YOUTUBE_API_KEY is set, otherwise the public results page. Returns up to 5 videos. */
async function viaApi(q: string, key: string, signal: AbortSignal): Promise<Hit[]> {
  const u = new URL("https://www.googleapis.com/youtube/v3/search");
  u.search = new URLSearchParams({ part: "snippet", type: "video", videoEmbeddable: "true", videoCategoryId: "10", maxResults: "5", q, key }).toString();
  const r = await fetch(u, { signal });
  if (!r.ok) return [];
  const j = (await r.json()) as { items?: Array<{ id?: { videoId?: string }; snippet?: { title?: string } }> };
  return (j.items ?? []).flatMap((i) => (i.id?.videoId ? [{ id: i.id.videoId, title: i.snippet?.title ?? "" }] : []));
}

async function viaPage(q: string, signal: AbortSignal): Promise<Hit[]> {
  const r = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAQ%253D%253D`, {
    signal,
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", "Accept-Language": "en-US,en;q=0.9", Cookie: "CONSENT=YES+1" },
  });
  if (!r.ok) return [];
  const html = await r.text();
  const out: Hit[] = [];
  const seen = new Set<string>();
  const re = /"videoRenderer":\{"videoId":"([\w-]{11})"[\s\S]{0,1500}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) && out.length < 5) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    let title = m[2];
    try {
      title = JSON.parse(`"${m[2]}"`);
    } catch {
      /* keep raw */
    }
    out.push({ id: m[1], title });
  }
  return out;
}

/** Fallback when YouTube cannot be played: a 30-second preview from the iTunes catalogue (free, no key). */
async function preview(q: string, signal: AbortSignal): Promise<{ url: string; title: string } | null> {
  try {
    const r = await fetch(`https://itunes.apple.com/search?media=music&entity=song&limit=1&term=${encodeURIComponent(q)}`, { signal });
    if (!r.ok) return null;
    const j = (await r.json()) as { results?: Array<{ previewUrl?: string; trackName?: string; artistName?: string }> };
    const t = j.results?.[0];
    return t?.previewUrl ? { url: t.previewUrl, title: `${t.trackName ?? q} - ${t.artistName ?? ""}`.trim() } : null;
  } catch {
    return null;
  }
}

/** GET /api/music/search?q=... -> { results: [{ id, title }] } */
export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120);
  if (q.length < 2) return NextResponse.json({ results: [] }, { status: 400 });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const key = process.env.YOUTUBE_API_KEY;
    let results: Hit[] = [];
    if (key) results = await viaApi(q, key, ctl.signal).catch(() => []);
    if (!results.length) results = await viaPage(q, ctl.signal).catch(() => []);
    const fallback = await preview(q, ctl.signal);
    return NextResponse.json({ results, preview: fallback }, { headers: { "Cache-Control": "no-store" } });
  } finally {
    clearTimeout(timer);
  }
}
