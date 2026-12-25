import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import { entra_groups, permission_groups, user_groups, users } from "./db/schema";
import { emailOf, getDirectoryGroup, getDirectoryUser, getGraphToken, GraphError, listGroupMembers, memberOf, type DirectoryUser } from "./entra-graph";
import { describeError } from "./errors";
import { isMicrosoftOn } from "./microsoft-login";

// Entra ID groups as permission groups: Entra ID decides who is in them. Members become users here (they sign in with
// Microsoft); who leaves the group in Entra ID loses what it gives. Read when the group is added, every hour, and for one
// person each time they sign in.

export const listEntraGroups = () => db.select({ groupId: entra_groups.groupId, oid: entra_groups.oid, name: permission_groups.name })
  .from(entra_groups).innerJoin(permission_groups, eq(permission_groups.id, entra_groups.groupId));

// A person of the directory as a user here: known by their Microsoft id, else by their email, else added
export async function saveEntraUser(u: DirectoryUser): Promise<number | null> {
  const email = emailOf(u);
  if (!email) return null;
  const find = async (where: ReturnType<typeof eq>) => (await db.select({ id: users.id, email: users.email, displayName: users.displayName, oid: users.azureOid, source: users.source }).from(users).where(where).limit(1))[0];
  const known = await find(eq(users.azureOid, u.id)) ?? await find(eq(users.email, email));
  // Two accounts of the directory can have one mail address: the second is known by its sign-in name, or it would take
  // over the first one's user. An account made anew after the first was deleted does take it over
  if (known?.oid && known.oid !== u.id) {
    const token = await getGraphToken();
    const alive = await getDirectoryUser(token, known.oid).then(() => true, err => !(err instanceof GraphError && err.status === 404));
    if (alive) {
      const { userPrincipalName: name } = await getDirectoryUser(token, u.id);
      if (await find(eq(users.email, name))) { console.error(`[entra] ${name} not added: another user has its mail address and its sign-in name`); return null; }
      return (await db.insert(users).values({ email: name, displayName: u.displayName, source: "azure", azureOid: u.id }).$returningId())[0].id;
    }
  }
  if (!known) return (await db.insert(users).values({ email, displayName: u.displayName, source: "azure", azureOid: u.id }).$returningId())[0].id;
  // Their name and email follow Entra ID; a local user only gets the Microsoft sign-in beside their password
  const taken = known.source !== "azure" || (known.email !== email && !!await find(eq(users.email, email)));
  const next = known.source === "azure" ? { displayName: u.displayName, azureOid: u.id, ...(taken ? {} : { email }) } : { azureOid: u.id };
  if (known.oid !== u.id || (known.source === "azure" && (known.displayName !== u.displayName || (!taken && known.email !== email)))) await db.update(users).set(next).where(eq(users.id, known.id));
  return known.id;
}

// Takes people out of a group. Someone who was only here through it has no group left, so can't sign in: they leave the
// list too, unless they were turned off (that must still hold if they come back)
async function dropMembers(groupId: number, userIds: number[]) {
  if (!userIds.length) return;
  await db.delete(user_groups).where(and(eq(user_groups.groupId, groupId), inArray(user_groups.userId, userIds)));
  await db.delete(users).where(and(inArray(users.id, userIds), eq(users.source, "azure"), eq(users.disabled, false),
    sql`NOT EXISTS (SELECT 1 FROM ${user_groups} WHERE ${user_groups.userId} = ${users.id})`));
}

const membersOf = async (groupId: number) => (await db.select({ id: user_groups.userId }).from(user_groups).where(eq(user_groups.groupId, groupId))).map(r => r.id);

// One group: its name and its members as Entra ID has them now. Returns how many members it has
export async function syncEntraGroup(token: string, g: { groupId: number; oid: string }): Promise<number> {
  let people: DirectoryUser[] = [];
  try {
    const { displayName } = await getDirectoryGroup(token, g.oid);
    people = await listGroupMembers(token, g.oid);
    await db.update(permission_groups).set({ name: displayName }).where(eq(permission_groups.id, g.groupId));
  } catch (err) {
    // Deleted in Entra ID: nobody is in it any more. Any other failure changes nothing
    if (!(err instanceof GraphError && err.status === 404)) throw err;
  }
  const ids = new Set<number>();
  for (const p of people) { const id = await saveEntraUser(p); if (id) ids.add(id); }
  const before = await membersOf(g.groupId), added = [...ids].filter(id => !before.includes(id));
  if (added.length) await db.insert(user_groups).values(added.map(userId => ({ userId, groupId: g.groupId }))).onDuplicateKeyUpdate({ set: { groupId: sql`group_id` } });
  await dropMembers(g.groupId, before.filter(id => !ids.has(id)));
  return ids.size;
}

// Every hour (instrumentation.ts)
export async function syncEntraGroups(): Promise<void> {
  if (!await isMicrosoftOn()) return;
  const groups = await listEntraGroups();
  if (!groups.length) return;
  const token = await getGraphToken();
  for (const g of groups) await syncEntraGroup(token, g).catch(err => console.error(`[entra] ${g.name}: ${describeError(err)}`));
}

// At a Microsoft sign-in: this person's groups as they are now, adding them when a group lets them in. If Microsoft
// can't be asked, the last known groups stand
export async function syncEntraPerson(oid: string): Promise<void> {
  const groups = await listEntraGroups();
  if (!groups.length) return;
  try {
    const token = await getGraphToken();
    const inside = await memberOf(token, oid, groups.map(g => g.oid));
    const [known] = await db.select({ id: users.id }).from(users).where(eq(users.azureOid, oid)).limit(1);
    if (!known && !inside.size) return;
    const id = known?.id ?? await saveEntraUser(await getDirectoryUser(token, oid));
    if (!id) return;
    const now = groups.filter(g => inside.has(g.oid)).map(g => ({ userId: id, groupId: g.groupId }));
    if (now.length) await db.insert(user_groups).values(now).onDuplicateKeyUpdate({ set: { groupId: sql`group_id` } });
    for (const g of groups) if (!inside.has(g.oid)) await db.delete(user_groups).where(and(eq(user_groups.groupId, g.groupId), eq(user_groups.userId, id)));
  } catch (err) { console.error(`[entra] groups at sign-in not read: ${describeError(err)}`); }
}

// Deletes a permission group; an Entra ID one takes along the users who were only here through it
export async function deleteGroup(groupId: number): Promise<void> {
  const [entra] = await db.select({ oid: entra_groups.oid }).from(entra_groups).where(eq(entra_groups.groupId, groupId)).limit(1);
  if (entra) await dropMembers(groupId, await membersOf(groupId));
  await db.delete(permission_groups).where(eq(permission_groups.id, groupId));
}
