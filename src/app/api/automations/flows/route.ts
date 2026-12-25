import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { flows } from "@/lib/db/schema";
import { numberOf } from "@/lib/numbers";
import { getBaseUrl } from "@/lib/base-url";
import { listFlows, saveFlow } from "@/lib/automations/flows";
import { flowInput, type FlowGraph } from "@/lib/automations/flow-types";
import { reloadFlows } from "@/lib/automations/engine";
import { rememberOrigin } from "@/lib/notifications/push";

export const dynamic = "force-dynamic";

export async function GET() {
  await requireUser();
  return NextResponse.json({ flows: await listFlows() });
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = flowInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const id = await saveFlow(null, { ...parsed.data, graph: parsed.data.graph as FlowGraph });
  await rememberOrigin(getBaseUrl(req));
  await reloadFlows();
  await logAudit({ userEmail: user.email, action: "create", resource: "flow", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ id, number: await numberOf(flows, id) });
}
