import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { describeError } from "@/lib/errors";
import { getIntegration } from "@/lib/integrations/store";
import { searchTuyaDevices } from "@/lib/integrations/tuya";

// Tuya's Search for Devices button: new devices in the account, then the local network for those not reached there.
// Answers when the search is over (about half a minute) with what it found, in one line.
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  await requireUser();
  const i = await getIntegration(Number((await ctx.params).id) || 0);
  if (!i || i.config.provider !== "tuya") return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    return NextResponse.json({ message: await searchTuyaDevices(i) });
  } catch (err) {
    return NextResponse.json({ error: describeError(err) }, { status: 424 });
  }
}
