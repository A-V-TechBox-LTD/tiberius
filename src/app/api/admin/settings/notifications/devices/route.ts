import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { push_subscriptions } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { listPushDevices } from "@/lib/push-devices";

export async function GET() {
  const admin = await requireAdmin();
  return NextResponse.json({ devices: await listPushDevices(admin.id) });
}

const labelOf = async (id: number, userId: number) => (await db.select({ label: push_subscriptions.label }).from(push_subscriptions)
  .where(and(eq(push_subscriptions.id, id), eq(push_subscriptions.userId, userId))))[0]?.label ?? `device ${id}`;
const invalid = () => NextResponse.json({ error: "Invalid input" }, { status: 400 });

const patchSchema = z.object({ id: z.number().int().positive(), enabled: z.boolean() });

export async function PATCH(req: NextRequest) {
  const admin = await requireAdmin();
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid();
  const { id, enabled } = parsed.data;
  await db.update(push_subscriptions).set({ enabled }).where(and(eq(push_subscriptions.id, id), eq(push_subscriptions.userId, admin.id)));
  await logAudit({ userEmail: admin.email, action: enabled ? "enable" : "disable", resource: "notification.device", detail: `label=${await labelOf(id, admin.id)}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}

const deleteSchema = z.object({ id: z.number().int().positive() });

export async function DELETE(req: NextRequest) {
  const admin = await requireAdmin();
  const parsed = deleteSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalid();
  const { id } = parsed.data;
  const label = await labelOf(id, admin.id);
  await db.delete(push_subscriptions).where(and(eq(push_subscriptions.id, id), eq(push_subscriptions.userId, admin.id)));
  await logAudit({ userEmail: admin.email, action: "delete", resource: "notification.device", detail: `label=${label}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
