import { DeleteButton } from "@/components/ui/delete-button";

export function DeleteDashboard({ id, ...rest }: { id: number; name: string; onDeleted: () => void; className?: string }) {
  return <DeleteButton {...rest} url={`/api/management/dashboards/${id}`} kind="Dashboard" description="Its pages and cards are deleted, and wall screens showing it stop. This can't be undone." />;
}
