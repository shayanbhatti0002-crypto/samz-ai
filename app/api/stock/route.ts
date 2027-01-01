import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/ai/inflight";
import { logEvent } from "@/lib/ai/logger";
import { searchPhotos } from "@/lib/ai/photo-sources";
import { downloadImage } from "@/lib/ai/safe-image";
import { findPerson, personName } from "@/lib/ai/person-photo";
import { isAbout, stockQuery, wantedWords } from "@/lib/ai/stock-query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 45;

const MAX_BYTES = 3_000_000; // base64 of more than this does not fit in a serverless reply
const noStore = { "Cache-Control": "no-store" };

/**
 * Real photos from the web (Serper, Tavily) and free libraries (Pexels, Pixabay, Wikimedia Commons, Openverse), used before a picture is
 * made and when no image model answers. The app shows which library each one came from.
 */
export async function POST(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`stock:${ip}`, 20)) return NextResponse.json({ error: "Too many picture requests." }, { status: 429, headers: noStore });
  const body = (await req.json().catch(() => null)) as { prompt?: unknown; person?: unknown; strict?: unknown; skip?: unknown; name?: unknown } | null;
  const skip = new Set(Array.isArray(body?.skip) ? body.skip.slice(-600).map(String) : []);
  if (body?.person === true) return personPhoto(typeof body.prompt === "string" ? body.prompt.slice(0, 500) : "", req.signal);
  const prompt = typeof body?.prompt === "string" ? body.prompt.slice(0, 2000) : "";
  // strict: the look BEFORE making a picture, so only a photo that clearly shows what was asked counts
  const strict = body?.strict === true;
  // name: a real person already confirmed on Wikipedia; other websites count only when the title carries that name
  const name = typeof body?.name === "string" ? (body.name.slice(0, 100).toLowerCase().replace(/\(.*?\)/g, "").match(/\p{L}{3,}/gu) ?? []) : [];
  const wanted = strict ? wantedWords(prompt) : name;
  if (strict && !wanted.length) return NextResponse.json({ error: "This one is made, not searched." }, { status: 404, headers: noStore });
  const q = name.length ? name.join(" ") : strict ? wanted.join(" ") : stockQuery(prompt);
  if (!q) return NextResponse.json({ error: "Nothing to search for." }, { status: 400, headers: noStore });
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(strict ? 10_000 : 35_000)]);
  try {
    const found = await searchPhotos(q, wanted, AbortSignal.any([signal, AbortSignal.timeout(7_000)]), fetch, undefined, 40, name.length > 0);
    // only photos not shown before
    const fresh = found.filter((p) => !skip.has(p.page));
    for (const p of fresh.slice(0, 10)) {
      // some websites refuse a direct download: the search engine's small copy is used then
      const img = (await downloadImage(p.image, signal, MAX_BYTES)) ?? (p.thumb ? await downloadImage(p.thumb, signal, MAX_BYTES) : null);
      if (img) return NextResponse.json({ mime: img.mime, data: img.data.toString("base64"), source: { label: p.label, url: p.page || undefined, full: p.full } }, { headers: noStore });
    }
    return NextResponse.json({ error: "No free photo found." }, { status: 404, headers: noStore });
  } catch (e) {
    logEvent("stock_photo_failed", { message: (e instanceof Error ? e.message : String(e)).slice(0, 160) });
    return NextResponse.json({ error: "The photo library did not answer." }, { status: 502, headers: noStore });
  }
}

/** The real photo of a well-known person; 404 means "not a person", and the picture is made as usual. */
async function personPhoto(prompt: string, stop: AbortSignal) {
  const signal = AbortSignal.any([stop, AbortSignal.timeout(8_000)]);
  try {
    const found = await findPerson(prompt, signal);
    const img = found && (await fetch(found.image, { signal, headers: { "User-Agent": "SAMZ-AI/1.0 (https://samz-ai.vercel.app)" } }));
    const mime = img?.headers.get("content-type")?.split(";")[0] ?? "";
    if (found && img?.ok && /^image\/(jpeg|png|webp)$/.test(mime)) {
      const data = Buffer.from(await img.arrayBuffer());
      if (data.length <= MAX_BYTES) return NextResponse.json({ mime, data: data.toString("base64"), page: found.page }, { headers: noStore });
    }
  } catch (e) {
    logEvent("person_photo_failed", { message: (e instanceof Error ? e.message : String(e)).slice(0, 160) });
  }
  return NextResponse.json({ error: "No photo of a person." }, { status: 404, headers: noStore });
}

/** Open /api/stock?check=Muhammad+Ali+Jinnah in a browser to see where the real-photo lookup stops. */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`stock:${ip}`, 20)) return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: noStore });
  const asked = `picture of ${(req.nextUrl.searchParams.get("check") ?? "").slice(0, 100)}`;
  const report: Record<string, unknown> = { lookup: "v4", name: personName(asked) };
  try {
    const signal = AbortSignal.timeout(8_000);
    const trace: string[] = [];
    report.trace = trace;
    const found = await findPerson(asked, signal, fetch, trace);
    report.article = found?.title ?? null;
    if (found) {
      const img = await fetch(found.image, { signal, headers: { "User-Agent": "SAMZ-AI/1.0 (https://samz-ai.vercel.app)" } });
      report.photo = { status: img.status, type: img.headers.get("content-type"), bytes: (await img.arrayBuffer()).byteLength };
    }
  } catch (e) {
    report.error = e instanceof Error ? e.message : String(e);
  }
  return NextResponse.json(report, { headers: noStore });
}
