import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getIntegration } from "@/lib/integrations/store";
import { cameraLive } from "@/lib/integrations/camera";

// A camera's live video (?device=)
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await requireUser();
  return cameraLive(await getIntegration(Number((await ctx.params).id) || 0), req.nextUrl.searchParams.get("device") ?? "", req.signal, req.nextUrl.searchParams);
}
