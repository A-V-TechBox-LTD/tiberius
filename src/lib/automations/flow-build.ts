// A flow written by the AI, checked against what this Tiberius really has, and laid out on the canvas
import { z } from "zod";
import { CARD_TYPES, PARAMS, numberOf, type CardType, type Catalog, type FlowCard, type FlowGraph, type Wire } from "./flow-types";

const written = z.object({
  name: z.string().trim().min(1).max(100),
  cards: z.array(z.object({ id: z.string().min(1).max(40), type: z.enum(Object.keys(CARD_TYPES) as [CardType, ...CardType[]]), params: z.record(z.string(), z.unknown()).default({}) })).min(1).max(100),
  wires: z.array(z.object({ from: z.string(), to: z.string(), branch: z.enum(["yes", "no"]).optional() })).max(300),
});

type Built = { ok: true; name: string; graph: FlowGraph } | { ok: false; errors: string[] };

// Every mistake at once, in words the AI can act on
export function buildFlow(input: unknown, catalog: Catalog): Built {
  const parsed = written.safeParse(input);
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map(i => `${i.path.join(".") || "flow"}: ${i.message}`) };
  const errors: string[] = [];
  const { name, cards } = parsed.data;
  const ids = new Map(cards.map(c => [c.id, CARD_TYPES[c.type].kind]));
  if (ids.size !== cards.length) errors.push("Every card needs its own id");

  const checked = cards.map(c => {
    const r = PARAMS[c.type].safeParse(c.params);
    if (!r.success) { errors.push(...r.error.issues.map(i => `Card ${c.id} (${c.type}): ${i.path.join(".") || "params"}: ${i.message}`)); return c; }
    const problem = usable(c.type, r.data as Record<string, unknown>, catalog);
    if (problem) errors.push(`Card ${c.id} (${c.type}): ${problem}`);
    return { ...c, params: r.data as Record<string, unknown> };
  });

  const wires: Wire[] = [];
  for (const w of parsed.data.wires) {
    const from = ids.get(w.from), to = ids.get(w.to);
    if (!from || !to) errors.push(`Wire ${w.from} → ${w.to}: no such card`);
    else if (to === "when") errors.push(`Wire ${w.from} → ${w.to}: nothing can lead into a When card`);
    else if (from === "and" && !w.branch) errors.push(`Wire ${w.from} → ${w.to}: a wire from an And card needs branch "yes" or "no"`);
    else if (!wires.some(x => x.from === w.from && x.to === w.to && x.branch === w.branch)) wires.push(from === "and" ? w : { from: w.from, to: w.to });
  }
  if (![...ids.values()].includes("when")) errors.push("The flow needs a When card to start it");
  const reached = new Set(cards.filter(c => ids.get(c.id) === "when").map(c => c.id));
  for (const id of reached) for (const w of wires) if (w.from === id) reached.add(w.to);
  for (const c of cards) if (!reached.has(c.id)) errors.push(`Card ${c.id} (${c.type}): no wire leads to it from a When card`);

  return errors.length ? { ok: false, errors } : { ok: true, name, graph: { cards: place(checked, wires), wires } };
}

