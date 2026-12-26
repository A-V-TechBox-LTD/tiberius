import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { getBaseUrl } from "@/lib/base-url";
import { db } from "@/lib/db";
import { push_subscriptions } from "@/lib/db/schema";
import { deliver, rememberOrigin } from "@/lib/notifications/push";
import { endpointIdOf } from "@/lib/push-devices";

// A test notification to the device that asks for it: one of the signed-in user's own, that is on
export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = z.object({ endpointId: z.string().regex(/^[0-9a-f]{64}$/) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await rememberOrigin(getBaseUrl(req));
  const devices = (await db.select().from(push_subscriptions).where(and(eq(push_subscriptions.userId, user.id), eq(push_subscriptions.enabled, true)))).filter(d => endpointIdOf(d.endpoint) === parsed.data.endpointId);
  if (!devices.length) return NextResponse.json({ error: "Turn on notifications on this device first" }, { status: 400 });
  const { sent, unreachable } = await deliver(devices, { title: "", body: "Notifications work on this device" }, true);
  if (!sent) return NextResponse.json({ error: unreachable ? "The push service didn't answer. Check this server's internet connection." : "This device didn't get it. Turn notifications off and on again." }, { status: 502 });
  return NextResponse.json({ ok: true });
}
