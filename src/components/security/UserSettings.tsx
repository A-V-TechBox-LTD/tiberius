"use client";

// A person on a phone (/user/configuration/security/users/[id]), as in iOS Settings: every change is saved the moment it is made.
// From md they are edited in a dialog (UserDialog)
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ListSection, ListRow, ListField } from "@/components/ui/inset-list";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import type { Group } from "@/components/security/GroupsTab";
import { groupsOf, RemoveUserDialog } from "@/components/security/UsersTab";
import { save, goUp } from "@/lib/instant-save";
import type { PagedUser } from "@/lib/use-user-pages";

export function UserSettings({ user, groups, isSelf }: { user: PagedUser; groups: Group[]; isSelf: boolean }) {
  const router = useRouter();
  const [state, setState] = useState(user);
  const [saved, setSaved] = useState(user);
  const [removing, setRemoving] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const entra = user.source === "azure";

  async function put(change: Partial<PagedUser>) {
    setState(s => ({ ...s, ...change }));
    if (await save("/api/configuration/users", { id: user.id, ...change }, "PUT")) { setSaved(s => ({ ...s, ...change })); router.refresh(); }
    else setState(saved);
  }

  function commitText(key: "username" | "displayName") {
    const value = (state[key] ?? "").trim();
    // A local user needs a username: an emptied field goes back to the saved one
    if (key === "username" && !value) { setState(s => ({ ...s, username: saved.username })); return; }
    if (value === (saved[key] ?? "")) return;
    put({ [key]: value });
  }

  async function changePassword() {
    setBusy(true);
    const ok = await save("/api/configuration/users", { id: user.id, password }, "PUT");
    setBusy(false);
    if (!ok) return;
    setChangingPassword(false);
    setPassword("");
    toast.success("Password changed");
  }

  const local = groups.filter(g => !g.entra), managed = groupsOf(user, groups).filter(g => g.entra);
  const toggleGroup = (id: number) => put({ groupIds: state.groupIds.includes(id) ? state.groupIds.filter(g => g !== id) : [...state.groupIds, id] });

  return (
    <>
      {!entra ? (
        <ListSection>
          <ListField label="Username" autoComplete="username" value={state.username ?? ""} onChange={v => setState(s => ({ ...s, username: v }))} onCommit={() => commitText("username")} />
          <ListField label="Display Name" placeholder="Optional" value={state.displayName ?? ""} onChange={v => setState(s => ({ ...s, displayName: v }))} onCommit={() => commitText("displayName")} />
        </ListSection>
      ) : (
        <ListSection footer="Name and email come from Entra ID. Change them there.">
          <ListRow label="Name" value={user.displayName ?? "—"} />
          <ListRow label="Email" value={user.email} />
        </ListSection>
      )}

      <ListSection footer={state.disabled ? "They can't sign in until this is turned back on." : undefined}>
        <ListRow label="Allow Sign-in">
          <Switch aria-label="Allow Sign-in" disabled={isSelf} checked={!state.disabled} onCheckedChange={v => put({ disabled: !v })} />
        </ListRow>
      </ListSection>

      <ListSection header="Groups" footer={state.groupIds.length === 0 ? "Without a group, they can't sign in." : managed.length ? "The groups of Entra ID are chosen there." : undefined}>
        {local.map(g => <ListRow key={g.id} label={g.name} checked={state.groupIds.includes(g.id)} onClick={() => toggleGroup(g.id)} />)}
        {managed.map(g => <ListRow key={g.id} label={g.name} value="Entra ID" />)}
      </ListSection>

      {!entra && (
        <ListSection>
          <ListRow label="Change Password" tone="action" onClick={() => setChangingPassword(true)} />
        </ListSection>
      )}
      {!isSelf && (
        <ListSection>
          <ListRow label={<span className="block text-center">Remove User</span>} tone="destructive" onClick={() => setRemoving(true)} />
        </ListSection>
      )}

      <Dialog open={changingPassword} onOpenChange={o => { setChangingPassword(o); setPassword(""); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Change Password</DialogTitle></DialogHeader>
          <form onSubmit={e => { e.preventDefault(); if (password.length >= 8) changePassword(); }}>
            <Input aria-label="New password" placeholder="New password (8 or more characters)" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => { setChangingPassword(false); setPassword(""); }}>Cancel</Button>
              <Button type="submit" disabled={password.length < 8} loading={busy}>Change</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <RemoveUserDialog user={removing ? user : null} groups={groups} onClose={() => setRemoving(false)} onRemoved={() => goUp(router, "/user/configuration/security")} />
    </>
  );
}
