// Browser-safe — no server imports. Used by client components.

export const DEFAULT_NAME = "Tiberius";
export const DEFAULT_ICON = "solar:layers-bold";
export const DEFAULT_PRIMARY_COLOR = "#73a3e2";
export const DEFAULT_ACCENT_COLOR = "#cb9540"; // suggestAccent(DEFAULT_PRIMARY_COLOR)

// Brand and accent together. The ready-made ones of Settings → Themes; brandPalette() keeps any pair readable
export interface ColourPair { primary: string; accent: string }
export const DEFAULT_PAIR: ColourPair = { primary: DEFAULT_PRIMARY_COLOR, accent: DEFAULT_ACCENT_COLOR };
export const COLOUR_PAIRS: readonly (ColourPair & { name: string })[] = [
  { name: "Ocean", primary: "#0ea5e9", accent: "#14b8a6" },
  { name: "Forest", primary: "#22a35a", accent: "#d9a441" },
  { name: "Sunset", primary: "#f0703a", accent: "#e11d72" },
  { name: "Berry", primary: "#d6336c", accent: "#8b5cf6" },
  { name: "Violet", primary: "#8557f3", accent: "#38bdf8" },
  { name: "Ruby", primary: "#dc2f3c", accent: "#f0a53a" },
  { name: "Graphite", primary: "#8693a5", accent: "#d1d5db" },
];
export const samePair = (a: ColourPair, b: ColourPair) => a.primary === b.primary && a.accent === b.accent;
export const isReadyMade = (pair: ColourPair) => COLOUR_PAIRS.some(p => samePair(p, pair));

const DEFAULT_COLOR_ENCODED = encodeURIComponent(DEFAULT_PRIMARY_COLOR);

// The browser tab title when Visual → Browser tab title is empty: "name · tagline", or the name alone
export function defaultTabTitle(info: { name: string; title: string }): string {
  return info.title ? `${info.name} · ${info.title}` : info.name;
}

