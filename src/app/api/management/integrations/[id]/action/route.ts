import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { getClientIp } from "@/lib/client-ip";
import { getIntegration } from "@/lib/integrations/store";
import { controlDevice } from "@/lib/integrations/control";

const schema = z.object({
  deviceId: z.string().min(1).max(100),
  deviceName: z.string().max(255),
  key: z.string().min(1).max(50),
  label: z.string().max(255),
  value: z.union([z.boolean(), z.string().min(1).max(100), z.number().finite()]).optional(),
  valueLabel: z.string().max(100).optional(),   // an option's name or a number with its unit, for the history
});

// One control on one device: a switch (true/false), an option list (the option), a number (slider) or a button (no value)
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const i = await getIntegration(Number((await ctx.params).id) || 0);
  if (!i) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  try {
    await controlDevice(i, parsed.data, user.email, getClientIp(req));
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}
