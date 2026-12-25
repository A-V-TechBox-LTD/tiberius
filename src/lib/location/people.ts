import crypto from "crypto";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/lib/db";
import { people, people_zones, phone_links, users } from "@/lib/db/schema";
import { decrypt, encrypt, lastingKey } from "@/lib/encryption";
import { shared } from "@/lib/shared";
import type { Here, Movement, Person, Phone, Position } from "./people-types";
import { metres, zoneOfLink, type Zone } from "./zone-types";
import { listZones } from "./zones";

// Who uses Tiberius from a phone, and where they are. A phone says it in two ways: Tiberius' own pages while they are open
// (iOS and Android give a web page no location otherwise), and its Shortcuts automations on arriving and leaving, with
// Tiberius closed. Only the last position is kept

export interface Moved { userId: number; name: string; zone: number; zoneName: string; event: Movement }
const g = shared("people movements", () => ({ listeners: new Set<(m: Moved) => void>(), watchers: new Set<() => void>(), queue: Promise.resolve() as Promise<unknown> }));
export function onMoved(fn: (m: Moved) => void) { g.listeners.add(fn); }
// Anything about where people are, or the zones they are in, may have changed
export function onPeople(fn: () => void) { g.watchers.add(fn); }
export const peopleChanged = () => { for (const fn of g.watchers) fn(); };

const nameOf = (u: { displayName: string | null; username: string | null; email: string }) => u.displayName || u.username || u.email;

const latest = (rows: { since: Date }[]) => new Date(Math.max(...rows.map(r => r.since.getTime())));

export async function listPeople(): Promise<Person[]> {
  const [all, rows] = await Promise.all([
    db.select({ user: users, p: people }).from(people).innerJoin(users, and(eq(users.id, people.userId), eq(users.disabled, false))),
    db.select().from(people_zones),
  ]);
  return all.map(({ user, p }) => {
    const own = rows.filter(r => r.userId === user.id), at = own.filter(r => r.inside);
    return {
    id: user.id, name: nameOf(user), seen: p.seenAt.toISOString(), phone: p.phone ? JSON.parse(p.phone) as Phone : null, problem: p.problem,
    at: at.map(r => ({ zone: r.zoneId, since: r.since.toISOString() })),
    left: own.length && !at.length ? latest(own).toISOString() : null,
    position: p.latitude === null || p.longitude === null || !p.locatedAt ? null
      : { latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy ?? 0, altitude: p.altitude, speed: p.speed, at: p.locatedAt.toISOString() },
  }; }).sort((a, b) => a.name.localeCompare(b.name));
}

// person 0: anyone
export async function isIn(person: number, zone: number): Promise<boolean> {
  const rows = await db.select({ id: users.id }).from(people_zones).innerJoin(users, and(eq(users.id, people_zones.userId), eq(users.disabled, false)))
    .where(and(eq(people_zones.zoneId, zone), eq(people_zones.inside, true), person ? eq(people_zones.userId, person) : undefined)).limit(1);
  return rows.length > 0;
}

// sure: the phone itself said it arrived or left, so the first word counts too; a position only teaches where it starts
async function learn(userId: number, now: { id: number; name: string; inside: boolean }[], sure: boolean) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user || user.disabled) return;
  const rows = await db.select().from(people_zones).where(eq(people_zones.userId, userId)), out = rows.filter(r => !r.inside);
  const known = new Map(rows.map(r => [r.zoneId, r.inside]));
  const moved: Moved[] = [];
  for (const z of now) {
    const was = known.get(z.id), set = { inside: z.inside, since: was === undefined && !z.inside && out.length ? latest(out) : new Date() };   // a new zone they aren't in: away since they last left one
    if (was === z.inside) continue;
    await db.insert(people_zones).values({ userId, zoneId: z.id, ...set }).onDuplicateKeyUpdate({ set });
    if (was !== undefined || sure) moved.push({ userId, name: nameOf(user), zone: z.id, zoneName: z.name, event: z.inside ? "arrives" : "leaves" });
  }
  // Left first: someone going from one zone into another isn't in both. All of it is saved before any flow looks
  for (const m of moved.sort((a, b) => b.event.localeCompare(a.event))) for (const fn of g.listeners) fn(m);
}
// One after the other, so two reports at once don't both see the change
const queued = <T>(f: () => Promise<T>): Promise<T> => { const run = g.queue.then(f, f); g.queue = run.then(peopleChanged, () => {}); return run; };

async function save(userId: number, set: Partial<typeof people.$inferInsert>) {
  const row = { ...set, seenAt: new Date() };
  await db.insert(people).values({ userId, ...row }).onDuplicateKeyUpdate({ set: row });
}
const located = (p: Position | null) => ({
  latitude: p?.latitude ?? null, longitude: p?.longitude ?? null, accuracy: p?.accuracy ?? null, altitude: p?.altitude ?? null, speed: p?.speed ?? null, locatedAt: p ? new Date() : null,
});

// A position is right to within `accuracy` metres; where that leaves a zone's edge in doubt nothing is said
const placed = (zones: Zone[], p: Pick<Position, "latitude" | "longitude" | "accuracy">) => zones.map(z => ({ id: z.id, name: z.name, gap: metres(p, z) - z.radius }))
  .filter(z => z.gap <= 0 ? p.accuracy <= 1000 : z.gap > p.accuracy).map(z => ({ id: z.id, name: z.name, inside: z.gap <= 0 }));