// PNG app icon (iPhone home screen, install manifest). `v` changes with the icon and brand colour, so phones and
// browsers fetch the new image instead of a cached one.
export function appIconUrl(icon: string, primaryColor: string, size: 180 | 192 | 512): string {
  const v = [...`${icon}|${primaryColor}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7).toString(36);
  return `/api/app-icon?size=${size}&v=${v}`;
}

// The browser tab's icon: white on a filled square, so it stands out on dark and light tabs
export const tabIconUrl = (icon: string, primaryColor: string) => `${iconUrl(icon, encodeURIComponent(primaryColor))}&tab=1`;

export function iconUrl(icon: string, color = DEFAULT_COLOR_ENCODED): string {
  return `/api/icon?icon=${encodeURIComponent(icon)}&color=${color}`;
}

// ── Brand colour accessibility ──────────────────────────────────────────────
// Brand and accent colours are user-chosen, so readable companions are derived from them:
// text on brand fills, brand-tinted text (WCAG AA ≥ 4.5:1) and accent lines (non-text ≥ 3:1) for light and dark surfaces.

type RGB = [number, number, number];

const INK = "#111113";
// Worst-case surfaces brand text sits on (tinted chips included), per colour scheme
const LIGHT_SURFACE = "#e8e8e8";
const DARK_SURFACE = "#2e2e2e";
const TEXT_CONTRAST = 4.6;
const LINE_CONTRAST = 3.1;
// Light-mode brand text normally darkens the brand colour to TEXT_CONTRAST. Past this OKLCH lightness shift it no
// longer reads as the same colour (yellow → brown). Measured shifts: blues ≤ 0.20, oranges ≤ 0.25, greens and
// teal/cyan ≤ 0.30, dark colours 0; yellows 0.34–0.42 (deep amber #eab308: 0.28), pale tints 0.37–0.45.
const OFF_BRAND_SHIFT = 0.32;
// An accent counts as readable "as is" when reaching TEXT_CONTRAST moves its lightness by at most this
// (e.g. #da291c 0.04, #0078d4 0.06, #a855f7 0.09; #3b82f6 0.11 and #ea580c 0.12 do not qualify)
const ACCENT_AS_IS_SHIFT = 0.1;

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => v / 255) as RGB;
}

function rgbToHex(rgb: RGB): string {
  return "#" + rgb.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0")).join("");
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToOklch(rgb: RGB): RGB {
  const [r, g, b] = rgb.map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

function oklchToRgb([L, C, H]: RGB): RGB {
  const A = C * Math.cos(H), B = C * Math.sin(H);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(fromLinear) as RGB;
}

// Move the colour's lightness (keeping its hue) until it reaches the contrast target on `surface`
function withContrast(hex: string, surface: string, direction: -1 | 1, target = TEXT_CONTRAST): string {
  const [L, C, H] = rgbToOklch(hexToRgb(hex));
  for (let l = L; l >= 0 && l <= 1; l += direction * 0.01) {
    const candidate = rgbToHex(oklchToRgb([l, C, H]));
    if (contrastRatio(candidate, surface) >= target) return candidate;
  }
  return direction < 0 ? INK : "#ffffff";
}

export const isHex = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);
const lightness = (hex: string) => rgbToOklch(hexToRgb(hex))[0];

// CSS `color-mix(in oklab, b t, a)`: the active nav item is the sidebar with NAV_TINT of the brand colour over it
const NAV_TINT = 0.14; // keep in step with .nav-active in globals.css
function mixOklab(a: string, b: string, t: number): string {
  const lab = (hex: string) => { const [L, C, H] = rgbToOklch(hexToRgb(hex)); return [L, C * Math.cos(H), C * Math.sin(H)]; };
  const [l1, a1, b1] = lab(a), [l2, a2, b2] = lab(b);
  const [L, A, B] = [l1 + (l2 - l1) * t, a1 + (a2 - a1) * t, b1 + (b2 - b1) * t];
  return rgbToHex(oklchToRgb([L, Math.hypot(A, B), Math.atan2(B, A)]));
}
// Brand text and accent lines also sit on the brand-tinted active nav item: in light mode the darker of the two
// surfaces is the worst case, in dark mode the lighter one
function worstSurfaces(primary: string) {
  const tintedLight = mixOklab(LIGHT_SURFACE, primary, NAV_TINT), tintedDark = mixOklab(DARK_SURFACE, primary, NAV_TINT);
  return {
    light: luminance(tintedLight) < luminance(LIGHT_SURFACE) ? tintedLight : LIGHT_SURFACE,
    dark: luminance(tintedDark) > luminance(DARK_SURFACE) ? tintedDark : DARK_SURFACE,
  };
}

// This lightness and hue, with as much of the chroma as sRGB can show
function inSrgb(l: number, chroma: number, h: number): string {
  for (let c = chroma; c > 0; c -= 0.005) {
    const rgb = oklchToRgb([l, c, h]);
    if (rgb.every(v => v >= -0.001 && v <= 1.001)) return rgbToHex(rgb);
  }
  return rgbToHex(oklchToRgb([l, 0, 0]));
}

const oklchOf = (hex: string) => rgbToOklch(hexToRgb(isHex(hex) ? hex : DEFAULT_PRIMARY_COLOR));

// A complementary accent: opposite hue in OKLCH, mid lightness, enough chroma to read as a colour
export function suggestAccent(primary: string): string {
  const [L, C, H] = oklchOf(primary);
  return inSrgb(Math.min(Math.max(L, 0.62), 0.78), Math.max(C, 0.12), H + Math.PI);
}

// The browser tab icon's fill: the brand hue, bright on a dark tab and still under a white icon. Greys stay grey
export function tabIconColor(primary: string): string {
  const [L, C, H] = oklchOf(primary);
  return inSrgb(Math.min(Math.max(L, 0.68), 0.74), C < 0.03 ? C : Math.max(C, 0.16), H);
}

export function brandPalette(primary: string, accent: string) {
  const hex = isHex(primary) ? primary.toLowerCase() : DEFAULT_PRIMARY_COLOR;
  const acc = isHex(accent) ? accent.toLowerCase() : DEFAULT_ACCENT_COLOR;
  // Light-mode brand text (and icons, selected outlines): the darkened brand colour, unless that turns it off-brand
  // and the admin picked their own accent that is readable nearly as is — then the accent stands in.
  // An auto accent (the default, or "Suggest a match" for this brand) never stands in. Fills always stay `primary`.
  // The off-brand test measures against the neutral surface; the colours used are then made readable on the worst one
  const accentAuto = acc === DEFAULT_ACCENT_COLOR || acc === suggestAccent(hex);
  const textFromAccent = !accentAuto
    && lightness(hex) - lightness(withContrast(hex, LIGHT_SURFACE, -1)) > OFF_BRAND_SHIFT
    && lightness(acc) - lightness(withContrast(acc, LIGHT_SURFACE, -1)) <= ACCENT_AS_IS_SHIFT;
  const worst = worstSurfaces(hex);
  return {
    primary: hex,
    primaryForeground: contrastRatio("#ffffff", hex) >= contrastRatio(INK, hex) ? "#ffffff" : INK,
    brandLight: withContrast(textFromAccent ? acc : hex, worst.light, -1),
    brandDark: withContrast(hex, worst.dark, 1),
    accentLight: withContrast(acc, worst.light, -1, LINE_CONTRAST),
    accentDark: withContrast(acc, worst.dark, 1, LINE_CONTRAST),
  };
}

// CSS custom properties applied on <html>; globals.css maps them to Tailwind colours
export function brandCssVars(primary: string, accent: string): Record<string, string> {
  const p = brandPalette(primary, accent);
  return {
    "--color-primary": p.primary,
    "--color-primary-foreground": p.primaryForeground,
    "--brand-light": p.brandLight,
    "--brand-dark": p.brandDark,
    "--accent-light": p.accentLight,
    "--accent-dark": p.accentDark,
  };
}
