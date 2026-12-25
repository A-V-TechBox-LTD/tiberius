import Link from "next/link";
import { MonitorSmartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

// A wall screen on the internal network while Tiberius has no dashboards yet: it looks again by itself
export function WaitingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <meta httpEquiv="refresh" content="15" />
      <EmptyState icon={MonitorSmartphone} title="Waiting for the dashboard" description="There are no dashboards yet. This screen shows its own as soon as it is there."
        action={<Button asChild variant="outline"><Link href="/login">Sign in</Link></Button>} />
    </div>
  );
}
