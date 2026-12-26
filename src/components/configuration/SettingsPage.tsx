"use client";

import Link from "next/link";
import { settingsFor } from "@/lib/nav";
import { useNavPath } from "@/lib/use-nav-path";
import { pageInner, pageTitle, rowCard, tabActions, tabBar, tabItem, tabList } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

// A page of Configuration → Settings. From md: one card like Connectivity's, its tabs (each with its own address) on the
// first row with what the open one has there (actions) on the right. A phone has a page per tab instead, opened from the
// list: its title is the tab's name, and what is in it are cards of their own (data-plain="md")
export function SettingsPage({ tab, admin, actions, children }: { tab: string; admin: boolean; actions?: React.ReactNode; children: React.ReactNode }) {
  const { path, press } = useNavPath();
  const tabs = settingsFor(admin), open = tabs.find(t => path.startsWith(t.href)) ?? tabs[0];
  return (
    <div className={pageInner}>
      <h1 className={cn(pageTitle, "mb-4 md:hidden")}>{tab}</h1>
      <h1 className={cn(pageTitle, "mb-4 max-md:hidden")}>Settings</h1>
      <div data-plain="phone" className={rowCard}>
        <div className={tabBar}>
          <nav aria-label="Settings" className={cn(tabList, "max-md:hidden")}>
            {tabs.map(t => (
              <Link key={t.href} href={t.href} prefetch onClick={press(t.href)} aria-current={t === open ? "page" : undefined} data-state={t === open ? "active" : "inactive"} className={tabItem}>{t.label}</Link>
            ))}
          </nav>
          {actions && <div className={cn(tabActions, "max-md:mb-3 max-md:border-0 max-md:p-0")}>{actions}</div>}
        </div>
        {children}
      </div>
    </div>
  );
}
