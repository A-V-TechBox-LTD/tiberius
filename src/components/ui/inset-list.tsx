import Link from "next/link";
import { Check, ChevronRight, ChevronsUpDown, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { LinkChevron } from "@/components/ui/link-pending";

// iOS inset grouped lists (Settings on a phone, the System tab): a rounded group with an optional header above and
// footer below. Separators start where the row's text starts, past its icon tile, as on iOS (globals.css: .inset-list).
export function ListSection({ header, footer, className, children }: {
  header?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("mb-8", className)}>
      {header && <h2 className="px-4 pb-1.5 text-[0.8125rem] uppercase text-muted-foreground">{header}</h2>}
      <div className="ui-card inset-list overflow-hidden rounded-xl border border-edge bg-card shadow-xs">{children}</div>
      {footer && <p className="px-4 pt-1.5 text-[0.8125rem] leading-snug text-muted-foreground">{footer}</p>}
    </section>
  );
}

// The brand-coloured square in front of a row, as in iOS Settings
export function ListTile({ icon: Icon }: { icon: React.ElementType }) {
  return (
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
      <Icon className="h-4 w-4" />
    </span>
  );
}

interface RowProps {
  label: React.ReactNode;
  sublabel?: React.ReactNode;
  media?: React.ReactNode;          // tile, swatches or avatar in front
  value?: React.ReactNode;          // grey text on the right
  checked?: boolean;                // checkmark on the right (pick one of a list)
  menu?: boolean;                   // up-down chevron: the row opens a menu in place
  chevron?: boolean;                // right chevron: the row opens something (always on with href)
  tone?: "default" | "action" | "destructive"; // action/destructive: centred-left coloured text, no chevron
  href?: string;
  onClick?: () => void;
  className?: string;
  children?: React.ReactNode;       // control on the right (Switch…)
}

// One row: media, label (+ sublabel), value or control, and a chevron when it opens a page
export function ListRow({ label, sublabel, media, value, checked, menu, chevron, tone = "default", href, onClick, className, children }: RowProps) {
  const body = (
    <>
      {media}
      <span className="inset-row-body flex min-h-11 min-w-0 flex-1 items-center gap-2 py-2 pr-4">
        <span className="min-w-0 flex-1">
          <span className={cn("block wrap-break-word", tone === "action" && "text-brand", tone === "destructive" && "text-destructive")}>{label}</span>
          {sublabel && <span className="block wrap-break-word text-[0.8125rem] text-muted-foreground">{sublabel}</span>}
        </span>
        {value !== undefined && <span className="max-w-[55%] shrink-0 wrap-break-word text-muted-foreground">{value}</span>}
        {children}
        {checked && <Check className="h-5 w-5 shrink-0 text-brand" strokeWidth={2.5} />}
        {menu && <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground/70" />}
        {href ? <LinkChevron /> : chevron && <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground/50" />}
      </span>
    </>
  );
  const cls = cn("inset-row flex w-full items-center gap-3 pl-4 text-left", (href || onClick) && "transition-colors hover:bg-accent/60 active:bg-accent", className);
  if (href) return <Link href={href} className={cn("relative isolate", cls)}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cls}>{body}</button>;
  return <div className={cls}>{body}</div>;
}

// A row that opens the native picker (the iOS menu or wheel): label, the chosen option (or `shown`), an up-down chevron
export function ListMenu({ label, value, options, onChange, shown }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; shown?: React.ReactNode }) {
  return (
    <div className="relative transition-colors active:bg-accent">
      <ListRow label={label} value={shown ?? options.find(o => o.value === value)?.label ?? value} menu />
      <select aria-label={label} value={value} onChange={e => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
        {!options.some(o => o.value === value) && <option value={value}>{value}</option>}
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

// A value set by an environment variable on the server: a lock and the variable's name, instead of a control
export function LockedValue({ name }: { name: string }) {
  return <span className="flex items-center gap-1 font-mono text-[0.8125rem]"><Lock className="h-3.5 w-3.5 shrink-0 text-warning" />{name}</span>;
}

// A text field inside a row: label on the left, the value typed on the right, as in iOS forms
export function ListField({ label, value, onChange, onCommit, placeholder, maxLength, type = "text", autoComplete, inputMode }: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  onCommit: () => void;            // on leaving the field or pressing Return
  placeholder?: string;
  maxLength?: number;
  type?: "text" | "password" | "email";
  autoComplete?: string;           // "username", "new-password"… also turns off capitals and spell check
  inputMode?: "numeric" | "email" | "url" | "text";
}) {
  return (
    <label className="inset-row flex w-full items-center gap-3 pl-4">
      <span className="inset-row-body flex min-h-11 min-w-0 flex-1 items-center gap-3 py-2 pr-4">
        <span className="shrink-0">{label}</span>
        <input
          type={type}
          autoComplete={autoComplete}
          inputMode={inputMode}
          autoCapitalize={autoComplete ? "off" : undefined}
          spellCheck={autoComplete ? false : undefined}
          value={value}
          onChange={e => onChange(e.target.value)}
          onBlur={onCommit}
          onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
          placeholder={placeholder}
          maxLength={maxLength}
          enterKeyHint="done"
          className="min-w-0 flex-1 bg-transparent text-right text-muted-foreground outline-none placeholder:text-muted-foreground/50 focus:text-foreground"
        />
      </span>
    </label>
  );
}
