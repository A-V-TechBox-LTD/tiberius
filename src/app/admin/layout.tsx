import { requireAdmin } from "@/lib/auth";
import { getWebappInfo } from "@/lib/webapp";
import AppSidebar from "@/components/AppSidebar";
import { PageScroll } from "@/components/PageScroll";
import { LocationShare } from "@/components/location/LocationShare";
import { DateTimeProvider } from "@/components/DateTimeProvider";
import { getDateTimePrefs } from "@/lib/datetime-server";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [user, webapp, dateTime] = await Promise.all([requireAdmin(), getWebappInfo(), getDateTimePrefs()]);
  return (
    <div className="flex min-h-screen md:h-dvh md:min-h-0 md:gap-2.5 md:p-2.5">
      <AppSidebar area="admin" user={user} webapp={webapp} adminAccess />
      <main className="ui-main min-w-0 flex-1 max-md:overflow-x-clip">
        <DateTimeProvider prefs={dateTime}>{children}</DateTimeProvider>
      </main>
      <PageScroll />
      <LocationShare />
    </div>
  );
}
