import { requireAdmin } from "@/lib/auth";
import { getWebappInfo } from "@/lib/webapp";
import { pageWrapper } from "@/lib/ui-conventions";
import { DesktopBranding } from "@/components/configuration/DesktopSettings";
import { BrandingSettings } from "@/components/configuration/PhoneSettings";
import { SettingsPage } from "@/components/configuration/SettingsPage";

export default async function Page() {
  const [, { title }] = await Promise.all([requireAdmin(), getWebappInfo()]);
  return (
    <div className={pageWrapper}>
      <SettingsPage tab="Branding" admin>
        <div className="md:hidden"><BrandingSettings initial={title} /></div>
        <div className="max-md:hidden"><DesktopBranding initial={title} /></div>
      </SettingsPage>
    </div>
  );
}
