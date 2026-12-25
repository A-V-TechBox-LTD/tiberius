import { requireUser } from "@/lib/auth";
import { listZones } from "@/lib/location/zones";
import { pageWrapper } from "@/lib/ui-conventions";
import { ZonesPage } from "@/components/location/ZonesPage";

export const dynamic = "force-dynamic";

export default async function Page() {
  await requireUser();
  return (
    // Full width: the map takes the room
    <div className={pageWrapper}>
      <ZonesPage zones={await listZones()} />
    </div>
  );
}
