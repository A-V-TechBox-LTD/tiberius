// Design themes (Settings → Themes), one list for the API, the root layout and the picker. Each restyles the whole
// app: surfaces, sidebar, navigation, cards, buttons, inputs, tabs, corners, shadows and font (CSS:
// `:root[data-design-theme="…"]` in globals.css, hooked on the `ui-*` classes). Brand and accent colours are never
// changed. `base` here must match the CSS.
//
// They are customizable: each keeps its own GlassStyle, kept with the user (user-theme.ts), applied as `--g-*` variables
// on <html> (glassVars).

// Light, Dark or System
export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
export const isTheme = (v: unknown): v is Theme => (THEMES as readonly unknown[]).includes(v);

// What a user chose; null where they never chose
export interface OwnTheme { theme: Theme | null; design: DesignTheme | null; glass: GlassStyles | null }

// The browser's own copy, for pages without a user. THEME_KEPT: its theme has been handed to the user
export const THEME_COOKIE = "webapp-theme";
export const DESIGN_COOKIE = "webapp-design-theme";
export const GLASS_STYLE_COOKIE = "webapp-glass-style";
export const THEME_KEPT_COOKIE = "webapp-theme-kept";

export interface DesignThemeInfo {
  value: string;
  label: string;
  base: { light: [string, string]; dark: [string, string] }; // the ends of --g-base in globals.css, for the picture in Settings
}

export const DESIGN_THEMES = [
  { value: "liquid", label: "Liquid Glass", base: { light: ["#e0f2fe", "#fce7f3"], dark: ["#0b1426", "#1a0f1c"] } },
  { value: "spatial", label: "Spatial", base: { light: ["#eef4fb", "#dbeafe"], dark: ["#03060f", "#0b1636"] } },
  { value: "expressive", label: "Expressive", base: { light: ["#ede9fe", "#f5f0ff"], dark: ["#1f1238", "#150c24"] } },
] as const satisfies readonly DesignThemeInfo[];

export type DesignTheme = (typeof DESIGN_THEMES)[number]["value"];
export const DEFAULT_DESIGN_THEME: DesignTheme = "liquid";
export const DESIGN_THEME_VALUES = DESIGN_THEMES.map(t => t.value) as [DesignTheme, ...DesignTheme[]];
export const isDesignTheme = (v: unknown): v is DesignTheme => (DESIGN_THEME_VALUES as readonly unknown[]).includes(v);

// ─── Their customization ───────────────────────────────────────────────────────────────────────────────────────

// Every number is 0–100. glow1/glow2 are hex colours; empty = the theme's own colours.
export interface GlassStyle {
  tint: number;    // Transparency: 0 = clear glass, 100 = frosted, nearly solid
  blur: number;    // How much the glass blurs what is behind it
  glow: number;    // Strength of the backdrop glow
  grain: number;   // Fine grain over the backdrop
  round: number;   // Corners: 0 = square, 100 = very round
  motion: boolean; // The glow drifts slowly
  dark: boolean;   // Mode: Dark, whatever Light / Dark / System says (Spatial is designed dark)
  glow1: string;
  glow2: string;
}

export const GLASS_DEFAULTS: Record<DesignTheme, GlassStyle> = {
  liquid:     { tint: 25, blur: 45, glow: 70, grain: 40, round: 75, motion: false, dark: false, glow1: "", glow2: "" },
  spatial:    { tint: 45, blur: 55, glow: 80, grain: 55, round: 55, motion: false, dark: true, glow1: "", glow2: "" },
  expressive: { tint: 30, blur: 50, glow: 80, grain: 30, round: 100, motion: false, dark: false, glow1: "", glow2: "" },
};

export type GlassStyles = Record<DesignTheme, GlassStyle>;

