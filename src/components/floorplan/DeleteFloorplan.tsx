import { DeleteButton } from "@/components/ui/delete-button";

export function DeleteFloorplan({ id, ...rest }: { id: number; name: string; onDeleted: () => void; className?: string }) {
  return <DeleteButton {...rest} url={`/api/management/floorplans/${id}`} kind="Floorplan" description="Its picture and the places of its devices are deleted, and dashboards stop showing it. The devices stay. This can't be undone." />;
}
