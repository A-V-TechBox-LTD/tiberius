import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { users } from "@/lib/db/schema";
import { idOf } from "@/lib/numbers";
import { getUserWithGroups, listGroups } from "@/lib/user-groups";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { UserSettings } from "@/components/security/UserSettings";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const [admin, groups, { id }] = await Promise.all([requireAdmin(), listGroups(), params]);
  const user = await getUserWithGroups(await idOf(users, id));
  if (!user) notFound();
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title={user.displayName || user.username || user.email} description={user.source === "azure" ? "Entra ID user" : "Local user"} />
        <UserSettings key={user.id} user={user} groups={groups} isSelf={user.id === admin.id} />
      </div>
    </div>
  );
}
