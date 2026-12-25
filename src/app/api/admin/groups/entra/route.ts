import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { entra_groups, permission_groups } from "@/lib/db/schema";
import { getGraphToken, listDirectoryGroups } from "@/lib/entra-graph";
import { deleteGroup, listEntraGroups, syncEntraGroup } from "@/lib/entra-groups";
import { PERMISSION_KEYS } from "@/lib/permissions";
import { describeError } from "@/lib/errors";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";

// The directory's groups that aren't here yet, A to Z
export async function GET() {
  await requireAdmin();
  try {
    const [groups, here] = await Promise.all([getGraphToken().then(listDirectoryGroups), listEntraGroups()]);
    const added = new Set(here.map(g => g.oid));
    return NextResponse.json({ groups: groups.filter(g => !added.has(g.id)).map(g => ({ oid: g.id, name: g.displayName, description: g.description })).sort((a, b) => a.name.localeCompare(b.name)) });
  } catch (err) {
    const message = describeError(err);
    console.error(`[entra] groups: ${message}`);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

const schema = z.object({
  groups: z.array(z.object({ oid: z.string().uuid(), name: z.string().min(1).max(255) })).min(1).max(50),
  permissions: z.array(z.enum(PERMISSION_KEYS)).min(1),
});

// Adds groups with what they open, and their members as users
export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { groups, permissions } = parsed.data;
  const here = new Set((await listEntraGroups()).map(g => g.oid));
  let members = 0;
  const added: string[] = [];
  try {
    const token = await getGraphToken();
    for (const g of groups) {
      if (here.has(g.oid)) continue;
      const [{ id }] = await db.insert(permission_groups).values({ name: g.name, permissions: JSON.stringify(permissions) }).$returningId();
      await db.insert(entra_groups).values({ groupId: id, oid: g.oid });
      try { members += await syncEntraGroup(token, { groupId: id, oid: g.oid }); }
      catch (err) { await deleteGroup(id); throw err; } // its members couldn't be read: not half added
      added.push(g.name);
    }
  } catch (err) {
    const message = describeError(err);
    console.error(`[entra] group not added: ${message}`);
    return NextResponse.json({ error: message }, { status: 400 });
  } finally {
    if (added.length) await logAudit({ userEmail: admin.email, action: "create", resource: "group", detail: `entra_add; members=${members}; names=${added.join(", ")}`, ip: getClientIp(req) });
  }
  return NextResponse.json({ ok: true, count: added.length, members });
}
