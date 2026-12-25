import { and, eq, inArray } from "drizzle-orm";
import webpush from "web-push";
import { db } from "@/lib/db";
import { notification_prefs, push_subscriptions, users } from "@/lib/db/schema";
import { getRawSetting, setRawSetting } from "@/lib/encryption";
import { getUserPermissions } from "@/lib/user-groups";
import { vapidKeys } from "@/lib/push-devices";
import { getWebappInfo, iconUrl } from "@/lib/webapp";
import { APP_NAME } from "@/lib/webapp-shared";
import { readPrefs, type NotifyPrefs } from "./kinds";

// Push needs the site's own https address (Apple refuses other subjects); a flow or an alarm comes without a request, so
// the address where notifications were last turned on, or a flow saved, is kept
const ORIGIN = "automation_origin";
export async function rememberOrigin(origin: string) {
  if (await getRawSetting(ORIGIN) !== origin) await setRawSetting(ORIGIN, origin);
}

export interface Message { title: string; body: string }
type Subscription = Pick<typeof push_subscriptions.$inferSelect, "id" | "endpoint" | "p256dh" | "auth">;
export interface Listener { userId: number; prefs: NotifyPrefs; devices: Subscription[] }

// Who gets notifications: the users who can still sign in, with a device that has them on, and what each wants
export async function listeners(): Promise<Listener[]> {
  const rows = await db.select({ userId: push_subscriptions.userId, prefs: notification_prefs.prefs, id: push_subscriptions.id, endpoint: push_subscriptions.endpoint, p256dh: push_subscriptions.p256dh, auth: push_subscriptions.auth })
    .from(push_subscriptions).innerJoin(users, eq(users.id, push_subscriptions.userId)).leftJoin(notification_prefs, eq(notification_prefs.userId, push_subscriptions.userId))
    .where(and(eq(push_subscriptions.enabled, true), eq(users.disabled, false)));
  const all: Listener[] = [];
  for (const userId of new Set(rows.map(r => r.userId))) {
    if (!(await getUserPermissions(userId)).permissions.some(p => p === "administrator" || p === "user")) continue;
    const own = rows.filter(r => r.userId === userId);
    all.push({ userId, prefs: readPrefs(own[0].prefs), devices: own.map(({ id, endpoint, p256dh, auth }) => ({ id, endpoint, p256dh, auth })) });
  }
  return all;
}

// Sends to these devices. unreachable: a push service didn't answer at all (no internet), so it may work later
export async function deliver(devices: Subscription[], message: Message, urgent = false): Promise<{ sent: number; unreachable: boolean }> {
  const [keys, origin, webapp] = await Promise.all([vapidKeys(), getRawSetting(ORIGIN), getWebappInfo()]);
  if (!keys || !devices.length) return { sent: 0, unreachable: false };
  const host = (origin ?? "https://localhost").replace(/^http:/, "https:");
  const vapidDetails = { subject: host, publicKey: keys.publicKey, privateKey: keys.privateKey };
  const payload = JSON.stringify({ title: message.title || APP_NAME, body: message.body, icon: `${host}${iconUrl(webapp.icon, encodeURIComponent(webapp.primaryColor))}` });
  const results = await Promise.allSettled(devices.map(s => webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { vapidDetails, timeout: 15_000, ...(urgent ? { urgency: "high" as const } : {}) })));
  const codes = results.map(r => r.status === "rejected" ? (r.reason as { statusCode?: number })?.statusCode ?? 0 : null);
  // Subscriptions the browser dropped are removed
  const gone = devices.filter((_, i) => codes[i] === 410 || codes[i] === 404).map(s => s.id);
  if (gone.length) await db.delete(push_subscriptions).where(inArray(push_subscriptions.id, gone));
  results.forEach((r, i) => { if (r.status === "rejected" && codes[i] !== 410 && codes[i] !== 404) console.error(`[notifications] not delivered: ${codes[i] || "no answer from the push service"}`); });
  const sent = codes.filter(c => c === null).length;
  return { sent, unreachable: !sent && codes.includes(0) };
}

// A flow's notification to everyone who wants those; answers how many devices got it
export async function notifyFlow(title: string, message: string): Promise<number> {
  const devices = (await listeners()).filter(l => l.prefs.on.flows).flatMap(l => l.devices);
  if (!devices.length) throw new Error("No device gets notifications of flows (Configuration → Settings → Notifications)");
  const { sent } = await deliver(devices, { title, body: message });
  if (!sent) throw new Error("The notification wasn't delivered to any device");
  return sent;
}
