"use client";

import { Check } from "lucide-react";
import type { Theme } from "@/lib/design-themes";
import { saveTheme, useShownTheme } from "@/lib/theme-client";
import { rowCard } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

const MODES = [{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }] as const;

// Configuration → Settings → Visual: System, Light or Dark for the signed-in user, chosen from a small picture of each
export function VisualSettings({ initial }: { initial: Theme }) {
  const mode = useShownTheme(initial);
  return (
    <section aria-label="Appearance" className="max-w-3xl">
      <div className="grid grid-cols-3 gap-3">
        {MODES.map(m => (
          <button key={m.value} type="button" aria-pressed={mode === m.value} onClick={() => saveTheme(m.value)} className={cn(rowCard, "press text-left transition-shadow", mode === m.value && "ring-2 ring-primary")}>
            <Picture mode={m.value} />
            <span className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-sm font-semibold">{m.label}{mode === m.value && <Check aria-hidden className="h-4 w-4 shrink-0 text-brand" />}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-sm text-muted-foreground">System follows each device. Your choice is only yours and applies wherever you sign in.</p>
    </section>
  );
}

// A page with its sidebar, light and dark; System shows half of each
function Picture({ mode }: { mode: Theme }) {
  const page = (dark: boolean) => {
    const ink = (alpha: number) => ({ background: dark ? `rgb(255 255 255 / ${alpha})` : `rgb(25 28 45 / ${alpha})` });
    return (
      <span className="absolute inset-0 flex gap-[6%] p-[8%]" style={{ background: dark ? "#14161f" : "#eef1f7" }}>
        <span className="w-1/4 rounded-sm" style={ink(0.12)} />
        <span className="flex flex-1 flex-col gap-[10%]">
          <span className="h-[14%] w-1/2 rounded-sm bg-primary" />
          <span className="flex-1 rounded-sm" style={ink(0.12)} />
          <span className="flex-1 rounded-sm" style={ink(0.12)} />
        </span>
      </span>
    );
  };
  return (
    <span aria-hidden className="relative block aspect-[16/10] overflow-hidden border-b">
      {page(mode === "dark")}
      {mode === "system" && <span className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">{page(true)}</span>}
    </span>
  );
}
