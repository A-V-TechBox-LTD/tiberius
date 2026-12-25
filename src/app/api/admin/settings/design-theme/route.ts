import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/api-auth";
import { DESIGN_THEME_VALUES } from "@/lib/design-themes";
import { saveUserTheme, shownTheme } from "@/lib/user-theme";

const n = z.number().int().min(0).max(100);
const colour = z.string().regex(/^(#[0-9a-fA-F]{6})?$/);
const from = z.string().max(64).optional();   // the page it was made on
// Either the theme, or one glass theme's style (sent whole; Reset sends the defaults)
const schema = z.union([
  z.object({ designTheme: z.enum(DESIGN_THEME_VALUES), from }),
  z.object({ glass: z.object({ theme: z.enum(DESIGN_THEME_VALUES), style: z.object({ tint: n, blur: n, glow: n, grain: n, round: n, motion: z.boolean(), dark: z.boolean(), glow1: colour, glow2: colour }) }), from }),
]);

export async function GET(req: NextRequest) {
  await requireAdmin();
  const { design, glass } = await shownTheme(req.cookies);
  return NextResponse.json({ designTheme: design, glass });
}

export async function POST(req: NextRequest) {
  const admin = await requireAdmin();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const change = "designTheme" in parsed.data ? { design: parsed.data.designTheme } : { glass: parsed.data.glass };
  await saveUserTheme(admin.id, change, req.cookies, parsed.data.from ?? null);
  return NextResponse.json({ ok: true });
}
