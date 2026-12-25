import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { answer, question } from "@/lib/ai-chat/answer";
import { deleteTalk } from "@/lib/ai-chat/talks";
import { assist, type DashboardNow } from "@/lib/dashboards/assistant";
import { getDashboard } from "@/lib/dashboards/store";
import { layout } from "@/lib/dashboards/types";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => getDashboard(Number((await ctx.params).id));

// As it is in the editor now: a page may be without its name while it is typed
const body = question.extend({ name: z.string().max(100), layout });

export async function POST(req: NextRequest, ctx: Ctx) {
  await requireUser();
  const d = await find(ctx);
  if (!d) return NextResponse.json({ error: "This dashboard was deleted" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { name, layout: l, ...asked } = parsed.data;
  return answer<DashboardNow>(req, "dashboard", d.id, asked, q => assist(q, { name, layout: l }));
}

// Forgets the talk
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await requireUser();
  const d = await find(ctx);
  if (!d) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteTalk("dashboard", d.id);
  return NextResponse.json({ ok: true });
}
