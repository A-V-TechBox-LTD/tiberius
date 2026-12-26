import { NextRequest, NextResponse } from "next/server";
import { findSongs } from "@/lib/integrations/spotify";
import { getIntegration } from "@/lib/integrations/store";
import { kioskDevice } from "@/lib/dashboards/allowed";
import { kioskDashboard } from "@/lib/dashboards/kiosk";

// Spotify's search on a wall screen (?device=integrationId:deviceId&q=), only for a player on its dashboard
export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const ref = kioskDevice(d, req.nextUrl.searchParams.get("device") ?? "", "songs");
  if (!ref) return NextResponse.json({ error: "Not on this dashboard" }, { status: 403 });
  return findSongs(await getIntegration(ref.integrationId), req.nextUrl.searchParams.get("q"));
}
