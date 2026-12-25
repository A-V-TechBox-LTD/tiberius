import { NextRequest } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getIntegration } from "@/lib/integrations/store";
import { vacuumMapResponse } from "@/lib/integrations/vacuum-map";

// A vacuum's map (?device=): the PNG, or its rooms with &info=1
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await requireUser();
  const q = req.nextUrl.searchParams;
  return vacuumMapResponse(await getIntegration(Number((await ctx.params).id) || 0), q.get("device") ?? "", q.has("info"));
}
