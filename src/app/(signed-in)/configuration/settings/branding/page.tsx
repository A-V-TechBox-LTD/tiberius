import { requireAdmin } from "@/lib/auth";
import { getWebappInfo } from "@/lib/webapp";
import { pageWrapper } from "@/lib/ui-conventions";
import { DesktopBranding } from "@/components/configuration/DesktopSettings";
import { BrandingSettings } from "@/components/configuration/PhoneSettings";
import { SettingsHeader } from "@/components/configuration/SettingsHeader";

export default async function Page() {
  const [, webapp] = await Promise.all([requireAdmin(), getWebappInfo()]);
  const branding = { title: webapp.title, icon: webapp.icon };
  return (
    <div className={pageWrapper}>
      <SettingsHeader tab="Branding" admin />
      <div className="md:hidden"><BrandingSettings initial={branding} primaryColor={webapp.primaryColor} /></div>
      <div className="max-md:hidden"><DesktopBranding initial={branding} primaryColor={webapp.primaryColor} /></div>
    </div>
  );
}
