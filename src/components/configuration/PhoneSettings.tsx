"use client";

// Settings on a phone, as in iOS Settings: one page per section, opened from the Settings list, every change saved
// the moment it is made (no Save buttons). Desktop keeps the tabs (DesktopSettings). Themes is one for both: ThemeSettings.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { ListSection, ListRow, ListField, ListMenu } from "@/components/ui/inset-list";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { save, goUp } from "@/lib/instant-save";
import { DATE_FORMATS, formatDate, formatDateTime, type DateFormat, type DateTimePrefs } from "@/lib/datetime";

// ─── Branding ─────────────────────────────────────────────────────────────────────

export function BrandingSettings({ initial }: { initial: string }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial);
  const [saved, setSaved] = useState(initial);

  async function commit() {
    if (title === saved) return;
    if (await save("/api/configuration/webapp", { title })) {
      setSaved(title);
      router.refresh();
    } else setTitle(saved);
  }

  return (
    <ListSection footer="The tagline stands after the name in the browser tab, and under it in the menu on a computer.">
      <ListField label="Tagline" maxLength={160} placeholder="Optional" value={title} onChange={setTitle} onCommit={commit} />
    </ListSection>
  );
}

// ─── Timezone ──────────────────────────────────────────────────────────────

export function TimezoneSettings({ initial, timezoneFromEnv, now }: { initial: DateTimePrefs; timezoneFromEnv: boolean; now: string }) {
  const router = useRouter();
  const [prefs, setPrefs] = useState(initial);
  const at = new Date(now);

  async function change(next: Partial<DateTimePrefs>) {
    const before = prefs;
    setPrefs(p => ({ ...p, ...next }));
    if (await save("/api/configuration/timezone", next)) router.refresh();
    else setPrefs(before);
  }

  return (
    <>
      <ListSection footer={timezoneFromEnv ? "The time zone is set by the TZ environment variable. Used everywhere: pages, emails, notifications and the audit log." : "Used everywhere: pages, emails, notifications and the audit log."}>
        <ListRow label="Time Zone" value={prefs.timezone.replace(/_/g, " ")} href={timezoneFromEnv ? undefined : "/configuration/settings/timezone/time-zone"} />
        {/* The iOS menu of formats, each shown as today's date */}
        <ListMenu
          label="Date Format"
          value={prefs.dateFormat}
          shown={formatDate(at, prefs)}
          options={DATE_FORMATS.map(f => ({ value: f, label: `${formatDate(at, { ...prefs, dateFormat: f })} (${f})` }))}
          onChange={v => change({ dateFormat: v as DateFormat })}
        />
        <ListRow label="24-Hour Time">
          <Switch aria-label="24-Hour Time" checked={prefs.timeFormat === "24h"} onCheckedChange={v => change({ timeFormat: v ? "24h" : "12h" })} />
        </ListRow>
      </ListSection>
      <ListSection>
        <ListRow label="Preview" value={formatDateTime(at, prefs)} />
      </ListSection>
    </>
  );
}

export function TimeZonePicker({ current, zones }: { current: string; zones: string[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(current);
  const q = query.trim().toLowerCase().replace(/\s+/g, "_");
  const shown = q ? zones.filter(z => z.toLowerCase().includes(q)) : zones;

  async function pick(timezone: string) {
    setPicked(timezone);
    if (timezone === current || await save("/api/configuration/timezone", { timezone })) goUp(router, "/configuration/settings/timezone");
    else setPicked(current);
  }

  return (
    <>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" className="pl-9" enterKeyHint="search" />
      </div>
      {shown.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">No Results</p>
      ) : (
        <ListSection>
          {shown.map(z => {
            const slash = z.lastIndexOf("/");
            return (
              <ListRow
                key={z}
                label={z.slice(slash + 1).replace(/_/g, " ")}
                sublabel={slash > 0 ? z.slice(0, slash).replace(/_/g, " ") : undefined}
                checked={z === picked}
                onClick={() => pick(z)}
              />
            );
          })}
        </ListSection>
      )}
    </>
  );
}
