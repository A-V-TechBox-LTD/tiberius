import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getImage, imageResponse } from "@/lib/dashboards/store";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string; imageId: string }> }) {
  await requireUser();
  const { id, imageId } = await ctx.params;
  return imageResponse(await getImage(Number(id), Number(imageId)));
}
