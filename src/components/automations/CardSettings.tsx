"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Segmented } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDateTime } from "@/components/DateTimeProvider";
import { formatTimeOfDay, parseTimeOfDay } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { CARD_TYPES, DAY_NAMES, valueText, type CardType, type Catalog, type DeviceValue } from "@/lib/automations/flow-types";
import { DevicePick } from "@/components/automations/DevicePick";
import { CARD_ICONS, KIND_STYLE, canSet } from "@/components/automations/flow-ui";

type Params = Record<string, unknown>;

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

// A time of day typed in the configured format; one that isn't a time leaves the card unfinished
function ClockInput({ value, onChange, label }: { value: number; onChange: (m: number | undefined) => void; label: string }) {
  const { prefs } = useDateTime();
  const [text, setText] = useState(formatTimeOfDay(value, prefs));
  const parsed = parseTimeOfDay(text);
  return (
    <Input
      aria-label={label} inputMode="text" value={text} aria-invalid={parsed === null || undefined}
      onChange={e => { setText(e.target.value); onChange(parseTimeOfDay(e.target.value) ?? undefined); }}
      onBlur={() => { if (parsed !== null) setText(formatTimeOfDay(parsed, prefs)); }}
      placeholder={prefs.timeFormat === "24h" ? "07:30" : "7:30 AM"}
    />
  );
}

// A number typed freely: kept as typed, passed on while it is a number in range (else undefined, and the card shows as unfinished)
function NumberInput({ value, onChange, label, min = -Infinity, max = Infinity, whole }: { value: number | undefined; onChange: (n: number | undefined) => void; label: string; min?: number; max?: number; whole?: boolean }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const parse = (t: string) => {
    const n = Number(t.trim().replace(",", "."));
    return t.trim() && Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n)) ? n : undefined;
  };
  return (
    <Input aria-label={label} inputMode={min < 0 ? "text" : whole ? "numeric" : "decimal"} value={text} aria-invalid={parse(text) === undefined || undefined}
      onChange={e => { setText(e.target.value); onChange(parse(e.target.value)); }} />
  );
}

// Minutes before or after sunrise or sunset
function SunOffset({ value, onChange }: { value: number; onChange: (offset: number | undefined) => void }) {
  const [side, setSide] = useState<"before" | "after">(value < 0 ? "before" : "after");
  const [minutes, setMinutes] = useState<number | undefined>(Math.abs(value));
  const send = (s: typeof side, m: number | undefined) => onChange(m && s === "before" ? -m : m);
  return (
    <span className="flex items-center gap-2">
      <NumberInput label="Minutes" whole min={0} max={720} value={minutes} onChange={m => { setMinutes(m); send(side, m); }} />
      <span className="shrink-0"><Segmented value={side} options={[{ value: "before", label: "Before" }, { value: "after", label: "After" }]} onChange={s => { setSide(s); send(s, minutes); }} /></span>
    </span>
  );
}

// How long to wait, in the largest unit that gives a whole number
function WaitInput({ seconds, onChange }: { seconds: number; onChange: (seconds: number | undefined) => void }) {
  const [unit, setUnit] = useState(seconds % 3600 === 0 ? 3600 : seconds % 60 === 0 ? 60 : 1);
  const [amount, setAmount] = useState<number | undefined>(seconds / unit);
  const total = (n: number | undefined, u: number) => { const s = n === undefined ? 0 : Math.round(n * u); return s >= 1 && s <= 86_400 ? s : undefined; };
  return (
    <span className="flex items-center gap-2">
      <NumberInput key={unit} label="Wait" min={0} max={86_400 / unit} value={amount} onChange={n => { setAmount(n); onChange(total(n, unit)); }} />
      <Segmented value={String(unit)} options={[{ value: "1", label: "s" }, { value: "60", label: "min" }, { value: "3600", label: "h" }]}
        onChange={u => { setUnit(Number(u)); onChange(total(amount, Number(u))); }} />
    </span>
  );
}

function Days({ value, onChange }: { value: number[]; onChange: (d: number[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
      {DAY_NAMES.map((name, i) => {
        const on = value.includes(i);
        return (
          <button key={name} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter(x => x !== i) : [...value, i].sort())}
            className={cn("rounded-full border px-2.5 py-1 text-xs transition-colors", on ? "border-primary bg-primary text-primary-foreground" : "border-edge text-muted-foreground hover:text-foreground")}>
            {name}
          </button>
        );
      })}
    </div>
  );
}

