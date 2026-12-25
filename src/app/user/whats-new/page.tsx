import { cookies } from "next/headers";
import { requireAdmin } from "@/lib/auth";
import { pageWrapper } from "@/lib/ui-conventions";
import { formatDate } from "@/lib/datetime";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { pageSizeFrom } from "@/lib/pagination";
import { WHATS_NEW, WHATS_NEW_SIZE_COOKIE } from "@/lib/whats-new";
import { WhatsNewList } from "@/components/WhatsNewList";

export default async function WhatsNewPage() {
  const [, prefs, jar] = await Promise.all([requireAdmin(), getDateTimePrefs(), cookies()]);
  // Newest first; on the same day, the entry added later comes first
  const entries = [...WHATS_NEW].reverse()
    .sort((a, b) => b.date.localeCompare(a.date))
    // Entry dates are calendar days, so format them in UTC to avoid a timezone shift
    .map(e => ({ ...e, shownDate: formatDate(`${e.date}T00:00:00Z`, { ...prefs, timezone: "UTC" }) }));
  return (
    <div className={pageWrapper}>
      <WhatsNewList entries={entries} initialPageSize={pageSizeFrom(jar.get(WHATS_NEW_SIZE_COOKIE)?.value)} />
    </div>
  );
}
