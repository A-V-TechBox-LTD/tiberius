"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { rowCard, rowList, rowControl, formFooter } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";
import { SettingRow } from "@/components/ui/setting-row";
import { Segmented } from "@/components/ui/segmented";
import { BrandMark } from "@/components/BrandMark";
import { EnvBadge } from "@/components/ui/EnvBadge";
import { DEFAULT_NAME, defaultTabTitle } from "@/lib/webapp-shared";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DATE_FORMATS, formatDate, formatDateTime, type DateFormat, type DateTimePrefs, type TimeFormat } from "@/lib/datetime";
import { IconPickerDialog } from "@/components/configuration/IconPickerDialog";
import type { WebappInfo } from "@/lib/webapp";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { LoadFailed, useLoad } from "@/components/ui/load";
import { save } from "@/lib/instant-save";

// Configuration → Settings → Name and Timezone from md: a form each, with its own Save (a phone saves each change at once:
// PhoneSettings)
const Form = ({ children }: { children: React.ReactNode }) => <section className={cn(rowCard, "max-w-3xl px-5 pt-1 pb-4")}>{children}</section>;

export function DesktopTimezone() {
  const { data, failed, retry } = useLoad<DateTimePrefs & { timezoneFromEnv: boolean }>("/api/configuration/timezone");
  if (!data) return failed ? <LoadFailed what="the timezone settings" retry={retry} /> : <Form><RowsSkeleton rows={3} /></Form>;
  const { timezoneFromEnv, ...prefs } = data;
  return <Form><TimezoneForm initial={prefs} tzFromEnv={timezoneFromEnv} /></Form>;
}

// Rendered only in the browser, after the settings load
function TimezoneForm({ initial, tzFromEnv }: { initial: DateTimePrefs; tzFromEnv: boolean }) {
  const router = useRouter();
  const [now] = useState(() => new Date());
  const [timezone, setTimezone] = useState(initial.timezone);
  const [dateFormat, setDateFormat] = useState<DateFormat>(initial.dateFormat);
  const [timeFormat, setTimeFormat] = useState<TimeFormat>(initial.timeFormat);
  const [saving, setSaving] = useState(false);
  const [original, setOriginal] = useState(initial);
  const [timezones] = useState(() => { try { return Intl.supportedValuesOf("timeZone"); } catch { return []; } });
  const dirty = timezone !== original.timezone || dateFormat !== original.dateFormat || timeFormat !== original.timeFormat;

  async function handleSave() {
    setSaving(true);
    const ok = await save("/api/configuration/timezone", { timezone, dateFormat, timeFormat });
    setSaving(false);
    if (!ok) return;
    toast.success("Timezone settings saved");
    setOriginal({ timezone, dateFormat, timeFormat });
    router.refresh();
  }

  const prefs: DateTimePrefs = { timezone, dateFormat, timeFormat };

  return (
    <div>
      <div className={rowList}>
        <SettingRow
          label={<span className="flex items-center gap-2">Timezone{tzFromEnv && <EnvBadge name="TZ" />}</span>}
          description={tzFromEnv ? <>Set by the <code className="font-mono">TZ</code> environment variable.</> : "IANA name, e.g. UTC or Region/City"}
        >
          <Input
            list="tz-list"
            value={timezone}
            onChange={e => !tzFromEnv && setTimezone(e.target.value)}
            disabled={tzFromEnv}
            placeholder="Region/City"
            className={`${rowControl} font-mono text-sm`}
          />
          <datalist id="tz-list">
            {timezones.map(tz => <option key={tz} value={tz} />)}
          </datalist>
        </SettingRow>
        <SettingRow label="Date format">
          <Select value={dateFormat} onValueChange={v => setDateFormat(v as DateFormat)}>
            <SelectTrigger className={rowControl}><SelectValue /></SelectTrigger>
            <SelectContent>
              {DATE_FORMATS.map(f => (
                <SelectItem key={f} value={f}>
                  <span className="font-mono">{f}</span>
                  <span className="text-muted-foreground"> · {formatDate(now, { ...prefs, dateFormat: f })}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingRow>
        <SettingRow inline label="Time format">
          <Segmented value={timeFormat} onChange={setTimeFormat} options={[{ value: "24h", label: "24-hour" }, { value: "12h", label: "12-hour" }]} />
        </SettingRow>
      </div>
      <div className="flex flex-col gap-3 pt-4 border-t sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">Preview: <span className="font-mono text-foreground">{formatDateTime(now, prefs)}</span></p>
        <Button onClick={handleSave} disabled={!dirty} loading={saving}>
          Save
        </Button>
      </div>
    </div>
  );
}

type Names = Pick<WebappInfo, "name" | "title" | "tabTitle" | "icon">;

export function DesktopName({ initial, primaryColor }: { initial: Names; primaryColor: string }) {
  const router = useRouter();
  const [name, setName] = useState(initial.name);
  const [title, setTitle] = useState(initial.title);
  const [tabTitle, setTabTitle] = useState(initial.tabTitle);
  const [icon, setIcon] = useState(initial.icon);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [original, setOriginal] = useState(initial);
  const dirty = name.trim() !== original.name || title !== original.title || tabTitle.trim() !== original.tabTitle || icon !== original.icon;

  async function handleSave() {
    const next = { name: name.trim(), title, tabTitle: tabTitle.trim(), icon };
    setSaving(true);
    const ok = await save("/api/configuration/webapp", next);
    setSaving(false);
    if (!ok) return;
    toast.success("Webapp settings saved");
    setOriginal(next);
    setName(next.name);
    setTabTitle(next.tabTitle);
    router.refresh();
  }

  return (
    <Form>
      <div className={rowList}>
        <SettingRow label="Site title" description="Shown in the header and login page, and in the browser tab unless a browser tab title is set.">
          <Input value={name} onChange={e => setName(e.target.value)} placeholder={DEFAULT_NAME} maxLength={80} className={rowControl} />
        </SettingRow>
        <SettingRow label="Tagline" description="Optional subtitle under the title.">
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Customer Portal" maxLength={160} className={rowControl} />
        </SettingRow>
        <SettingRow label="Browser tab title" description="Only the text in the browser tab. Leave empty to use the site title and tagline.">
          <Input value={tabTitle} onChange={e => setTabTitle(e.target.value)} placeholder={defaultTabTitle({ name: name || DEFAULT_NAME, title })} maxLength={80} className={rowControl} />
        </SettingRow>
        <SettingRow inline label="Icon" description="Beside the title, in the browser tab and on a phone's home screen.">
          <div className="flex items-center gap-2">
            <BrandMark icon={icon} name={name || DEFAULT_NAME} primaryColor={primaryColor} />
            <Button variant="outline" size="sm" onClick={() => setPicking(true)}>Change</Button>
          </div>
        </SettingRow>
      </div>
      {picking && <IconPickerDialog value={icon} onSelect={setIcon} onClose={() => setPicking(false)} />}
      <div className={formFooter}>
        <Button onClick={handleSave} disabled={!dirty || !name.trim()} loading={saving}>
          Save
        </Button>
      </div>
    </Form>
  );
}
