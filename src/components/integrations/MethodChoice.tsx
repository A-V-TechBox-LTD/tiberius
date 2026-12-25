"use client";

import { cn } from "@/lib/utils";

export interface MethodOption {
  value: string;
  title: string;
  description: React.ReactNode;   // one short line
}

// The ways to connect as one either/or choice: equal cards side by side, each with a radio dot; the chosen one is
// outlined. The first option is the recommended one and is chosen by default. The chosen way's fields go below the cards.
export function MethodChoice({ question, value, options, onChange }: {
  question: string;
  value: string;
  options: MethodOption[];
  onChange: (value: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={question} className="grid min-w-0 grid-cols-2 gap-2">
      <p className="col-span-2 text-sm font-medium">{question}</p>
      {options.map(o => {
        const chosen = o.value === value;
        return (
          <div
            key={o.value}
            role="radio"
            aria-checked={chosen}
            tabIndex={chosen ? 0 : -1}
            onClick={() => !chosen && onChange(o.value)}
            onKeyDown={e => {
              if (e.target !== e.currentTarget) return;
              if (e.key === " " || e.key === "Enter") { e.preventDefault(); onChange(o.value); }
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const i = options.findIndex(x => x.value === value);
                onChange(options[(i + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length].value);
              }
            }}
            className={cn(
              "flex h-full min-w-0 gap-2.5 rounded-xl border p-3 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/40",
              chosen ? "border-brand ring-1 ring-inset ring-highlight" : "cursor-pointer border-edge hover:bg-accent/50",
            )}
          >
            <span aria-hidden className={cn("mt-0.5 h-[1.125rem] w-[1.125rem] shrink-0 rounded-full border-2", chosen ? "border-[0.3125rem] border-brand" : "border-muted-foreground/40")} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{o.title}</span>
              <p className="mt-0.5 text-sm text-muted-foreground">{o.description}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
