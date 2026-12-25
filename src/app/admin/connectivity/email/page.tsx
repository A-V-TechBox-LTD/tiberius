import { requireAdmin } from "@/lib/auth";
import { getEmailSettings } from "@/lib/email-settings";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneEmail } from "@/components/email/PhoneEmail";

export default async function EmailPage() {
  const [, settings] = await Promise.all([requireAdmin(), getEmailSettings()]);
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Email Settings" />
        <PhoneEmail initial={settings} />
      </div>
    </div>
  );
}
