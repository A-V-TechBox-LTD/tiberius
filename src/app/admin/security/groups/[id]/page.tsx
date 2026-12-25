import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { listGroups } from "@/lib/user-groups";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { GroupSettings } from "@/components/security/GroupSettings";

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  const [, groups, { id }] = await Promise.all([requireAdmin(), listGroups(), params]);
  const group = groups.find(g => String(g.number) === id);
  if (!group) notFound();
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title={group.name} description={group.entra ? "Entra ID group" : "Local group"} />
        <GroupSettings key={group.id} group={group} />
      </div>
    </div>
  );
}
