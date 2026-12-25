import { NextRequest, NextResponse } from "next/server";
import { getImage, imageResponse } from "@/lib/dashboards/store";
import { kioskDashboard } from "@/lib/dashboards/kiosk";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string; imageId: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  return imageResponse(await getImage(d.id, Number((await ctx.params).imageId)));
}
