import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getAddresses } from "@/lib/dashboards/access";
import { dashboardByNumber, linkNumbers, versionOf } from "@/lib/dashboards/store";
import { getTalk } from "@/lib/ai-chat/talks";
import { connectedAis } from "@/lib/integrations/ai";
import { DashboardEditor } from "@/components/dashboards/DashboardEditor";

export const dynamic = "force-dynamic";

export default async function DashboardPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const d = await dashboardByNumber((await params).id);
  if (!d) notFound();
  const { id, name, layout, updatedAt } = d;
  const [numbers, addresses, said, ais] = await Promise.all([linkNumbers(), headers().then(getAddresses), getTalk("dashboard", id), connectedAis()]);
  // Reopened with Back or Forward: the editor starts again from what is saved now, never from an older layout
  return <DashboardEditor key={JSON.stringify([id, name, layout, said.length, said.at(-1)?.text])} initial={{ id, name, layout, updatedAt, version: versionOf(name, layout), number: numbers[id], addresses }} said={said} ais={ais} />;
}
