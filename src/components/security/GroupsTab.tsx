"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { TabActions } from "@/components/ui/tab-card";
import { Chip, SecurityRow, SourceChip } from "@/components/security/rows";
import { TIBERIUS_PERMISSIONS } from "@/lib/permissions";
import { save } from "@/lib/instant-save";
import { useLast } from "@/lib/use-last";

export interface Group { id: number; number: number; name: string; description: string | null; permissions: string[]; userCount: number; entra: boolean }

export const opens = (g: Pick<Group, "permissions">) => TIBERIUS_PERMISSIONS.filter(p => g.permissions.includes(p.key)).map(p => p.label);
export const members = (g: Group) => `${g.userCount} user${g.userCount === 1 ? "" : "s"}`;
export const toggled = (list: string[], key: string) => list.includes(key) ? list.filter(k => k !== key) : [...list, key];

export function GroupsTab({ groups, add, onChanged }: { groups: Group[]; add: React.ReactNode; onChanged: () => void }) {
  const [editing, setEditing] = useState<Group | null>(null);
  const [removing, setRemoving] = useState<Group | null>(null);
  return (
    <>
      <TabActions><div className="max-md:hidden">{add}</div></TabActions>
      {groups.length === 0 ? <div className="p-4"><EmptyState icon={ShieldCheck} title="No groups yet" description="A group says what the people in it are: administrators or users." /></div> : (
        <div className="divide-y">
          {groups.map(g => (
            <SecurityRow key={g.id} noun="group" name={g.name} line={[members(g), g.description].filter(Boolean).join(" · ")} page={`/user/configuration/security/groups/${g.number}`}
              chips={<><SourceChip entra={g.entra} />{opens(g).map(p => <Chip key={p}>{p}</Chip>)}</>}
              onEdit={() => setEditing(g)} onRemove={() => setRemoving(g)} />
          ))}
        </div>
      )}
      {editing && <GroupDialog group={editing} onClose={() => setEditing(null)} onDone={onChanged} />}
      <RemoveGroupDialog group={removing} onClose={() => setRemoving(null)} onRemoved={onChanged} />
    </>
  );
}

// What a group's people are
export function AreaChoice({ value, onChange }: { value: string[]; onChange: (keys: string[]) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>Role</Label>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {TIBERIUS_PERMISSIONS.map(p => (
          <label key={p.key} className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={value.includes(p.key)} onChange={() => onChange(toggled(value, p.key))} className="h-4 w-4 rounded accent-primary" />{p.label}
          </label>
        ))}
      </div>
    </div>
  );
}

// A new local group, or a group's details: an Entra ID group keeps the name and members it has there
export function GroupDialog({ group, onClose, onDone }: { group?: Group; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ name: group?.name ?? "", description: group?.description ?? "", permissions: group?.permissions ?? ["user"] });
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    const ok = await save(`/api/configuration/groups${group ? `?id=${group.id}` : ""}`, { name: form.name.trim(), description: form.description.trim(), permissions: form.permissions }, group ? "PUT" : "POST");
    setBusy(false);
    if (!ok) return;
    toast.success(group ? "Group updated" : "Group added");
    onClose();
    onDone();
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{group?.name ?? "Add local group"}</DialogTitle>
          {group?.entra && <DialogDescription>{members(group)} · its name and members come from Entra ID, read every hour and at each sign-in</DialogDescription>}
        </DialogHeader>
        <form onSubmit={e => { e.preventDefault(); if (form.name.trim()) submit(); }} className="flex flex-col gap-4">
          {!group?.entra && <Label className="flex flex-col gap-1.5">Name<Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} maxLength={255} /></Label>}
          <Label className="flex flex-col gap-1.5">Description<Input value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} maxLength={500} placeholder="Optional" /></Label>
          <AreaChoice value={form.permissions} onChange={permissions => setForm(f => ({ ...f, permissions }))} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!form.name.trim()} loading={busy}>{group ? "Save" : "Add Group"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RemoveGroupDialog({ group: removing, onClose, onRemoved }: { group: Group | null; onClose: () => void; onRemoved: () => void }) {
  const [busy, setBusy] = useState(false);
  const group = useLast(removing);
  async function remove() {
    if (!group) return;
    setBusy(true);
    const ok = await save(`/api/configuration/groups?id=${group.id}`, undefined, "DELETE");
    setBusy(false);
    if (!ok) return;
    onClose();
    onRemoved();
  }
  return (
    <Dialog open={!!removing} onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Remove {group?.name}?</DialogTitle></DialogHeader>
        <p className="text-sm">
          {group?.entra ? "Its members lose what it opens; those in no other group leave the list. The group in Entra ID isn't changed, and you can add it again."
            : "The people in it lose what it opens. This can't be undone."}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button variant="destructive" onClick={remove} loading={busy}>Remove Group</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
