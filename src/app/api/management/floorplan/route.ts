import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { PLAN_MOST, getFloorplan, planVersion, saveFloorplan } from "@/lib/floorplan/store";
import { floorplan } from "@/lib/floorplan/types";

const body = z.object({ version: z.string().max(50).optional(), from: z.string().max(50).optional(), plan: floorplan });

// Autosave. version: what the page last saved or was opened with; when something else is there now, another window changed it
export async function PUT(req: NextRequest) {
  await requireUser();
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { version, from, plan } = parsed.data;
  if (JSON.stringify(plan).length > PLAN_MOST) return NextResponse.json({ error: "There are too many devices on the floorplan" }, { status: 400 });
  const now = planVersion(await getFloorplan()), next = planVersion(plan);
  // The same as there is: an answer that got lost, sent again
  if (version && version !== now && next !== now) return NextResponse.json({ error: "Changed in another window. Open it again to go on from there" }, { status: 409 });
  if (next !== now) await saveFloorplan(plan, from);
  return NextResponse.json({ ok: true, version: next, savedAt: new Date().toISOString() });
}
