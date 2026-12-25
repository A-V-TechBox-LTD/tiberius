import { lt } from "drizzle-orm";
import { db } from "@/lib/db";
import { audit_logs } from "@/lib/db/schema";
import { describeError } from "@/lib/errors";

// Once a day: entries older than this go (the longest period the audit log can be filtered by, and more)
const KEEP_DAYS = 365;
export const deleteOldAudit = () => db.delete(audit_logs).where(lt(audit_logs.createdAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)));

export async function logAudit(params: {
  userEmail?: string;
  action: string;
  resource: string;
  detail?: string;
  ip?: string;
}) {
  try {
    await db.insert(audit_logs).values(params);
  } catch (err) {
    // Never in the way of what is being audited
    console.error(`[audit] not written (${params.action} ${params.resource}): ${describeError(err)}`);
  }
}
