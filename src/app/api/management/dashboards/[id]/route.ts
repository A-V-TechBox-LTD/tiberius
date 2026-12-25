import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { deleteDashboard, getDashboard, saveDashboard, versionOf } from "@/lib/dashboards/store";
import { gridLayout } from "@/lib/dashboards/types";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => getDashboard(Number((await ctx.params).id));

// Autosave (name, layout); only renaming is audited, not every move of a card. version: what
// the editor last saved or was opened with; when something else is there now, another window changed it
const body = z.object({ version: z.string().max(50).optional(), name: z.string().trim().min(1).max(100).optional(), layout: gridLayout.optional() });

export async function PUT(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const d = await find(ctx);
  if (!d) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { version, name, layout: l } = parsed.data;
  const now = versionOf(d.name, d.layout), next = versionOf(name ?? d.name, l ?? d.layout);
  // The same as there is: an answer that got lost, sent again
  if (version && version !== now && next !== now) return NextResponse.json({ error: "Changed in another window. Open it again to go on from there" }, { status: 409 });
  if (next !== now) await saveDashboard(d.id, { name, layout: l });
  if (name && name !== d.name) await logAudit({ userEmail: user.email, action: "update", resource: "dashboard", detail: `${d.name} → ${name}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true, version: next, savedAt: new Date().toISOString() });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const d = await find(ctx);
  if (!d) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteDashboard(d.id);
  await logAudit({ userEmail: user.email, action: "delete", resource: "dashboard", detail: d.name, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
