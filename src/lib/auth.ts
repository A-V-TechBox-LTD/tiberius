import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest, NextResponse } from "next/server";
import { db } from "./db";
import { sessions, user_themes, users } from "./db/schema";
import { ownTheme } from "./design-themes";
import { getUserPermissions } from "./user-groups";
import { and, eq, lt, notInArray } from "drizzle-orm";
import crypto from "crypto";
import { SECURITY_CONVENTIONS } from "./security-conventions";

export type Area = "admin" | "user";

const SESSION_MAX_AGE = 7 * 24 * 60 * 60;

// Both are kept for the page being rendered (React's cache): the layout, the page and its parts each check the
// session, which costs one lookup per page instead of one per check. API routes look up afresh.
const getSession = cache(async (area: Area) => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SECURITY_CONVENTIONS.sessionCookies[area])?.value;
  if (!token) return null;

  const [session] = await db
    .select({ id: sessions.id, userId: sessions.userId, expiresAt: sessions.expiresAt })
    .from(sessions)
    .where(eq(sessions.id, token))
    .limit(1);

  if (!session || session.expiresAt < new Date()) return null;
  return session;
});

const getUser = cache(async (area: Area) => {
  const session = await getSession(area);
  if (!session) return null;

  const [row] = await db
    .select({
      id: users.id,
      email: users.email,
      username: users.username,
      displayName: users.displayName,
      disabled: users.disabled,
      // Not as one nested object: Drizzle drops a joined one whole when its first column is NULL
      theme: user_themes.theme,
      design: user_themes.design,
      glass: user_themes.glass,
    })
    .from(users)
    .leftJoin(user_themes, eq(user_themes.userId, users.id))
    .where(eq(users.id, session.userId))
    .limit(1);

  if (!row || row.disabled) return null;
  const { permissions } = await getUserPermissions(row.id);
  return { id: row.id, email: row.username ?? row.email, displayName: row.displayName, theme: ownTheme(row), isAdmin: permissions.includes("administrator"), isUser: permissions.includes("user") };
});

// Where someone without a session goes: the login page (API routes use api-auth.ts, which answers 401).
// The admin area is closed while the browser holds a user session: a logged-in user never reaches it
export async function requireAdmin(signedOut = "/login") {
  if (await getSession("user")) redirect(signedOut);
  const user = await getUser("admin");
  if (!user || !user.isAdmin) redirect(signedOut);
  return user;
}

// The user area accepts a user session with the "user" permission, or an admin session (admins can open the User Area).
// `area` says which session is in use; only an admin session gets the "Admin Area" item in the account menu.
export async function requireUser(signedOut = "/login") {
  const user = await getUser("user");
  if (user?.isUser) return { ...user, area: "user" as Area };
  const admin = await getUser("admin");
  if (admin?.isAdmin) return { ...admin, area: "admin" as Area };
  redirect(signedOut);
}

// Who is signed in on this browser, with a session that can open the User Area; null when nobody is
export async function currentUser() {
  const user = await getUser("user");
  if (user?.isUser) return user;
  const admin = await getUser("admin");
  return admin?.isAdmin ? admin : null;
}

// The login page sends such a browser on
export const hasUserAreaSession = async () => !!await currentUser();

// One session per browser: a login ends any session of either area, so a user never inherits an earlier admin login
export async function startSession(req: NextRequest, res: NextResponse, area: Area, userId: number) {
  await endSessions(req, res);
  const cookieName = SECURITY_CONVENTIONS.sessionCookies[area];

  const id = crypto.randomBytes(32).toString("hex");
  await db.insert(sessions).values({ id, userId, expiresAt: new Date(Date.now() + SESSION_MAX_AGE * 1000) });
  res.cookies.set(cookieName, id, {
    httpOnly: true,
    secure: req.headers.get("x-forwarded-proto") === "https",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE,
    path: "/",
  });
}

const tokensOf = (req: NextRequest) => Object.values(SECURITY_CONVENTIONS.sessionCookies).map(name => req.cookies.get(name)?.value).filter(t => t !== undefined);

// A new password: whoever is signed in with the old one is signed out, except the browser it was changed in
export async function endOtherSessions(req: NextRequest, userId: number) {
  const here = tokensOf(req);
  await db.delete(sessions).where(and(eq(sessions.userId, userId), here.length ? notInArray(sessions.id, here) : undefined));
}

// Once a day: those that are over
export const deleteEndedSessions = () => db.delete(sessions).where(lt(sessions.expiresAt, new Date()));

// Delete both areas' sessions held by this browser and clear their cookies
export async function endSessions(req: NextRequest, res: NextResponse) {
  for (const cookieName of Object.values(SECURITY_CONVENTIONS.sessionCookies)) {
    const token = req.cookies.get(cookieName)?.value;
    if (token) await db.delete(sessions).where(eq(sessions.id, token));
    res.cookies.delete(cookieName);
  }
}
