import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { scenes } from "@/lib/db/schema";
import { numberOf } from "@/lib/numbers";
import { listScenes, saveScene } from "@/lib/automations/scenes";
import { sceneInput } from "@/lib/automations/scene-input";

export async function GET() {
  await requireUser();
  return NextResponse.json({ scenes: await listScenes() });
}

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = sceneInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const id = await saveScene(null, parsed.data);
  await logAudit({ userEmail: user.email, action: "create", resource: "scene", detail: parsed.data.name, ip: getClientIp(req) });
  return NextResponse.json({ id, number: await numberOf(scenes, id) });
}
