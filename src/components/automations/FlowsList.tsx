"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/empty-state";
import { useDateTime } from "@/components/DateTimeProvider";
import { pageTitle, pageWrapper, cardGrid } from "@/lib/ui-conventions";
import { useServerState } from "@/lib/use-server-state";
import { cn } from "@/lib/utils";
import { CARD_TYPES, type FlowSummary } from "@/lib/automations/flow-types";
import { CARD_ICONS, KIND_STYLE } from "@/components/automations/flow-ui";

const failed = (msg: string) => toast.error(msg, { duration: 15000, closeButton: true });

// A new flow starts with one card: "This flow is started" (Test runs it straight away)
async function create(name: string) {
  const res = await fetch("/api/automations/flows", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, enabled: true, graph: { cards: [{ id: "start", type: "manual", params: {}, x: 0, y: 0 }], wires: [] } }),
  }).catch(() => null);
  const json = await res?.json().catch(() => null) as { id?: number; number?: number; error?: string } | null;
  if (!res?.ok || !json?.number) { failed(json?.error ?? "Couldn't add the flow"); return null; }
  return json.number;
}

// Automations → Flows: one line with the title and Add Flow, and one card per flow (on or off in place, what starts it, its
// last run), as many per row as fit. The AI chat is in the flow itself (its AI button), not here
export function FlowsList({ flows: initial }: { flows: FlowSummary[] }) {
  const router = useRouter();
  const [flows, setFlows] = useServerState(initial);
  const [adding, setAdding] = useState(false);
  const { formatRecent } = useDateTime();

  async function add() {
    setAdding(true);
    const number = await create(`Flow ${flows.length + 1}`);
    if (number) router.push(`/user/automations/flows/${number}`); else setAdding(false);
  }

  async function toggle(f: FlowSummary, enabled: boolean) {
    setFlows(list => list.map(x => x.id === f.id ? { ...x, enabled } : x));
    const res = await fetch(`/api/automations/flows/${f.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled }) }).catch(() => null);
    if (!res?.ok) { failed(`${f.name}: couldn't turn it ${enabled ? "on" : "off"}`); setFlows(list => list.map(x => x.id === f.id ? { ...x, enabled: !enabled } : x)); }
  }

  const on = flows.filter(f => f.enabled).length;
  return (
    <div className={pageWrapper}>
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className={pageTitle}>Flows</h1>
        {flows.length > 0 && <span className="text-sm text-muted-foreground">{flows.length} flow{flows.length === 1 ? "" : "s"} · {on} on</span>}
        <Button onClick={add} loading={adding} aria-label="Add Flow" className="ml-auto max-sm:h-9 max-sm:w-9 max-sm:px-0">
          <Plus className="h-4 w-4 sm:mr-1.5" /><span className="max-sm:hidden">Add Flow</span>
        </Button>
      </div>
      {flows.length ? (
        <div className={cardGrid}>
          {flows.map(f => {
            const whens = f.graph.cards.filter(c => CARD_TYPES[c.type].kind === "when");
            const thens = f.graph.cards.filter(c => CARD_TYPES[c.type].kind === "then").length;
            return (
              <div key={f.id} className={cn("ui-card relative flex min-w-0 flex-col gap-2 rounded-xl border border-edge bg-card px-3 py-2.5 shadow-xs transition-colors hover:bg-accent/40", !f.enabled && "opacity-75")}>
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-brand"><Workflow className="h-4 w-4" /></span>
                  <span className="min-w-0 flex-1">
                    <Link href={`/user/automations/flows/${f.number}`} className="block wrap-break-word font-medium after:absolute after:inset-0 after:rounded-xl">{f.name}</Link>
                    <span className="block wrap-break-word text-xs text-muted-foreground">
                      {f.lastRunAt ? <>Ran {formatRecent(f.lastRunAt)}{f.lastResult === "failed" ? <span className="text-destructive"> · failed</span> : f.lastResult === "stopped" ? " · stopped" : ""}</> : "Never ran"}
                      {` · ${thens} action${thens === 1 ? "" : "s"}`}
                    </span>
                  </span>
                  <Switch className="relative z-10" checked={f.enabled} onCheckedChange={v => toggle(f, v)} aria-label={`${f.name}: on`} />
                </div>
                {whens.length > 0 && (
                  <div className="flex min-w-0 flex-wrap gap-1.5">
                    {whens.slice(0, 3).map(c => {
                      const Icon = CARD_ICONS[c.type];
                      return (
                        <span key={c.id} className="inline-flex min-w-0 items-center gap-1 rounded-full border border-edge px-2 py-0.5 text-xs text-muted-foreground">
                          <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 rounded-full", KIND_STYLE.when.badge)} />
                          <Icon className="h-3 w-3 shrink-0" /><span className="wrap-break-word">{CARD_TYPES[c.type].label}</span>
                        </span>
                      );
                    })}
                    {whens.length > 3 && <span className="text-xs text-muted-foreground">+{whens.length - 3}</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon={Workflow} title="No flows yet" description="A flow does something when something happens: when a door opens, at sunset, every morning." action={<Button onClick={add} loading={adding}><Plus className="h-4 w-4 mr-1.5" />Add Flow</Button>} />
      )}
    </div>
  );
}
