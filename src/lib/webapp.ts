import { getSetting, setSetting } from "./encryption";
import { DEFAULT_ACCENT_COLOR, DEFAULT_ICON, DEFAULT_PAIR, DEFAULT_PRIMARY_COLOR, isHex, isReadyMade, type ColourPair } from "./webapp-shared";
export { iconUrl, tabIconUrl } from "./webapp-shared";

export interface WebappInfo {
  title: string;           // the tagline beside the name
  icon: string;
  primaryColor: string;
  accentColor: string;
  colours: ColourPair;     // the two above
  ownColours: ColourPair;  // the last ones that aren't a ready-made pair ("Yours" in Settings → Visual)
}

export async function getWebappInfo(): Promise<WebappInfo> {
  const [title, icon, brand, accent, own] = await Promise.all([
    getSetting("webapp_title"),
    getSetting("webapp_icon"),
    getSetting("webapp_primary_color"),
    getSetting("webapp_accent_color"),
    getSetting("webapp_own_colors"),
  ]);
  const primaryColor = brand || DEFAULT_PRIMARY_COLOR, accentColor = accent || DEFAULT_ACCENT_COLOR;
  const colours = { primary: primaryColor.toLowerCase(), accent: accentColor.toLowerCase() };
  const [ownPrimary = "", ownAccent = ""] = (own ?? "").split(",");
  const kept = isHex(ownPrimary) && isHex(ownAccent) ? { primary: ownPrimary, accent: ownAccent } : DEFAULT_PAIR;
  return {
    title: title || "",
    icon: icon || DEFAULT_ICON,
    primaryColor,
    accentColor,
    colours,
    ownColours: isReadyMade(colours) ? kept : colours,
  };
}

export async function setWebappInfo(info: Partial<Omit<WebappInfo, "colours" | "ownColours">>) {
  if (info.primaryColor !== undefined || info.accentColor !== undefined) {
    const { ownColours } = await getWebappInfo();   // kept before a ready-made pair replaces them
    await setSetting("webapp_own_colors", `${ownColours.primary},${ownColours.accent}`);
  }
  await Promise.all([
    info.title !== undefined ? setSetting("webapp_title", info.title) : Promise.resolve(),
    info.icon !== undefined ? setSetting("webapp_icon", info.icon) : Promise.resolve(),
    info.primaryColor !== undefined ? setSetting("webapp_primary_color", info.primaryColor) : Promise.resolve(),
    info.accentColor !== undefined ? setSetting("webapp_accent_color", info.accentColor) : Promise.resolve(),
  ]);
}
