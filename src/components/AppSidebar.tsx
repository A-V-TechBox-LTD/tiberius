"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Mic, Search, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { HOME, sectionsFor, type NavItem } from "@/lib/nav";
import { useNavPath } from "@/lib/use-nav-path";
import type { WebappInfo } from "@/lib/webapp";
import { WebappBrandText } from "@/components/WebappBrandText";
import { BrandMark } from "@/components/BrandMark";
import { AccountMenu } from "@/components/AccountMenu";
import { CommandPalette, type PaletteItem } from "@/components/CommandPalette";
import { MobileShell } from "@/components/MobileShell";
import { VoiceSheet } from "@/components/voice/VoiceSheet";
import { useVoice } from "@/components/voice/use-voice";

interface Props {
  user: { email: string; displayName?: string | null; isAdmin: boolean };
  webapp: WebappInfo;
  voice: boolean;   // it can be talked to: the microphone button is there
}

// Desktop: sidebar with brand and search at the top, navigation, account menu at the bottom.
// Phone: MobileShell (title bar and floating tab bar)
export default function AppSidebar({ user, webapp, voice: canTalk }: Props) {
  const voice = useVoice();
  const { path, press } = useNavPath();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const isMac = useSyncExternalStore(() => () => {}, () => /Mac|iPhone|iPad/.test(navigator.platform), () => false);

  const sections = sectionsFor(user.isAdmin);

  // On a low screen the rows sit closer, so that the whole menu shows without scrolling
  const navLink = (item: NavItem) => {
    const active = item.exact ? path === item.href : path.startsWith(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={press(item.href)}
        className={cn(
          "ui-nav-item group flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors [@media(max-height:48rem)]:py-1",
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
      {navLink(HOME)}
      {sections.map(section => (
        <div key={section.title} className="mt-4 [@media(max-height:48rem)]:mt-2">
          <p className="ui-nav-section px-2.5 pb-1 text-[0.6875rem] font-medium uppercase tracking-wider text-muted-foreground">{section.title}</p>
          <div className="flex flex-col gap-px">
            {section.items.map(item => navLink(item))}
          </div>
        </div>
      ))}
    </>
  );

  const paletteItems: PaletteItem[] = [
    { group: "Pages", ...HOME },
    ...sections.flatMap(section => section.items.map(item => ({ group: section.title, ...item }))),
    ...(user.isAdmin ? [{ group: "Account", href: "/whats-new", label: "What's New", icon: Sparkles }] : []),
  ];

  return (
    <>
      {/* ── Desktop sidebar ── */}
      <aside className="ui-sidebar ui-panel hidden w-56 shrink-0 flex-col overflow-hidden md:flex">
        <div className="flex h-14 shrink-0 items-center gap-2.5 px-4 border-b">
          <BrandMark />
          <WebappBrandText title={webapp.title} />
        </div>

        <div className="flex gap-2 px-3 pt-3">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md border bg-card px-2.5 py-1.5 text-sm text-muted-foreground shadow-xs transition-colors hover:text-foreground"
          >
            <Search className="h-4 w-4 shrink-0" />
            <span className="flex-1 text-left">Search…</span>
            <kbd className="rounded border bg-muted px-1.5 font-sans text-[0.6875rem]">{isMac ? "⌘K" : "Ctrl K"}</kbd>
          </button>
          {canTalk && (
            <button type="button" onClick={voice.start} aria-label="Talk to Tiberius" title="Talk to Tiberius"
              className="flex shrink-0 items-center rounded-md border bg-card px-2 text-muted-foreground shadow-xs transition-colors hover:text-foreground"><Mic className="h-4 w-4" /></button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto p-3 flex flex-col [@media(max-height:48rem)]:py-2">
          {navList()}
        </nav>

        <div className="ui-sidebar-footer shrink-0 border-t p-2">
          <AccountMenu user={user} />
        </div>
      </aside>

      <MobileShell onTalk={canTalk ? voice.start : undefined} />
      <VoiceSheet voice={voice} />

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} pages={paletteItems} />
    </>
  );
}
