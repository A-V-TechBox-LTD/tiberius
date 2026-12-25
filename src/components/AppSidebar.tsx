"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { UserRound, Search, Sparkles, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { HOME, HOME_SECTIONS, SYSTEM_ITEMS, type NavItem } from "@/lib/nav";
import { useNavPath } from "@/lib/use-nav-path";
import type { WebappInfo } from "@/lib/webapp";
import { WebappBrandText } from "@/components/WebappBrandText";
import { BrandMark } from "@/components/BrandMark";
import { AccountMenu } from "@/components/AccountMenu";
import { CommandPalette, type PaletteItem } from "@/components/CommandPalette";
import { MobileShell } from "@/components/MobileShell";
import type { Area } from "@/lib/auth";

interface Props {
  area: Area;
  user: { email: string; displayName?: string | null };
  webapp: WebappInfo;
  adminAccess: boolean;
}

// One shell for both areas. Desktop: sidebar with brand and search at the top, navigation, account menu at the bottom.
// Phone: MobileShell (title bar and floating tab bar)
export default function AppSidebar({ area, user, webapp, adminAccess }: Props) {
  const { path, press } = useNavPath();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const isMac = useSyncExternalStore(() => () => {}, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false);

  // Switching areas lives in the account menu
  const otherArea = area === "admin"
    ? { href: "/user", label: "User Area", icon: UserRound }
    : { href: "/admin/settings", label: "Admin Area", icon: ShieldCheck };
  const sections = area === "user" ? HOME_SECTIONS : [{ title: "System", items: SYSTEM_ITEMS }];

  const navLink = (item: NavItem) => {
    const active = item.exact ? path === item.href : path.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={press(item.href)}
        className={cn(
          "ui-nav-item group flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors",
          active ? "nav-active font-medium" : "text-muted-foreground hover:bg-accent hover:text-foreground"
        )}
      >
        <item.icon className={cn("h-4 w-4 shrink-0", active ? "nav-active-icon" : "opacity-70 group-hover:opacity-100")} />
        {item.label}
      </Link>
    );
  };

  const navList = () => (
    <>
      {area === "user" && navLink(HOME)}
      {sections.map(section => (
        <div key={section.title} className="mt-4 first:mt-1">
          <p className="ui-nav-section px-2.5 pb-1 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground">{section.title}</p>
          <div className="flex flex-col gap-px">
            {section.items.map(item => navLink(item))}
          </div>
        </div>
      ))}
    </>
  );

  const paletteItems: PaletteItem[] = [
    ...(area === "user" ? [{ group: "Pages", ...HOME }] : []),
    ...sections.flatMap(section => section.items.map(item => ({ group: section.title, ...item }))),
    ...(adminAccess ? [{ group: "Account", ...otherArea }, { group: "Account", href: "/admin/whats-new", label: "What's New", icon: Sparkles }] : []),
  ];

  return (
    <>
      {/* ── Desktop sidebar ── */}
      <aside className="ui-sidebar ui-panel hidden w-56 shrink-0 flex-col overflow-hidden md:flex">
        <div className="flex h-14 shrink-0 items-center gap-2.5 px-4 border-b">
          <BrandMark icon={webapp.icon} name={webapp.name} primaryColor={webapp.primaryColor} />
          <WebappBrandText name={webapp.name} title={webapp.title} />
        </div>

        <div className="px-3 pt-3">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex w-full items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 text-sm text-muted-foreground shadow-xs transition-colors hover:text-foreground"
          >
            <Search className="h-4 w-4 shrink-0" />
            <span className="flex-1 text-left">Search…</span>
            <kbd className="rounded border bg-muted px-1.5 font-sans text-[0.6875rem]">{isMac ? "⌘K" : "Ctrl K"}</kbd>
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 flex flex-col">
          {navList()}
        </nav>

        <div className="ui-sidebar-footer shrink-0 border-t p-2">
          <AccountMenu user={user} adminAccess={adminAccess} otherArea={otherArea} />
        </div>
      </aside>

      <MobileShell area={area} webapp={webapp} />

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} pages={paletteItems} />
    </>
  );
}