// Whether the device, value, scene, area or flow a card names is there and takes what the card asks; null: fine
function usable(type: CardType, p: Record<string, unknown>, catalog: Catalog): string | null {
  switch (type) {
    case "device_changes": case "device_is": case "device_set": {
      const d = catalog.devices.find(x => x.ref === p.device);
      // Its integration doesn't answer now: a card that was there already is kept as it is
      if (!d && catalog.unread.includes(Number(String(p.device).split(":")[0]))) return null;
      if (!d) return `there is no device "${String(p.device)}"`;
      const v = d.values.find(x => x.key === p.key);
      if (!v) return `${d.name} has no value "${String(p.key)}"; it has: ${d.values.map(x => x.key).join(", ")}`;
      const options = () => `one of: ${(v.options ?? []).map(o => `"${o.value}" (${o.label})`).join(", ")}`;
      if (type === "device_set") {
        if (v.kind === "button") { delete p.value; return null; }
        if (v.kind === "switch") return typeof p.value === "boolean" || p.value === "toggle" ? null : 'value must be true, false or "toggle"';
        if (v.kind === "option") return v.options?.some(o => o.value === p.value) ? null : `value must be ${options()}`;
        if (v.kind === "number" && v.scale !== undefined) {
          return typeof p.value === "number" && p.value >= (v.min ?? -Infinity) && p.value <= (v.max ?? Infinity) ? null : `value must be a number from ${v.min} to ${v.max}`;
        }
        return `${v.label} can only be read, not set`;
      }
      if (v.kind === "button") return `${v.label} is a button: it has no state to watch or check`;
      if (p.op === "changes") { delete p.value; return null; }
      if (p.value === undefined || p.value === "") return `op "${String(p.op)}" needs a value`;
      if (p.op === "above" || p.op === "below") return v.kind === "number" && numberOf(p.value) !== null ? null : `op "${p.op}" needs a number, on a number value`;
      if (v.kind === "switch") return p.value === "on" || p.value === "off" ? null : 'value must be "on" or "off"';
      if (v.kind === "online") return p.value === "online" || p.value === "offline" ? null : 'value must be "online" or "offline"';
      if (v.kind === "option") return v.options?.some(o => o.value === p.value) ? null : `value must be ${options()}`;
      return null;
    }
    case "scene": return catalog.scenes.some(s => s.id === p.scene) ? null : `there is no scene ${String(p.scene)}`;
    case "area_power": return catalog.areas.some(a => a.id === p.area) ? null : `there is no area ${String(p.area)}`;
    case "flow_run": return catalog.flows.some(f => f.id === p.flow) ? null : `there is no flow ${String(p.flow)}`;
    case "flow_enable": return !p.flow || catalog.flows.some(f => f.id === p.flow) ? null : `there is no flow ${String(p.flow)}`;
    case "person_moves": case "person_is":
      if (!catalog.zones.some(z => z.id === p.zone)) return `there is no zone ${String(p.zone)}`;
      return !p.person || catalog.people.some(x => x.id === p.person) ? null : `there is no person ${String(p.person)}`;
    case "mqtt_message": case "mqtt_send":
      return catalog.brokers.some(b => b.id === p.broker) ? null : catalog.brokers.length ? `there is no MQTT broker ${String(p.broker)}` : "there is no MQTT integration: the user adds one in Integrations";
    case "sun": case "sun_is": return catalog.home ? null : "Home isn't set, so sunrise and sunset aren't known: ask the user to set it in Location → Zones, or use a time";
    default: return null;
  }
}

const COLUMN = 18 * 16, ROW = 8 * 16;   // on the canvas: a card and the space for its wire

// Left to right by how far a card is from its When card; a card sits level with the middle of what follows it
function place(cards: Omit<FlowCard, "x" | "y">[], wires: Wire[]): FlowCard[] {
  const column = new Map<string, number>();
  const visit = (id: string, depth: number, path: string[]) => {
    if (path.includes(id) || (column.get(id) ?? -1) >= depth) return;   // a loop, or already further right
    column.set(id, depth);
    // Yes above No
    for (const w of wires.filter(x => x.from === id).sort((a, b) => (b.branch ?? "").localeCompare(a.branch ?? ""))) visit(w.to, depth + 1, [...path, id]);
  };
  const starts = cards.filter(c => CARD_TYPES[c.type].kind === "when");
  for (const c of starts) visit(c.id, 0, []);

  const y = new Map<string, number>();
  const free: number[] = [];   // the first free row of each column
  const settle = (id: string): number => {
    const known = y.get(id);
    if (known !== undefined) return known;
    const col = column.get(id) ?? 0;
    y.set(id, free[col] ?? 0);   // while its followers are placed (a loop comes back here)
    const next = wires.filter(w => w.from === id && (column.get(w.to) ?? 0) > col && !y.has(w.to)).sort((a, b) => (b.branch ?? "").localeCompare(a.branch ?? "")).map(w => settle(w.to));
    const row = Math.max(free[col] ?? 0, next.length ? (Math.min(...next) + Math.max(...next)) / 2 : 0);
    y.set(id, row);
    free[col] = row + 1;
    return row;
  };
  for (const c of starts) settle(c.id);
  return cards.map(c => ({ ...c, x: (column.get(c.id) ?? 0) * COLUMN, y: Math.round((y.get(c.id) ?? 0) * ROW) }));
}
