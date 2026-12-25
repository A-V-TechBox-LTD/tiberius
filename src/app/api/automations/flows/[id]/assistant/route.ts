import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { answer, question } from "@/lib/ai-chat/answer";
import { deleteTalk } from "@/lib/ai-chat/talks";
import { assist, type FlowNow } from "@/lib/automations/assistant";
import { CARD_TYPES, type CardType } from "@/lib/automations/flow-types";
import { getFlow } from "@/lib/automations/flows";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => getFlow(Number((await ctx.params).id) || 0);

// The cards may be unfinished here (the flow is still being built), so their settings aren't checked
const body = question.extend({
  name: z.string().max(100),
  graph: z.object({
    cards: z.array(z.object({ id: z.string().max(40), type: z.enum(Object.keys(CARD_TYPES) as [CardType, ...CardType[]]), params: z.record(z.string(), z.unknown()), x: z.number(), y: z.number() })).max(200),
    wires: z.array(z.object({ from: z.string().max(40), to: z.string().max(40), branch: z.enum(["yes", "no"]).optional() })).max(500),
  }),
});

export async function POST(req: NextRequest, ctx: Ctx) {
  await requireUser();
  const f = await find(ctx);
  if (!f) return NextResponse.json({ error: "This flow was removed" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { name, graph, ...asked } = parsed.data;
  return answer<FlowNow>(req, "flow", f.id, asked, q => assist(q, { name, graph }));
}

// Forgets the talk
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await requireUser();
  const f = await find(ctx);
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteTalk("flow", f.id);
  return NextResponse.json({ ok: true });
}
