import { useSyncExternalStore } from "react";
import { save } from "./instant-save";
import { useLive } from "./live-client";
import { DESIGN_COOKIE, GLASS_STYLE_COOKIE, THEME_COOKIE, serializeGlassStyles, type OwnTheme, type Theme } from "./design-themes";

const ONE_YEAR = 365 * 24 * 60 * 60;

// This page, so that it leaves alone what it said itself when the change comes back over the live stream.
// (randomUUID needs HTTPS)
const PAGE = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 8)).join("");
let sending = 0;   // changes of this page on their way

// Saves one change of the user's theme; the caller has already shown it
export async function sendTheme(url: string, body: Record<string, unknown>): Promise<boolean> {
  sending++;
  try { return !!await save(url, { ...body, from: PAGE }); } finally { sending--; }
}

export function setCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${ONE_YEAR}; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
}

// What the user chose is also kept in the browser, for what has no user to ask: the login page, a wall screen, the
// update page
export function keepInBrowser(own: OwnTheme) {
  if (own.theme) setCookie(THEME_COOKIE, own.theme);
  if (own.design) setCookie(DESIGN_COOKIE, own.design);
  if (own.glass) setCookie(GLASS_STYLE_COOKIE, serializeGlassStyles(own.glass));
}

export function paintTheme(theme: Theme) {
  const html = document.documentElement;
  if (theme === "system") html.removeAttribute("data-theme");
  else html.setAttribute("data-theme", theme);
}

const painted = () => (document.documentElement.getAttribute("data-theme") as Theme | null) ?? "system";

// Light, Dark or System, for the user: shown at once, put back if it can't be saved. One after the other, so the last
// choice is the one that stays
let last: Promise<unknown> = Promise.resolve();
export function saveTheme(theme: Theme) {
  const before = painted(), html = document.documentElement;
  // A design style can be dark by itself: Light and System end that
  const ends = theme !== "dark" && html.hasAttribute("data-glass-dark");
  if (theme === before && !ends) return;
  paintTheme(theme);
  if (ends) html.removeAttribute("data-glass-dark");
  last = last.then(async () => {
    // The style changed too: what else shows it on this page hears of it like any other page
    if (await (ends ? save("/api/theme", { theme }) : sendTheme("/api/theme", { theme })) || painted() !== theme) return;
    paintTheme(before);
    if (ends) html.setAttribute("data-glass-dark", "");
  });
}

// The user's theme, changed on another page or browser, or read again when the live stream (re)opens
export function useThemeElsewhere(fn: (own: OwnTheme) => void) {
  useLive("theme", d => { if (d.from !== PAGE && !sending) fn(d); });
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-glass-dark"] });
  return () => observer.disconnect();
}

// The active theme, kept in sync wherever it is changed (account menu, command palette)
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, painted, () => "system");
}

// Whether Light / Dark / System makes the page dark here, whatever the design theme says
const darkScheme = "(prefers-color-scheme: dark)";
export function usePageDark(): boolean {
  return useSyncExternalStore(
    onChange => {
      const stop = subscribe(onChange), device = window.matchMedia(darkScheme);
      device.addEventListener("change", onChange);
      return () => { stop(); device.removeEventListener("change", onChange); };
    },
    () => painted() === "dark" || (painted() === "system" && window.matchMedia(darkScheme).matches),
    () => false,
  );
}

// The colours the page is really shown in. `initial` is what the server read
export function useShownTheme(initial: Theme): Theme {
  return useSyncExternalStore(subscribe, () => (document.documentElement.hasAttribute("data-glass-dark") ? "dark" : painted()), () => initial);
}
