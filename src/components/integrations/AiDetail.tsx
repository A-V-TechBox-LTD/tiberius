"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, ExternalLink, LogIn, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { useDateTime } from "@/components/DateTimeProvider";
import { COMPACT, IntegrationActions } from "@/components/integrations/IntegrationActions";
import { StatusPill } from "@/components/integrations/StatusPill";
import { failed } from "@/components/integrations/device-ui";
import { copyText } from "@/lib/copy";
import { cn } from "@/lib/utils";
import { pageTitle } from "@/lib/ui-conventions";
import { EFFORTS, providerInfo, type AiChoice, type IntegrationDevices, type IntegrationSummary } from "@/lib/integrations/types";

const CHATGPT_USAGE = "https://chatgpt.com/settings/usage";
const CHATGPT_SECURITY = "https://chatgpt.com/#settings/Security";
const CLAUDE_USAGE = "https://claude.ai/settings/usage";
const link = "inline-flex items-center gap-1 font-medium text-brand hover:underline";

// An AI integration (Claude, ChatGPT): the header line of every integration, over one card with the sign-in or, once
// signed in, the model, its effort and who pays. It opens as of the last check (initial) while a new one runs, which takes
// seconds. Claude gives a code to paste here; ChatGPT takes a code shown here
export function AiDetail({ initial }: { initial: IntegrationDevices }) {
  const { formatRecent, formatDate } = useDateTime();
  const router = useRouter();
  const [group, setGroup] = useState(initial);
  const [checked, setChecked] = useState(false);   // since the page opened
  const changes = useRef(0);                       // choices made here: a check that began before one doesn't undo it
  const [checking, setChecking] = useState(false);
  const [again, setAgain] = useState(false);       // Sign In Again was pressed
  const [opened, setOpened] = useState<"sign-in" | "backup" | null>(null);   // Claude: its page was opened for this, the code it shows is asked for
  const [answer, setAnswer] = useState("");
  const [device, setDevice] = useState<{ url: string; code: string } | null>(null);   // ChatGPT: its page and the code to enter there
  const [busy, setBusy] = useState(false);

  const i = group.integration, id = initial.integration.id;
  const openai = i.provider === "openai";
  const models = group.models;

  const load = async () => {
    const before = changes.current;
    const g = await fetch(`/api/management/integrations/${id}/devices`, { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<IntegrationDevices> : null).catch(() => null);
    if (g) setGroup(now => before === changes.current ? g : { ...g, answers: now.answers, integration: { ...g.integration, name: now.integration.name, model: now.integration.model, effort: now.integration.effort } });
    setChecked(true);
    return !!g;
  };
  const onOpen = useEffectEvent(load);
  useEffect(() => { onOpen(); }, []);

  async function check() {
    setChecking(true);
    const ok = await load();
    setChecking(false);
    if (!ok) failed("Couldn't check the connection");
  }

  function signedIn(g: IntegrationDevices) {
    const backup = opened === "backup";
    setGroup(g);
    setAnswer("");
    setOpened(null);
    setDevice(null);
    setAgain(false);
    router.refresh();   // the microphone button needs an AI
    toast.success(backup ? "Backup token added" : `Signed in to ${openai ? "ChatGPT" : "Claude"}`);
  }

  async function removeBackup() {
    if (!confirm(`Remove the backup token? ${i.backup?.used ? "Claude stops until you sign in again. " : ""}Tiberius forgets it; at Claude it runs out on ${formatDate(i.backup!.ends)}.`)) return;
    setBusy(true);
    const res = await fetch(`/api/management/anthropic/backup?id=${i.id}`, { method: "DELETE" }).catch(() => null);
    const json = await res?.json().catch(() => null) as IntegrationDevices & { error?: string } | null;
    setBusy(false);
    if (!res?.ok || !json) failed(json?.error ?? "Couldn't remove it"); else setGroup(json);
  }

  async function finish() {
    setBusy(true);
    const res = await fetch("/api/management/anthropic/finish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: i.id, code: answer.trim(), backup: opened === "backup" }) }).catch(() => null);
    const json = await res?.json().catch(() => null) as IntegrationDevices & { error?: string } | null;
    setBusy(false);
    if (!res?.ok || !json) failed(json?.error ?? "The sign-in didn't complete"); else signedIn(json);
  }

  const signInUrl = `/api/management/openai/sign-in?id=${i.id}`;
  async function getCode() {
    setBusy(true);
    const res = await fetch(signInUrl, { method: "POST" }).catch(() => null);
    const json = await res?.json().catch(() => null) as { url: string; code: string; error?: string } | null;
    setBusy(false);
    if (!res?.ok || !json) failed(json?.error ?? "The sign-in didn't start"); else setDevice(json);
  }

  // Until the code was entered at OpenAI: then this page goes on by itself
  const onSignedIn = useEffectEvent(signedIn);
  useEffect(() => {
    if (!device) return;
    let live = true, timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      const now = await fetch(signInUrl, { cache: "no-store" }).then(r => r.json() as Promise<{ state: string; error?: string }>).catch(() => null);
      if (!live) return;
      if (now?.state === "done") {
        const g = await fetch(`/api/management/integrations/${id}/devices`, { cache: "no-store" }).then(r => r.ok ? r.json() as Promise<IntegrationDevices> : null).catch(() => null);
        if (!live) return;
        if (g) onSignedIn(g); else timer = setTimeout(ask, 2000);
      } else if (now?.state === "failed") { setDevice(null); failed(now.error ?? "The sign-in didn't complete"); }
      else timer = setTimeout(ask, 2000);
    };
    timer = setTimeout(ask, 2000);
    return () => { live = false; clearTimeout(timer); };
  }, [device, signInUrl, id]);

  async function choose(change: { model?: string; effort?: string }) {
    const before = group.integration;
    changes.current++;
    setGroup(g => ({ ...g, integration: { ...g.integration, ...change } }));
    const res = await fetch(`/api/management/integrations/${i.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change) }).catch(() => null);
    const json = await res?.json().catch(() => null) as { integration?: IntegrationSummary; error?: string } | null;
    if (!res?.ok || !json?.integration) { setGroup(g => ({ ...g, integration: { ...g.integration, model: before.model, effort: before.effort } })); failed(json?.error ?? "Couldn't save"); return; }
    setGroup(g => ({ ...g, integration: json.integration! }));
  }

  async function answerChats() {
    setBusy(true);
    const res = await fetch("/api/management/ai-chat", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: i.id }) }).catch(() => null);
    const json = await res?.json().catch(() => null) as { answers?: AiChoice; error?: string } | null;
    setBusy(false);
    if (!res?.ok || !json?.answers) { failed(json?.error ?? "Couldn't save"); return; }
    changes.current++;
    setGroup(g => ({ ...g, answers: json.answers }));
  }

  const meta = [providerInfo(i.provider)?.methods[0].label, i.account, i.checkedAt && `checked ${formatRecent(i.checkedAt)}`].filter(Boolean).join(" · ");
  const signing = !i.signedIn || again;
  const efforts = models?.find(m => m.value === i.model)?.efforts;

  const codeForm = (
    <form onSubmit={e => { e.preventDefault(); if (answer.trim()) finish(); }} className="flex flex-col gap-1.5">
      <label htmlFor="answer" className="text-sm font-medium">Paste the code Claude shows</label>
      <div className="flex gap-2">
        <Input id="answer" value={answer} onChange={e => setAnswer(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} className="min-w-0 flex-1" />
        <Button type="submit" disabled={!answer.trim()} loading={busy} className="shrink-0">Finish</Button>
      </div>
      <p className="text-xs text-muted-foreground">The page asks for Claude Code: that is what Tiberius uses. The first time it can take up to a minute to open.</p>
    </form>
  );

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href="/integrations" className={cn(buttonVariants({ variant: "outline" }), "max-md:hidden")}><ArrowLeft className="h-4 w-4 mr-1.5" />Back</Link>
        <h1 className={cn(pageTitle, "min-w-0 wrap-break-word")}>{i.name}</h1>
        <span className="text-sm text-muted-foreground max-xl:order-last max-xl:w-full"><span className="mr-1.5"><StatusPill status={i.status} /></span>{meta}</span>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {i.signedIn && (
            <>
              <Button variant="outline" onClick={check} loading={checking} aria-label="Check" title="Check" className={COMPACT.button}><RefreshCw className={COMPACT.icon} /><span className={COMPACT.text}>Check</span></Button>
              <Button variant="outline" onClick={() => { setAgain(a => !a); setOpened(null); setAnswer(""); }} aria-label="Sign In Again" aria-pressed={again} title="Sign In Again" className={cn(COMPACT.button, again && "bg-accent")}><LogIn className={COMPACT.icon} /><span className={COMPACT.text}>Sign In Again</span></Button>
            </>
          )}
          <IntegrationActions integration={i} onSaved={g => { changes.current++; setGroup(g); }} />
        </div>
      </div>
      {i.status === "error" && i.statusMessage && <p className="mb-3 text-sm text-destructive">{i.statusMessage}</p>}
      {i.backup?.used && !again && <p className="mb-3 text-sm text-warning">The Claude sign-in has ended. Claude goes on with its backup token: press Sign In Again.</p>}

      <div className="ui-card flex max-w-xl flex-col gap-3 rounded-xl border border-edge bg-card p-4 shadow-xs">
        {signing ? (
          <>
            <p className="text-sm text-muted-foreground">
              {openai ? "Tiberius uses the usage included in your ChatGPT plan, through Codex. No key and no extra bill."
                : "Tiberius uses the usage included in your Claude plan (Pro, Max, Team or Enterprise), through Claude Code. No key and no extra bill."}
            </p>
            {openai ? device ? (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="rounded-lg bg-muted px-3 py-1.5 font-mono text-xl font-semibold tracking-wider">{device.code}</span>
                  <a href={device.url} target="_blank" rel="noopener noreferrer" className={buttonVariants()} onClick={() => { copyText(device.code); }}><Copy className="mr-1.5 h-4 w-4" />Copy and open ChatGPT</a>
                </div>
                <p className="flex items-center gap-2 text-sm"><Spinner className="h-4 w-4" />Enter the code there. This page goes on by itself.</p>
                <p className="text-xs text-muted-foreground">If ChatGPT says codes are turned off, allow device code login once in <a href={CHATGPT_SECURITY} target="_blank" rel="noopener noreferrer" className={link}>ChatGPT → Settings → Security</a>.</p>
              </>
            ) : <div><Button onClick={getCode} loading={busy}>Sign in with ChatGPT</Button></div>
              : <div><a href={`/api/management/anthropic/start?id=${i.id}`} target="_blank" rel="noopener" onClick={() => setOpened("sign-in")} className={buttonVariants()}>Sign in with Claude</a></div>}
            {opened === "sign-in" && codeForm}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4">
              <span className="text-sm font-medium">Model</span>
              {models ? (
                <Select value={i.model} onValueChange={model => choose({ model })}>
                  <SelectTrigger className="w-auto min-w-0" aria-label="Model"><SelectValue /></SelectTrigger>
                  <SelectContent>{models.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}</SelectContent>
                </Select>
              ) : checked ? <span className="text-sm text-muted-foreground">{i.model ?? "Not known"}</span> : <Skeleton className="h-9 w-40" />}
            </div>
            {!!efforts?.length && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-medium">Effort<span className="block text-xs font-normal text-muted-foreground">More effort thinks longer and uses more of your plan.</span></span>
                <Select value={i.effort || "default"} onValueChange={e => choose({ effort: e === "default" ? "" : e })}>
                  <SelectTrigger className="w-auto shrink-0" aria-label="Effort"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">Default</SelectItem>
                    {efforts.map(e => <SelectItem key={e} value={e}>{EFFORTS[e]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span>{openai ? "Using your ChatGPT plan" : `Using your Claude plan${i.signInEnds ? ` · signed in until ${formatDate(i.signInEnds)}` : ""}`}</span>
              <a href={openai ? CHATGPT_USAGE : CLAUDE_USAGE} target="_blank" rel="noopener noreferrer" className={link}>Manage usage <ExternalLink className="h-3 w-3" /></a>
            </div>
            {!openai && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-medium">Backup token<span className="block text-xs font-normal text-muted-foreground">
                  {i.backup ? `${i.backup.used ? "In use" : "Takes over when the sign-in ends"} · good until ${formatDate(i.backup.ends)}` : "Good for a year. Keeps Claude working when the sign-in ends."}
                </span></span>
                {i.backup ? <Button variant="outline" size="sm" onClick={removeBackup} loading={busy} className="shrink-0">Remove</Button>
                  : <a href={`/api/management/anthropic/start?id=${i.id}&for=backup`} target="_blank" rel="noopener" onClick={() => setOpened("backup")} className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0")}>Add</a>}
              </div>
            )}
            {opened === "backup" && codeForm}
            {group.answers && (
              <div className="flex items-center justify-between gap-4">
                <span className="text-sm font-medium">AI chat<span className="block text-xs font-normal text-muted-foreground">
                  {group.answers.id === i.id ? "Answers" : `${group.answers.name} answers`} in <Link href="/flows" className={link}>Flows</Link>, <Link href="/scenes" className={link}>Scenes</Link>, <Link href="/dashboards" className={link}>Dashboards</Link> and <Link href="/floorplans" className={link}>Floorplans</Link>.
                </span></span>
                {group.answers.id !== i.id && <Button variant="outline" size="sm" onClick={answerChats} loading={busy} className="shrink-0">Use {i.name}</Button>}
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
