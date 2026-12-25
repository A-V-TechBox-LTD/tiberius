import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { getFlow } from "@/lib/automations/flows";
import { describeError } from "@/lib/errors";
import { testFlow } from "@/lib/automations/engine";

// Test: runs the saved flow now, from its "This flow is started" cards (or every When card), and answers its log; a flow
// that takes longer (a Wait) goes on by itself and answers "running"
const LONGEST = 20_000;
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const f = await getFlow(Number((await ctx.params).id) || 0);
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const run = testFlow(f.id, `Test by ${user.email}`);
  run.catch(err => console.error(`[flows] ${f.name}: test: ${describeError(err)}`));
  await logAudit({ userEmail: user.email, action: "run", resource: "flow", detail: f.name, ip: getClientIp(req) });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const long = new Promise<{ result: "running" }>(r => { timer = setTimeout(() => r({ result: "running" }), LONGEST); });
  return NextResponse.json(await Promise.race([run, long]).finally(() => clearTimeout(timer)));
}
