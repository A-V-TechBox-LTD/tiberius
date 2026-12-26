import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getClientIp } from "@/lib/client-ip";
import { getIntegration } from "@/lib/integrations/store";
import { PLAY_FOUND } from "@/lib/integrations/media";
import { controlDevice } from "@/lib/integrations/control";
import { kioskAllows } from "@/lib/dashboards/allowed";
import { kioskBy, kioskDashboard } from "@/lib/dashboards/kiosk";
import { layoutRefs } from "@/lib/dashboards/types";
import { readDevices } from "@/lib/dashboards/read";

const schema = z.object({
  integrationId: z.number().int().positive(),
  deviceId: z.string().min(1).max(100),
  key: z.string().min(1).max(50),
  value: z.union([z.boolean(), z.string().min(1).max(100), z.number().finite()]).optional(),
  valueLabel: z.string().max(100).optional(),
});

// A control on a wall screen, recorded as done by the dashboard
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const d = await kioskDashboard(ctx.params);
  if (d instanceof NextResponse) return d;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { integrationId, deviceId, key, value, valueLabel } = parsed.data;
  // Only a device the dashboard shows is read at all
  if (!layoutRefs(d.layout, d.plans).some(r => r.integrationId === integrationId && r.deviceId === deviceId)) return NextResponse.json({ error: "Not on this dashboard" }, { status: 403 });
  const i = await getIntegration(integrationId);
  const device = (await readDevices([{ integrationId, deviceId }])).devices[`${integrationId}:${deviceId}`]?.device;
  const control = device?.controls.find(c => c.key === key) ?? (key === PLAY_FOUND && i?.config.provider === "spotify" ? { type: "button" as const, key, label: "Play" } : undefined);
  if (!i || !device || !control) return NextResponse.json({ error: "The device isn't available" }, { status: 404 });
  if (!kioskAllows(d, integrationId, device, control)) return NextResponse.json({ error: "Not on this dashboard" }, { status: 403 });
  try {
    await controlDevice(i, { deviceId, deviceName: device.name, key, label: control.label, value, valueLabel }, kioskBy(d), getClientIp(req));
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
