import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { answer, question } from "@/lib/ai-chat/answer";
import { deleteTalk } from "@/lib/ai-chat/talks";
import { assistScene } from "@/lib/automations/scene-assistant";
import type { SceneNow } from "@/lib/automations/scene-build";
import { sceneInput } from "@/lib/automations/scene-input";
import { getScene } from "@/lib/automations/scenes";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => getScene(Number((await ctx.params).id) || 0);

// The name may be empty here: the scene is still being built
const body = question.extend({ ...sceneInput.shape, name: z.string().max(100) });

export async function POST(req: NextRequest, ctx: Ctx) {
  await requireUser();
  const scene = await find(ctx);
  if (!scene) return NextResponse.json({ error: "This scene was removed" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { name, icon, actions, ...asked } = parsed.data;
  return answer<SceneNow>(req, "scene", scene.id, asked, q => assistScene(q, { name, icon, actions }));
}

// Forgets the talk
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  await requireUser();
  const scene = await find(ctx);
  if (!scene) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteTalk("scene", scene.id);
  return NextResponse.json({ ok: true });
}
