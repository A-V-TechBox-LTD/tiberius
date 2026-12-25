import { cn } from "@/lib/utils";
import { listBox, rowList } from "@/lib/ui-conventions";

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-muted", className)} />;
}

// Placeholder rows shaped like SettingRow / listRow, shown while data loads
export function RowsSkeleton({ rows = 3, boxed = false }: { rows?: number; boxed?: boolean }) {
  return (
    <div className={cn(rowList, boxed && listBox)} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={cn("flex items-center justify-between gap-4", boxed ? "px-3 py-3" : "py-3")}>
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-8 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}
