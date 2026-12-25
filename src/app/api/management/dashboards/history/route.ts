import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { seriesOf } from "@/lib/dashboards/samples";
import { entityKey, entityRef } from "@/lib/dashboards/types";

// The editor's graphs: each entity's values over the last hours
export async function POST(req: NextRequest) {
  await requireUser();
  const parsed = z.object({ items: z.array(z.object({ ref: entityRef, hours: z.number().int().min(1).max(168) })).max(60) }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const series: Record<string, [number, number][]> = {};
  await Promise.all(parsed.data.items.map(async ({ ref, hours }) => { series[`${entityKey(ref)}@${hours}`] = await seriesOf(ref, hours); }));
  return NextResponse.json({ series });
}
