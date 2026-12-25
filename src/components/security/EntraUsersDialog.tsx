"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { RowsSkeleton } from "@/components/ui/skeleton";
import { GroupChecklist } from "@/components/security/GroupChecklist";

interface DirectoryUser {
  oid: string;
  email: string;
  displayName: string | null;
  userId: number | null;
  local: boolean;   // has a password here too: removed under Users, not from this list
}

// The directory's people: check people to add them, uncheck to remove; people being added get groups
// in a second step. Mount it to open it; it loads the directory itself and calls onDone after changes.
export function EntraUsersDialog({ groups, onClose, onDone }: { groups: { id: number; name: string }[]; onClose: () => void; onDone: () => void }) {
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<DirectoryUser[]>([]);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [initialInWebapp, setInitialInWebapp] = useState<Set<string>>(new Set());
  const [groupIds, setGroupIds] = useState<number[]>([]);
  // Two steps: 1 = choose users, 2 = groups for the users being added (only when someone is being added)
  const [step, setStep] = useState<1 | 2>(1);
  const [applying, setApplying] = useState(false);

  // The directory loads when the dialog opens (the parent mounts it on open)
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    let live = true;
    fetch("/api/configuration/users/entra").catch(() => null).then(async r => {
      const d = await r?.json().catch(() => null);
      if (!live) return;
      if (!r?.ok || !d) { toast.error(d?.error ?? "Couldn't read the directory", { duration: 15000, closeButton: true }); close.current(); return; }
      const all: DirectoryUser[] = d.users ?? [];
      setUsers(all);
      const inWebapp = new Set(all.filter(u => u.userId !== null).map(u => u.oid));
      setInitialInWebapp(inWebapp);
      setSelected(new Set(inWebapp));
      setLoading(false);
    });
    return () => { live = false; };
  }, []);

  async function applyChanges() {
    const toAdd = users.filter(u => selected.has(u.oid) && !initialInWebapp.has(u.oid));
    const toRemove = users.filter(u => !selected.has(u.oid) && initialInWebapp.has(u.oid) && u.userId !== null);

    if (toAdd.length === 0 && toRemove.length === 0) {
      onClose();
      return;
    }

    setApplying(true);
    // What was done before a failure stays: the list behind is read again either way
    const failed = (why: string) => { toast.error(why, { duration: 15000, closeButton: true }); onDone(); };
    try {
      // The API takes up to 100 users per request
      for (let i = 0; i < toAdd.length; i += 100) {
        const r = await fetch("/api/configuration/users/entra", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            users: toAdd.slice(i, i + 100).map(u => ({ oid: u.oid, email: u.email, displayName: u.displayName })),
            groupIds: groupIds,
          }),
        }).catch(() => null);
        if (!r?.ok) { failed((await r?.json().catch(() => null))?.error ?? "Couldn't add the users"); return; }
      }

      for (const u of toRemove) {
        const r = await fetch(`/api/configuration/users?id=${u.userId}`, { method: "DELETE" }).catch(() => null);
        if (!r?.ok) { failed((await r?.json().catch(() => null))?.error ?? `Couldn't remove ${u.email}`); return; }
      }

      const parts: string[] = [];
      if (toAdd.length > 0) parts.push(`Added ${toAdd.length} user${toAdd.length !== 1 ? "s" : ""}`);
      if (toRemove.length > 0) parts.push(`Removed ${toRemove.length} user${toRemove.length !== 1 ? "s" : ""}`);
      toast.success(parts.join(", "));
      onClose();
      onDone();
    } finally { setApplying(false); }
  }

  const filtered = users.filter(u =>
    u.email.toLowerCase().includes(filter.toLowerCase()) ||
    (u.displayName ?? "").toLowerCase().includes(filter.toLowerCase())
  );

  const toAddCount = [...selected].filter(oid => !initialInWebapp.has(oid)).length;
  const toRemoveCount = [...initialInWebapp].filter(oid => !selected.has(oid)).length;
  const hasChanges = toAddCount > 0 || toRemoveCount > 0;

  const applyLabel = (() => {
    if (applying) return null;
    if (!hasChanges) return "No changes";
    const parts: string[] = [];
    if (toAddCount > 0) parts.push(`Add ${toAddCount} user${toAddCount !== 1 ? "s" : ""}`);
    if (toRemoveCount > 0) parts.push(`Remove ${toRemoveCount}`);
    return parts.join(" · ");
  })();

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{step === 1 ? "Add users from Entra ID" : `Groups for ${toAddCount} new user${toAddCount !== 1 ? "s" : ""}`}</DialogTitle>
          <p className="text-xs text-muted-foreground pt-1">
            {step === 1
              ? "Tick people to add them, untick to remove."
              : "Choose what the new users can do. You can change a person's groups later under Users."}
          </p>
        </DialogHeader>
        {toAddCount > 0 && !loading && (
          <div aria-hidden className="flex gap-1.5">
            <span className="h-1 flex-1 rounded-full bg-primary" />
            <span className={`h-1 flex-1 rounded-full ${step === 2 ? "bg-primary" : "bg-muted"}`} />
          </div>
        )}
        {loading ? (
          <RowsSkeleton rows={4} />
        ) : step === 2 ? (
          <div className="space-y-2">
            <GroupChecklist groups={groups} value={groupIds} onChange={setGroupIds} />
            {groupIds.length === 0 && groups.length > 0 && (
              <p className="text-xs text-muted-foreground">Without a group, the new users can&apos;t sign in yet.</p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                className="pl-8"
                placeholder="Filter by name or email…"
                value={filter}
                onChange={e => setFilter(e.target.value)}
              />
            </div>

            {filtered.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">{users.length ? "No users match your filter." : "The directory has no users."}</p>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-1 border rounded-lg p-2">
                <div className="flex justify-between text-xs text-muted-foreground px-1 pb-1">
                  <span>{filtered.length} user{filtered.length !== 1 ? "s" : ""}{toAddCount > 0 && ` · ${toAddCount} to add`}</span>
                  <div className="flex gap-3">
                    <button type="button" className="hover:text-foreground transition-colors"
                      onClick={() => setSelected(prev => { const n = new Set(prev); filtered.forEach(u => n.add(u.oid)); return n; })}>
                      Select all
                    </button>
                    <button type="button" className="hover:text-foreground transition-colors"
                      onClick={() => setSelected(prev => { const n = new Set(prev); filtered.forEach(u => { if (!u.local) n.delete(u.oid); }); return n; })}>
                      Deselect all
                    </button>
                  </div>
                </div>
                {filtered.map(u => (
                  <label key={u.oid} className="flex items-center gap-2.5 p-2 rounded-lg hover:bg-muted/50 cursor-pointer w-full min-w-0">
                    <input
                      type="checkbox"
                      checked={selected.has(u.oid)}
                      disabled={u.local}
                      onChange={() => {
                        const next = new Set(selected);
                        if (!next.delete(u.oid)) next.add(u.oid);
                        setSelected(next);
                      }}
                      className="h-4 w-4 rounded accent-primary shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{u.displayName ?? u.email}</p>
                      {u.displayName && <p className="text-xs text-muted-foreground truncate">{u.email}</p>}
                    </div>
                    {u.userId !== null && (
                      <Badge variant="outline" className="shrink-0 border-transparent bg-success/12 text-success">{u.local ? "Local account" : "Added"}</Badge>
                    )}
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          {step === 1 ? (
            <>
              <Button variant="outline" onClick={onClose}>Cancel</Button>
              {toAddCount > 0 ? (
                <Button onClick={() => setStep(2)}>Next: groups<ArrowRight className="h-4 w-4 ml-1.5" /></Button>
              ) : (
                <Button onClick={applyChanges} disabled={loading || !hasChanges} loading={applying}>{applyLabel}</Button>
              )}
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => setStep(1)} disabled={applying}><ArrowLeft className="h-4 w-4 mr-1.5" />Back</Button>
              <Button onClick={applyChanges} loading={applying}>{applyLabel}</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
