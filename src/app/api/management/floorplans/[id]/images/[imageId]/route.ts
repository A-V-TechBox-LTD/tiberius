import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getImage, imageResponse } from "@/lib/dashboards/store";
import { planImagesOf } from "@/lib/floorplan/store";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string; imageId: string }> }) {
  await requireUser();
  const { id, imageId } = await ctx.params, plan = Number(id);
  return imageResponse(plan > 0 ? await getImage(planImagesOf(plan), Number(imageId)) : null);
}
