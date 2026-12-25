import { requireUser } from "@/lib/auth";
import { homeChoices, homeOf } from "@/lib/dashboards/home";
import { kioskState } from "@/lib/dashboards/kiosk";
import { linkNumbers } from "@/lib/dashboards/store";
import { listAreas } from "@/lib/location/areas";
import { listScenes } from "@/lib/automations/scenes";
import { pageWrapper } from "@/lib/ui-conventions";
import { HomeDashboard } from "@/components/HomeDashboard";
import { HomePage } from "@/components/HomePage";

export default async function Page() {
  const user = await requireUser();
  const [home, dashboards] = await Promise.all([homeOf(user.id), homeChoices()]);
  const choice = { current: home && { id: home.id, number: (await linkNumbers())[home.id], name: home.name }, dashboards };
  if (home) return <div className={pageWrapper}><HomeDashboard choice={choice} token={home.token} initial={await kioskState(home)} /></div>;
  const [areas, scenes] = await Promise.all([listAreas(), listScenes()]);
  return (
    <div className={pageWrapper}>
      <HomePage areas={areas} scenes={scenes} choice={choice} />
    </div>
  );
}
