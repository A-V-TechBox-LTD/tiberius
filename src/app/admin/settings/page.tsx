import { cookies } from "next/headers";
import { Bell, Clock, Palette, Type } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { getWebappInfo } from "@/lib/webapp";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { ensureVapidKeys, listPushDevices } from "@/lib/push-devices";
import { DESIGN_THEMES } from "@/lib/design-themes";
import { shownTheme } from "@/lib/user-theme";
import { pageWrapper, pageInner } from "@/lib/ui-conventions";
import { PageHeader } from "@/components/ui/page-header";
import { ListSection, ListRow, ListTile } from "@/components/ui/inset-list";
import { DesktopSettings } from "@/components/settings/DesktopSettings";

// A phone gets one list, as in iOS Settings, each row opening its own page; from md one card with a tab for each
export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const admin = await requireAdmin();
  // Keys first: making them deletes every subscription
  await ensureVapidKeys();
  const [webapp, prefs, devices, cookieStore, { tab }] = await Promise.all([getWebappInfo(), getDateTimePrefs(), listPushDevices(admin.id), cookies(), searchParams]);
  const { design } = await shownTheme(cookieStore);
  const theme = (DESIGN_THEMES.find(t => t.value === design) ?? DESIGN_THEMES[0]).label;
  const on = devices.filter(d => d.enabled).length;
  return (
    <div className={pageWrapper}>
      <div className={pageInner}>
        <PageHeader title="Settings" />
        <div className="md:hidden">
          <ListSection>
            <ListRow href="/admin/settings/name" label="Name" value={webapp.name} media={<ListTile icon={Type} />} />
            <ListRow href="/admin/settings/themes" label="Themes" value={theme} media={<ListTile icon={Palette} />} />
            <ListRow href="/admin/settings/timezone" label="Timezone" value={prefs.timezone.replace(/_/g, " ")} media={<ListTile icon={Clock} />} />
            <ListRow href="/admin/settings/notifications" label="Notifications" value={`${on} device${on === 1 ? "" : "s"}`} media={<ListTile icon={Bell} />} />
          </ListSection>
        </div>
        <div className="max-md:hidden">
          <DesktopSettings tab={tab} primaryColor={webapp.primaryColor} devices={devices} />
        </div>
      </div>
    </div>
  );
}
