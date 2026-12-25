import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcrypt";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { getUserPermissions } from "@/lib/user-groups";
import { eq } from "drizzle-orm";
import { startSession } from "@/lib/auth";
import { afterLogin } from "@/lib/after-login";
import { isRateLimited } from "@/lib/rate-limit";
import { logAudit } from "@/lib/audit";
import { getClientIp } from "@/lib/client-ip";
import { isMicrosoftOn } from "@/lib/microsoft-login";
import { SECURITY_CONVENTIONS } from "@/lib/security-conventions";

const schema = z.object({ username: z.string().min(1), password: z.string().min(1), dashboard: z.string().max(20).optional() });

export async function POST(req: NextRequest) {
  const { limit, windowMs } = SECURITY_CONVENTIONS.loginRateLimit;
  const ip = getClientIp(req);
  if (isRateLimited(`login:ip:${ip}`, limit, windowMs)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });

  const { username, password } = parsed.data;
  // Per-account limit: caps password guessing even when the client IP is forged
  if (isRateLimited(`login:user:${username.toLowerCase()}`, limit, windowMs)) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  // Try local user lookup by username first, then fall back to email (to see that they sign in with Microsoft)
  const [userByUsername] = await db
    .select({ id: users.id, email: users.email, username: users.username, passwordHash: users.passwordHash, source: users.source, disabled: users.disabled })
    .from(users)
    .where(eq(users.username, username))
    .limit(1);

  const [userByEmail] = !userByUsername
    ? await db
        .select({ id: users.id, email: users.email, username: users.username, passwordHash: users.passwordHash, source: users.source, disabled: users.disabled })
        .from(users)
        .where(eq(users.email, username))
        .limit(1)
    : [undefined];

  const user = userByUsername ?? userByEmail;

  if (user?.source === "azure") {
    if (!await isMicrosoftOn()) return NextResponse.json({ error: "Sign in with Microsoft is turned off on this webapp" }, { status: 401 });
    return NextResponse.json({ azureLogin: true });
  }

  if (user?.disabled) return NextResponse.json({ error: "Your account has been disabled" }, { status: 401 });

  if (!user?.passwordHash) return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });

  // The session type comes from the combined permissions of all the user's groups
  const { permissions } = await getUserPermissions(user.id);
  const isAdmin = permissions.includes("administrator");
  const isUser = permissions.includes("user");
  if (!isAdmin && !isUser) {
    return NextResponse.json({ error: "Your account does not have access to this webapp" }, { status: 403 });
  }

  const area = isAdmin ? "admin" : "user";
  await logAudit({ userEmail: user.username ?? user.email, action: "login", resource: "auth", detail: `area=${area}`, ip });

  // Everyone starts in the User Area (or at the dashboard that asked for the login); an admin session opens it too and keeps "Admin Area" in the account menu
  const res = NextResponse.json({ redirect: afterLogin(parsed.data.dashboard) });
  await startSession(req, res, area, user.id);
  return res;
}