// Each theme's own wallpaper colours (the five orbs, from the approved mockups); a picked glow colour replaces orbs
// 1, 3 and 5 (glow1) or 2 and 4 (glow2)
export const GLASS_PALETTES: Record<DesignTheme, readonly string[]> = {
  liquid:     ["#38bdf8", "#c084fc", "#fbbf24", "#34d399", "#818cf8"],
  spatial:    ["#22d3ee", "#8b5cf6", "#ec4899", "#2563eb", "#14b8a6"],
  expressive: ["#a78bfa", "#f472b6", "#fb923c", "#e879f9", "#fde047"],
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const pct = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : d);
const hex = (v: unknown) => (typeof v === "string" && HEX.test(v) ? v.toLowerCase() : "");

// Fills in defaults for anything missing or invalid, so any input (an old or hand-edited cookie) gives a full style
export function normalizeGlassStyle(theme: DesignTheme, raw: unknown): GlassStyle {
  const d = GLASS_DEFAULTS[theme];
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    tint: pct(r.tint, d.tint), blur: pct(r.blur, d.blur), glow: pct(r.glow, d.glow), grain: pct(r.grain, d.grain), round: pct(r.round, d.round),
    motion: typeof r.motion === "boolean" ? r.motion : d.motion, dark: typeof r.dark === "boolean" ? r.dark : d.dark,
    glow1: hex(r.glow1), glow2: hex(r.glow2),
  };
}

export function parseGlassStyles(stored: string | undefined): GlassStyles {
  let raw: Record<string, unknown> = {};
  try { raw = stored ? JSON.parse(stored) : {}; } catch { /* a broken one means the defaults */ }
  return Object.fromEntries(DESIGN_THEME_VALUES.map(t => [t, normalizeGlassStyle(t, raw?.[t])])) as GlassStyles;
}

// Only what differs from the defaults is stored
export function serializeGlassStyles(styles: GlassStyles): string {
  const out: Partial<Record<DesignTheme, Partial<GlassStyle>>> = {};
  for (const t of DESIGN_THEME_VALUES) {
    const diff = Object.fromEntries(Object.entries(styles[t]).filter(([k, v]) => GLASS_DEFAULTS[t][k as keyof GlassStyle] !== v));
    if (Object.keys(diff).length) out[t] = diff;
  }
  return JSON.stringify(out);
}

// As stored (the user's row, or this browser's cookies); anything unknown counts as never chosen
export interface ThemeRow { theme: string | null; design: string | null; glass: string | null }
export const ownTheme = (row: ThemeRow | null | undefined): OwnTheme => ({
  theme: isTheme(row?.theme) ? row.theme : null,
  design: isDesignTheme(row?.design) ? row.design : null,
  glass: row?.glass ? parseGlassStyles(row.glass) : null,
});

// The CSS variables globals.css reads (`--g-*`): the theme's palette, its style, and the picked colours (left out when
// empty, so the CSS falls back to the palette). (`dark` is the `data-glass-dark` attribute, not a variable.)
export function glassVars(theme: DesignTheme, s: GlassStyle): Record<string, string> {
  return {
    ...Object.fromEntries(GLASS_PALETTES[theme].map((c, n) => [`--g-p${n + 1}`, c])),
    "--g-tint": String(s.tint), "--g-blur": String(s.blur), "--g-glow": String(s.glow), "--g-grain": String(s.grain), "--g-round": String(s.round),
    "--g-motion": s.motion ? "running" : "paused",
    ...(s.glow1 ? { "--g-c1": s.glow1 } : {}), ...(s.glow2 ? { "--g-c2": s.glow2 } : {}),
  };
}
const GLASS_VAR_NAMES = ["--g-p1", "--g-p2", "--g-p3", "--g-p4", "--g-p5", "--g-tint", "--g-blur", "--g-glow", "--g-grain", "--g-round", "--g-motion", "--g-c1", "--g-c2"];

// Applies a theme and its style to the open page, without a reload
export function paintDesignTheme(theme: DesignTheme, styles: GlassStyles) {
  const html = document.documentElement;
  html.setAttribute("data-design-theme", theme);
  for (const name of GLASS_VAR_NAMES) html.style.removeProperty(name);
  html.toggleAttribute("data-glass-dark", styles[theme].dark);
  for (const [name, value] of Object.entries(glassVars(theme, styles[theme]))) html.style.setProperty(name, value);
}
