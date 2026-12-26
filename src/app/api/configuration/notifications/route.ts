import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { KINDS, type Kind } from "@/lib/notifications/kinds";
import { saveNotifyPrefs } from "@/lib/notifications/prefs";

const schema = z.object(Object.fromEntries(KINDS.map(k => [k.value, z.boolean()])) as Record<Kind, z.ZodBoolean>);

// What the signed-in user is notified about
export async function PUT(req: NextRequest) {
  const user = await requireUser();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await saveNotifyPrefs(user.id, parsed.data);
  await logAudit({ userEmail: user.email, action: "update", resource: "notification.choices", detail: `on=${KINDS.filter(k => parsed.data[k.value]).map(k => k.label).join(", ") || "none"}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
