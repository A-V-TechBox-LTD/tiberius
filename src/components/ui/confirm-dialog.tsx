import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Asks before something is deleted. What Tiberius itself holds (a zone, a flow, a dashboard) is deleted; what goes on
// existing elsewhere (a device, an integration) is removed
export function ConfirmDialog({ open, onOpenChange, title, description, action, busy, onConfirm }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description: string; action: string; busy: boolean; onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="destructive" onClick={onConfirm} loading={busy}>{action}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
