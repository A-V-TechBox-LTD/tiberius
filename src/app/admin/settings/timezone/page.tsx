import { requireAdmin } from "@/lib/auth";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { getEnvOverride } from "@/lib/encryption";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { TimezoneSettings } from "@/components/settings/PhoneSettings";

export default async function TimezonePage() {
  const [, prefs] = await Promise.all([requireAdmin(), getDateTimePrefs()]);
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Timezone" />
        <TimezoneSettings initial={prefs} timezoneFromEnv={!!getEnvOverride("webapp_timezone")} now={new Date().toISOString()} />
      </div>
    </div>
  );
}
