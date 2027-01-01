import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/ai/inflight";
import { checkSources } from "@/lib/ai/web-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Open /api/websearch in a browser to see which search sources work. Keys are never shown. */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`websearch:${ip}`, 6)) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  return NextResponse.json(await checkSources(AbortSignal.timeout(10_000)), { headers: { "Cache-Control": "no-store" } });
}
