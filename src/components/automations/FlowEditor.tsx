"use client";

import "@xyflow/react/dist/style.css";
import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Background, BackgroundVariant, Controls, Handle, Panel, Position, ReactFlow, ReactFlowProvider, addEdge, useReactFlow,
  type Connection, type Edge, type EdgeChangeset, type Node, type NodeChangeset, type NodeProps,
} from "@xyflow/react";
import { ArrowLeft, Check, History, Play, Plus, Save, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useDateTime } from "@/components/DateTimeProvider";
import { pagePanel } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";
import { CARD_TYPES, type CardKind, type CardType, type Catalog, type FlowGraph, type FlowRun, type FlowSummary, type Wire } from "@/lib/automations/flow-types";
import { FLOW_HINT, CARD_ICONS, KIND_STYLE, defaultParams, describe, isComplete } from "@/components/automations/flow-ui";
import type { AiChoice } from "@/lib/integrations/types";
import { AiChat, CHAT_AND_PAGE, CHAT_SIDE, ChatSheet, useAiChat } from "@/components/ai/AiChat";
import type { Said } from "@/lib/ai-chat/types";
import { Pagination } from "@/components/ui/pagination";
import { leaveAnyway, useUnsaved } from "@/lib/use-unsaved";
import { CardSettings } from "@/components/automations/CardSettings";

type CardData = { type: CardType; params: Record<string, unknown> };
type CardNode = Node<CardData, "card">;

const failed = (msg: string) => toast.error(msg, { duration: 15000, closeButton: true });
const kindOf = (t: CardType): CardKind => CARD_TYPES[t].kind;
const newId = () => Math.random().toString(36).slice(2, 10);

// The devices, scenes, areas and flows the cards name (read once when the editor opens)
const CatalogContext = createContext<Catalog | null>(null);
const EditingContext = createContext<string | null>(null);

// One card on the canvas: its kind as a coloured badge, what it does in one sentence. And cards have a Yes and a No output.
const CardNodeView = memo(function CardNodeView({ id, data, selected: picked }: NodeProps<CardNode>) {
  const selected = useContext(EditingContext) === id || picked;
  const { prefs } = useDateTime();
  const catalog = useContext(CatalogContext);
  const kind = kindOf(data.type);
  const style = KIND_STYLE[kind];
  const Icon = CARD_ICONS[data.type];
  const complete = isComplete(data, catalog);
  return (
    <div className={cn("w-[15rem] rounded-xl border-2 bg-card text-card-foreground shadow-sm transition-shadow", style.ring, selected && "shadow-lg ring-2 ring-ring", !complete && "border-dashed border-destructive/70")}>
      {kind !== "when" && <Handle type="target" position={Position.Left} className={cn("!h-3 !w-3 !border-2 !border-card", style.dot)} />}
      <div className="flex items-center gap-2 px-3 pt-2.5">
        <span className={cn("rounded px-1.5 py-0.5 text-[0.625rem] font-bold uppercase tracking-wider", style.badge)}>{style.title}</span>
        <Icon className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="min-w-0 truncate text-xs text-muted-foreground">{CARD_TYPES[data.type].label}</span>
      </div>
      <p className={cn("px-3 pt-1 pb-2.5 text-sm font-medium leading-snug", !complete && "text-destructive")}>{describe(data, catalog, prefs)}</p>
      {kind === "and" ? (
        <>
          <Handle id="yes" type="source" position={Position.Right} style={{ top: "35%" }} className="!h-3 !w-3 !border-2 !border-card !bg-emerald-600" />
          <Handle id="no" type="source" position={Position.Right} style={{ top: "75%" }} className="!h-3 !w-3 !border-2 !border-card !bg-destructive" />
          <span aria-hidden className="pointer-events-none absolute -right-5 top-[35%] -translate-y-1/2 text-emerald-600"><Check className="h-3 w-3" /></span>
          <span aria-hidden className="pointer-events-none absolute -right-5 top-[75%] -translate-y-1/2 text-destructive"><X className="h-3 w-3" /></span>
        </>
      ) : <Handle type="source" position={Position.Right} className={cn("!h-3 !w-3 !border-2 !border-card", style.dot)} />}
    </div>
  );
});
const NODE_TYPES = { card: CardNodeView };

