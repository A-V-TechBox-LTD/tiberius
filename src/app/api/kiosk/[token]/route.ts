import { NextRequest, NextResponse } from "next/server";
import { kioskDashboard, kioskState } from "@/lib/dashboards/kiosk";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  return NextResponse.json(await kioskState(d), { headers: { "Cache-Control": "no-store" } });
}
