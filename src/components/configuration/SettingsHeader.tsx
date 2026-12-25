"use client";

import Link from "next/link";
import { settingsFor } from "@/lib/nav";
import { useNavPath } from "@/lib/use-nav-path";
import { pageTitle } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

// The first line of Configuration → Settings: its tabs, each with its own address, then what the open one has there
// (children). admin: with the tabs only administrators have. A phone has a page per tab instead, opened from the list: its title is the tab's name
export function SettingsHeader({ tab, admin, children }: { tab?: string; admin: boolean; children?: React.ReactNode }) {
  const { path, press } = useNavPath();
  const tabs = settingsFor(admin), open = tabs.find(t => path.startsWith(t.href)) ?? tabs[0];
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
      <h1 className={cn(pageTitle, "md:hidden")}>{tab ?? "Settings"}</h1>
      <h1 className={cn(pageTitle, "max-md:hidden")}>Settings</h1>
      <div className="max-md:hidden">
        <nav aria-label="Settings" className="ui-tabs inline-flex h-9 items-center rounded-lg border border-edge bg-muted p-1 text-muted-foreground">
          {tabs.map(t => (
            <Link key={t.href} href={t.href} prefetch onClick={press(t.href)} aria-current={t === open ? "page" : undefined} data-state={t === open ? "active" : "inactive"}
              className="ui-tab inline-flex items-center rounded-md px-3 py-1 text-sm font-medium transition-all hover:text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs data-[state=active]:ring-1 data-[state=active]:ring-inset data-[state=active]:ring-highlight">
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
      {children}
    </div>
  );
}
