import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-auth";
import { getSetting, saveFormSetting } from "@/lib/encryption";
import { getEmailSettings } from "@/lib/email-settings";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";

const schema = z.object({
  enabled: z.boolean(),
  host: z.string(),
  port: z.coerce.number().int().min(1).max(65535),
  ssl: z.boolean(),
  user: z.string(),
  password: z.string(),
  fromName: z.string(),
  fromEmail: z.union([z.string().email(), z.literal("")]),
});

export async function GET() {
  await requireAdmin();
  const { env, ...data } = await getEmailSettings();
  return NextResponse.json({ data, env });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { enabled, host, port, ssl, user, password, fromName, fromEmail } = parsed.data;

  const [prevHost, prevPort, prevSsl, prevUser, prevFromName, prevFromEmail] = await Promise.all([
    getSetting("smtp_host"),
    getSetting("smtp_port"),
    getSetting("smtp_ssl"),
    getSetting("smtp_user"),
    getSetting("smtp_fromName"),
    getSetting("smtp_fromEmail"),
  ]);

  await Promise.all([
    saveFormSetting("smtp_enabled", String(enabled)),
    saveFormSetting("smtp_host", host),
    saveFormSetting("smtp_port", String(port)),
    saveFormSetting("smtp_ssl", String(ssl)),
    saveFormSetting("smtp_user", user),
    // The page never has the saved password: left empty it stays, unless there is no username to go with it
    password || !user ? saveFormSetting("smtp_password", user ? password : "") : Promise.resolve(),
    saveFormSetting("smtp_fromName", fromName),
    saveFormSetting("smtp_fromEmail", fromEmail),
  ]);

  const changes: string[] = [];
  changes.push(`enabled: ${enabled}`);
  if (host !== (prevHost ?? "")) changes.push(`host: ${prevHost ?? "(unset)"}→${host}`);
  if (String(port) !== (prevPort ?? "587")) changes.push(`port: ${prevPort ?? "587"}→${port}`);
  if (String(ssl) !== (prevSsl ?? "false")) changes.push(`ssl: ${prevSsl ?? "false"}→${ssl}`);
  if (user !== (prevUser ?? "")) changes.push(`user: ${prevUser ?? "(unset)"}→${user || "(cleared)"}`);
  if (password) changes.push("password: [updated]");
  if (fromName !== (prevFromName ?? "")) changes.push(`fromName: ${prevFromName ?? "(unset)"}→${fromName || "(cleared)"}`);
  if (fromEmail !== (prevFromEmail ?? "")) changes.push(`fromEmail: ${prevFromEmail ?? "(unset)"}→${fromEmail || "(cleared)"}`);

  const ip = getClientIp(req);
  await logAudit({ userEmail: admin.email, action: "update", resource: "settings.email", detail: changes.join("; ") || "no changes", ip });
  return NextResponse.json({ ok: true });
}
