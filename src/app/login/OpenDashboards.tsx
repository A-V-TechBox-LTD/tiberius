import Link from "next/link";
import { ChevronRight, MonitorSmartphone } from "lucide-react";
import { Button } from "@/components/ui/button";

// Instead of the sign-in, on the internal network: the dashboards, one press away
export function OpenDashboards({ dashboards }: { dashboards: { name: string; href: string }[] }) {
  return (
    <div className="flex flex-col gap-2">
      {dashboards.map(d => (
        <a key={d.href} href={d.href} className="ui-card flex items-center gap-3 rounded-xl border border-edge bg-card p-3 font-medium shadow-xs transition-colors hover:bg-accent/40">
          <MonitorSmartphone className="h-5 w-5 shrink-0 text-brand" /><span className="min-w-0 flex-1 wrap-break-word">{d.name}</span><ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        </a>
      ))}
      <Button asChild variant="ghost" className="mt-2"><Link href="/login?sign-in">Sign in</Link></Button>
    </div>
  );
}
