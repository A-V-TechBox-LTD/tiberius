import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getIntegration } from "@/lib/integrations/store";
import { loadDevice } from "@/lib/integrations";
import { deviceEvents } from "@/lib/integrations/history";
import { pageSizeFrom } from "@/lib/pagination";

export const dynamic = "force-dynamic";

// One device, read live, with its history (?page= and ?size=, newest first; ?only=events: the history alone)
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; deviceId: string }> }) {
  await requireUser();
  const { id, deviceId } = await ctx.params;
  const i = await getIntegration(Number(id) || 0);
  if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const query = req.nextUrl.searchParams;
  const page = Math.max(Math.floor(Number(query.get("page"))) || 1, 1);
  const size = pageSizeFrom(query.get("size"));
  if (query.get("only") === "events") return NextResponse.json(await deviceEvents(i.id, deviceId, page, size));
  const found = await loadDevice(i, deviceId);          // first: changes seen on this read are in the history below
  const history = await deviceEvents(i.id, deviceId, page, size);
  return NextResponse.json({ ...found, ...history });
}
