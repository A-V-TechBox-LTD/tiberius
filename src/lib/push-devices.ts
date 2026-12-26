import crypto from "crypto";
import { eq } from "drizzle-orm";
import webpush from "web-push";
import { db } from "./db";
import { push_subscriptions } from "./db/schema";
import { getRawSetting, getSetting, setRawSetting, setSetting } from "./encryption";

// A device that gets one user's push notifications. Its endpoint stays on the server: endpointId, a hash of it,
// is enough for the browser to recognise "this device".
export interface PushDevice { id: number; label: string; enabled: boolean; endpointId: string; createdAt: string | null }

export const endpointIdOf = (endpoint: string | null) => crypto.createHash("sha256").update(endpoint ?? "").digest("hex");

export async function listPushDevices(userId: number): Promise<PushDevice[]> {
  const rows = await db
    .select({ id: push_subscriptions.id, label: push_subscriptions.label, enabled: push_subscriptions.enabled, endpoint: push_subscriptions.endpoint, createdAt: push_subscriptions.createdAt })
    .from(push_subscriptions)
    .where(eq(push_subscriptions.userId, userId))
    .orderBy(push_subscriptions.id);
  return rows.map(r => ({ id: r.id, label: r.label ?? "Unknown device", enabled: r.enabled, endpointId: endpointIdOf(r.endpoint), createdAt: r.createdAt ? r.createdAt.toISOString() : null }));
}

// The VAPID keys push needs. The private one is kept encrypted; until v0.1.194 it was kept as it is, which is put right
// the first time it is read
export async function vapidKeys(): Promise<{ publicKey: string; privateKey: string } | null> {
  const publicKey = await getRawSetting("vapid_publicKey"), stored = await getRawSetting("vapid_privateKey");
  if (!publicKey || !stored) return null;
  if (!stored.includes(":")) { await setSetting("vapid_privateKey", stored); return { publicKey, privateKey: stored }; }
  const privateKey = await getSetting("vapid_privateKey");
  return privateKey ? { publicKey, privateKey } : null;   // null: encrypted with another TIBERIUS_ENCRYPTION_KEY
}

// Made on first use, once however many pages ask. New keys invalidate every existing subscription, so those are deleted.
let making: Promise<void> | null = null;
export function ensureVapidKeys(): Promise<void> {
  return making ??= (async () => {
    if (await vapidKeys()) return;
    const keys = webpush.generateVAPIDKeys();
    await setSetting("vapid_privateKey", keys.privateKey);
    await setRawSetting("vapid_publicKey", keys.publicKey);
    await db.delete(push_subscriptions);
  })().finally(() => { making = null; });
}
