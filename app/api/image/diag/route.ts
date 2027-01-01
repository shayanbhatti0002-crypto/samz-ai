import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/ai/inflight";
import { cloudflareAccountId, cloudflareModels, generateQuickImage, quickImageSources } from "@/lib/ai/quick-image";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Plain-language cause for the usual Cloudflare / service failures (Roman Urdu + English). */
function hint(error: string): string {
  if (/not an Account ID/i.test(error)) return "CLOUDFLARE_ACCOUNT_ID galat hai: 32 characters ka Account ID chahiye (link ya naam nahi).";
  if (/\b401\b|Authentication error|Invalid API/i.test(error)) return "Token galat/purana hai. Naya CLOUDFLARE_API_TOKEN banao (Workers AI permission) aur Vercel mein paste karke Redeploy karo.";
  if (/\b403\b/.test(error)) return "Token ko Workers AI ki permission nahi hai, ya token kisi aur account ka hai.";
  if (/\b404\b/.test(error)) return "Account ID ya model ka naam galat hai.";
  if (/\b429\b|4006|neurons|daily|quota|limit/i.test(error)) return "Roz ka free quota (10,000 Neurons) khatam. Subah 5:00 AM PKT par reset hoga.";
  if (/\b5\d\d\b/.test(error)) return "Cloudflare ki taraf se temporary masla. Thori dair baad try karo.";
  if (/abort|timeout/i.test(error)) return "Cloudflare ne time par jawab nahi diya.";
  return "";
}

/** Open /api/image/diag in the browser: tries one small picture and says exactly which service worked or why it failed (no secrets shown). */
export async function GET(req: NextRequest) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!rateLimit(`diag:${ip}`, 4)) return NextResponse.json({ error: "Try again in a minute." }, { status: 429 });
  const env = process.env;
  const present = {
    CLOUDFLARE_ACCOUNT_ID: !!env.CLOUDFLARE_ACCOUNT_ID?.trim(),
    CLOUDFLARE_API_TOKEN: !!env.CLOUDFLARE_API_TOKEN?.trim(),
    CLOUDFLARE_ACCOUNT_ID_looks_valid: !!cloudflareAccountId(env),
    OPENROUTER_IMAGE_MODEL: !!env.OPENROUTER_IMAGE_MODEL?.trim(),
    AI_HORDE_API_KEY: !!env.AI_HORDE_API_KEY?.trim(),
    ENABLE_IMAGE_SERVICES: env.ENABLE_IMAGE_SERVICES === "1",
  };
  const sources = quickImageSources();
  if (!sources.length) {
    return NextResponse.json({ ok: false, present, problem: "Server ko koi image key nazar nahi aa rahi. Vercel -> Settings -> Environment Variables (Production) mein CLOUDFLARE_ACCOUNT_ID aur CLOUDFLARE_API_TOKEN dalo, phir Redeploy karo (purane deployment par naye variables nahi lagte)." });
  }
  const errors: string[] = [];
  const img = await generateQuickImage("a small orange cat sitting on a sofa, photo", req.signal, {
    log: (source, message) => errors.push(`${source}: ${message.replace(/bearer\s+\S+/gi, "").slice(0, 220)}`),
  });
  const hints = [...new Set(errors.map(hint).filter(Boolean))];
  return NextResponse.json({ ok: !!img, present, sources, models: cloudflareModels(env), usedSource: img?.source, bytes: img ? Math.round((img.data.length * 3) / 4) : 0, errors, hints });
}
