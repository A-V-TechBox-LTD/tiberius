import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { notification_prefs } from "@/lib/db/schema";
import { readPrefs, type NotifyPrefs } from "./kinds";

export const notifyPrefs = async (userId: number): Promise<NotifyPrefs> =>
  readPrefs((await db.select().from(notification_prefs).where(eq(notification_prefs.userId, userId)).limit(1))[0]?.prefs);

export async function saveNotifyPrefs(userId: number, prefs: NotifyPrefs) {
  const set = { prefs: JSON.stringify(prefs) };
  await db.insert(notification_prefs).values({ userId, ...set }).onDuplicateKeyUpdate({ set });
}