// What a phone with Tiberius open says. Answers with the zones it is in
export const report = (userId: number, { phone, position, problem }: Here) => queued(async () => {
  await save(userId, { phone: JSON.stringify(phone), ...(position ? { ...located(position), problem: null } : problem ? { problem } : {}) });
  if (!position) return [];
  const now = placed(await listZones(), position);
  await learn(userId, now, false);
  return now.filter(z => z.inside).map(z => z.name);
});

// A zone was added, moved or resized: who is in it by where everyone last was. Starts no flow, nobody moved
export const learnZone = (id: number) => queued(async () => {
  const zone = (await listZones()).filter(z => z.id === id);
  for (const p of await listPeople()) if (p.position) await learn(p.id, placed(zone, p.position), false);
});

// Until they open Tiberius on a phone again; their links stop too
export const removePerson = (userId: number) => queued(async () => {
  const [person] = await db.select({ user: users }).from(people).innerJoin(users, eq(users.id, people.userId)).where(eq(people.userId, userId)).limit(1);
  if (!person) return null;
  await db.delete(people_zones).where(eq(people_zones.userId, userId));
  await phoneKey(userId, true);
  await db.delete(people).where(eq(people.userId, userId));
  return nameOf(person.user);
});

// ---- The links a phone's own automations open ----

// A link has the person's key and the zone's name. The key is worked out from TIBERIUS_ENCRYPTION_KEY and the sign-in
// name, so a Tiberius set up again gives, and takes, the same links. New links raise its round, written behind it from
// the first on: rounds below the last one known are over. The row keeps the key last given, for a sign-in name that has
// changed since and for the random ones made before v0.1.225

const hashOf = (key: string) => crypto.createHash("sha256").update(key).digest("hex");
const KEY_LENGTH = 32;
const roundOf = (key: string) => Number(key.slice(KEY_LENGTH)) || 0;
const keyOf = (user: { username: string | null; email: string }, round: number) => {
  const key = lastingKey(`phone link:${(user.username || user.email).toLowerCase()}:${round}`);
  return key && key + (round || "");
};
const keepKey = async (userId: number, key: string) => {
  const set = { hash: hashOf(key), secret: encrypt(key) };
  await db.insert(phone_links).values({ userId, ...set }).onDuplicateKeyUpdate({ set });
};
const readKey = (row?: { secret: string } | null) => { try { return row ? decrypt(row.secret) : null; } catch { return null; } };   // null too: the encryption key changed

// lasting: the links stay the same when Tiberius is set up again
export async function phoneKey(userId: number, renew = false): Promise<{ key: string; lasting: boolean }> {
  const [{ user, link }] = await db.select({ user: users, link: phone_links }).from(users).leftJoin(phone_links, eq(phone_links.userId, users.id)).where(eq(users.id, userId)).limit(1);
  const kept = readKey(link);
  let round = (kept ? roundOf(kept) : 0) + (renew ? 1 : 0), lasting = keyOf(user, round), moved = false;
  // Someone who had this sign-in name before still uses its link: the next round is this person's
  while (lasting && (await db.select({ userId: phone_links.userId }).from(phone_links).where(and(eq(phone_links.hash, hashOf(lasting)), ne(phone_links.userId, userId))).limit(1)).length) { lasting = keyOf(user, ++round); moved = true; }
  const key = lasting ?? (renew || !kept ? crypto.randomBytes(24).toString("base64url") : kept);
  if (renew || !kept || moved) await keepKey(userId, key);
  return { key, lasting: !!lasting };
}

async function whoseKey(key: string): Promise<number | null> {
  if (!/^[\w-]{32}\d{0,6}$/.test(key)) return null;
  const all = await db.select({ user: users, link: phone_links }).from(users).leftJoin(phone_links, eq(phone_links.userId, users.id)).where(eq(users.disabled, false));
  const hash = hashOf(key), kept = all.find(a => a.link?.hash === hash);
  if (kept) return kept.user.id;
  const round = roundOf(key), own = all.find(a => { const k = keyOf(a.user, round); return !!k && hashOf(k) === hash; });
  if (!own) return null;
  const known = readKey(own.link), last = known ? roundOf(known) : 0;
  if (round < last) return null;
  if (round > last || !known) await keepKey(own.user.id, key);   // set up again: the ones before this one are over here too
  return own.user.id;
}

// null: no such link or zone. Arriving puts the person in the middle of the zone; after leaving, where they are isn't known
export const byPhone = (key: string, place: string, event: Movement) => queued(async () => {
  const userId = await whoseKey(key), zones = userId ? await listZones() : [], zone = zoneOfLink(zones, place);
  if (!userId || !zone) return null;
  await save(userId, { ...located(event === "arrives" ? { latitude: zone.latitude, longitude: zone.longitude, accuracy: zone.radius, altitude: null, speed: null } : null), problem: null });
  const now = [{ id: zone.id, name: zone.name, inside: event === "arrives" }];
  if (event === "arrives") {
    // Whoever is here has left the zones that are elsewhere, also when the phone's link for leaving wasn't opened
    const at = new Set((await db.select({ id: people_zones.zoneId }).from(people_zones).where(and(eq(people_zones.userId, userId), eq(people_zones.inside, true)))).map(r => r.id));
    now.push(...placed(zones.filter(z => z.id !== zone.id && at.has(z.id)), { latitude: zone.latitude, longitude: zone.longitude, accuracy: zone.radius }).filter(z => !z.inside));
  }
  await learn(userId, now, true);
  return zone.name;
});
