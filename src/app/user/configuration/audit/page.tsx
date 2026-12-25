import { requireAdmin } from "@/lib/auth";
import { AuditLog } from "@/components/configuration/AuditLog";

export default async function Page() {
  await requireAdmin();
  return <AuditLog />;
}
