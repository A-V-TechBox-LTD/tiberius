import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { getClientIp } from "@/lib/client-ip";
import { getScene, runScene } from "@/lib/automations/scenes";

// Sets every device in the scene; each control goes into its device's history and the audit log as "Scene: … by …"
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const scene = await getScene(Number((await ctx.params).id) || 0);
  if (!scene) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const failed = await runScene(scene, `Scene: ${scene.name} by ${user.email}`, getClientIp(req));
  return NextResponse.json({ ok: failed.length === 0, failed });
}
