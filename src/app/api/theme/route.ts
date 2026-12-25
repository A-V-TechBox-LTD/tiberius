import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { DESIGN_THEME_VALUES, THEMES } from "@/lib/design-themes";
import { adoptBrowserTheme, saveUserTheme } from "@/lib/user-theme";

const n = z.number().int().min(0).max(100);
const colour = z.string().regex(/^(#[0-9a-fA-F]{6})?$/);
const from = z.string().max(64).optional();   // the page it was made on
// The signed-in user's own look: Light / Dark / System, the design style, or how one style looks (sent whole; Reset sends
// the defaults). `adopt`: take over what this browser kept from before (ThemeSync)
const schema = z.union([
  z.object({ theme: z.enum(THEMES), from }),
  z.object({ design: z.enum(DESIGN_THEME_VALUES), from }),
  z.object({ glass: z.object({ theme: z.enum(DESIGN_THEME_VALUES), style: z.object({ tint: n, blur: n, glow: n, grain: n, round: n, motion: z.boolean(), dark: z.boolean(), glow1: colour, glow2: colour }) }), from }),
  z.object({ adopt: z.literal(true) }),
]);

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  if ("adopt" in parsed.data) await adoptBrowserTheme(user.id, req.cookies);
  else {
    const { from: page, ...change } = parsed.data;
    await saveUserTheme(user.id, change, req.cookies, page ?? null);
  }
  return NextResponse.json({ ok: true });
}
