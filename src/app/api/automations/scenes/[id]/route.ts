import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { deleteScene, getScene, saveScene } from "@/lib/automations/scenes";
import { sceneInput } from "@/lib/automations/scene-input";

type Ctx = { params: Promise<{ id: string }> };
const find = async (ctx: Ctx) => getScene(Number((await ctx.params).id) || 0);

export async function GET(_req: NextRequest, ctx: Ctx) {
  await requireUser();
  const scene = await find(ctx);
  return scene ? NextResponse.json({ scene }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const scene = await find(ctx);
  if (!scene) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = sceneInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  await saveScene(scene.id, parsed.data);
  await logAudit({ userEmail: user.email, action: "update", resource: "scene", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const scene = await find(ctx);
  if (!scene) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteScene(scene.id);
  await logAudit({ userEmail: user.email, action: "delete", resource: "scene", detail: scene.name, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
