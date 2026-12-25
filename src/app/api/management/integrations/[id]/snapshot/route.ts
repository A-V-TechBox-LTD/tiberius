import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getIntegration } from "@/lib/integrations/store";
import { cameraSnapshot } from "@/lib/integrations/camera";

// A camera's current picture (?device=)
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await requireUser();
  return cameraSnapshot(await getIntegration(Number((await ctx.params).id) || 0), req.nextUrl.searchParams.get("device") ?? "", req.nextUrl.searchParams.get("seen") ?? "");
}
