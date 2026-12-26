import { requireUser } from "@/lib/auth";
import { getWebappInfo } from "@/lib/webapp";
import AppSidebar from "@/components/AppSidebar";
import { PageScroll } from "@/components/PageScroll";
import { LocationShare } from "@/components/location/LocationShare";
import { AppTouch } from "@/components/iphone/AppTouch";
import { DateTimeProvider } from "@/components/DateTimeProvider";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { headers } from "next/headers";
import { voiceReady } from "@/lib/integrations/elevenlabs";
import { learnAddress } from "@/lib/dashboards/access";

export default async function UserLayout({ children }: { children: React.ReactNode }) {
  const [user, webapp, dateTime, voice] = await Promise.all([requireUser(), getWebappInfo(), getDateTimePrefs(), voiceReady()]);
  await learnAddress(await headers());   // for the public links of the dashboards
  return (
    <div className="flex min-h-screen md:h-dvh md:min-h-0 md:gap-2.5 md:p-2.5">
      <AppSidebar user={user} webapp={webapp} voice={voice} />
      <main className="ui-main min-w-0 flex-1 max-md:overflow-x-clip">
        <DateTimeProvider prefs={dateTime}>{children}</DateTimeProvider>
      </main>
      <PageScroll />
      <LocationShare />
      <AppTouch />
    </div>
  );
}
