"use client";

// The parts the Users and Groups lists share: a row's chips, its name (opens it), its actions
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SwipeRow } from "@/components/ui/swipe-row";
import { listRow } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

const chip = "shrink-0 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium max-md:text-xs";
export const SourceChip = ({ entra }: { entra: boolean }) => <span className={cn(chip, "bg-muted text-muted-foreground")}>{entra ? "Entra ID" : "Local"}</span>;
export const Chip = ({ children, title }: { children: React.ReactNode; title?: string }) => <span className={cn(chip, "bg-primary/10 text-brand")} title={title}>{children}</span>;

export function SecurityRow({ name, chips, line, page, noun, faded, control, onEdit, onRemove }: {
  name: string; chips: React.ReactNode; line: string; noun: string;
  page: string;                 // its page on a phone
  faded?: boolean; control?: React.ReactNode; onEdit: () => void;
  onRemove?: () => void;        // none: it can't be removed here
}) {
  const router = useRouter();
  const open = () => { if (matchMedia("(max-width: 47.99rem)").matches) router.push(page); else onEdit(); };
  const row = (
    <div className={cn(listRow, "px-4 md:px-5")}>
      <button type="button" onClick={open} className={cn("min-w-0 flex-1 text-left transition-opacity", faded && "opacity-50")}>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 text-sm font-medium wrap-break-word max-md:text-base">{name}</span>{chips}
        </span>
        <span className="block text-xs wrap-break-word text-muted-foreground max-md:text-sm">{line}</span>
      </button>
      <div className="flex shrink-0 items-center gap-1">
        {control}
        <Button size="icon" variant="ghost" className="ml-1 h-8 w-8 max-md:hidden pointer-coarse:hidden" aria-label={`Edit ${noun}`} onClick={onEdit}><Pencil className="h-3.5 w-3.5" /></Button>
        <Button size="icon" variant="ghost" className={cn("h-8 w-8 max-md:hidden pointer-coarse:hidden", !onRemove && "invisible")} aria-label={`Remove ${noun}`} onClick={onRemove}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
      </div>
    </div>
  );
  return onRemove ? <SwipeRow actions={[{ label: "Remove", icon: Trash2, onClick: onRemove, destructive: true }]}>{row}</SwipeRow> : row;
}