function Pick<T extends string | number>({ value, options, onChange, placeholder, label }: {
  value: T | undefined; options: { value: T; label: string }[]; onChange: (v: T) => void; placeholder: string; label: string;
}) {
  return (
    <Select value={value === undefined ? "" : String(value)} onValueChange={v => { const o = options.find(x => String(x.value) === v); if (o) onChange(o.value); }}>
      <SelectTrigger aria-label={label} className="w-full"><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>{options.map(o => <SelectItem key={String(o.value)} value={String(o.value)}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

// What to compare a value with: on/off, an option, a number, or a word
function ValueInput({ v, op, value, onChange }: { v: DeviceValue; op: string; value: unknown; onChange: (x: string) => void }) {
  if (op === "above" || op === "below" || (v.kind === "number" && op !== "changes")) {
    return (
      <span className="flex items-center gap-2">
        <Input aria-label="Number" inputMode={/°|dBm/.test(v.unit ?? "") || (v.min ?? 0) < 0 ? "text" : "decimal"} value={String(value ?? "")} onChange={e => onChange(e.target.value)} placeholder={v.value !== null ? `Now ${v.value}` : "0"} />
        {v.unit && <span className="shrink-0 text-sm text-muted-foreground">{v.unit}</span>}
      </span>
    );
  }
  if (v.kind === "switch") return <Segmented value={(value as string) || "on"} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} onChange={onChange} />;
  if (v.kind === "online") return <Segmented value={(value as string) || "online"} options={[{ value: "online", label: "Online" }, { value: "offline", label: "Offline" }]} onChange={onChange} />;
  if (v.kind === "option") return <Pick label="Option" value={value as string | undefined} options={v.options ?? []} onChange={onChange} placeholder="Choose" />;
  if (v.options && (!value || v.options.some(o => o.value === value))) return <Segmented value={(value as string) || v.options[0].value} options={v.options} onChange={onChange} />;
  return <Input aria-label="Value" value={String(value ?? "")} onChange={e => onChange(e.target.value)} placeholder={v.value !== null ? String(v.value) : ""} />;
}

// One card's settings: in the side panel (wide screens) or a sheet (phones)
export function CardSettings({ type, params, catalog, flowId, onChange, onDelete }: {
  type: CardType; params: Params; catalog: Catalog | null; flowId: number;
  onChange: (p: Params) => void; onDelete: () => void;
}) {
  const set = (patch: Params) => onChange({ ...params, ...patch });
  const info = CARD_TYPES[type];
  const Icon = CARD_ICONS[type];
  const devices = catalog?.devices ?? [];
  const device = devices.find(d => d.ref === params.device);
  const value = device?.values.find(v => v.key === params.key);
  const isDevice = type === "device_changes" || type === "device_is" || type === "device_set";
  const valueChoices = (device?.values ?? []).filter(v => type === "device_set" ? canSet(v) : v.kind !== "button");

  const firstWanted = (v?: DeviceValue) => v?.kind === "switch" ? "on" : v?.kind === "online" ? "offline" : v?.options?.[0]?.value ?? "";

  // The value list's choice resets what depends on it
  const pickValue = (key: string) => {
    const v = device?.values.find(x => x.key === key);
    if (type === "device_set") set({ key, value: v?.kind === "switch" ? true : v?.kind === "option" ? v.options?.[0]?.value : v?.kind === "number" ? v.value ?? v.min : undefined });
    else set({ key, op: type === "device_changes" ? (v?.kind === "number" ? "above" : "becomes") : v?.kind === "number" ? "above" : "is", value: firstWanted(v) });
  };

  const ops = type === "device_changes"
    ? [{ value: "becomes", label: "Becomes" }, { value: "changes", label: "Changes" }, ...(value?.kind === "number" ? [{ value: "above", label: "Goes above" }, { value: "below", label: "Goes below" }] : [])]
    : [{ value: "is", label: "Is" }, { value: "is_not", label: "Is not" }, ...(value?.kind === "number" ? [{ value: "above", label: "Above" }, { value: "below", label: "Below" }] : [])];

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <div className="flex items-center gap-2.5">
        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-md", KIND_STYLE[info.kind].badge)}><Icon className="h-4 w-4" /></span>
        <span className="min-w-0">
          <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">{KIND_STYLE[info.kind].title}</span>
          <span className="block truncate font-semibold">{info.label}</span>
        </span>
      </div>

      {isDevice && (
        <>
          <Field label="Device"><DevicePick devices={devices} value={params.device} onChange={ref => onChange({ ...params, device: ref, key: undefined, value: undefined })} filter={type === "device_set" ? d => d.values.some(canSet) : undefined} /></Field>
          {device && (
            <Field label={type === "device_set" ? "Control" : "What"}>
              <Pick label="What" value={params.key as string | undefined} placeholder="Choose" onChange={pickValue}
                options={valueChoices.map(v => ({ value: v.key, label: v.kind === "button" ? `${v.label} (button)` : `${v.label}${v.value !== null && v.kind !== "switch" && v.kind !== "online" ? ` · now ${valueText(v, v.value)}` : ""}` }))} />
            </Field>
          )}
          {value && type !== "device_set" && (
            <>
              <Field label="Condition"><Pick label="Condition" value={params.op as string} options={ops} onChange={op => set({ op, ...(op !== "changes" && !params.value ? { value: firstWanted(value) } : {}) })} placeholder="Choose" /></Field>
              {params.op !== "changes" && <Field label="Value"><ValueInput v={value} op={String(params.op)} value={params.value} onChange={x => set({ value: x })} /></Field>}
            </>
          )}
          {value && type === "device_set" && value.kind === "switch" && (
            <Field label="Turn"><Segmented value={params.value === "toggle" ? "toggle" : params.value ? "on" : "off"} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }, { value: "toggle", label: "Toggle" }]} onChange={x => set({ value: x === "toggle" ? "toggle" : x === "on" })} /></Field>
          )}
          {value && type === "device_set" && value.kind === "option" && (
            <Field label="Option"><Pick label="Option" value={params.value as string | undefined} options={value.options ?? []} onChange={x => set({ value: x })} placeholder="Choose" /></Field>
          )}
          {value && type === "device_set" && value.kind === "number" && (
            <Field label="Value" hint={value.min !== undefined ? `From ${value.min} to ${value.max}${value.unit ? ` ${value.unit}` : ""}` : undefined}>
              <span className="flex items-center gap-2">
                <NumberInput key={`${params.device} ${params.key}`} label="Value" min={value.min} max={value.max} value={params.value as number | undefined} onChange={n => set({ value: n })} />
                {value.unit && <span className="shrink-0 text-sm text-muted-foreground">{value.unit}</span>}
              </span>
            </Field>
          )}
        </>
      )}

      {type === "time" && (
        <>
          <Field label="Time"><ClockInput label="Time" value={Number(params.at ?? 0)} onChange={at => set({ at })} /></Field>
          <Field label="Days" hint="None chosen: every day."><Days value={(params.days as number[]) ?? []} onChange={days => set({ days })} /></Field>
        </>
      )}
      {type === "interval" && (
        <Field label="Every" hint="Minutes, counted from midnight (every 15: at :00, :15, :30, :45).">
          <NumberInput label="Minutes" whole min={1} max={1440} value={params.minutes as number | undefined} onChange={minutes => set({ minutes })} />
        </Field>
      )}
      {type === "sun" && (
        <>
          <Field label="When"><Segmented value={(params.event as string) ?? "sunset"} options={[{ value: "sunrise", label: "Sunrise" }, { value: "sunset", label: "Sunset" }]} onChange={event => set({ event })} /></Field>
          <Field label="Minutes" hint={catalog && !catalog.home ? <span className="text-destructive">Set Home in Location → Zones: the sun&apos;s times are Home&apos;s.</span> : "0: exactly then."}>
            <SunOffset value={Number(params.offset ?? 0)} onChange={offset => set({ offset })} />
          </Field>
        </>
      )}
      {(type === "person_moves" || type === "person_is") && (
        <>
          <Field label="Who">
            <Pick label="Who" value={params.person as number | undefined} options={[{ value: 0, label: "Anyone" }, ...(catalog?.people ?? []).map(x => ({ value: x.id, label: x.name }))]} onChange={person => set({ person })} placeholder="Choose" />
          </Field>
          <Field label="Zone" hint={catalog && !catalog.zones.length ? "No zones yet: add them in Location → Zones." : "Those who use Tiberius on their phone: Location → People."}>
            <Pick label="Zone" value={params.zone as number | undefined} options={(catalog?.zones ?? []).map(z => ({ value: z.id, label: z.name }))} onChange={zone => set({ zone })} placeholder="Choose a zone" />
          </Field>
          {type === "person_moves"
            ? <Field label="When"><Segmented value={(params.event as string) ?? "arrives"} options={[{ value: "arrives", label: "Arrives" }, { value: "leaves", label: "Leaves" }]} onChange={event => set({ event })} /></Field>
            : <Field label="Is"><Segmented value={(params.is as string) ?? "in"} options={params.person ? [{ value: "in", label: "There" }, { value: "out", label: "Not there" }] : [{ value: "in", label: "Anyone there" }, { value: "out", label: "Nobody there" }]} onChange={is => set({ is })} /></Field>}
        </>
      )}
      {(type === "mqtt_message" || type === "mqtt_send") && (
        <>
          {catalog && catalog.brokers.length !== 1 && (
            <Field label="Broker" hint={catalog.brokers.length ? undefined : "No broker yet: add MQTT in Integrations."}>
              <Pick label="Broker" value={params.broker as number | undefined} options={catalog.brokers.map(b => ({ value: b.id, label: b.name }))} onChange={broker => set({ broker })} placeholder="Choose a broker" />
            </Field>
          )}
          <Field label="Topic" hint={type === "mqtt_message" ? "+ stands for any one part, # at the end for all that follow." : undefined}>
            <Input aria-label="Topic" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={String(params.topic ?? "")} maxLength={500} placeholder="home/door" onChange={e => set({ topic: e.target.value, ...(!params.broker && catalog?.brokers.length === 1 ? { broker: catalog.brokers[0].id } : {}) })} />
          </Field>
          <Field label="Message" hint={type === "mqtt_message" ? "Empty: any message." : undefined}>
            <Textarea aria-label="Message" rows={2} autoCapitalize="off" spellCheck={false} value={String(params.payload ?? "")} maxLength={type === "mqtt_send" ? 5000 : 1000} onChange={e => set({ payload: e.target.value })} />
          </Field>
          {type === "mqtt_send" && <Field label="Keep it on the broker" hint="Whoever connects later gets it too."><Segmented value={params.retain ? "yes" : "no"} options={[{ value: "no", label: "No" }, { value: "yes", label: "Yes" }]} onChange={x => set({ retain: x === "yes" })} /></Field>}
        </>
      )}
      {type === "manual" && <p className="text-sm text-muted-foreground">Starts the flow when you press Test, or when another flow starts it.</p>}
      {type === "time_between" && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="From"><ClockInput label="From" value={Number(params.from ?? 0)} onChange={from => set({ from })} /></Field>
          <Field label="To"><ClockInput label="To" value={Number(params.to ?? 0)} onChange={to => set({ to })} /></Field>
        </div>
      )}
      {type === "days" && <Field label="Days"><Days value={(params.days as number[]) ?? []} onChange={days => set({ days })} /></Field>}
      {type === "sun_is" && (
        <Field label="The sun is" hint={catalog && !catalog.home ? <span className="text-destructive">Set Home in Location → Zones first.</span> : undefined}>
          <Segmented value={(params.is as string) ?? "down"} options={[{ value: "up", label: "Up" }, { value: "down", label: "Down" }]} onChange={is => set({ is })} />
        </Field>
      )}
      {type === "area_power" && (
        <>
          <Field label="Area" hint={catalog && !catalog.areas.length ? "No areas yet: add them in Location → Areas." : undefined}>
            <Pick label="Area" value={params.area as number | undefined} options={(catalog?.areas ?? []).map(a => ({ value: a.id, label: a.name }))} onChange={area => set({ area })} placeholder="Choose an area" />
          </Field>
          <Field label="Which"><Segmented value={(params.what as string) ?? "lights"} options={[{ value: "lights", label: "Lights" }, { value: "switches", label: "Switches" }, { value: "all", label: "All" }]} onChange={what => set({ what })} /></Field>
          <Field label="Turn"><Segmented value={params.on ? "on" : "off"} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} onChange={x => set({ on: x === "on" })} /></Field>
        </>
      )}
      {type === "scene" && (
        <Field label="Scene" hint={catalog && !catalog.scenes.length ? "No scenes yet: add them in Automations → Scenes." : undefined}>
          <Pick label="Scene" value={params.scene as number | undefined} options={(catalog?.scenes ?? []).map(s => ({ value: s.id, label: s.name }))} onChange={scene => set({ scene })} placeholder="Choose a scene" />
        </Field>
      )}
      {type === "delay" && (
        <Field label="Wait">
          <WaitInput seconds={Number(params.seconds ?? 60)} onChange={seconds => set({ seconds })} />
        </Field>
      )}
      {(type === "flow_enable" || type === "flow_run") && (
        <Field label="Flow">
          <Pick label="Flow" value={params.flow as number | undefined} placeholder="Choose a flow" onChange={flow => set({ flow })}
            options={[...(type === "flow_enable" ? [{ value: 0, label: "This flow" }] : []), ...(catalog?.flows ?? []).filter(f => f.id !== flowId).map(f => ({ value: f.id, label: f.name }))]} />
        </Field>
      )}
      {type === "flow_enable" && <Field label="Turn"><Segmented value={params.enabled ? "on" : "off"} options={[{ value: "on", label: "On" }, { value: "off", label: "Off" }]} onChange={x => set({ enabled: x === "on" })} /></Field>}
      {type === "notify" && (
        <>
          <Field label="Title" hint="Empty: the app's name."><Input aria-label="Title" value={String(params.title ?? "")} maxLength={100} onChange={e => set({ title: e.target.value })} /></Field>
          <Field label="Message"><Textarea aria-label="Message" rows={3} value={String(params.message ?? "")} maxLength={500} onChange={e => set({ message: e.target.value })} /></Field>
        </>
      )}

      <Button variant="outline" onClick={onDelete} className="self-start text-destructive"><Trash2 className="h-4 w-4 mr-1.5" />Remove Card</Button>
    </div>
  );
}
