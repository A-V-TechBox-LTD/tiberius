"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, RefreshCw, Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDateTime } from "@/components/DateTimeProvider";
import { COMPACT, IntegrationActions } from "@/components/integrations/IntegrationActions";
import { StatusPill } from "@/components/integrations/StatusPill";
import { failed } from "@/components/integrations/device-ui";
import { SPOKEN, type IntegrationDevices } from "@/lib/integrations/types";
import { cn } from "@/lib/utils";
import { pageTitle } from "@/lib/ui-conventions";

const count = new Intl.NumberFormat("en");
const NONE = "none";   // a list can't have an empty value
const link = "inline-flex items-center gap-1 font-medium text-brand hover:underline";
const language = (code: string) => new Intl.DisplayNames("en", { type: "language" }).of(code) ?? code;
const LANGUAGES = SPOKEN.map(code => ({ value: code as string, label: language(code) })).sort((a, b) => a.label.localeCompare(b.label));

function Row({ label, hint, children }: { label: string; hint: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 max-sm:flex-col max-sm:items-stretch max-sm:gap-1.5">
      <span className="min-w-0 text-sm font-medium">{label}<span className="block text-xs font-normal text-muted-foreground">{hint}</span></span>
      <span className="flex min-w-0 shrink-0 items-center gap-2 sm:max-w-[60%]">{children}</span>
    </div>
  );
}
function Choice({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  const chosen = options.find(o => o.value === value);   // "Alice - Clear, Engaging Educator" is only Alice once chosen
  return (
    <Select value={value || NONE} onValueChange={v => onChange(v === NONE ? "" : v)}>
      <SelectTrigger className="min-w-0 flex-1 sm:w-auto" aria-label={label}><SelectValue>{chosen?.label.split(" - ")[0]}</SelectValue></SelectTrigger>
      <SelectContent>{options.map(o => <SelectItem key={o.value} value={o.value || NONE}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

// ElevenLabs: who thinks, how it sounds and in which language, and how much of the month is used. It opens as of the last
// check while a new one runs
export function ElevenLabsDetail({ initial }: { initial: IntegrationDevices }) {
  const { formatRecent, formatDate } = useDateTime();
  const router = useRouter();
  const [group, setGroup] = useState(initial);
  const [checking, setChecking] = useState(false);
  const [playing, setPlaying] = useState(false);
  const changes = useRef(0);          // choices made here: a check that began before one doesn't undo it
  const sample = useRef<HTMLAudioElement | null>(null);
  const i = group.integration, id = initial.integration.id, speech = group.speech;

  const load = async () => {
    const before = changes.current, g = await fetch(`/api/management/integrations/${id}/devices`, { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<IntegrationDevices> : null).catch(() => null);
    if (g && before === changes.current) setGroup(g);
    return !!g;
  };
  const onOpen = useEffectEvent(load);
  useEffect(() => { onOpen(); return () => sample.current?.pause(); }, []);

  async function check() {
    setChecking(true);
    if (!await load()) failed("Couldn't check the connection");
    setChecking(false);
  }

  async function choose(change: { voice?: string; language?: string; answers?: string }) {
    const before = group.integration, mine = ++changes.current;
    sample.current?.pause();
    setGroup(g => ({ ...g, integration: { ...g.integration, ...change } }));
    const res = await fetch(`/api/management/integrations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }).catch(() => null);
    const json = await res?.json().catch(() => null) as IntegrationDevices & { error?: string } | null;
    if (mine !== changes.current) return;
    if (res?.ok && json) { setGroup(json); return; }
    setGroup(g => ({ ...g, integration: before }));
    failed(json?.error ?? "Couldn't save");
  }

  function hearIt() {
    if (playing) { sample.current?.pause(); return; }
    const a = sample.current = new Audio(`/api/management/elevenlabs/sample?id=${id}&voice=${encodeURIComponent(i.voice ?? "")}`);
    a.onpause = a.onended = () => setPlaying(false);
    setPlaying(true);
    a.play().catch(() => { setPlaying(false); failed("The sample couldn't be played"); });
  }

  const usage = speech?.usage, thinks = speech?.ais ?? [];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href="/integrations" className={cn(buttonVariants({ variant: "outline" }), "max-md:hidden")}><ArrowLeft className="h-4 w-4 mr-1.5" />Back</Link>
        <h1 className={cn(pageTitle, "min-w-0 wrap-break-word")}>{i.name}</h1>
        <span className="text-sm text-muted-foreground max-xl:order-last max-xl:w-full"><span className="mr-1.5"><StatusPill status={i.status} /></span>API key{i.checkedAt ? ` · checked ${formatRecent(i.checkedAt)}` : ""}</span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button variant="outline" onClick={check} loading={checking} aria-label="Check" title="Check" className={COMPACT.button}><RefreshCw className={COMPACT.icon} /><span className={COMPACT.text}>Check</span></Button>
          <IntegrationActions integration={i} onSaved={g => { changes.current++; setGroup(g); router.refresh(); }} />
        </div>
      </div>
      {i.status === "error" && i.statusMessage && <p className="mb-3 text-sm text-destructive">{i.statusMessage}</p>}
      {speech && !thinks.length && <p className="mb-3 text-sm text-warning">Something has to think too: connect <Link href="/integrations" className="font-medium underline">Anthropic or OpenAI</Link>. The microphone button comes then.</p>}

      <div className="ui-card flex max-w-xl flex-col gap-4 rounded-xl border border-edge bg-card p-4 shadow-xs">
        <p className="text-sm text-muted-foreground">Press the microphone, in the bar at the bottom of a phone and beside the search on a computer, and say what you want.</p>
        {thinks.length > 0 && (
          <Row label="Who thinks" hint="A smaller model answers sooner.">
            <Choice label="Who thinks" value={thinks.some(a => a.value === i.answers) ? i.answers! : ""} onChange={answers => choose({ answers })} options={[{ value: "", label: "The AI of the chats" }, ...thinks]} />
          </Row>
        )}
        <Row label="Voice" hint="Reads the answers aloud.">
          <Choice label="Voice" value={i.voice ?? ""} onChange={voice => choose({ voice })} options={[{ value: "", label: "None, only on the screen" }, ...speech?.voices ?? []]} />
          {speech?.voices.find(v => v.value === i.voice)?.sample && <Button size="icon" variant="outline" onClick={hearIt} aria-label={playing ? "Stop the sample" : "Play a sample"} title={playing ? "Stop the sample" : "Play a sample"} className="shrink-0">{playing ? <Square className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}</Button>}
        </Row>
        <Row label="Language" hint="What you speak.">
          <Choice label="Language" value={i.language ?? ""} onChange={l => choose({ language: l })} options={[{ value: "", label: "Any" }, ...LANGUAGES]} />
        </Row>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span>{usage ? `${count.format(usage.used)} of ${count.format(usage.of)} credits used${usage.renews ? ` · renews on ${formatDate(usage.renews)}` : ""}` : "Uses your ElevenLabs account"}</span>
          <a href="https://elevenlabs.io/app/usage" target="_blank" rel="noopener noreferrer" className={link}>Manage usage <ExternalLink className="h-3 w-3" /></a>
        </div>
      </div>
    </>
  );
}
