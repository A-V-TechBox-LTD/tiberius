import { asc, count, lte } from "drizzle-orm";
import type { MySqlColumn, MySqlTable } from "drizzle-orm/mysql-core";
import { db } from "./db";

// The number an item has in a page's address (/user/automations/flows/1): its place among those there are now, oldest
// first, so the only flow is always 1. Its id, which only grows, stays inside: requests that read or change an item use the
// id, so a number that moved after a deletion never changes another item. Dashboards keep theirs (dashboards/store.ts).
type Numbered = MySqlTable & { id: MySqlColumn };

export function withNumbers<T extends { id: number }>(all: T[]): (T & { number: number })[] {
  const place = new Map(all.map(r => r.id).sort((a, b) => a - b).map((id, n) => [id, n + 1]));
  return all.map(r => ({ ...r, number: place.get(r.id)! }));
}

export async function numberOf(table: Numbered, id: number): Promise<number> {
  const [r] = await db.select({ n: count() }).from(table).where(lte(table.id, id));
  return r.n;
}

// The id behind the number in an address; 0: there is none
export async function idOf(table: Numbered, typed: string): Promise<number> {
  if (!/^[1-9]\d{0,8}$/.test(typed)) return 0;
  const [r] = await db.select({ id: table.id }).from(table).orderBy(asc(table.id)).limit(1).offset(Number(typed) - 1);
  return Number(r?.id ?? 0);
}
