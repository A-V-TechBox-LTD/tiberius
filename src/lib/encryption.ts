import { shared } from "@/lib/shared";
import crypto from "crypto";
import { cache } from "react";

const KEY = crypto.createHash("sha256").update(process.env.TIBERIUS_ENCRYPTION_KEY ?? "").digest();
const ALGO = "aes-256-gcm";

// Env var overrides for settings — when set, they take precedence over the DB.
// Uses explicit static process.env references (not dynamic bracket access) so
// Next.js / webpack can resolve them correctly at runtime.
export function getEnvOverride(key: string): string | undefined {
  switch (key) {
    // Email / SMTP
    case "smtp_enabled":            return process.env.TIBERIUS_SMTP_ENABLED;
    case "smtp_host":               return process.env.TIBERIUS_SMTP_HOST;
    case "smtp_port":               return process.env.TIBERIUS_SMTP_PORT;
    case "smtp_ssl":                return process.env.TIBERIUS_SMTP_SSL;
    case "smtp_user":               return process.env.TIBERIUS_SMTP_USER;
    case "smtp_password":           return process.env.TIBERIUS_SMTP_PASSWORD;
    case "smtp_fromName":           return process.env.TIBERIUS_SMTP_FROM_NAME;
    case "smtp_fromEmail":          return process.env.TIBERIUS_SMTP_FROM_EMAIL;
    // Microsoft 365
    case "m365_enabled":            return process.env.TIBERIUS_M365_ENABLED;
    case "m365_clientId":           return process.env.TIBERIUS_M365_CLIENT_ID;
    case "m365_clientSecret":       return process.env.TIBERIUS_M365_CLIENT_SECRET;
    case "m365_tenantId":           return process.env.TIBERIUS_M365_TENANT_ID;
    case "m365_expiryDate":         return process.env.TIBERIUS_M365_EXPIRY_DATE;
    case "m365_reminderDays":       return process.env.TIBERIUS_M365_REMINDER_DAYS;
    case "m365_reminderEmail":      return process.env.TIBERIUS_M365_REMINDER_EMAIL;
    // Webapp
    case "webapp_timezone":       return process.env.TZ;
    default:                        return undefined;
  }
}

export function getEnvVarName(key: string): string | undefined {
  switch (key) {
    case "smtp_enabled":            return "TIBERIUS_SMTP_ENABLED";
    case "smtp_host":               return "TIBERIUS_SMTP_HOST";
    case "smtp_port":               return "TIBERIUS_SMTP_PORT";
    case "smtp_ssl":                return "TIBERIUS_SMTP_SSL";
    case "smtp_user":               return "TIBERIUS_SMTP_USER";
    case "smtp_password":           return "TIBERIUS_SMTP_PASSWORD";
    case "smtp_fromName":           return "TIBERIUS_SMTP_FROM_NAME";
    case "smtp_fromEmail":          return "TIBERIUS_SMTP_FROM_EMAIL";
    case "m365_enabled":            return "TIBERIUS_M365_ENABLED";
    case "m365_clientId":           return "TIBERIUS_M365_CLIENT_ID";
    case "m365_clientSecret":       return "TIBERIUS_M365_CLIENT_SECRET";
    case "m365_tenantId":           return "TIBERIUS_M365_TENANT_ID";
    case "m365_expiryDate":         return "TIBERIUS_M365_EXPIRY_DATE";
    case "m365_reminderDays":       return "TIBERIUS_M365_REMINDER_DAYS";
    case "m365_reminderEmail":      return "TIBERIUS_M365_REMINDER_EMAIL";
    case "webapp_timezone":       return "TZ";
    default:                        return undefined;
  }
}

// A key for one purpose that always comes out the same with the same TIBERIUS_ENCRYPTION_KEY, also in an empty database.
// null when that is missing or a placeholder (.env.example's `token`, all zeros): anyone could work it out then
export function lastingKey(purpose: string): string | null {
  const key = (process.env.TIBERIUS_ENCRYPTION_KEY ?? "").trim();
  if (key === "token" || new Set(key).size < 5) return null;
  return crypto.createHmac("sha256", KEY).update(purpose).digest().subarray(0, 24).toString("base64url");
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("hex"), tag.toString("hex"), encrypted.toString("hex")].join(":");
}

export function decrypt(ciphertext: string): string {
  const [ivHex, tagHex, dataHex] = ciphertext.split(":");
  const decipher = crypto.createDecipheriv(ALGO, KEY, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return decipher.update(Buffer.from(dataHex, "hex")) + decipher.final("utf8");
}

// Large content, as bytes: encrypt() writes text, which takes twice the room
export function encryptBytes(plain: Buffer): Buffer {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv(ALGO, KEY, iv), data = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}
export function decryptBytes(stored: Buffer): Buffer {
  const decipher = crypto.createDecipheriv(ALGO, KEY, stored.subarray(0, 12));
  decipher.setAuthTag(stored.subarray(12, 28));
  return Buffer.concat([decipher.update(stored.subarray(28)), decipher.final()]);
}

// Every stored setting (still encrypted) in one query, kept for the page being rendered (React's cache), so a page reads
// the table once instead of once per setting. API routes have no such cache: there each call reads afresh. The table
// holds small values only; big ones (sign-ins, talks) have tables of their own.
const storedSettings = cache(async () => {
  const { db } = await import("./db");
  const { settings } = await import("./db/schema");
  return new Map((await db.select({ key: settings.key, value: settings.value }).from(settings)).map(r => [r.key, r.value]));
});

const unreadable = shared("settings unreadable", () => new Set<string>());   // said once each
export async function getSetting(key: string): Promise<string | null> {
  const envVal = getEnvOverride(key);
  if (envVal !== undefined && envVal !== "") return envVal;
  const value = (await storedSettings()).get(key);
  if (value === undefined) return null;
  try { return decrypt(value); }
  catch {
    if (!unreadable.has(key)) { unreadable.add(key); console.error(`[settings] ${key} can't be read: it was saved with another TIBERIUS_ENCRYPTION_KEY. Enter it again`); }
    return null;
  }
}

export async function setSetting(key: string, value: string): Promise<void> {
  const { db } = await import("./db");
  const { settings } = await import("./db/schema");
  const { sql } = await import("drizzle-orm");
  const encrypted = encrypt(value);
  await db.insert(settings).values({ key, value: encrypted })
    .onDuplicateKeyUpdate({ set: { value: sql`values(value)`, updatedAt: sql`now()` } });
}

// From a settings form, which sends the fields an environment variable decides too: those aren't stored, or they would
// come back once the variable is gone
export async function saveFormSetting(key: string, value: string): Promise<void> {
  if (!getEnvOverride(key)) await setSetting(key, value);
}

// Plain-text storage for values that aren't secret
export async function getRawSetting(key: string): Promise<string | null> {
  const { db } = await import("./db");
  const { settings } = await import("./db/schema");
  const { eq } = await import("drizzle-orm");
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
  return row?.value ?? null;
}

export async function setRawSetting(key: string, value: string): Promise<void> {
  const { db } = await import("./db");
  const { settings } = await import("./db/schema");
  const { sql } = await import("drizzle-orm");
  await db.insert(settings).values({ key, value })
    .onDuplicateKeyUpdate({ set: { value: sql`values(value)`, updatedAt: sql`now()` } });
}
