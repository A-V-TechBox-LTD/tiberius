import { NextResponse } from "next/server";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { describeError } from "@/lib/errors";
import { shared } from "@/lib/shared";
import { shellyTouch } from "./shelly";
import type { Integration } from "./store";

const point = z.number().int().min(0).max(10_000);
const schema = z.object({ x: point, y: point, toX: point.optional(), toY: point.optional() });

// A touch on a wall display's screen, from the device's page or a wall screen: a tap, or a swipe to (toX, toY), in the
// picture's own pixels. The audit log says who controls it, once per 10 minutes, not every touch
const said = shared("screen touches said", () => new Map<string, number>());
export async function touchScreen(i: Integration | null, device: string, body: unknown, by: string, ip?: string): Promise<Response> {
  if (!i || i.config.provider !== "shelly") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const t = schema.safeParse(body);
  if (!t.success) return NextResponse.json({ error: "Invalid touch" }, { status: 400 });
  try {
    await shellyTouch(i, device, t.data);
  } catch (err) {
    return NextResponse.json({ error: describeError(err) }, { status: 424 });
  }
  const key = `${i.id} ${device} ${by}`;
  if (Date.now() - (said.get(key) ?? 0) > 10 * 60_000) {
    said.set(key, Date.now());
    await logAudit({ userEmail: by, action: "control", resource: "device", detail: `${i.name} · ${device}: Controlled on its screen`, ip });
  }
  return NextResponse.json({ ok: true });
}
