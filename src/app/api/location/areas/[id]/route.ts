import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { deleteArea, listAreas, setDevicesArea, updateArea } from "@/lib/location/areas";
import { areaInput } from "@/lib/location/area-types";

type Ctx = { params: Promise<{ id: string }> };
async function find(ctx: Ctx) {
  const id = Number((await ctx.params).id);
  return (await listAreas()).find(a => a.id === id) ?? null;
}

const ref = z.object({ integrationId: z.number().int().positive(), deviceId: z.string().min(1).max(100) });
// Name and icon, and/or the area's devices (the exact list: devices left out leave the area, devices added leave their old one)
const schema = areaInput.partial().extend({ devices: z.array(ref).max(1000).optional() });

export async function PUT(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const area = await find(ctx);
  if (!area) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  const { name, icon, devices } = parsed.data;
  if (name || icon) await updateArea(area.id, { ...(name ? { name } : {}), ...(icon ? { icon } : {}) });
  if (devices) {
    const keep = new Set(devices.map(d => `${d.integrationId}:${d.deviceId}`));
    const out = area.devices.filter(k => !keep.has(k)).map(k => ({ integrationId: Number(k.slice(0, k.indexOf(":"))), deviceId: k.slice(k.indexOf(":") + 1) }));
    await setDevicesArea(out, null);
    await setDevicesArea(devices.filter(d => !area.devices.includes(`${d.integrationId}:${d.deviceId}`)), area.id);
  }
  await logAudit({ userEmail: user.email, action: "update", resource: "area", detail: `${name ?? area.name}${devices ? `: ${devices.length} device${devices.length === 1 ? "" : "s"}` : ""}`, ip: getClientIp(req) });
  return NextResponse.json({ area: await find(ctx) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const area = await find(ctx);
  if (!area) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await deleteArea(area.id);
  await logAudit({ userEmail: user.email, action: "delete", resource: "area", detail: area.name, ip: getClientIp(req) });
  return NextResponse.json({ ok: true });
}
