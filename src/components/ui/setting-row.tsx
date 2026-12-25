import { cn } from "@/lib/utils";

// One settings line: label + optional description on the left, control on the right.
// Wide controls (inputs, selects) stack under the label in a narrow card (rowList is the size container); `inline` keeps short ones (switches, small buttons) beside it.
export function SettingRow({ label, description, badge, inline, className, children }: {
  label: React.ReactNode;
  description?: React.ReactNode;
  badge?: React.ReactNode;
  inline?: boolean;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("flex py-3", inline ? "items-center justify-between gap-4" : "flex-col gap-2 @sm:flex-row @sm:items-center @sm:justify-between @sm:gap-6", className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium">{label}{badge}</div>
        {description && <div className="text-xs text-muted-foreground mt-0.5">{description}</div>}
      </div>
      {children !== undefined && <div className={inline ? "shrink-0 max-w-[60%]" : "min-w-0 @sm:shrink-0"}>{children}</div>}
    </div>
  );
}
