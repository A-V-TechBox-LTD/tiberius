import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { listAreas } from "@/lib/location/areas";
import { pageWrapper } from "@/lib/ui-conventions";
import { AreaPage } from "@/components/location/AreaPage";

export const dynamic = "force-dynamic";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const [{ id }, areas] = await Promise.all([params, listAreas()]);
  const area = areas.find(a => String(a.number) === id);
  if (!area) notFound();
  return (
    <div className={pageWrapper}>
      <AreaPage key={area.id} initial={area} areas={areas} />
    </div>
  );
}
