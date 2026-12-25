import { requireAdmin } from "@/lib/auth";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { getEnvOverride } from "@/lib/encryption";
import { pageWrapper } from "@/lib/ui-conventions";
import { DesktopTimezone } from "@/components/configuration/DesktopSettings";
import { TimezoneSettings } from "@/components/configuration/PhoneSettings";
import { SettingsHeader } from "@/components/configuration/SettingsHeader";

export default async function Page() {
  const [, prefs] = await Promise.all([requireAdmin(), getDateTimePrefs()]);
  return (
    <div className={pageWrapper}>
      <SettingsHeader tab="Timezone" admin />
      <div className="md:hidden"><TimezoneSettings initial={prefs} timezoneFromEnv={!!getEnvOverride("webapp_timezone")} now={new Date().toISOString()} /></div>
      <div className="max-md:hidden"><DesktopTimezone /></div>
    </div>
  );
}
