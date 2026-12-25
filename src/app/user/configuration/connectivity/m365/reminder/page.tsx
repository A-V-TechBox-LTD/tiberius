import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getM365Settings } from "@/lib/m365-settings";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { ReminderPicker } from "@/components/m365/PhoneM365";

export default async function M365ReminderPage() {
  const [, settings] = await Promise.all([requireAdmin(), getM365Settings()]);
  if (settings.env.reminderDays) redirect("/user/configuration/connectivity/m365");
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Remind Me" />
        <ReminderPicker initial={settings} />
      </div>
    </div>
  );
}
