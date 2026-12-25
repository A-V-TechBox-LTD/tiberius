import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { requireUser } from "@/lib/api-auth";
import { getBaseUrl } from "@/lib/base-url";
import { db } from "@/lib/db";
import { push_subscriptions } from "@/lib/db/schema";
import { deliver, rememberOrigin } from "@/lib/notifications/push";

// A test notification to every device of the signed-in user that is on
export async function POST(req: NextRequest) {
  const user = await requireUser();
  await rememberOrigin(getBaseUrl(req));
  const devices = await db.select().from(push_subscriptions).where(and(eq(push_subscriptions.userId, user.id), eq(push_subscriptions.enabled, true)));
  if (!devices.length) return NextResponse.json({ error: "Turn on notifications on a device first", expired: true }, { status: 400 });
  const { sent, unreachable } = await deliver(devices, { title: "", body: "Notifications work on this device" }, true);
  if (!sent) return NextResponse.json({ error: unreachable ? "The push service didn't answer. Check this server's internet connection." : "No device got it. Turn notifications off and on again on your device.", expired: true }, { status: 502 });
  return NextResponse.json({ ok: true, sent, failed: devices.length - sent });
}
