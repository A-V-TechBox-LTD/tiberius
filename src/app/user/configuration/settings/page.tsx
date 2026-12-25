import { requireUser } from "@/lib/auth";
import { SETTINGS_TABS } from "@/lib/nav";
import { pageWrapper } from "@/lib/ui-conventions";
import { ListRow, ListSection, ListTile } from "@/components/ui/inset-list";
import { SettingsHeader } from "@/components/configuration/SettingsHeader";
import Visual from "./visual/page";

// Configuration → Settings: a phone gets the list of its pages, from md the first tab is open
export default async function Page() {
  await requireUser();
  return (
    <>
      <div className={`${pageWrapper} md:hidden`}>
        <SettingsHeader />
        <ListSection>{SETTINGS_TABS.map(t => <ListRow key={t.href} href={t.href} label={t.label} media={<ListTile icon={t.icon} />} />)}</ListSection>
      </div>
      <div className="contents max-md:hidden"><Visual /></div>
    </>
  );
}
