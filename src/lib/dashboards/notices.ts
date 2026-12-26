// What a page's button tells about the devices on that page: how many things are wrong or want attention (red), and how
// many lights (amber) and outlets or other switches (blue) are on, and blinds (teal) not closed.
import { attentionOf, faultOf, isLight, isOpenCover, powerSwitchesOf, trackedOf } from "@/lib/integrations/state";
import type { Reading } from "@/lib/integrations/types";
import type { SavedPlan } from "@/lib/floorplan/types";
import { entityAlerting, type DeviceMap } from "./entities";
import { refKey, refsOf, ruleOf, type Page } from "./types";

export interface Notice { kind: "alert" | "light" | "outlet" | "cover"; icon: "alert" | "door" | "motion" | "light" | "outlet" | "cover"; count: number; label: string }

const iconOf = (r: Reading): Notice["icon"] => /door|window|contact|open/i.test(`${r.label} ${r.value}`) ? "door" : /motion|presence|occupan|person/i.test(r.label) ? "motion" : "alert";
const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;

// Each thing once, however many cards show it. A card's alert rule decides: automatic counts everything here, any other
// only what it says, never nothing
export function noticesOf(page: Page, devices: DeviceMap, plans: SavedPlan[] | null): Notice[] {
  const alerts = new Map<string, Notice["icon"]>(), lights = new Set<string>(), outlets = new Set<string>(), covers = new Set<string>();
  for (const card of page.cards) {
    const rule = ruleOf(card);
    if (rule === "never") continue;
    for (const ref of refsOf(card, plans)) {
      const key = refKey(ref), entry = devices[key];
      if (!entry || entry.device.person) continue;
      const d = entry.device;
      if (!d.online) { if (rule === "auto" || rule === "offline") alerts.set(key, "alert"); continue; }
      if (rule === "offline") continue;
      if (rule === "off") { if (entityAlerting(ref, rule, devices)) alerts.set(`${key}|${ref.control ?? ""}`, "alert"); continue; }
      if (rule === "auto" && faultOf(d)) alerts.set(key, "alert");
      const open = isOpenCover(d) && !trackedOf(d).some(r => attentionOf(r));   // a garage door that says so itself is an alert
      if (open) covers.add(key);
      if (!ref.control) for (const r of trackedOf(d)) {
        if ((!ref.reading || ref.reading === r.key) && ((attentionOf(r) && !/^on$/i.test(r.value)) || (rule === "on" && !open && r.quiet && /open/i.test(r.value)))) alerts.set(`${key}|${r.key}`, iconOf(r));
      }
      if (ref.reading || (rule === "auto" && !["light", "switch", "plug"].includes(d.kind))) continue;
      const own = powerSwitchesOf(d), on = ref.control ? d.controls.filter(c => c.type === "switch" && c.key === ref.control && c.on && (rule === "on" || own.includes(c))) : own.filter(c => c.on);
      for (const c of on) (isLight(d, c.label) ? lights : outlets).add(`${key}|${c.key}`);
    }
  }
  const kinds = new Set(alerts.values());
  return [
    { kind: "alert" as const, icon: kinds.size === 1 ? [...kinds][0] : "alert" as const, count: alerts.size, label: many(alerts.size, "alert", "alerts") },
    { kind: "light" as const, icon: "light" as const, count: lights.size, label: many(lights.size, "light on", "lights on") },
    { kind: "outlet" as const, icon: "outlet" as const, count: outlets.size, label: many(outlets.size, "outlet or switch on", "outlets or switches on") },
    { kind: "cover" as const, icon: "cover" as const, count: covers.size, label: many(covers.size, "blind open", "blinds open") },
  ].filter(n => n.count);
}
