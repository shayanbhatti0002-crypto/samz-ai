import { NextResponse } from "next/server";
import { cloudflareModels, quickImageSources } from "@/lib/ai/quick-image";
export const dynamic = "force-dynamic";
/** Open /api/version to see which build is deployed and which picture services the server can see. */
export async function GET() {
  const sources = quickImageSources();
  return NextResponse.json({
    version: "13.33",
    pictureServices: sources,
    cloudflareModels: sources.includes("cloudflare") ? cloudflareModels(process.env) : [],
    horde: !!process.env.AI_HORDE_API_KEY?.trim() || process.env.ENABLE_IMAGE_SERVICES === "1",
    pictures: sources.length ? "AI image model (" + sources.join(", ") + ") + vector" : "vector only (original art)",
  });
}
