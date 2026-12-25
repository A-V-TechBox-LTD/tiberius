import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcrypt";
import { requireAdmin } from "@/lib/api-auth";
import { endOtherSessions } from "@/lib/auth";
import { db } from "@/lib/db";
import { entra_groups, permission_groups, user_groups, users } from "@/lib/db/schema";
import { getGroupIdsByUser, getGroupNames, keepsAdministrator, LAST_ADMIN, listUsers, setUserGroups } from "@/lib/user-groups";
import { and, eq, ne, or, sql } from "drizzle-orm";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";

const createSchema = z.object({
  username: z.string().min(1).max(255),
  email: z.string().email().max(255).optional(),
  displayName: z.string().max(255).optional(),
  password: z.string().min(8),
  groupIds: z.array(z.number().int().positive()).max(100).optional(),
});
const updateSchema = z.object({
  id: z.number().int().positive(),
  username: z.string().min(1).max(255).optional(),
  email: z.string().email().max(255).optional(),
  displayName: z.string().max(255).optional(),
  password: z.string().min(8).optional(),
  groupIds: z.array(z.number().int().positive()).max(100).optional(),
  disabled: z.boolean().optional(),
});

// A page of accounts: ?q= searches all of them, ?offset= for Load More. Returns { users, total }.
const listSchema = z.object({
  q: z.string().max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export async function GET(req: NextRequest) {
  await requireAdmin();
  const parsed = listSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  return NextResponse.json(await listUsers(parsed.data));
}

// Someone signs in with their username, or is found by their email: neither may be another person's
const isTaken = async (names: (string | undefined)[], except = 0) => {
  const given = names.filter(n => n !== undefined);
  return given.length > 0 && (await db.select({ id: users.id }).from(users).where(and(ne(users.id, except), or(...given.flatMap(n => [eq(users.username, n), eq(users.email, n)])))).limit(1)).length > 0;
};
const TAKEN = { error: "Another user already has this username or email" };

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { username, email, displayName, password, groupIds } = parsed.data;
  const effectiveEmail = email ?? username;
  if (await isTaken([username, email])) return NextResponse.json(TAKEN, { status: 409 });
  const passwordHash = await bcrypt.hash(password, 12);
  const [{ id }] = await db.insert(users).values({ email: effectiveEmail, username, displayName, passwordHash, source: "local" }).$returningId();
  if (groupIds?.length) await setUserGroups(id, groupIds);
  const ip = getClientIp(req);
  const parts = [`username=${username}`];
  if (displayName) parts.push(`displayName=${displayName}`);
  if (groupIds?.length) parts.push(`groups=${(await getGroupNames(groupIds)).join(", ")}`);
  await logAudit({ userEmail: admin.email, action: "create", resource: "user", detail: parts.join("; "), ip });
  return NextResponse.json({ ok: true, id });
}

export async function PUT(req: NextRequest) {
  const admin = await requireAdmin();
  const body = await req.json().catch(() => null);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { id, username, email, displayName, password, groupIds, disabled } = parsed.data;

  const [existing] = await db
    .select({ email: users.email, username: users.username, displayName: users.displayName, disabled: users.disabled })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);

  if (!existing) return NextResponse.json({ error: "This user was removed" }, { status: 404 });
  if (await isTaken([username !== existing.username ? username : undefined, email !== existing.email ? email : undefined], id)) return NextResponse.json(TAKEN, { status: 409 });
  if ((groupIds || disabled) && !await keepsAdministrator({ user: id, groupIds, gone: disabled })) return NextResponse.json({ error: LAST_ADMIN }, { status: 400 });

  const passwordHash = password ? await bcrypt.hash(password, 12) : undefined;
  type UpdateSet = Parameters<ReturnType<typeof db.update<typeof users>>["set"]>[0];
  const set: UpdateSet = {};
  if (username) set.username = sql`${username}`;
  if (email) set.email = sql`${email}`;
  if (displayName !== undefined) set.displayName = sql`${displayName}`;
  if (passwordHash) set.passwordHash = sql`${passwordHash}`;
  if (disabled !== undefined) set.disabled = disabled;
  if (Object.keys(set).length > 0) await db.update(users).set(set).where(eq(users.id, id));
  if (passwordHash) await endOtherSessions(req, id);

  // Group membership: compare names before and after for a readable audit entry
  let groupChange: string | null = null;
  if (groupIds !== undefined) {
    const now = async () => getGroupNames((await getGroupIdsByUser([id])).get(id) ?? []);
    const before = await now();
    await setUserGroups(id, groupIds);
    const after = await now();   // with those of Entra ID, which stay
    if (before.join("|") !== after.join("|")) groupChange = `groups: ${before.join(", ") || "(none)"}→${after.join(", ") || "(none)"}`;
  }
  if (Object.keys(set).length === 0 && !groupChange) return NextResponse.json({ ok: true });

  const who = existing.email ?? `id=${id}`;
  const changes: string[] = [`user=${who}`];
  if (username && username !== existing.username) changes.push(`username: ${existing.username ?? "(unset)"}→${username}`);
  if (email && email !== existing.email) changes.push(`email: ${existing.email ?? "(unset)"}→${email}`);
  if (displayName !== undefined && displayName !== existing.displayName) changes.push(`display name: ${existing.displayName ?? "(unset)"}→${displayName || "(cleared)"}`);
  if (password) changes.push("password: [updated]");
  if (groupChange) changes.push(groupChange);
  if (disabled !== undefined && disabled !== existing.disabled) changes.push(`disabled: ${existing.disabled ?? false}→${disabled}`);

  const ip = getClientIp(req);
  await logAudit({ userEmail: admin.email, action: "update", resource: "user", detail: changes.join("; "), ip });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const admin = await requireAdmin();
  const id = Number(new URL(req.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
  // Removing yourself would end your own session; as you are an administrator, one is always left
  if (id === admin.id) return NextResponse.json({ error: "You can't remove your own account" }, { status: 400 });

  // A group of Entra ID would add them again within the hour
  const [via] = await db.select({ name: permission_groups.name }).from(user_groups).innerJoin(entra_groups, eq(entra_groups.groupId, user_groups.groupId))
    .innerJoin(permission_groups, eq(permission_groups.id, user_groups.groupId)).where(eq(user_groups.userId, id)).limit(1);
  if (via) return NextResponse.json({ error: `They're in the Entra ID group ${via.name}. Take them out of it in Entra ID, or turn them off here` }, { status: 400 });

  const [existing] = await db
    .select({ email: users.email, displayName: users.displayName })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  await db.delete(users).where(eq(users.id, id));

  const parts = [`id=${id}`];
  if (existing) {
    parts.push(`email=${existing.email}`);
    if (existing.displayName) parts.push(`displayName=${existing.displayName}`);
  }
  const ip = getClientIp(req);
  await logAudit({ userEmail: admin.email, action: "delete", resource: "user", detail: parts.join("; "), ip });
  return NextResponse.json({ ok: true });
}
