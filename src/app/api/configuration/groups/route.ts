import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { entra_groups, permission_groups } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { getGroupNames, keepsAdministrator, LAST_ADMIN, listGroups } from "@/lib/user-groups";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { deleteGroup } from "@/lib/entra-groups";
import { PERMISSION_KEYS } from "@/lib/permissions";

const groupSchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().max(500).optional(),
  permissions: z.array(z.enum(PERMISSION_KEYS)).default([]),
});

export async function GET() {
  await requireAdmin();
  return NextResponse.json({ groups: await listGroups() });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const body = await req.json().catch(() => null);
  const parsed = groupSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const { name, description, permissions } = parsed.data;
  const [created] = await db.insert(permission_groups).values({
    name, description, permissions: JSON.stringify(permissions),
  }).$returningId();

  const ip = getClientIp(req);
  await logAudit({ userEmail: admin.email, action: "create", resource: "group", detail: `name=${name}`, ip });
  return NextResponse.json({ ok: true, id: created.id });
}

export async function PUT(req: NextRequest) {
  const admin = await requireAdmin();
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  const body = await req.json().catch(() => null);
  const parsed = groupSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const { description, permissions } = parsed.data;
  if (!await keepsAdministrator({ group: id, permissions })) return NextResponse.json({ error: LAST_ADMIN }, { status: 400 });
  // An Entra ID group's name is the one it has there
  const [entra] = await db.select({ name: permission_groups.name }).from(entra_groups).innerJoin(permission_groups, eq(permission_groups.id, entra_groups.groupId)).where(eq(entra_groups.groupId, id)).limit(1);
  const name = entra?.name ?? parsed.data.name;
  await db.update(permission_groups)
    .set({ name, description, permissions: JSON.stringify(permissions) })
    .where(eq(permission_groups.id, id));

  const ip = getClientIp(req);
  await logAudit({ userEmail: admin.email, action: "update", resource: "group", detail: `id=${id}; name=${name}`, ip });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const admin = await requireAdmin();
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });

  if (!await keepsAdministrator({ group: id })) return NextResponse.json({ error: LAST_ADMIN }, { status: 400 });
  const [name] = await getGroupNames([id]);
  await deleteGroup(id);

  const ip = getClientIp(req);
  await logAudit({ userEmail: admin.email, action: "delete", resource: "group", detail: `id=${id}; name=${name}`, ip });
  return NextResponse.json({ ok: true });
}
