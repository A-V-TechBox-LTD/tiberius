import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-auth";
import { getSetting, setSetting, getEnvOverride } from "@/lib/encryption";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { DATE_FORMATS, TIME_FORMATS, isTimezone } from "@/lib/datetime";

const schema = z.object({
  timezone: z.string().refine(isTimezone, "There is no such timezone. They look like Europe/Nicosia").optional(),
  dateFormat: z.enum(DATE_FORMATS).optional(),
  timeFormat: z.enum(TIME_FORMATS).optional(),
});

export async function GET() {
  await requireAdmin();
  const [timezone, dateFormat, timeFormat] = await Promise.all([
    getSetting("webapp_timezone"),
    getSetting("webapp_dateFormat"),
    getSetting("webapp_timeFormat"),
  ]);
  return NextResponse.json({
    timezone: timezone ?? "UTC",
    dateFormat: dateFormat ?? "DD/MM/YYYY",
    timeFormat: timeFormat ?? "24h",
    timezoneFromEnv: !!getEnvOverride("webapp_timezone"),
  });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });

  const { timezone, dateFormat, timeFormat } = parsed.data;
  const [prevTz, prevDf, prevTf] = await Promise.all([
    getSetting("webapp_timezone"),
    getSetting("webapp_dateFormat"),
    getSetting("webapp_timeFormat"),
  ]);

  const changes: string[] = [];
  if (timezone !== undefined && timezone !== (prevTz ?? "UTC")) {
    await setSetting("webapp_timezone", timezone);
    changes.push(`timezone: ${prevTz ?? "UTC"}→${timezone}`);
  }
  if (dateFormat !== undefined && dateFormat !== (prevDf ?? "DD/MM/YYYY")) {
    await setSetting("webapp_dateFormat", dateFormat);
    changes.push(`dateFormat: ${prevDf ?? "DD/MM/YYYY"}→${dateFormat}`);
  }
  if (timeFormat !== undefined && timeFormat !== (prevTf ?? "24h")) {
    await setSetting("webapp_timeFormat", timeFormat);
    changes.push(`timeFormat: ${prevTf ?? "24h"}→${timeFormat}`);
  }

  if (changes.length > 0) {
    const ip = getClientIp(req);
    await logAudit({ userEmail: admin.email, action: "update", resource: "datetime_settings", detail: changes.join("; "), ip });
  }

  return NextResponse.json({ ok: true });
}
