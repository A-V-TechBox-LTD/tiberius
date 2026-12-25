import { calendarDateIn, daysBetween, formatCalendarDate } from "@/lib/datetime";
import { getDateTimePrefs } from "@/lib/datetime-server";
import { getSetting } from "@/lib/encryption";
import { describeError } from "@/lib/errors";
import { sendMail } from "@/lib/mail";
import { getWebappInfo } from "@/lib/webapp";
import { saveSpotify } from "./spotify";
import { listIntegrations, spotifySignInEnds } from "./store";

// A Spotify sign-in ends 180 days after it was made, however often its tokens are renewed; only signing in again starts
// a new one (developer.spotify.com/blog/2026-06-18-refresh-token-expiration). An email says so in time: as many days
// before as chosen, then 7 days and 1 day before

const LAST = [7, 1];

export async function remindSpotify() {
  for (const i of await listIntegrations().catch(() => [])) {
    const c = i.config;
    if (c.provider !== "spotify" || !c.accessToken) continue;
    try {
      // Never chosen: where the other expiry reminder goes
      const to = c.reminderEmail ?? await getSetting("m365_reminderEmail") ?? "";
      if (c.reminderEmail === undefined && to) await saveSpotify(i, { reminderEmail: to });
      if (!to) continue;
      const prefs = await getDateTimePrefs(), ends = calendarDateIn(new Date(spotifySignInEnds(i)!), prefs.timezone);
      const left = daysBetween(calendarDateIn(new Date(), prefs.timezone), ends);
      const step = [c.reminderDays ?? 14, ...LAST].filter(d => d >= left).sort((a, b) => a - b)[0];
      if (left < 0 || step === undefined || (c.reminded !== undefined && c.reminded <= step)) continue;
      const days = left === 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`, { name } = await getWebappInfo();
      const sent = await sendMail(to, `Action required: ${name}'s Spotify sign-in expires ${days}`, [
        `The Spotify sign-in of "${i.name}" in ${name} expires on ${formatCalendarDate(ends, prefs)} (${days}). Spotify ends every sign-in after 180 days.`,
        "",
        `To renew it: Integrations → ${i.name} → Edit → Sign in again. It takes one click and starts a new 180 days.`,
      ]);
      if (!sent) { console.error("[spotify] The sign-in expires soon, but email is off or not set up, so no reminder was sent"); continue; }
      await saveSpotify(i, { reminded: step });
      console.log(`[spotify] ${i.name}: reminder sent, the sign-in expires ${days}`);
    } catch (err) { console.error(`[spotify] ${i.name}: reminder not sent: ${describeError(err)}`); }
  }
}
