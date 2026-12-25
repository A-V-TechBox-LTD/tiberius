import { NextRequest, NextResponse } from "next/server";
import { kioskDashboard } from "@/lib/dashboards/kiosk";
import { seriesOf } from "@/lib/dashboards/samples";
import { entityKey, graphRefs } from "@/lib/dashboards/types";

// Every graph on the dashboard, keyed as the editor's ("entity@hours")
export async function GET(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const items = new Map(d.layout.pages.flatMap(p => p.cards.flatMap(c => graphRefs(c).map(ref => [`${entityKey(ref)}@${c.hours ?? 24}`, { ref, hours: c.hours ?? 24 }] as const))));
  const series: Record<string, [number, number][]> = {};
  await Promise.all([...items].map(async ([key, { ref, hours }]) => { series[key] = await seriesOf(ref, hours); }));
  return NextResponse.json({ series }, { headers: { "Cache-Control": "no-store" } });
}
