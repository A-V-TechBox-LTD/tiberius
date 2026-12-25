import { requireAdmin } from "@/lib/auth";
import { SYSTEM_ITEMS } from "@/lib/nav";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { ListSection, ListRow, ListTile } from "@/components/ui/inset-list";

// The System tab on a phone: every System page as one grouped list (the desktop sidebar lists them itself)
export default async function SystemPage() {
  await requireAdmin();
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="System" />
        <ListSection>
          {SYSTEM_ITEMS.map(item => (
            <ListRow key={item.href} href={item.href} label={item.label} media={<ListTile icon={item.icon} />} />
          ))}
        </ListSection>
      </div>
    </div>
  );
}
