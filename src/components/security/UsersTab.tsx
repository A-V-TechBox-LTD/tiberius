"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { TabActions } from "@/components/ui/tab-card";
import { GroupPicker } from "@/components/security/GroupPicker";
import type { Group } from "@/components/security/GroupsTab";
import { Chip, SecurityRow, SourceChip } from "@/components/security/rows";
import { save } from "@/lib/instant-save";
import { useLast } from "@/lib/use-last";
import type { PagedUser, UserPages } from "@/lib/use-user-pages";
import { cn } from "@/lib/utils";

export const nameOf = (u: PagedUser) => u.displayName || u.username || u.email;
export const groupsOf = (u: PagedUser, groups: Group[]) => groups.filter(g => u.groupIds.includes(g.id));

// Everyone who can sign in, A to Z, 200 at a time with Load More; the search covers every account
export function UsersTab({ users: list, groups, selfId, add, onChanged }: { users: UserPages; groups: Group[]; selfId: number; add: React.ReactNode; onChanged: () => void }) {
  const [editing, setEditing] = useState<PagedUser | null>(null);
  const [removing, setRemoving] = useState<PagedUser | null>(null);
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  async function allow(u: PagedUser, on: boolean) {
    list.update(u.id, { disabled: !on });
    if (!await save("/api/configuration/users", { id: u.id, disabled: !on }, "PUT")) list.update(u.id, { disabled: on });
  }

  return (
    <>
      <TabActions>
        {/* A phone has room for it only below the tabs: from ten people on */}
        <div className={cn("relative min-w-0 flex-1 md:flex-none", list.all <= 10 && "max-md:hidden")}>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Search users" value={list.query} onChange={e => list.setQuery(e.target.value)} placeholder="Search" enterKeyHint="search" className="pl-9 md:h-8 md:w-56" />
        </div>
        <div className="max-md:hidden">{add}</div>
      </TabActions>

      {list.users.length === 0 ? <p className="py-12 text-center text-sm text-muted-foreground">No Results</p> : (
        <div className="divide-y">
          {list.users.map(u => {
            const names = groupsOf(u, groups).map(g => g.name);
            return (
              <SecurityRow key={u.id} noun="user" name={nameOf(u)} line={u.source === "azure" ? u.email : u.username ?? u.email} page={`/configuration/security/users/${u.number}`} faded={u.disabled}
                // The first two groups, then how many more, so a row stays short with any number
                chips={<><SourceChip entra={u.source === "azure"} />{names.slice(0, 2).map(n => <Chip key={n}>{n}</Chip>)}{names.length > 2 && <Chip title={names.slice(2).join(", ")}>+{names.length - 2}</Chip>}</>}
                control={<Switch checked={!u.disabled} onCheckedChange={on => allow(u, on)} disabled={u.id === selfId} aria-label={`${nameOf(u)} can sign in`} title={u.disabled ? "Can't sign in" : "Can sign in"} />}
                onEdit={() => setEditing(u)} onRemove={u.id === selfId ? undefined : () => setRemoving(u)} />
            );
          })}
        </div>
      )}
      {(list.hasMore || list.searching) && list.users.length > 0 && (
        <div className="flex items-center justify-between gap-3 border-t px-5 py-2.5 text-xs text-muted-foreground">
          <span>{list.hasMore ? `${list.users.length} of ${plural(list.total, list.searching ? "result" : "user")}` : plural(list.total, "result")}</span>
          {list.hasMore && <Button size="sm" variant="outline" onClick={list.loadMore} loading={list.loadingMore}>Load More</Button>}
        </div>
      )}

      {editing && <UserDialog user={editing} groups={groups} onClose={() => setEditing(null)} onDone={onChanged} />}
      <RemoveUserDialog user={removing} groups={groups} onClose={() => setRemoving(null)} onRemoved={onChanged} />
    </>
  );
}

// The groups of Entra ID a person is in: shown, not chosen here
export const EntraGroupsNote = ({ groups }: { groups: Group[] }) => groups.length > 0 && (
  <p className="text-xs text-muted-foreground">From Entra ID: {groups.map(g => g.name).join(", ")}</p>
);

