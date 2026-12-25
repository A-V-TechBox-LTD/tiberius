"use client";

// Settings on a phone, as in iOS Settings: one page per section, opened from the Settings list, every change saved
// the moment it is made (no Save buttons). Desktop keeps the tabs (DesktopSettings). Themes is one for both: ThemeSettings.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { ListSection, ListRow, ListField, ListMenu } from "@/components/ui/inset-list";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { BrandMark } from "@/components/BrandMark";
import { IconPickerDialog } from "@/components/configuration/IconPickerDialog";
import { DEFAULT_NAME, defaultTabTitle } from "@/lib/webapp-shared";
import { save, goUp } from "@/lib/instant-save";
import { DATE_FORMATS, formatDate, formatDateTime, type DateFormat, type DateTimePrefs } from "@/lib/datetime";

// ─── Name ─────────────────────────────────────────────────────────────────────

type General = { name: string; title: string; tabTitle: string; icon: string };

export function NameSettings({ initial, primaryColor }: { initial: General; primaryColor: string }) {
  const router = useRouter();
  const [picking, setPicking] = useState(false);
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(initial);

  async function commit(key: keyof General, given = form[key]) {
    const value = key === "title" ? given : given.trim();
    // The site needs a name: an emptied field goes back to the saved one
    if (key === "name" && !value) { setForm(f => ({ ...f, name: saved.name })); return; }
    setForm(f => ({ ...f, [key]: value }));
    if (value === saved[key]) return;
    if (await save("/api/configuration/webapp", { [key]: value })) {
      setSaved(s => ({ ...s, [key]: value }));
      router.refresh();
    } else setForm(f => ({ ...f, [key]: saved[key] }));
  }

  const field = (key: keyof General) => ({ value: form[key], onChange: (v: string) => setForm(f => ({ ...f, [key]: v })), onCommit: () => commit(key) });

  return (
    <>
      <ListSection footer="The site title shows in the header and on the login page. The browser tab uses it unless you set a browser tab title.">
        <ListField label="Site title" maxLength={80} placeholder={DEFAULT_NAME} {...field("name")} />
        <ListField label="Tagline" maxLength={160} placeholder="Optional" {...field("title")} />
        <ListField label="Browser tab" maxLength={80} placeholder={defaultTabTitle({ name: form.name || DEFAULT_NAME, title: form.title })} {...field("tabTitle")} />
        <ListRow label="Icon" chevron onClick={() => setPicking(true)}>
          <BrandMark icon={form.icon} name={form.name || DEFAULT_NAME} primaryColor={primaryColor} className="h-7 w-7 rounded-md" />
        </ListRow>
      </ListSection>
      {picking && <IconPickerDialog value={form.icon} onSelect={icon => commit("icon", icon)} onClose={() => setPicking(false)} />}
    </>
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
        <ListRow label="Time Zone" value={prefs.timezone.replace(/_/g, " ")} href={timezoneFromEnv ? undefined : "/user/configuration/settings/timezone/time-zone"} />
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
    if (timezone === current || await save("/api/configuration/timezone", { timezone })) goUp(router, "/user/configuration/settings/timezone");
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
