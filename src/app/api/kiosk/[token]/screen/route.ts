import { NextRequest, NextResponse } from "next/server";
import { getClientIp } from "@/lib/client-ip";
import { getIntegration } from "@/lib/integrations/store";
import { touchScreen } from "@/lib/integrations/screen";
import { kioskDevice } from "@/lib/dashboards/allowed";
import { kioskBy, kioskDashboard } from "@/lib/dashboards/kiosk";

// A touch on a wall display shown on this dashboard (?device=integrationId:deviceId)
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const ref = kioskDevice(d, req.nextUrl.searchParams.get("device") ?? "", "screen");
  if (!ref) return NextResponse.json({ error: "Not on this dashboard" }, { status: 403 });
  return touchScreen(await getIntegration(ref.integrationId), ref.deviceId, await req.json().catch(() => null), kioskBy(d), getClientIp(req));
}
