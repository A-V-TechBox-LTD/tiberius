import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { flowRuns } from "@/lib/automations/flows";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  await requireUser();
  return NextResponse.json({ runs: await flowRuns(Number((await ctx.params).id) || 0) });
}
