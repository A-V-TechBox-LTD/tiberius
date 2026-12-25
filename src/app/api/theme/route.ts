import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/api-auth";
import { THEMES } from "@/lib/design-themes";
import { adoptBrowserTheme, saveUserTheme } from "@/lib/user-theme";

// The signed-in user's Light / Dark / System. `adopt`: take over what this browser kept from before (ThemeSync)
const schema = z.union([z.object({ theme: z.enum(THEMES), from: z.string().max(64).optional() }), z.object({ adopt: z.literal(true) })]);

export async function POST(req: NextRequest) {
  const user = await requireUser();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  if ("adopt" in parsed.data) await adoptBrowserTheme(user.id, req.cookies);
  else await saveUserTheme(user.id, { theme: parsed.data.theme }, req.cookies, parsed.data.from ?? null);
  return NextResponse.json({ ok: true });
}
