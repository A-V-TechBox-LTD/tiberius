import { requireAdmin } from "@/lib/auth";
import { listGroups, listUsers } from "@/lib/user-groups";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { SecurityPage } from "@/components/security/SecurityPage";

export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const [admin, users, groups, { tab }] = await Promise.all([requireAdmin(), listUsers(), listGroups(), searchParams]);
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <SecurityPage tab={tab === "groups" ? "groups" : "users"} users={users} groups={groups} selfId={admin.id} />
      </div>
    </div>
  );
}
