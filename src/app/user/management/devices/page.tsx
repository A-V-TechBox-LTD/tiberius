import { requireUser } from "@/lib/auth";
import { pageWrapper } from "@/lib/ui-conventions";
import { DevicesPage } from "@/components/integrations/DevicesPage";

export default async function Page() {
  await requireUser();
  return (
    // Full width: the device table has many columns and can hold hundreds of rows
    <div className={pageWrapper}>
      <DevicesPage />
    </div>
  );
}
