import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { deleteFloorplan, getFloorplan, planVersion, saveFloorplan } from "@/lib/floorplan/store";
import { floorplan, planName } from "@/lib/floorplan/types";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => getFloorplan(Number((await ctx.params).id));
const body = z.object({ version: z.string().max(50).optional(), from: z.string().max(50).optional(), name: planName, plan: floorplan });

// Autosave. version: what the page last saved or was opened with; when something else is there now, another window changed it
export async function PUT(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const was = await find(ctx);
  if (!was) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { version, from, name, plan } = parsed.data;
  const now = planVersion(was.name, was), next = planVersion(name, plan);
  // The same as there is: an answer that got lost, sent again
  if (version && version !== now && next !== now) return NextResponse.json({ error: "Changed in another window. Open it again to go on from there" }, { status: 409 });
  if (next !== now) await saveFloorplan(was.id, name, plan, from);
  if (name !== was.name) await logAudit({ userEmail: user.email, action: "update", resource: "floorplan", detail: `${was.name} → ${name}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true, version: next, savedAt: new Date().toISOString() });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const was = await find(ctx);
  if (!was) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteFloorplan(was.id);
  await logAudit({ userEmail: user.email, action: "delete", resource: "floorplan", detail: was.name, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
