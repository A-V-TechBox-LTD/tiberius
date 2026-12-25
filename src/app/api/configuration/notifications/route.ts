import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { DOOR_MINUTES, KINDS } from "@/lib/notifications/kinds";
import { saveNotifyPrefs } from "@/lib/notifications/prefs";

const minute = z.number().int().min(0).max(1439);
const schema = z.object({
  on: z.object(Object.fromEntries(KINDS.map(k => [k.value, z.boolean()])) as Record<(typeof KINDS)[number]["value"], z.ZodBoolean>),
  doorMinutes: z.number().refine(n => (DOOR_MINUTES as readonly number[]).includes(n)),
  quiet: z.object({ on: z.boolean(), from: minute, to: minute }),
});

// What the signed-in user is notified about
export async function PUT(req: NextRequest) {
  const user = await requireUser();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await saveNotifyPrefs(user.id, parsed.data);
  await logAudit({ userEmail: user.email, action: "update", resource: "notification.choices", detail: `on=${KINDS.filter(k => parsed.data.on[k.value]).map(k => k.label).join(", ") || "none"}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
