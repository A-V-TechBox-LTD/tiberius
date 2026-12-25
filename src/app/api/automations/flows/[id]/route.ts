import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { getBaseUrl } from "@/lib/base-url";
import { deleteFlow, flowRuns, getFlow, saveFlow, setFlowEnabled } from "@/lib/automations/flows";
import { flowInput, type FlowGraph } from "@/lib/automations/flow-types";
import { reloadFlows } from "@/lib/automations/engine";
import { rememberOrigin } from "@/lib/notifications/push";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => getFlow(Number((await ctx.params).id) || 0);

export async function GET(_req: NextRequest, ctx: Ctx) {
  await requireUser();
  const f = await find(ctx);
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ flow: f, runs: await flowRuns(f.id) });
}

// `enabled` only when the editor's switch was used: the flow may have been turned off meanwhile (by itself, or from the list)
export async function PUT(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const f = await find(ctx);
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = flowInput.partial({ enabled: true }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  await saveFlow(f.id, { ...parsed.data, graph: parsed.data.graph as FlowGraph });
  await rememberOrigin(getBaseUrl(req));
  await reloadFlows();
  await logAudit({ userEmail: user.email, action: "update", resource: "flow", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ enabled: parsed.data.enabled ?? f.enabled });
}

// On or off from the list
export async function PATCH(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const f = await find(ctx);
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = z.object({ enabled: z.boolean() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await setFlowEnabled(f.id, parsed.data.enabled);
  await reloadFlows();
  await logAudit({ userEmail: user.email, action: "update", resource: "flow", detail: `${f.name}: turned ${parsed.data.enabled ? "on" : "off"}`, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const f = await find(ctx);
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteFlow(f.id);
  await reloadFlows();
  await logAudit({ userEmail: user.email, action: "delete", resource: "flow", detail: f.name, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
