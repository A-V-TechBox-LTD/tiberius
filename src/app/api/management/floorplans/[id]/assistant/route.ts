import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { answer, question } from "@/lib/ai-chat/answer";
import { deleteTalk } from "@/lib/ai-chat/talks";
import { assist, type HomeNow } from "@/lib/floorplan/assistant";
import { home } from "@/lib/floorplan/home";
import { getFloorplan } from "@/lib/floorplan/store";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => getFloorplan(Number((await ctx.params).id));

const image = z.number().int().positive().optional();
const body = question.extend({ home: home.optional(), sketch: image, picture: image });

export async function POST(req: NextRequest, ctx: Ctx) {
  await requireUser();
  const plan = await find(ctx);
  if (!plan) return NextResponse.json({ error: "This floorplan was removed" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { home, sketch, picture, ...asked } = parsed.data;
  return answer<HomeNow>(req, "floorplan", plan.id, asked, q => assist(q, plan.id, { home, sketch, picture }));
}

// Forgets the talk
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await requireUser();
  const plan = await find(ctx);
  if (!plan) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteTalk("floorplan", plan.id);
  return NextResponse.json({ ok: true });
}
