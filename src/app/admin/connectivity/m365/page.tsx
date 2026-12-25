import { requireAdmin } from "@/lib/auth";
import { getM365Settings } from "@/lib/m365-settings";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneM365 } from "@/components/m365/PhoneM365";

export default async function M365Page() {
  const [, settings] = await Promise.all([requireAdmin(), getM365Settings()]);
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Microsoft 365" />
        <PhoneM365 initial={settings} />
      </div>
    </div>
  );
}
