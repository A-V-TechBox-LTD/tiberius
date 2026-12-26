import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getImage, imageResponse } from "@/lib/dashboards/store";
import { PLAN_IMAGES } from "@/lib/floorplan/store";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ imageId: string }> }) {
  await requireUser();
  return imageResponse(await getImage(PLAN_IMAGES, Number((await ctx.params).imageId)));
}
