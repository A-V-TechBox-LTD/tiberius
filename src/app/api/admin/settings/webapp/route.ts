import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/api-auth";
import { setWebappInfo } from "@/lib/webapp";
import { z } from "zod";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";

const schema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  title: z.string().max(160).optional(),
  tabTitle: z.string().trim().max(80).optional(),
  icon: z.string().max(120).optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  await setWebappInfo(parsed.data);
  revalidatePath("/admin", "layout");
  revalidatePath("/", "layout");
  const ip = getClientIp(req);
  const changes = Object.entries(parsed.data)
    .map(([k, v]) => k === "primaryColor" || k === "accentColor" ? `${k}=${v}` : `${k}="${v}"`)
    .join("; ");
  await logAudit({ userEmail: admin.email, action: "update", resource: "webapp", detail: changes || "no changes", ip });
  return NextResponse.json({ ok: true });
}
