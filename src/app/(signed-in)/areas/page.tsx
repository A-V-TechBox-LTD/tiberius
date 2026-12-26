import { requireUser } from "@/lib/auth";
import { listAreas } from "@/lib/location/areas";
import { pageWrapper } from "@/lib/ui-conventions";
import { AreasList } from "@/components/location/AreasList";

export const dynamic = "force-dynamic";

export default async function AreasPage() {
  await requireUser();
  return (
    <div className={pageWrapper}>
      <AreasList areas={await listAreas()} />
    </div>
  );
}
