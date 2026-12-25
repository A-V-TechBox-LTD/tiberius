import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-auth";
import { getSetting, saveFormSetting } from "@/lib/encryption";
import { getM365Settings } from "@/lib/m365-settings";
import { logAudit } from "@/lib/audit";
import { formatCalendarDate, parseStoredDate } from "@/lib/datetime";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { getClientIp } from "@/lib/client-ip";

const schema = z.object({
  enabled: z.boolean(),
  clientId: z.string(),
  clientSecret: z.string(),
  tenantId: z.string(),
  // Storage format (dd-mm-yyyy); the page converts from and to the configured date format
  expiryDate: z.string().refine(v => v === "" || parseStoredDate(v) !== null, "Secret expiry date is not a valid date").optional(),
  reminderDays: z.coerce.number().int().min(1).max(365).optional(),
  reminderEmail: z.string().email().optional().or(z.literal("")),
});

export async function GET() {
  await requireAdmin();
  const { env, ...data } = await getM365Settings();
  return NextResponse.json({ data, env });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { enabled, clientId, clientSecret, tenantId, expiryDate, reminderDays, reminderEmail } = parsed.data;

  const [prevClientId, prevTenantId, prevExpiry, prevReminder, prevReminderEmail] = await Promise.all([
    getSetting("m365_clientId"),
    getSetting("m365_tenantId"),
    getSetting("m365_expiryDate"),
    getSetting("m365_reminderDays"),
    getSetting("m365_reminderEmail"),
  ]);

  await saveFormSetting("m365_enabled", String(enabled));
  await saveFormSetting("m365_clientId", clientId);
  if (clientSecret) await saveFormSetting("m365_clientSecret", clientSecret);
  await saveFormSetting("m365_tenantId", tenantId);
  if (expiryDate !== undefined) await saveFormSetting("m365_expiryDate", expiryDate);
  if (reminderDays) await saveFormSetting("m365_reminderDays", String(reminderDays));
  if (reminderEmail !== undefined) await saveFormSetting("m365_reminderEmail", reminderEmail);

  const changes: string[] = [];
  changes.push(`enabled: ${enabled}`);
  if (clientId !== (prevClientId ?? "")) changes.push(`clientId: ${prevClientId ?? "(unset)"}→${clientId}`);
  if (clientSecret) changes.push("clientSecret: [updated]");
  if (tenantId !== (prevTenantId ?? "")) changes.push(`tenantId: ${prevTenantId ?? "(unset)"}→${tenantId}`);
  if (expiryDate !== undefined && expiryDate !== (prevExpiry ?? "")) {
    const prefs = await getDateTimePrefs();
    const shown = (v: string | null) => { const d = v ? parseStoredDate(v) : null; return d ? formatCalendarDate(d, prefs) : "(unset)"; };
    changes.push(`expiryDate: ${shown(prevExpiry)}→${expiryDate ? shown(expiryDate) : "(cleared)"}`);
  }
  if (reminderDays && String(reminderDays) !== (prevReminder ?? "30")) changes.push(`reminderDays: ${prevReminder ?? "30"}→${reminderDays}`);
  if (reminderEmail !== undefined && reminderEmail !== (prevReminderEmail ?? "")) changes.push(`reminderEmail: ${prevReminderEmail ?? "(unset)"}→${reminderEmail || "(cleared)"}`);

  const ip = getClientIp(req);
  await logAudit({ userEmail: admin.email, action: "update", resource: "settings.m365", detail: changes.join("; ") || "no changes", ip });
  return NextResponse.json({ ok: true });
}
