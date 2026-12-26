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
import { EnvBadge } from "@/components/ui/EnvBadge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DATE_FORMATS, formatDate, formatDateTime, type DateFormat, type DateTimePrefs, type TimeFormat } from "@/lib/datetime";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { LoadFailed, useLoad } from "@/components/ui/load";
import { save } from "@/lib/instant-save";

// Configuration → Settings → Branding and Timezone from md: a form each, with its own Save (a phone saves each change at once:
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

export function DesktopBranding({ initial }: { initial: string }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [original, setOriginal] = useState(initial);

  async function handleSave() {
    setSaving(true);
    const ok = await save("/api/configuration/webapp", { title });
    setSaving(false);
    if (!ok) return;
    toast.success("Branding saved");
    setOriginal(title);
    router.refresh();
  }

  return (
    <Form>
      <div className={rowList}>
        <SettingRow label="Tagline" description="Optional. Under the name in the menu, and after it in the browser tab.">
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Customer Portal" maxLength={160} className={rowControl} />
        </SettingRow>
      </div>
      <div className={formFooter}>
        <Button onClick={handleSave} disabled={title === original} loading={saving}>
          Save
        </Button>
      </div>
    </Form>
  );
}
