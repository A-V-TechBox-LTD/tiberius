import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { describeError } from "@/lib/errors";
import { getIntegration, updateIntegration, type BroadlinkConfig } from "@/lib/integrations/store";
import { addButton, buttonKey, buttonsOf, learnBroadlinkCode, removeButton } from "@/lib/integrations/broadlink";

type Ctx = { params: Promise<{ id: string }> };

async function remote(ctx: Ctx) {
  const i = await getIntegration(Number((await ctx.params).id) || 0);
  return i && i.config.provider === "broadlink" ? { ...i, config: i.config } : null;
}

const listed = (c: BroadlinkConfig, host: string) => buttonsOf(c, host).map(b => ({ key: buttonKey(b.id), name: b.name }));

const body = z.object({ deviceId: z.string().min(1).max(255), name: z.string().trim().min(1).max(60) });

// Learns a button from a physical remote (the request waits up to 25 s) and saves it under the given name, on the
// remote at deviceId (its address). Answers with that remote's buttons.
export async function POST(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const i = await remote(ctx);
  if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Enter a name for the button" }, { status: 400 });
  const { deviceId: host, name } = parsed.data;
  if (!i.config.hosts.includes(host)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const buttons = buttonsOf(i.config, host);
  if (buttons.some(c => c.name.toLowerCase() === name.toLowerCase())) return NextResponse.json({ error: "A button with this name already exists" }, { status: 400 });
  if (buttons.length >= 100) return NextResponse.json({ error: "A remote holds at most 100 buttons" }, { status: 400 });
  let code: string;
  try {
    code = await learnBroadlinkCode(host);
  } catch (err) {
    return NextResponse.json({ error: describeError(err) }, { status: 400 });
  }
  const now = await remote(ctx);   // as it is after the wait: something else may have been saved meanwhile
  if (!now?.config.hosts.includes(host)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (buttonsOf(now.config, host).some(c => c.name.toLowerCase() === name.toLowerCase())) return NextResponse.json({ error: "A button with this name already exists" }, { status: 400 });
  const config = { provider: "broadlink" as const, ...addButton(now.config, host, name, code) };
  await updateIntegration(i.id, { config });
  await logAudit({ userEmail: user.email, action: "create", resource: "device.command", detail: `${i.name} · ${host}: ${name}`, ip: getClientIp(req) });
  return NextResponse.json({ buttons: listed(config, host) });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const user = await requireUser();
  const i = await remote(ctx);
  if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { deviceId: host, name } = parsed.data;
  const button = buttonsOf(i.config, host).find(b => b.name === name);
  if (!button) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const config = { provider: "broadlink" as const, ...removeButton(i.config, host, button.id) };
  await updateIntegration(i.id, { config });
  await logAudit({ userEmail: user.email, action: "delete", resource: "device.command", detail: `${i.name} · ${host}: ${name}`, ip: getClientIp(req) });
  return NextResponse.json({ buttons: listed(config, host) });
}
