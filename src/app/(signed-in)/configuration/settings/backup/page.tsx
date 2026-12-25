import { requireUser } from "@/lib/auth";
import { everything } from "@/lib/transfer/export";
import { KINDS, type Kind } from "@/lib/transfer/file";
import { pageWrapper } from "@/lib/ui-conventions";
import { BackupSettings } from "@/components/configuration/BackupSettings";

export const dynamic = "force-dynamic";

export default async function Page() {
  const { isAdmin } = await requireUser();
  const all = await everything();
  const items = Object.fromEntries(KINDS.map(k => [k, all[k].map(({ id, name }) => ({ id, name }))])) as Record<Kind, { id: number; name: string }[]>;
  return <div className={pageWrapper}><BackupSettings items={items} admin={isAdmin} /></div>;
}
