"use client";

import { useDateTime } from "@/components/DateTimeProvider";
import { wmo } from "@/components/dashboards/weather-icons";
import { formatWeekday } from "@/lib/datetime";
import type { Weather } from "@/lib/integrations/types";

// The Weather page's days: from today, each with its high, low and chance of rain
export function ForecastCard({ days }: { days: Weather["days"] }) {
  const { prefs } = useDateTime();
  return (
    <>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="font-semibold">Next days</h2>
        <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="text-xs text-muted-foreground hover:text-foreground hover:underline">Weather data by Open-Meteo.com</a>
      </div>
      <ol className="flex justify-between gap-1 text-center text-[0.8125rem] tabular-nums">
        {days.map((d, n) => {
          const { label, Icon } = wmo(d.code);
          return (
            <li key={d.date} title={label} className="min-w-0 flex-1">
              <p className="text-muted-foreground">{n === 0 ? "Today" : formatWeekday(`${d.date}T12:00:00Z`, { ...prefs, timezone: "UTC" }).slice(0, 3)}</p>
              <Icon className="mx-auto my-1.5 h-6 w-6 text-brand" role="img" aria-label={label} />
              <p className="font-semibold">{Math.round(d.max)}°</p>
              <p className="text-muted-foreground">{Math.round(d.min)}°</p>
              {d.rain !== null && <p className="mt-0.5 text-xs text-muted-foreground">{d.rain}%<span className="max-sm:block"> rain</span></p>}
            </li>
          );
        })}
      </ol>
    </>
  );
}
