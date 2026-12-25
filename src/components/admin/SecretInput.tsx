"use client";

import { useState } from "react";
import { Eye, EyeOff, CheckCircle2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

// Password/key field: masked when locked by env, shows "Configured" when a value is stored and the field is untouched.
export function SecretInput({ value, onChange, placeholder, isSet, locked, className }: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  isSet: boolean;
  locked?: boolean;
  className?: string;
}) {
  const [show, setShow] = useState(false);
  const configured = isSet && value === "";
  if (locked) return <Input type="password" value="••••••••" readOnly disabled className={cn("bg-muted/50 text-muted-foreground cursor-not-allowed", className)} />;
  return (
    <div className={cn("relative", className)}>
      <Input
        type={show ? "text" : "password"}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={configured ? "••••••••" : placeholder}
        className={configured ? "pr-28 border-success focus-visible:border-success focus-visible:ring-success/25" : "pr-10"}
      />
      {configured ? (
        <span className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1 text-xs font-medium text-success bg-success/12 rounded-full px-2 py-0.5 pointer-events-none select-none">
          <CheckCircle2 className="h-3 w-3 shrink-0" /> Configured
        </span>
      ) : (
        <button type="button" className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" onClick={() => setShow(v => !v)} aria-label={show ? "Hide" : "Show"}>
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      )}
    </div>
  );
}