// A new local user, or anyone's details: a person from Entra ID keeps the name and email they have there
export function UserDialog({ user, groups, onClose, onDone }: { user?: PagedUser; groups: Group[]; onClose: () => void; onDone: () => void }) {
  const entra = user?.source === "azure";
  const local = groups.filter(g => !g.entra), managed = user ? groupsOf(user, groups).filter(g => g.entra) : [];
  const [form, setForm] = useState({ username: user?.username ?? "", displayName: user?.displayName ?? "", password: "", groupIds: (user?.groupIds ?? []).filter(id => local.some(g => g.id === id)) });
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof form>) => setForm(f => ({ ...f, ...change }));
  const valid = entra || (form.username.trim() && (form.password ? form.password.length >= 8 : !!user));

  async function submit() {
    setBusy(true);
    const ok = await save("/api/configuration/users", {
      ...(user ? { id: user.id } : {}), groupIds: form.groupIds,
      ...(entra ? {} : { username: form.username.trim(), displayName: form.displayName.trim() || (user ? "" : undefined), ...(form.password ? { password: form.password } : {}) }),
    }, user ? "PUT" : "POST");
    setBusy(false);
    if (!ok) return;
    toast.success(user ? "User updated" : "User added");
    onClose();
    onDone();
  }

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{user ? nameOf(user) : "Add local user"}</DialogTitle>
          {entra && <DialogDescription>{user.email} · name and email come from Entra ID</DialogDescription>}
        </DialogHeader>
        <form onSubmit={e => { e.preventDefault(); if (valid) submit(); }} className="flex flex-col gap-4">
          {!entra && (
            <>
              <Field label="Username"><Input value={form.username} onChange={e => set({ username: e.target.value })} autoComplete="off" autoCapitalize="off" spellCheck={false} /></Field>
              <Field label="Display name"><Input value={form.displayName} onChange={e => set({ displayName: e.target.value })} placeholder="Optional" /></Field>
              <Field label={user ? "New password" : "Password"}><Input type="password" autoComplete="new-password" value={form.password} onChange={e => set({ password: e.target.value })} placeholder={user ? "Empty keeps the present one" : "8 or more characters"} /></Field>
            </>
          )}
          <div className="flex flex-col gap-1.5">
            <Label>Groups</Label>
            <GroupPicker groups={local} value={form.groupIds} onChange={groupIds => set({ groupIds })} />
            <EntraGroupsNote groups={managed} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!valid} loading={busy}>{user ? "Save" : "Add User"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => <Label className="flex flex-col gap-1.5">{label}{children}</Label>;

export function RemoveUserDialog({ user: removing, groups, onClose, onRemoved }: { user: PagedUser | null; groups: Group[]; onClose: () => void; onRemoved: () => void }) {
  const [busy, setBusy] = useState(false);
  const user = useLast(removing);
  // A group of Entra ID would add them again: say where to take them out instead
  const via = user && groupsOf(user, groups).find(g => g.entra);
  async function remove() {
    if (!user) return;
    setBusy(true);
    const ok = await save(`/api/configuration/users?id=${user.id}`, undefined, "DELETE");
    setBusy(false);
    if (!ok) return;
    onClose();
    onRemoved();
  }
  return (
    <Dialog open={!!removing} onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{via ? `${user && nameOf(user)} is in ${via.name}` : `Remove ${user ? nameOf(user) : ""}?`}</DialogTitle></DialogHeader>
        <p className="text-sm">
          {via ? `${via.name} is an Entra ID group, so its members are chosen in Entra ID. Take them out of it there, or turn them off here.`
            : user?.source === "azure" ? "They can't sign in any more. Their Microsoft account isn't changed, and you can add them again."
            : "They can't sign in any more, and their account and password are deleted. This can't be undone."}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{via ? "Close" : "Cancel"}</Button>
          {!via && <Button variant="destructive" onClick={remove} loading={busy}>Remove User</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
