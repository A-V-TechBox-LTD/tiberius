import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { describeError } from "@/lib/errors";
import { loadDevices } from "@/lib/integrations";
import { addMatterDevice, pairingCode, removeMatterDevice, renameMatterDevice } from "@/lib/integrations/matter";
import { getIntegration, type Integration } from "@/lib/integrations/store";

type Ctx = { params: Promise<{ id: string }> };

const name = z.string().trim().max(60), deviceId = z.string().regex(/^[0-9a-f]{10}(-\d{1,5})?$/);

async function handle<T extends z.ZodType>(req: NextRequest, ctx: Ctx, body: T, work: (i: Integration, input: z.infer<T>, audit: (action: string, detail: string) => Promise<void>) => Promise<object>) {
  const user = await requireUser();
  const i = await getIntegration(Number((await ctx.params).id) || 0);
  if (!i || i.config.provider !== "matter") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  try {
    const result = await work(i, parsed.data, (action, detail) => logAudit({ userEmail: user.email, action, resource: "device", detail: `${i.name} · ${detail}`, ip: getClientIp(req) }));
    await loadDevices(i);   // open pages and the hub have it at once
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json({ error: describeError(err) }, { status: 424 });
  }
}

// Pairs a device by its code: the answer comes when it is done, which can take a minute
export const POST = (req: NextRequest, ctx: Ctx) => handle(req, ctx, z.object({ code: z.string().max(200), name }), async (i, input, audit) => {
  const code = pairingCode(input.code);
  if (!code) throw new Error("A pairing code has 11 digits, or starts with MT:");
  const added = await addMatterDevice(i, code, input.name);
  await audit("create", added.name);
  return added;
});

export const PATCH = (req: NextRequest, ctx: Ctx) => handle(req, ctx, z.object({ deviceId, name }), async (i, input, audit) => {
  await renameMatterDevice(i, input.deviceId, input.name);
  await audit("update", input.name || "its own name again");
  return {};
});

export const DELETE = (req: NextRequest, ctx: Ctx) => handle(req, ctx, z.object({ deviceId }), async (i, input, audit) => {
  const told = await removeMatterDevice(i, input.deviceId);
  await audit("delete", input.deviceId);
  return { told };
});
