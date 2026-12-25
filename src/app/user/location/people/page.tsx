import { requireUser } from "@/lib/auth";
import { listPeople } from "@/lib/location/people";
import { listZones } from "@/lib/location/zones";
import { pageWrapper } from "@/lib/ui-conventions";
import { PeoplePage } from "@/components/location/PeoplePage";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireUser();
  const [zones, people] = await Promise.all([listZones(), listPeople()]);
  return (
    // Full width: the map takes the room
    <div className={pageWrapper}>
      <PeoplePage zones={zones} people={people} />
    </div>
  );
}
