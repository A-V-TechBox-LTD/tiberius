import { NextRequest, NextResponse } from "next/server";
import { getIntegration } from "@/lib/integrations/store";
import { vacuumMapResponse } from "@/lib/integrations/vacuum-map";
import { kioskDevice } from "@/lib/dashboards/allowed";
import { kioskDashboard } from "@/lib/dashboards/kiosk";

// A vacuum's map on the wall screen (?device=integrationId:deviceId; &info=1: its rooms)
export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const q = req.nextUrl.searchParams;
  const ref = kioskDevice(d, q.get("device") ?? "", "map");
  if (!ref) return NextResponse.json({ error: "Not on this dashboard" }, { status: 403 });
  return vacuumMapResponse(await getIntegration(ref.integrationId), ref.deviceId, q.has("info"));
}
