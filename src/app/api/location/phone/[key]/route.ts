import { NextRequest, NextResponse } from "next/server";
import { byPhone } from "@/lib/location/people";

// Opened by a phone's own automation, without a sign-in: the key says whose phone it is, and can do nothing else
async function handle(req: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const event = req.nextUrl.searchParams.get("event"), zone = req.nextUrl.searchParams.get("zone");
  if ((event !== "arrives" && event !== "leaves") || !zone) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const name = await byPhone((await ctx.params).key, zone, event);
  if (!name) return NextResponse.json({ error: "This link isn't valid any more" }, { status: 404 });
  return NextResponse.json({ ok: true, message: event === "arrives" ? `Arrived at ${name}` : `Left ${name}` }, { headers: { "Cache-Control": "no-store" } });
}
export { handle as GET, handle as POST };
