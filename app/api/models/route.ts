import { NextRequest, NextResponse } from "next/server";
import { SHOW_PROVIDER_INFO } from "@/lib/ai/public";
import { getProviderManager } from "@/lib/ai/provider-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Returns provider status + live model lists. Never includes keys or raw provider errors. */
export async function GET(req: NextRequest) {
  if (!SHOW_PROVIDER_INFO) return NextResponse.json({ providers: [] }, { headers: { "Cache-Control": "no-store" } });
  const refresh = req.nextUrl.searchParams.get("refresh") === "1";
  const manager = getProviderManager();
  const providers = await manager.status({ refresh, signal: req.signal });
  return NextResponse.json(
    { providers },
    { headers: { "Cache-Control": "no-store" } },
  );
}
