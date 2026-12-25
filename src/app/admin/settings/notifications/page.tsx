import { requireAdmin } from "@/lib/auth";
import { ensureVapidKeys, listPushDevices } from "@/lib/push-devices";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { PhoneNotifications } from "@/components/notifications/PhoneNotifications";

export default async function NotificationsPage() {
  const admin = await requireAdmin();
  // Keys first: making them deletes every subscription
  await ensureVapidKeys();
  const devices = await listPushDevices(admin.id);
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Notifications" />
        <PhoneNotifications devices={devices} />
      </div>
    </div>
  );
}
