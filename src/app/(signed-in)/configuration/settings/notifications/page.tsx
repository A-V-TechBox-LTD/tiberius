import { requireUser } from "@/lib/auth";
import { notifyPrefs } from "@/lib/notifications/prefs";
import { ensureVapidKeys, listPushDevices } from "@/lib/push-devices";
import { pageWrapper } from "@/lib/ui-conventions";
import { NotificationSettings } from "@/components/configuration/NotificationSettings";
import { SettingsPage } from "@/components/configuration/SettingsPage";

export default async function Page() {
  const user = await requireUser();
  await ensureVapidKeys();   // first: making them deletes every subscription
  const [devices, prefs] = await Promise.all([listPushDevices(user.id), notifyPrefs(user.id)]);
  return (
    <div className={pageWrapper}>
      <SettingsPage tab="Notifications" admin={user.isAdmin}>
        <NotificationSettings devices={devices} initial={prefs} />
      </SettingsPage>
    </div>
  );
}
