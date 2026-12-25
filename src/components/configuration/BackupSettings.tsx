"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, FileJson, House, MapPin, MonitorSmartphone, Palette, Upload, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Pack } from "@/components/Pack";
import { SettingsHeader } from "@/components/configuration/SettingsHeader";
import { Button } from "@/components/ui/button";
import { buttonVariants } from "@/components/ui/button-variants";
import { EmptyState } from "@/components/ui/empty-state";
import { Segmented } from "@/components/ui/segmented";
import { useDateTime } from "@/components/DateTimeProvider";
import { KINDS, KIND_NAMES, type Kind, type Preview, type PreviewItem, type Taken } from "@/lib/transfer/file";
import { listTitle, rowCard } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

const ICONS: Record<Kind, React.ElementType> = { zones: MapPin, areas: House, scenes: Palette, flows: Workflow, dashboards: MonitorSmartphone };
type Row = { id: number; name: string } & Partial<Pick<PreviewItem, "there" | "lost">>;
type Lists = Record<Kind, Row[]>;
const keyOf = (k: Kind, id: number) => `${k}:${id}`;
const failed = (text: string) => { toast.error(text, { duration: 15000, closeButton: true }); };
const allOf = (lists: Lists, which: (r: Row) => boolean = () => true) => new Set(KINDS.flatMap(k => lists[k].filter(which).map(r => keyOf(k, r.id))));
const takenOf = (lists: Lists, ticked: Set<string>) => Object.fromEntries(KINDS.map(k => [k, lists[k].filter(r => ticked.has(keyOf(k, r.id))).map(r => r.id)])) as Taken;
const items = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

