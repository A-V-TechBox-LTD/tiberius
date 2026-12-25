import type { cookies } from "next/headers";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { user_themes } from "./db/schema";
import { sendToUser } from "./live";
import { currentUser } from "./auth";
import { DEFAULT_DESIGN_THEME, DESIGN_COOKIE, GLASS_STYLE_COOKIE, THEME_COOKIE, normalizeGlassStyle, ownTheme, parseGlassStyles, serializeGlassStyles, type DesignTheme, type GlassStyle, type OwnTheme, type Theme, type ThemeRow } from "./design-themes";

// Each user's theme: Light / Dark / System, the design theme and its customization. It is kept with the
// user, so it is the same on every browser they sign in on. A browser also keeps the last one it showed in cookies: the
// login page, a wall screen and the update page have no user to ask.

type CookieStore = Pick<Awaited<ReturnType<typeof cookies>>, "get">;

const cookieTheme = (store: CookieStore): OwnTheme => ownTheme({
  theme: store.get(THEME_COOKIE)?.value ?? null, design: store.get(DESIGN_COOKIE)?.value ?? null, glass: store.get(GLASS_STYLE_COOKIE)?.value ?? null,
});

const readTheme = async (userId: number) => ownTheme((await db.select().from(user_themes).where(eq(user_themes.userId, userId)).limit(1))[0]);

const over = (own: OwnTheme, browser: OwnTheme) => ({
  theme: own.theme ?? browser.theme ?? ("system" as Theme),
  design: own.design ?? browser.design ?? DEFAULT_DESIGN_THEME,
  glass: own.glass ?? browser.glass ?? parseGlassStyles(undefined),
});

// What the page is shown in: the signed-in user's, else what this browser showed last. `own` is null when signed out
export async function shownTheme(store: CookieStore) {
  const user = await currentUser().catch(() => null);
  return { own: user?.theme ?? null, ...over(user?.theme ?? ownTheme(null), cookieTheme(store)) };
}

type Change = { theme: Theme } | { design: DesignTheme } | { glass: { theme: DesignTheme; style: GlassStyle } };

async function write(userId: number, set: Partial<ThemeRow>, from: string | null) {
  await db.insert(user_themes).values({ userId, ...set }).onDuplicateKeyUpdate({ set });
  sendToUser(userId, "theme", { ...await readTheme(userId), from });
}

// Saves one change and shows it at once on the user's other open pages. `from`: the page it was made on
export async function saveUserTheme(userId: number, change: Change, store: CookieStore, from: string | null) {
  if ("theme" in change) {
    // A design style can be dark by itself (Spatial is): Light and System end that
    const { design, glass } = over(await readTheme(userId), cookieTheme(store)), ends = change.theme !== "dark" && glass[design].dark;
    if (ends) glass[design] = { ...glass[design], dark: false };
    return write(userId, { theme: change.theme, ...(ends ? { glass: serializeGlassStyles(glass) } : {}) }, from);
  }
  if ("design" in change) return write(userId, { design: change.design }, from);
  const styles = over(await readTheme(userId), cookieTheme(store)).glass;
  styles[change.glass.theme] = normalizeGlassStyle(change.glass.theme, change.glass.style);
  await write(userId, { glass: serializeGlassStyles(styles) }, from);
}

// A theme chosen before it was kept with the user is only in the browser: taken over once, where the user has none yet
export async function adoptBrowserTheme(userId: number, store: CookieStore) {
  const own = await readTheme(userId), browser = cookieTheme(store);
  const set: Partial<ThemeRow> = {
    ...(!own.theme && browser.theme ? { theme: browser.theme } : {}),
    ...(!own.design && browser.design ? { design: browser.design } : {}),
    ...(!own.glass && browser.glass ? { glass: serializeGlassStyles(browser.glass) } : {}),
  };
  if (Object.keys(set).length) await write(userId, set, null);
}
