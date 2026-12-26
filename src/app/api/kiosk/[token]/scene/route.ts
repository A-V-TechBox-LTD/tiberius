import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp } from "@/lib/client-ip";
import { getScene, runScene } from "@/lib/automations/scenes";
import { scenesOf } from "@/lib/dashboards/allowed";
import { kioskBy, kioskDashboard } from "@/lib/dashboards/kiosk";

// A scene button on a wall screen
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const parsed = z.object({ sceneId: z.number().int().positive() }).safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  if (!scenesOf(d).has(parsed.data.sceneId)) return NextResponse.json({ error: "Not on this dashboard" }, { status: 403 });
  const scene = await getScene(parsed.data.sceneId);
  if (!scene) return NextResponse.json({ error: "The scene was removed" }, { status: 404 });
  const failed = await runScene(scene, `Scene: ${scene.name} by ${kioskBy(d)}`, getClientIp(req));
  return NextResponse.json({ ok: true, failed });
}
