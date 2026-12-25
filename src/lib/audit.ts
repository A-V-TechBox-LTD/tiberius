import { db } from "@/lib/db";
import { audit_logs } from "@/lib/db/schema";
import { describeError } from "@/lib/errors";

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
