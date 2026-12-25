"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronLeft, Briefcase, ShieldCheck, CircleUserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Area } from "@/lib/auth";
import type { WebappInfo } from "@/lib/webapp";
import { BrandMark } from "@/components/BrandMark";
import { WebappBrandText } from "@/components/WebappBrandText";
import { Spinner } from "@/components/ui/spinner";
import { HOME, PAGE_PARENTS, PAGE_TITLES, HOME_PREFIXES } from "@/lib/nav";
import { useNavPath } from "@/lib/use-nav-path";
import { standalone } from "@/lib/standalone";

interface Tab { href: string; label: string; icon: React.ElementType }

// The status bar takes the page's background colour (theme-color), also when the theme is chosen in the app
function syncThemeColor() {
  // Paint one pixel to turn any CSS colour (oklch, lab…) into the hex every browser accepts in theme-color
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!ctx) return;
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor;
  ctx.fillRect(0, 0, 1, 1);
  const hex = "#" + [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(v => v.toString(16).padStart(2, "0")).join("");
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => m.setAttribute("content", hex));
}

// Pulled down to refresh: for a page that reads its own list (the Audit Log)
export const PULL_REFRESH = "webapp-pull-refresh";

const INTEGRATIONS = "/user/management/integrations";

// Phone shell after iOS 26: a title bar that turns to glass once content scrolls under it and shows the page title when
// the large title has scrolled away (with a back button on pages below a tab or a page), and a floating glass tab bar that shrinks
// to the current tab while scrolling down. Pages slide in when going deeper and back when going up; tab switches are
// instant, as on iOS. Hidden from md (globals.css), where the sidebar takes over.
export function MobileShell({ area, webapp }: { area: Area; webapp: WebappInfo }) {
  const path = usePathname();
  const router = useRouter();
  const nav = useNavPath();
  const tabs: Tab[] = [
    ...(area === "user" ? [HOME, { href: "/user/management", label: "Management", icon: Briefcase }] : [{ href: "/admin/system", label: "System", icon: ShieldCheck }]),
    { href: `/${area}/account`, label: "Account", icon: CircleUserRound },
  ];
  // Pages below a tab: Management, Automations, Location and Configuration pages under Management, System pages under System, What's New under Account;
  // anything else under the first one
  const isTab = tabs.some(t => t.href === path);
  const tab = isTab ? tabs.find(t => t.href === path)!
    : area === "user" && HOME_PREFIXES.some(p => path.startsWith(p)) ? tabs[1]
    : path === "/admin/whats-new" ? tabs[tabs.length - 1]
    : tabs[0];
  // The back button goes one level up: to the page above when it has a title (Settings → Notifications → a device), else to the tab. A device
  // opened from the Integrations page or from an integration goes back there
  const [trail, setTrail] = useState({ path, from: "" });
  if (trail.path !== path) setTrail({ path, from: trail.path });
  const up = path.slice(0, path.lastIndexOf("/"));
  const opener = up === "/user/management/devices" && trail.from.startsWith(INTEGRATIONS) ? { href: trail.from, label: trail.from === INTEGRATIONS ? PAGE_TITLES[INTEGRATIONS] : "Integration" } : null;
  const parent = isTab ? null : opener ?? PAGE_PARENTS[up] ?? (PAGE_TITLES[up] ? { href: up, label: PAGE_TITLES[up] } : tab);

  const [scrolled, setScrolled] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [pull, setPull] = useState(0); // 0–1 while pulling down at the top
  const [refreshing, setRefreshing] = useState(false);
  const lastY = useRef(0);
  const prev = useRef<{ path: string; tab: string } | null>(null);

  // How the new page arrives: push (deeper), pop (back up) or tab (instant). Set before paint so the page's
  // entrance animation (globals.css, [data-nav]) picks it up.
  useLayoutEffect(() => {
    const p = prev.current;
    const deeper = p && (path.startsWith(p.path + "/") || (!isTab && p.path === tab.href));
    const back = p && (p.path.startsWith(path + "/") || (isTab && p.path !== path));
    const nav = !p ? "load" : p.tab !== tab.href ? "tab" : deeper ? "push" : back ? "pop" : "tab";
    document.documentElement.dataset.nav = nav;
    prev.current = { path, tab: tab.href };
    const main = document.querySelector<HTMLElement>("main");
    if (main) { main.style.translate = ""; main.style.transition = ""; }
  }, [path, tab.href, isTab]);

  useEffect(() => {
    syncThemeColor();
    const observer = new MutationObserver(syncThemeColor);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-design-theme", "data-glass-dark"] });
    const media = matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", syncThemeColor);
    return () => { observer.disconnect(); media.removeEventListener("change", syncThemeColor); };
  }, []);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      setScrolled(y > 0);
      // The page's large title (PageHeader) has gone under the bar → show it in the bar
      const heading = document.querySelector<HTMLElement>("main .ui-page-title");
      const bar = document.querySelector<HTMLElement>("[data-mobile-bar]");
      setTitle(heading && bar && heading.getBoundingClientRect().bottom < bar.getBoundingClientRect().bottom ? (heading instanceof HTMLInputElement ? heading.value : heading.textContent) : null);
      // Shrink the tab bar while scrolling down, bring it back on any scroll up or at the top
      const delta = y - lastY.current;
      if (y < 40 || delta < -6) setMinimized(false);
      else if (delta > 6) setMinimized(true);
      if (Math.abs(delta) > 6 || y < 40) lastY.current = y;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    lastY.current = window.scrollY;
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Pages that load their content after the first paint move the title
    const observer = new MutationObserver(schedule);
    const main = document.querySelector("main");
    if (main) observer.observe(main, { childList: true, subtree: true });
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [path]);

  // Home-screen app only, as iOS gives a web app neither: swipe from the left edge to go back to the tab, pull down at the top to refresh
  const parentHref = parent?.href;
  useEffect(() => {
    if (!standalone()) return;
    const main = document.querySelector<HTMLElement>("main");
    if (!main) return;
    let mode: "edge" | "pull" | null = null;
    let startX = 0, startY = 0, dx = 0, dy = 0, pulled = 0;
    const start = (e: TouchEvent) => {
      mode = null;
      if (document.querySelector("[role=dialog][data-state=open]")) return;   // a sheet is up: the page behind it stays
      const t = e.touches[0];
      startX = t.clientX; startY = t.clientY; dx = dy = pulled = 0;
      const remInPx = parseFloat(getComputedStyle(document.documentElement).fontSize);
      mode = parentHref && startX < 1.25 * remInPx ? "edge" : window.scrollY <= 0 ? "pull" : null;
    };
    const move = (e: TouchEvent) => {
      if (!mode) return;
      const t = e.touches[0];
      dx = t.clientX - startX; dy = t.clientY - startY;
      if (mode === "edge") {
        if (dx < 0) dx = 0;
        main.style.transition = "none";
        main.style.translate = `${dx}px 0`;
      } else {
        pulled = dy > 0 && Math.abs(dy) > Math.abs(dx) ? Math.min(dy / (6 * parseFloat(getComputedStyle(document.documentElement).fontSize)), 1) : 0;
        setPull(pulled);
      }
    };
    const end = () => {
      if (mode === "edge") {
        main.style.transition = "translate 0.3s cubic-bezier(0.32, 0.72, 0, 1)";
        if (parentHref && dx > innerWidth * 0.35) {
          main.style.translate = "100% 0";
          router.push(parentHref);
        } else {
          main.style.translate = "0 0";
        }
      } else if (mode === "pull") {
        setPull(0);
        if (pulled >= 1) {
          setRefreshing(true);
          router.refresh();
          dispatchEvent(new Event(PULL_REFRESH));
          setTimeout(() => setRefreshing(false), 800);
        }
      }
      mode = null;
    };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: true });
    document.addEventListener("touchend", end);
    document.addEventListener("touchcancel", end);
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", end);
      document.removeEventListener("touchcancel", end);
    };
  }, [parentHref, router]);

  return (
    <>
      <header data-mobile-bar data-scrolled={scrolled || undefined} className="mobile-bar">
        <div className="relative flex h-11 items-center px-2">
          {parent ? (
            <Link href={parent.href} className="press flex min-w-0 items-center gap-0.5 rounded-full py-1.5 pr-3 pl-1 text-[1.0625rem] text-brand">
              <ChevronLeft className="h-7 w-7 shrink-0" strokeWidth={2.25} />
              <span className={cn("truncate transition-opacity duration-200", title && "opacity-0")}>{parent.label}</span>
            </Link>
          ) : (
            <div className={cn("flex min-w-0 items-center gap-2 px-2 transition-opacity duration-200", title && "opacity-0")}>
              <BrandMark icon={webapp.icon} name={webapp.name} primaryColor={webapp.primaryColor} className="h-7 w-7 rounded-md" />
              <WebappBrandText name={webapp.name} />
            </div>
          )}
          <p
            aria-hidden={!title}
            className={cn(
              "pointer-events-none absolute inset-x-20 truncate text-center text-[1.0625rem] font-semibold transition-[opacity,translate] duration-200",
              title ? "opacity-100" : "translate-y-1 opacity-0"
            )}
          >
            {title}
          </p>
        </div>
        {(pull > 0 || refreshing) && (
          <div aria-hidden className="pull-indicator" style={{ opacity: refreshing ? 1 : pull }}>
            <Spinner className={cn("h-5 w-5 text-muted-foreground", !refreshing && pull < 1 && "[animation-play-state:paused]")} />
          </div>
        )}
      </header>

      <nav aria-label="Tabs" data-minimized={minimized || undefined} className="tab-bar">
        <div className="tab-bar-tabs glass">
          {tabs.map(t => {
            const active = t === (tabs.find(x => x.href === nav.path) ?? tab);
            return (
              <Link
                key={t.href}
                href={t.href}
                aria-current={active ? "page" : undefined}
                aria-label={t.label}
                onClick={e => {
                  // A tap on the shrunken bar brings it back; tapping the tab you are on scrolls to the top
                  if (minimized) { e.preventDefault(); setMinimized(false); }
                  else if (active && path === t.href) { e.preventDefault(); window.scrollTo({ top: 0, behavior: "smooth" }); }
                  nav.press(t.href)(e);
                }}
                className={cn("tab-bar-item press", active ? "text-brand" : "text-foreground/80")}
              >
                <t.icon className="h-6 w-6 shrink-0" strokeWidth={active ? 2.25 : 1.75} />
                <span className="tab-bar-label">{t.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