const edgeStyle = (branch?: "yes" | "no") => ({
  stroke: branch === "yes" ? "var(--color-success, #059669)" : branch === "no" ? "var(--color-destructive)" : "var(--color-muted-foreground)",
  strokeWidth: 2,
});
const toEdge = (w: Wire): Edge => ({ id: `${w.from}-${w.branch ?? "out"}-${w.to}`, source: w.from, target: w.to, sourceHandle: w.branch ?? null, style: edgeStyle(w.branch) });

const RUN_SIZES = [10, 25, 50];   // the last 50 are kept

interface FlowPageProps { initial: FlowSummary; initialRuns: FlowRun[]; said: Said[]; ais: AiChoice[] }

// `version`: what is saved, as the page read it. Read again (Back, Forward, a pull down) with something newer saved, the
// editor starts again from that, except over changes that aren't saved yet
export function FlowEditor({ version, ...props }: FlowPageProps & { version: string }) {
  const [dirty, setDirty] = useState(false);
  const [read, setRead] = useState(version);
  const [shown, setShown] = useState({ version, props });
  if (version !== read) {
    setRead(version);
    if (!dirty) setShown({ version, props });
  }
  useUnsaved(dirty);
  return <ReactFlowProvider key={shown.version}><Editor {...shown.props} dirty={dirty} setDirty={setDirty} /></ReactFlowProvider>;
}

