import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { listPushDevices } from "@/lib/push-devices";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { DeviceSettings } from "@/components/notifications/PhoneNotifications";

export default async function NotificationDevicePage({ params }: { params: Promise<{ id: string }> }) {
  const [admin, { id }] = await Promise.all([requireAdmin(), params]);
  const device = (await listPushDevices(admin.id)).find(d => String(d.number) === id);
  if (!device) notFound();
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title={device.label} />
        <DeviceSettings key={device.id} device={device} />
      </div>
    </div>
  );
}
