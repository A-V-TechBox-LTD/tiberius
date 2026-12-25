"use client";

import { useEffect } from "react";
import { DEFAULT_DESIGN_THEME, isDesignTheme, paintDesignTheme, parseGlassStyles, THEME_KEPT_COOKIE, type OwnTheme } from "@/lib/design-themes";
import { useLive } from "@/lib/live-client";
import { keepInBrowser, paintTheme, setCookie, useThemeElsewhere } from "@/lib/theme-client";

// Keeps the open page and the browser's own copy in step with the signed-in user's theme (user-theme.ts): a change made
// on any of their browsers shows here at once. `own`: what the user chose, as the page was made (null: signed out);
// `glass`: the glass themes' styles it is shown with
export function ThemeSync({ own, glass }: { own: OwnTheme | null; glass: string }) {
  useEffect(() => {
    if (!own) return;
    // Before v0.1.197 a theme was only in the browser: the first user signed in here takes it over, once
    if (document.cookie.split("; ").includes(`${THEME_KEPT_COOKIE}=1`)) return keepInBrowser(own);
    fetch("/api/theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ adopt: true }) })
      .then(r => { if (r.ok) { setCookie(THEME_KEPT_COOKIE, "1"); keepInBrowser(own); } })
      .catch(() => { /* asked again on the next page */ });
  }, [own]);

  useLive("theme", keepInBrowser);
  useThemeElsewhere(t => {
    if (t.theme) paintTheme(t.theme);
    const now = document.documentElement.getAttribute("data-design-theme");
    if (t.design || t.glass) paintDesignTheme(t.design ?? (isDesignTheme(now) ? now : DEFAULT_DESIGN_THEME), t.glass ?? parseGlassStyles(glass));
  });
  return null;
}
