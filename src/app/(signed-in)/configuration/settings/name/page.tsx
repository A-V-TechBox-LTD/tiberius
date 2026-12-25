import { requireAdmin } from "@/lib/auth";
import { getWebappInfo } from "@/lib/webapp";
import { pageWrapper } from "@/lib/ui-conventions";
import { DesktopName } from "@/components/configuration/DesktopSettings";
import { NameSettings } from "@/components/configuration/PhoneSettings";
import { SettingsHeader } from "@/components/configuration/SettingsHeader";

export default async function Page() {
  const [, webapp] = await Promise.all([requireAdmin(), getWebappInfo()]);
  const names = { name: webapp.name, title: webapp.title, tabTitle: webapp.tabTitle, icon: webapp.icon };
  return (
    <div className={pageWrapper}>
      <SettingsHeader tab="Name" admin />
      <div className="md:hidden"><NameSettings initial={names} primaryColor={webapp.primaryColor} /></div>
      <div className="max-md:hidden"><DesktopName initial={names} primaryColor={webapp.primaryColor} /></div>
    </div>
  );
}
