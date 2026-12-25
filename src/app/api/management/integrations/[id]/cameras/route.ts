import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { loadDevices } from "@/lib/integrations";
import { changeCamera, removeCamera } from "@/lib/integrations/cameras";
import { restart } from "@/lib/integrations/hub";
import { buildCamera, cameraInput } from "@/lib/integrations/input";
import { cameraProblem } from "@/lib/integrations/rtsp";
import { getIntegration } from "@/lib/integrations/store";

type Ctx = { params: Promise<{ id: string }> };

// One camera of the Camera integration (?camera=): what its form starts from, a change, its removal. Adding one is
// POST /api/management/integrations, which makes the integration with the first
async function find(req: NextRequest, ctx: Ctx) {
  const i = await getIntegration(Number((await ctx.params).id) || 0);
  const camera = i?.config.provider === "rtsp" ? i.config.cameras.find(c => c.id === req.nextUrl.searchParams.get("camera")) : undefined;
  return i && camera ? { i, camera } : null;
}
const gone = () => NextResponse.json({ error: "Not found" }, { status: 404 });

export async function GET(req: NextRequest, ctx: Ctx) {
  await requireUser();
  const f = await find(req, ctx);
  if (!f) return gone();
  const { name, url, username, password } = f.camera;
  return NextResponse.json({ name, url, username, hasPassword: !!password });
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const f = await find(req, ctx);
  if (!f) return gone();
  const parsed = cameraInput.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const camera = buildCamera(parsed.data, f.camera);
  if (typeof camera === "string") return NextResponse.json({ error: camera }, { status: 400 });
  await changeCamera(f.i.id, f.camera.id, () => ({ id: f.camera.id, ...camera }));
  await logAudit({ userEmail: user.email, action: "update", resource: "device", detail: `${f.i.name} · ${camera.name}`, ip: getClientIp(req) });
  restart(f.i.id);
  await loadDevices((await getIntegration(f.i.id))!);
  return NextResponse.json({ ok: true, error: cameraProblem(f.i.id, f.camera.id) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const f = await find(req, ctx);
  if (!f) return gone();
  await removeCamera(f.i, f.camera.id);
  await logAudit({ userEmail: user.email, action: "delete", resource: "device", detail: `${f.i.name} · ${f.camera.name}`, ip: getClientIp(req) });
  restart(f.i.id);
  await loadDevices((await getIntegration(f.i.id))!);
  return NextResponse.json({ ok: true });
}
