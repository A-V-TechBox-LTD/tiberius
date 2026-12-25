import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isNotNull, sql } from "drizzle-orm";
import { requireAdmin } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { users, user_groups } from "@/lib/db/schema";
import { emailOf, getGraphToken, listDirectoryUsers } from "@/lib/entra-graph";
import { listEntraGroups, saveEntraUser } from "@/lib/entra-groups";
import { describeError } from "@/lib/errors";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { getGroupNames } from "@/lib/user-groups";

// The directory's people, with the user each one is here
export async function GET() {
  await requireAdmin();
  try {
    const [people, here] = await Promise.all([
      getGraphToken().then(listDirectoryUsers),
      db.select({ oid: users.azureOid, id: users.id, source: users.source }).from(users).where(isNotNull(users.azureOid)),
    ]);
    const ids = new Map(here.map(u => [u.oid, u]));
    return NextResponse.json({ users: people.filter(emailOf).map(u => ({ oid: u.id, email: emailOf(u), displayName: u.displayName, userId: ids.get(u.id)?.id ?? null, local: ids.get(u.id)?.source === "local" })) });
  } catch (err) {
    const message = describeError(err);
    console.error(`[entra] people: ${message}`);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

const schema = z.object({
  users: z.array(z.object({ oid: z.string().uuid(), email: z.string().min(3).max(255), displayName: z.string().nullable().optional() })).min(1).max(100),
  groupIds: z.array(z.number().int().positive()).max(100).default([]),
});

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  // The chosen groups come on top of those they already have; an Entra ID group's members are chosen in Entra ID
  const managed = new Set((await listEntraGroups()).map(g => g.groupId));
  const groupIds = parsed.data.groupIds.filter(id => !managed.has(id));
  for (const u of parsed.data.users) {
    const id = await saveEntraUser({ id: u.oid, mail: u.email, userPrincipalName: u.email, displayName: u.displayName ?? null });
    if (id && groupIds.length) await db.insert(user_groups).values(groupIds.map(groupId => ({ userId: id, groupId }))).onDuplicateKeyUpdate({ set: { groupId: sql`group_id` } });
  }

  const names = groupIds.length ? `; groups=${(await getGroupNames(groupIds)).join(", ")}` : "";
  await logAudit({ userEmail: admin.email, action: "create", resource: "user", detail: `azure_add; count=${parsed.data.users.length}; emails=${parsed.data.users.map(u => u.email).join(", ")}${names}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true, count: parsed.data.users.length });
}
