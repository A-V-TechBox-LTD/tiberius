import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { audit_logs } from "@/lib/db/schema";
import { and, count, desc, eq, gte, inArray, isNotNull, like, not, or, type SQL } from "drizzle-orm";
import { AUDIT_CATEGORIES, AUDIT_PERIODS, formatAuditEvent, type AuditCategory } from "@/lib/audit-format";
import { formatDateTime } from "@/lib/datetime";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { pageSizeFrom } from "@/lib/pagination";

// Search runs over the text people see, so it is done here rather than in SQL, over at most this many recent entries
const SEARCH_SCAN_LIMIT = 50_000;

const r = audit_logs.resource;
const KNOWN: Record<Exclude<AuditCategory, "other">, SQL> = {
  signin: eq(r, "auth"),
  users: eq(r, "user"),
  groups: eq(r, "group"),
  // "features": entries from before Settings → Features was removed
  settings: or(inArray(r, ["webapp", "features", "datetime_settings"]), like(r, "settings.%"))!,
  notifications: like(r, "notification%"),
};
const categorySql = (c: AuditCategory): SQL => (c === "other" ? not(or(...Object.values(KNOWN))!) : KNOWN[c]);

export async function GET(req: NextRequest) {
  await requireAdmin();
  const params = new URL(req.url).searchParams;
  const page = Math.max(1, Number(params.get("page")) || 1);
  const size = pageSizeFrom(params.get("size"));
  const q = (params.get("q") ?? "").trim().toLowerCase();
  const category = AUDIT_CATEGORIES.find(c => c.value === params.get("category"))?.value;
  const period = AUDIT_PERIODS.find(p => p.value === params.get("period"));
  const user = params.get("user");

  const where = and(
    category ? categorySql(category) : undefined,
    user ? eq(audit_logs.userEmail, user) : undefined,
    period ? gte(audit_logs.createdAt, new Date(Date.now() - period.hours * 3_600_000)) : undefined,
  );

  const [[{ all }], userRows] = await Promise.all([
    db.select({ all: count() }).from(audit_logs),
    db.selectDistinct({ u: audit_logs.userEmail }).from(audit_logs).where(isNotNull(audit_logs.userEmail)).orderBy(audit_logs.userEmail),
  ]);
  const users = userRows.map(x => x.u as string);

  if (!q) {
    const [rows, [{ total }]] = await Promise.all([
      db.select().from(audit_logs).where(where).orderBy(desc(audit_logs.createdAt), desc(audit_logs.id)).limit(size).offset((page - 1) * size),
      db.select({ total: count() }).from(audit_logs).where(where),
    ]);
    return NextResponse.json({ logs: rows, total, all, users, page, pages: Math.max(1, Math.ceil(total / size)), capped: false });
  }

  // Every word must appear in the event as shown, the user, the IP, the raw fields or the time in the configured format
  const prefs = await getDateTimePrefs();
  const words = q.split(/\s+/);
  const scanned = await db.select().from(audit_logs).where(where).orderBy(desc(audit_logs.createdAt), desc(audit_logs.id)).limit(SEARCH_SCAN_LIMIT);
  const matches = scanned.filter(row => {
    const text = [
      formatAuditEvent(row.action, row.resource, row.detail), row.userEmail, row.ip, row.action, row.resource, row.detail,
      row.createdAt ? formatDateTime(row.createdAt, prefs) : "",
    ].join(" ").toLowerCase();
    return words.every(w => text.includes(w));
  });
  return NextResponse.json({
    logs: matches.slice((page - 1) * size, page * size),
    total: matches.length, all, users, page, pages: Math.max(1, Math.ceil(matches.length / size)),
    capped: scanned.length === SEARCH_SCAN_LIMIT,
  });
}
