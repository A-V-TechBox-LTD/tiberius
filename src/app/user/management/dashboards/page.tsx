import { headers } from "next/headers";
import { getAddresses } from "@/lib/dashboards/access";
import { requireUser } from "@/lib/auth";
import { linkNumbers, listDashboards } from "@/lib/dashboards/store";
import { DashboardsList } from "@/components/dashboards/DashboardsList";

export const dynamic = "force-dynamic";

export default async function DashboardsPage() {
  await requireUser();
  const [all, addresses, numbers] = await Promise.all([listDashboards(), headers().then(getAddresses), linkNumbers()]);
  const dashboards = all.map(d => ({
    id: d.id, name: d.name, number: numbers[d.id], pages: d.layout.pages.length, cards: d.layout.pages.reduce((n, p) => n + p.cards.length, 0),
  }));
  return <DashboardsList dashboards={dashboards} addresses={addresses} />;
}
