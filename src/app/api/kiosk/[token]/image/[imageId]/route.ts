import { NextRequest, NextResponse } from "next/server";
import { getImage, imageResponse } from "@/lib/dashboards/store";
import { PLAN_IMAGES } from "@/lib/floorplan/store";
import { kioskDashboard } from "@/lib/dashboards/kiosk";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string; imageId: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const id = Number((await ctx.params).imageId);
  // The floorplan's pictures only for a dashboard that shows it
  return imageResponse(await getImage(d.id, id) ?? (d.plan ? await getImage(PLAN_IMAGES, id) : null));
}
