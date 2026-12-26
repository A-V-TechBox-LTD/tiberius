"use client";

import { createContext, useContext, useState } from "react";
import { createPortal } from "react-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { rowCard, tabActions, tabBar } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

const Bar = createContext<HTMLElement | null>(null);

export interface CardTab { value: string; label: React.ReactNode; content: React.ReactNode }

// A card whose first row holds its tabs (Connectivity, Security, a UniFi console; Settings has the same with addresses: SettingsPage). The open tab puts its own actions on that row's right with
// TabActions. A tab once opened stays as it was left, so what was typed there isn't lost: Radix shows every force-mounted
// tab, so the closed ones are hidden here. The tab is in the address (?tab=), so a link, Back and a reload keep it. On a
// phone the tabs fill the row.
export function TabCard({ tabs, tab, onTab }: { tabs: CardTab[]; tab?: string; onTab?: (value: string) => void }) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [chosen, setChosen] = useState(tab);
  const open = tabs.some(t => t.value === chosen) ? chosen : tabs[0]?.value;
  const [visited, setVisited] = useState([open]);
  if (!visited.includes(open)) setVisited([...visited, open]);
  function choose(value: string) {
    setChosen(value);
    onTab?.(value);
    window.history.replaceState(null, "", `?tab=${value}`);
  }
  return (
    <Tabs value={open} onValueChange={choose} className={rowCard}>
      <div className={tabBar}>
        <TabsList>{tabs.map(t => <TabsTrigger key={t.value} value={t.value}>{t.label}</TabsTrigger>)}</TabsList>
        <div ref={setBar} className={tabActions} />
      </div>
      {tabs.map(t => (
        <TabsContent key={t.value} value={t.value} forceMount={visited.includes(t.value) || undefined} className="data-[state=inactive]:hidden">
          <Bar.Provider value={t.value === open ? bar : null}>{t.content}</Bar.Provider>
        </TabsContent>
      ))}
    </Tabs>
  );
}

export function TabActions({ children }: { children: React.ReactNode }) {
  const bar = useContext(Bar);
  return bar && createPortal(children, bar);
}

// The inside of a tab that is a form or setting rows (a list goes edge to edge instead)
export const TabBody = ({ className, children }: { className?: string; children: React.ReactNode }) => <div className={cn("px-5 pt-1 pb-4", className)}>{children}</div>;
