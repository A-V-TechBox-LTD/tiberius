import { requireUser } from "@/lib/auth";
import { HOME_SECTIONS } from "@/lib/nav";
import { pageWrapper } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { ListSection, ListRow, ListTile } from "@/components/ui/inset-list";

// The Management tab on a phone: the Management, Automations, Location and Configuration pages as grouped lists (the desktop sidebar
// lists them itself)
export default async function ManagementPage() {
  await requireUser();
  return (
    <div className={pageWrapper}>
      <PageHeader oneLine title="Management" description="Devices, automations, places and settings." />
      <div className="gap-x-4 md:grid md:grid-cols-2 xl:grid-cols-4 md:items-start">
      {HOME_SECTIONS.map(s => (
        <ListSection key={s.title} header={s.title}>
          {s.items.map(item => <ListRow key={item.href} href={item.href} label={item.label} media={<ListTile icon={item.icon} />} />)}
        </ListSection>
      ))}
      </div>
    </div>
  );
}