// Automations → a flow: one header line (Back, name, On, Runs, Test, Save) over the canvas. Cards are added from the +
// button (joined to the selected card) or, with an AI integration connected, by asking in the chat on the left, edited in the side panel (phones: a sheet), joined by dragging from an output.
function Editor({ initial, initialRuns, said, ais, dirty, setDirty }: FlowPageProps & { dirty: boolean; setDirty: (dirty: boolean) => void }) {
  const router = useRouter();
  const flow = useReactFlow<CardNode, Edge>();
  const [name, setName] = useState(initial.name);
  const [enabled, setEnabled] = useState(initial.enabled);
  const switched = useRef(false);   // the switch was used here: only then does Save send it
  const edits = useRef(0);          // a change made while saving isn't saved yet
  const edited = useCallback(() => { edits.current++; setDirty(true); }, [setDirty]);
  const [nodes, setNodes] = useState<CardNode[]>(() => initial.graph.cards.map(c => ({ id: c.id, type: "card", position: { x: c.x, y: c.y }, data: { type: c.type, params: c.params } })));
  const [edges, setEdges] = useState<Edge[]>(() => initial.graph.wires.map(toEdge));
  // React Flow hands over a changeset it reuses: applied at once to the latest cards and wires (applied later, a
  // selection or a move could be lost)
  const latest = useRef({ nodes, edges });
  const updateNodes = (f: (list: CardNode[]) => CardNode[]) => { latest.current.nodes = f(latest.current.nodes); setNodes(latest.current.nodes); };
  const updateEdges = (f: (list: Edge[]) => Edge[]) => { latest.current.edges = f(latest.current.edges); setEdges(latest.current.edges); };
  const onNodesChange = useCallback((changes: NodeChangeset<CardNode>) => {
    const next = changes.applyTo(latest.current.nodes);
    latest.current.nodes = next;
    setNodes(next);
    if (changes.getByType("position").some(c => !c.dragging) || changes.getByType("remove").length) edited();
  }, [edited]);
  const onEdgesChange = useCallback((changes: EdgeChangeset<Edge>) => {
    const next = changes.applyTo(latest.current.edges);
    latest.current.edges = next;
    setEdges(next);
    if (changes.getByType("remove").length) edited();
  }, [edited]);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [runsOpen, setRunsOpen] = useState(false);
  const [runs, setRuns] = useState(initialRuns);
  const [runsShown, setRunsShown] = useState({ page: 1, size: RUN_SIZES[0] as number });
  const runPages = Math.max(1, Math.ceil(runs.length / runsShown.size));
  // Wide screens: settings beside the canvas; phones: a sheet, and cards stay readable (pan to see the rest)
  const [wide, setWide] = useState(() => typeof window === "undefined" || matchMedia("(min-width: 64rem)").matches);
  const [chatOpen, setChatOpen] = useState(wide && ais.length > 0 && said.length > 0);   // a talk goes on where it was
  const canvas = useRef<HTMLDivElement>(null);
  const start = useRef({ x: 0, y: 0 });
  const moved = useRef(false);   // a pan, not a click
  const fitOptions = useMemo(() => ({ maxZoom: 1, minZoom: wide ? 0.25 : 0.6, padding: "6%" as const }), [wide]);
  const fitRef = useRef(fitOptions);
  useEffect(() => { fitRef.current = fitOptions; }, [fitOptions]);
  const { formatRecent } = useDateTime();

  useEffect(() => {
    const media = matchMedia("(min-width: 64rem)");
    const update = () => setWide(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    let again: ReturnType<typeof setTimeout> | undefined, gone = false, told = false, tries = 0;
    const read = () => fetch("/api/automations/flows/catalog", { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null).then((c: Catalog | null) => {
      if (gone) return;
      if (!c) {
        if (!told) failed("The devices couldn't be read. Trying again…");
        told = true;
        again = setTimeout(read, 10_000);
        return;
      }
      setCatalog(c);
      // An integration that didn't answer yet may do so in a moment
      if (c.unread.length && tries < 4) again = setTimeout(read, 10_000);
      if (tries++) return;
      // The cards' sentences change size once the names are known: fit again
      requestAnimationFrame(() => requestAnimationFrame(() => flow.fitView(fitRef.current)));
    });
    read();
    return () => { gone = true; clearTimeout(again); };
  }, [flow]);

  // The card being edited: chosen by a click on it (or by adding it); a click on the empty canvas closes it
  const [editing, setEditing] = useState<string | null>(null);
  const selected = nodes.find(n => n.id === editing) ?? null;
  const select = (id: string) => setEditing(id);
  const deselect = () => setEditing(null);
  const [removing, setRemoving] = useState(false), [deleting, setDeleting] = useState(false);

  const onConnect = useCallback((c: Connection) => {
    const next = addEdge({ ...c, id: `${c.source}-${c.sourceHandle ?? "out"}-${c.target}`, style: edgeStyle((c.sourceHandle as "yes" | "no" | null) ?? undefined) }, latest.current.edges);
    latest.current.edges = next;
    setEdges(next);
    edited();
  }, [edited]);

  // Nothing leads into a When card; a card doesn't lead to itself
  const isValidConnection = useCallback((c: Connection | Edge) => {
    const target = nodes.find(n => n.id === c.target);
    return !!target && c.source !== c.target && kindOf(target.data.type) !== "when";
  }, [nodes]);

  function add(type: CardType) {
    setPicking(false);
    const rect = canvas.current?.getBoundingClientRect();
    const from = selected;
    // Right of the selected card (else in view), moved down until it doesn't cover another card
    const position = from
      ? { x: from.position.x + 18 * 16, y: from.position.y }
      : flow.screenToFlowPosition({ x: (rect?.left ?? 0) + (rect?.width ?? 0) / 2 - 7 * 16, y: (rect?.top ?? 0) + (rect?.height ?? 0) / 3 });
    while (nodes.some(n => Math.abs(n.position.x - position.x) < 16 * 16 && Math.abs(n.position.y - position.y) < 6 * 16)) position.y += 7 * 16;
    const id = newId();
    updateNodes(list => [...list, { id, type: "card", position, data: { type, params: defaultParams(type) } }]);
    select(id);
    // Joined to the selected card (an And card's Yes output) when that makes sense
    if (from && kindOf(type) !== "when") {
      const branch = kindOf(from.data.type) === "and" ? "yes" as const : undefined;
      updateEdges(list => [...list, toEdge({ from: from.id, to: id, branch })]);
    }
    edited();
  }

  function updateParams(id: string, params: Record<string, unknown>) {
    updateNodes(list => list.map(n => n.id === id ? { ...n, data: { ...n.data, params } } : n));
    edited();
  }

  function remove(id: string) {
    updateNodes(list => list.filter(n => n.id !== id));
    updateEdges(list => list.filter(e => e.source !== id && e.target !== id));
    edited();
  }

  function graph(): FlowGraph {
    return {
      cards: nodes.map(n => ({ id: n.id, type: n.data.type, params: n.data.params, x: Math.round(n.position.x), y: Math.round(n.position.y) })),
      wires: edges.map(e => ({ from: e.source, to: e.target, ...(e.sourceHandle === "yes" || e.sourceHandle === "no" ? { branch: e.sourceHandle } : {}) })),
    };
  }

  const refit = useCallback(() => { requestAnimationFrame(() => requestAnimationFrame(() => flow.fitView({ ...fitRef.current, duration: 300 }))); }, [flow]);
  // The AI's flow (or the one before it, on Undo) takes the canvas; saving it stays with the person
  const showFlow = useCallback((f: { name: string; graph: FlowGraph }) => {
    latest.current = { nodes: f.graph.cards.map(c => ({ id: c.id, type: "card", position: { x: c.x, y: c.y }, data: { type: c.type, params: c.params } })), edges: f.graph.wires.map(toEdge) };
    setNodes(latest.current.nodes);
    setEdges(latest.current.edges);
    setName(f.name);
    setEditing(null);
    edited();
    refit();
  }, [refit, edited]);
  const chat = useAiChat({ url: `/api/automations/flows/${initial.id}`, said, ais, now: () => ({ name, graph: graph() }), onResult: showFlow });

  async function save(quiet = false) {
    const incomplete = nodes.find(n => !isComplete(n.data, catalog));
    if (incomplete) {
      select(incomplete.id);
      failed(`${CARD_TYPES[incomplete.data.type].label}: finish its settings first`);
      return false;
    }
    setSaving(true);
    const sent = edits.current;
    const res = await fetch(`/api/automations/flows/${initial.id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim() || initial.name, ...(switched.current ? { enabled } : {}), graph: graph() }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) { failed((await res?.json().catch(() => null))?.error ?? "Couldn't save the flow"); return false; }
    const saved = await res.json().catch(() => null) as { enabled?: boolean } | null;
    if (edits.current === sent) {
      setDirty(false);
      switched.current = false;
      if (saved?.enabled !== undefined) setEnabled(saved.enabled);
    }
    if (!quiet) toast.success("Flow saved");
    return true;
  }

  async function test() {
    if (dirty && !await save(true)) return;
    setTesting(true);
    const res = await fetch(`/api/automations/flows/${initial.id}/run`, { method: "POST" }).catch(() => null);
    const json = await res?.json().catch(() => null) as { result?: FlowRun["result"] | "running"; detail?: string } | null;
    setTesting(false);
    if (!res?.ok || !json?.result) { failed("The flow couldn't be started"); return; }
    if (json.result === "running") { toast.success("Test: still running", { description: "It goes on by itself. When it is done, Runs shows how it went." }); return; }
    if (json.result === "failed") failed(`Test: ${json.detail}`);
    else toast.success(json.result === "ok" ? "Test: done" : "Test: stopped (no action ran)", { description: json.detail });
    await readRuns();
  }

  async function readRuns() {
    const r = await fetch(`/api/automations/flows/${initial.id}/runs`, { cache: "no-store" }).then(x => x.ok ? x.json() : null).catch(() => null) as { runs?: FlowRun[] } | null;
    if (r?.runs) setRuns(r.runs);
  }

  async function removeFlow() {
    setDeleting(true);
    const res = await fetch(`/api/automations/flows/${initial.id}`, { method: "DELETE" }).catch(() => null);
    setDeleting(false);
    if (!res?.ok) { failed("Couldn't delete the flow"); return; }
    toast.success(`Deleted ${name}`);
    setDirty(false);
    router.push("/user/automations/flows");
  }

  const back = () => {
    if (dirty && !leaveAnyway()) return;
    setDirty(false);
    router.push("/user/automations/flows");
  };

  const settings = selected && (
    <CardSettings key={selected.id} type={selected.data.type} params={selected.data.params} catalog={catalog} flowId={initial.id}
      onChange={p => updateParams(selected.id, p)} onDelete={() => remove(selected.id)} />
  );
  // Five actions beside the name: icons until a large screen
  const headerIcon = "max-lg:h-9 max-lg:w-9 max-lg:px-0 max-md:h-9 max-md:w-9 max-md:px-0";   // max-md too: Button has its own sizes there
  const pickerGroups = useMemo(() => (["when", "and", "then"] as CardKind[]).map(kind => ({ kind, types: (Object.keys(CARD_TYPES) as CardType[]).filter(t => CARD_TYPES[t].kind === kind && (catalog?.brokers.length || !t.startsWith("mqtt_"))) })), [catalog]);

  return (
    <CatalogContext.Provider value={catalog}>
    <EditingContext.Provider value={editing}>
    <div className={CHAT_AND_PAGE}>
    {wide && chatOpen && <AiChat chat={chat} className={CHAT_SIDE} />}
    <div className={cn(pagePanel, "flex h-[calc(100dvh-8.75rem-env(safe-area-inset-top))] flex-col max-md:min-h-[24rem]")}>
      {/* One line: Back, name with its switch (as on its card), AI, Delete, Runs, Test, Save (phones: icons; the shell's back button is in the title bar) */}
      <div className="flex flex-wrap items-center gap-2 px-4 pt-1 pb-3 md:px-8 md:pt-6">
        <Button variant="outline" onClick={back} className="max-md:hidden"><ArrowLeft className="h-4 w-4 mr-1.5" />Back</Button>
        <div className="relative min-w-0 flex-1 basis-40 max-sm:basis-full md:max-w-[24rem]">
          <Input aria-label="Flow name" value={name} maxLength={100} onChange={e => { setName(e.target.value); edited(); }}
            className="h-9 border-transparent bg-transparent pl-3 pr-14 text-lg font-semibold shadow-none hover:border-edge focus-visible:border-edge" />
          <Switch checked={enabled} onCheckedChange={v => { switched.current = true; setEnabled(v); edited(); }} aria-label="Flow on" title={enabled ? "On" : "Off"} className="absolute right-2.5 top-1/2 -translate-y-1/2" />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {ais.length > 0 && <Button variant="outline" onClick={() => { setChatOpen(o => !o); if (wide) refit(); }} aria-label="AI" aria-pressed={chatOpen} className={cn(headerIcon, chatOpen && "bg-accent")}><Sparkles className="h-4 w-4 text-brand lg:mr-1.5" /><span className="max-lg:hidden">AI</span></Button>}
          <Button variant="outline" onClick={() => setRemoving(true)} aria-label="Delete" className={cn("text-destructive hover:text-destructive", headerIcon)}><Trash2 className="h-4 w-4 lg:mr-1.5" /><span className="max-lg:hidden">Delete</span></Button>
          <Button variant="outline" onClick={() => { setRunsShown(x => ({ ...x, page: 1 })); setRunsOpen(true); readRuns(); }} aria-label="Runs" className={headerIcon}><History className="h-4 w-4 lg:mr-1.5" /><span className="max-lg:hidden">Runs</span></Button>
          <Button variant="outline" onClick={test} loading={testing} aria-label="Test" className={headerIcon}><Play className="h-4 w-4 lg:mr-1.5" /><span className="max-lg:hidden">Test</span></Button>
          <Button onClick={() => save()} loading={saving} disabled={!dirty} aria-label="Save" className={headerIcon}><Save className="h-4 w-4 lg:mr-1.5" /><span className="max-lg:hidden">Save</span></Button>
        </div>
      </div>

      <ConfirmDialog open={removing} onOpenChange={setRemoving} title={`Delete ${name}?`} description="Its cards and runs are deleted. This can't be undone." action="Delete Flow" busy={deleting} onConfirm={removeFlow} />

      <div ref={canvas} className="relative min-h-0 flex-1 border-t border-edge bg-muted/30"
        // A card reached with Tab opens like a pressed one
        onKeyDownCapture={e => { const card = e.target as HTMLElement; if ((e.key === "Enter" || e.key === " ") && card.classList.contains("react-flow__node") && card.dataset.id) select(card.dataset.id); }}
        onPointerUpCapture={e => { if ((e.target as HTMLElement).classList.contains("react-flow__pane") && !moved.current) deselect(); }}
        onPointerDownCapture={e => { start.current = { x: e.clientX, y: e.clientY }; moved.current = false; }}
        onPointerMoveCapture={e => { if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > 6) moved.current = true; }}>
        <ReactFlow<CardNode, Edge>
          className="[--xy-background-color:transparent]"   // its own is black in dark mode: the panel stays the same behind it
          nodes={nodes} edges={edges} nodeTypes={NODE_TYPES}
          onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
          onNodeClick={(_, n) => select(n.id)}
          onConnect={onConnect} isValidConnection={isValidConnection}
          deleteKeyCode={["Backspace", "Delete"]}
          fitView fitViewOptions={fitOptions} minZoom={0.25} maxZoom={1.5}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
          <Controls showInteractive={false} position="bottom-right" />
          <Panel position="bottom-left">
            <Button onClick={() => setPicking(true)} className="rounded-full shadow-md"><Plus className="h-4 w-4 mr-1.5" />Add Card</Button>
          </Panel>
          {!nodes.length && (
            <Panel position="top-center"><p className="ui-float rounded-md bg-popover px-3 py-1.5 text-sm text-muted-foreground shadow-xs">Add a When card to start.</p></Panel>
          )}
        </ReactFlow>

        {/* Wide screens: the selected card's settings beside the canvas */}
        {wide && selected && (
          <aside className="ui-float absolute inset-y-0 right-0 z-10 w-[min(22rem,100%)] overflow-y-auto border-l border-edge bg-popover p-4 shadow-lg">
            <button type="button" onClick={deselect} aria-label="Close" className="absolute right-3 top-3 rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"><X className="h-4 w-4" /></button>
            {settings}
          </aside>
        )}
      </div>

      {/* Phones and narrow windows: the chat as a sheet; the cards appear on the canvas behind it */}
      <ChatSheet open={!wide && chatOpen} onOpenChange={setChatOpen} chat={chat} hint={FLOW_HINT} />

      {/* Phones and narrow windows: the settings as a sheet */}
      <Dialog open={!wide && !!selected} onOpenChange={o => { if (!o) deselect(); }}>
        <DialogContent>
          <DialogHeader className="sr-only"><DialogTitle>Card settings</DialogTitle><DialogDescription>What the card does</DialogDescription></DialogHeader>
          {settings}
          <DialogFooter><Button onClick={deselect}>Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={picking} onOpenChange={setPicking}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Card</DialogTitle>
            <DialogDescription>{selected ? `Joined after “${CARD_TYPES[selected.data.type].label}”.` : "When starts a flow, And checks, Then acts."}</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-[60dvh] flex-col gap-4 overflow-y-auto">
            {pickerGroups.map(g => (
              <div key={g.kind}>
                <p className="mb-1.5 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <span className={cn("rounded px-1.5 py-0.5 text-[0.625rem] font-bold", KIND_STYLE[g.kind].badge)}>{KIND_STYLE[g.kind].title}</span>
                </p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {g.types.map(t => {
                    const Icon = CARD_ICONS[t];
                    return (
                      <button key={t} type="button" onClick={() => add(t)} className="flex min-w-0 items-start gap-2.5 rounded-lg border border-edge p-2.5 text-left transition-colors hover:bg-accent">
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">{CARD_TYPES[t].label}</span>
                          <span className="block text-xs text-muted-foreground">{CARD_TYPES[t].hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={runsOpen} onOpenChange={setRunsOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Runs</DialogTitle>
            <DialogDescription>{runs.length > 1 ? `The last ${runs.length} runs of ${name}, newest first.` : runs.length ? `The last run of ${name}.` : name}</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-[60dvh] flex-col gap-2 overflow-y-auto">
            {runs.length ? runs.slice((runsShown.page - 1) * runsShown.size, runsShown.page * runsShown.size).map(r => (
              <div key={r.id} className="rounded-lg border border-edge px-3 py-2">
                <div className="flex items-center gap-2 text-sm">
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", r.result === "ok" ? "bg-success/15 text-success" : r.result === "failed" ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground")}>
                    {r.result === "ok" ? "Done" : r.result === "failed" ? "Failed" : "Stopped"}
                  </span>
                  <span className="min-w-0 flex-1 wrap-break-word font-medium">{r.trigger}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatRecent(r.at)}</span>
                </div>
                <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground wrap-anywhere">{r.detail}</p>
              </div>
            )) : <p className="text-sm text-muted-foreground">It hasn&apos;t run yet. Test runs it now.</p>}
          </div>
          {runs.length > RUN_SIZES[0] && (
            <Pagination sizes={RUN_SIZES} page={runsShown.page} pages={runPages} pageSize={runsShown.size}
              onPage={page => setRunsShown(x => ({ ...x, page }))} onPageSize={size => setRunsShown({ page: 1, size })} />
          )}
          <DialogFooter>
            <Button onClick={() => setRunsOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </div>
    </EditingContext.Provider>
    </CatalogContext.Provider>
  );
}