// Without the pictures, which the server needs only for the import itself
const light = (file: unknown) => file && typeof file === "object" && "images" in file ? { ...file, images: undefined } : file;
async function send(body: object) {
  const res = await fetch("/api/management/transfer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const json = await res?.json().catch(() => null);
  if (res?.ok) return json;
  failed(json?.error ?? "Tiberius didn't answer");
  return null;
}

// Configuration → Settings → Backup: the zones, areas, scenes, flows and dashboards in one file, and from such a file into
// another Tiberius. Both show the same lists to choose from
export function BackupSettings({ items: here, admin }: { items: Lists; admin: boolean }) {
  const router = useRouter();
  const { formatDateTime } = useDateTime();
  const [side, setSide] = useState<"export" | "import">(KINDS.some(k => here[k].length) ? "export" : "import");
  const [without, setWithout] = useState(new Set<string>());   // left out of the export: anything new is in it by itself
  const [file, setFile] = useState<{ name: string; content: unknown; preview: Preview } | null>(null);
  const [into, setInto] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  const some = KINDS.some(k => here[k].length);
  const all = allOf(here), out = new Set([...all].filter(k => !without.has(k)));
  const chosen = takenOf(here, out), count = KINDS.reduce((n, k) => n + chosen[k].length, 0);
  const found = file?.preview.items, taking = found ? takenOf(found, into) : null, taken = taking ? KINDS.reduce((n, k) => n + taking[k].length, 0) : 0;

  async function open(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    let content: unknown = null;
    try { content = JSON.parse(await f.text()); } catch { /* said below */ }
    const preview = content === null ? failed("This isn't a file exported from Tiberius") : await send({ file: light(content) }) as Preview | null;
    setBusy(false);
    if (!preview) return;
    setFile({ name: f.name, content, preview });
    setInto(allOf(preview.items, r => !r.there));   // what is here already is replaced only when it is ticked
  }

  async function run() {
    if (!file || !taking) return;
    setBusy(true);
    const done = await send({ file: file.content, take: taking }) as { imported: number; replaced: number; off: string[] } | null;
    setBusy(false);
    if (!done) return;
    toast.success(`${items(done.imported)} imported${done.replaced ? `, ${done.replaced} replaced` : ""}`);
    if (done.off.length) toast.warning(`Turned off, as something they use isn't here: ${done.off.join(", ")}`, { duration: 30000, closeButton: true });
    setFile(null);
    router.refresh();
  }

  return (
    <div className="flex min-h-full flex-col"
      onDragOver={e => { if (side === "import" && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={e => { if (side !== "import") return; e.preventDefault(); setOver(false); void open(e.dataTransfer.files[0]); }}>
      <SettingsHeader admin={admin} tab="Backup">
        <Segmented value={side} onChange={setSide} options={[{ value: "export", label: "Export" }, { value: "import", label: "Import" }]} />
        <p className="min-w-0 flex-1 basis-32 text-sm wrap-break-word text-muted-foreground lg:basis-0">
          {side === "export" ? "Without passwords or tokens" : file ? <>{file.name}{file.preview.exported && !Number.isNaN(Date.parse(file.preview.exported)) && ` · exported ${formatDateTime(file.preview.exported)}`}</> : "From a file exported here or in another Tiberius"}
        </p>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {side === "export" ? some && (count
            ? <a href={`/api/management/transfer/file?${KINDS.filter(k => chosen[k].length).map(k => `${k}=${chosen[k].join(",")}`).join("&")}`} download="tiberius.json" className={buttonVariants()}><Download className="mr-1.5 h-4 w-4" />Export {items(count)}</a>
            : <Button disabled><Download className="mr-1.5 h-4 w-4" />Export</Button>
          ) : file && (
            <>
              <Button variant="outline" onClick={() => setFile(null)} disabled={busy}>Cancel</Button>
              <Button onClick={run} loading={busy} disabled={!taken}><Upload className="mr-1.5 h-4 w-4" />Import{taken ? ` ${items(taken)}` : ""}</Button>
            </>
          )}
        </div>
      </SettingsHeader>
      <input ref={picker} type="file" accept=".json,application/json" hidden onChange={e => { void open(e.target.files?.[0]); e.target.value = ""; }} />

      {side === "export" ? some ? <Lists lists={here} ticked={out} onChange={s => setWithout(new Set([...all].filter(k => !s.has(k))))} />
        : <EmptyState icon={Download} title="Nothing to export yet" description="Your dashboards, flows, scenes, areas and zones will be here." />
      : !file ? (
        <div className={cn("rounded-xl transition-shadow", over && "ring-2 ring-primary")}>
          <EmptyState icon={FileJson} title="Choose an exported file" description="You see what is in it before anything changes. Add your integrations first: their devices are then found by themselves." action={<Button onClick={() => picker.current?.click()} loading={busy}><Upload className="mr-1.5 h-4 w-4" />Choose File</Button>} />
        </div>
      ) : (
        <>
          {file.preview.integrations.length > 0 && <p className="mb-3 text-sm text-warning">Not here: {file.preview.integrations.map(i => same(i.name, i.provider) ? i.name : `${i.name} (${i.provider})`).join(", ")}. Add {file.preview.integrations.length === 1 ? "it" : "them"} in Integrations first, or what uses {file.preview.integrations.length === 1 ? "it" : "them"} stays without its devices.</p>}
          {file.preview.bad.length > 0 && <p className="mb-3 text-sm text-destructive">Couldn&apos;t be read: {file.preview.bad.join(", ")}</p>}
          {KINDS.some(k => file.preview.items[k].length) ? <Lists lists={file.preview.items} ticked={into} onChange={setInto} /> : <EmptyState icon={FileJson} title="The file is empty" />}
        </>
      )}
    </div>
  );
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

// A card per kind, each thing with its tick; the title's tick is for all of them
function Lists({ lists, ticked, onChange }: { lists: Lists; ticked: Set<string>; onChange: (s: Set<string>) => void }) {
  const flip = (keys: string[], on: boolean) => { const next = new Set(ticked); for (const k of keys) if (on) next.add(k); else next.delete(k); onChange(next); };
  return (
    <Pack steady className="gap-3" cards={KINDS.filter(k => lists[k].length).map(k => {
      const Icon = ICONS[k], keys = lists[k].map(r => keyOf(k, r.id)), on = keys.filter(x => ticked.has(x)).length;
      return { key: k, node: (
        <section aria-label={KIND_NAMES[k]} className={rowCard}>
          <label className={cn(listTitle, "cursor-pointer gap-3 py-2 text-sm")}>
            <input type="checkbox" checked={on === keys.length} ref={el => { if (el) el.indeterminate = on > 0 && on < keys.length; }} onChange={() => flip(keys, on < keys.length)} aria-label={`All ${KIND_NAMES[k].toLowerCase()}`} className="h-4 w-4 shrink-0 accent-[var(--color-primary)]" />
            <Icon aria-hidden className="h-4 w-4 shrink-0 text-brand" /><h2 className="min-w-0 flex-1">{KIND_NAMES[k]}</h2>
            <span className="text-xs font-normal text-muted-foreground tabular-nums">{on} of {keys.length}</span>
          </label>
          <div className="divide-y">
            {lists[k].map(r => {
              const at = keyOf(k, r.id), checked = ticked.has(at);
              return (
                <label key={r.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 transition-colors hover:bg-accent/50 max-md:min-h-11">
                  <input type="checkbox" checked={checked} onChange={() => flip([at], !checked)} className="h-4 w-4 shrink-0 accent-[var(--color-primary)]" />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block wrap-break-word">{r.name}</span>
                    {!!r.lost?.length && <span className="block text-xs wrap-break-word text-warning">Not here: {r.lost.slice(0, 4).join(", ")}{r.lost.length > 4 ? ` and ${r.lost.length - 4} more` : ""}</span>}
                  </span>
                  {r.there !== undefined && <span className={cn("shrink-0 text-xs", !r.there ? "text-success" : checked ? "text-warning" : "text-muted-foreground")}>{!r.there ? "New" : checked ? "Replaces yours" : "Already here"}</span>}
                </label>
              );
            })}
          </div>
        </section>
      ) };
    })} />
  );
}
