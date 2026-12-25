import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { getEnvOverride } from "@/lib/encryption";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { TimeZonePicker } from "@/components/settings/PhoneSettings";

export default async function TimeZonePage() {
  const [, prefs] = await Promise.all([requireAdmin(), getDateTimePrefs()]);
  // Set by the TZ environment variable: nothing to pick
  if (getEnvOverride("webapp_timezone")) redirect("/admin/settings/timezone");
  const zones = Intl.supportedValuesOf("timeZone");
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Time Zone" />
        <TimeZonePicker current={prefs.timezone} zones={zones.includes("UTC") ? zones : ["UTC", ...zones]} />
      </div>
    </div>
  );
}
