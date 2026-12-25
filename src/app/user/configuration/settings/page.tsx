import { requireUser } from "@/lib/auth";
import { settingsFor } from "@/lib/nav";
import { pageWrapper } from "@/lib/ui-conventions";
import { ListRow, ListSection, ListTile } from "@/components/ui/inset-list";
import { SettingsHeader } from "@/components/configuration/SettingsHeader";
import Visual from "./visual/page";

// Configuration → Settings: a phone gets the list of its pages, from md the first tab is open
export default async function Page() {
  const { isAdmin } = await requireUser();
  return (
    <>
      <div className={`${pageWrapper} md:hidden`}>
        <SettingsHeader admin={isAdmin} />
        <ListSection>{settingsFor(isAdmin).map(t => <ListRow key={t.href} href={t.href} label={t.label} media={<ListTile icon={t.icon} />} />)}</ListSection>
      </div>
      <div className="contents max-md:hidden"><Visual /></div>
    </>
  );
}
