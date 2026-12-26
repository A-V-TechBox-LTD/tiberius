import { NextRequest, NextResponse } from "next/server";
import { getImage, imageResponse } from "@/lib/dashboards/store";
import { planImagesOf } from "@/lib/floorplan/store";
import { kioskDashboard } from "@/lib/dashboards/kiosk";
import { planImages } from "@/lib/floorplan/types";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string; imageId: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const id = Number((await ctx.params).imageId);
  // A floorplan's pictures only for a dashboard that shows it
  const plan = d.plans?.find(p => planImages(p).includes(id));
  return imageResponse(await getImage(plan ? planImagesOf(plan.id) : d.id, id));
}
