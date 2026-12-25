"use client";

// Configuration → Security: who can sign in (Users) and what they are (Groups), local ones and those of Entra ID in one
// list each. From md a person or group is edited in a dialog; on a phone it has its own page, and swiping a row removes it.
import { useState } from "react";
import { useRouter } from "next/navigation";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, CloudDownload, Plus, UserRound, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TabCard } from "@/components/ui/tab-card";
import { UsersTab, UserDialog } from "@/components/security/UsersTab";
import { GroupsTab, GroupDialog, type Group } from "@/components/security/GroupsTab";
import { EntraUsersDialog } from "@/components/security/EntraUsersDialog";
import { EntraGroupsDialog } from "@/components/security/EntraGroupsDialog";
import { useUserPages, type UserPage } from "@/lib/use-user-pages";
import { menuContent, menuItem, pageTitle } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

type Adding = "user" | "entra-users" | "group" | "entra-groups" | null;

export function SecurityPage({ tab: first, users: initial, groups, selfId }: { tab: "users" | "groups"; users: UserPage; groups: Group[]; selfId: number }) {
  const router = useRouter();
  const users = useUserPages(initial);
  const [tab, setTab] = useState<string>(first);
  const [adding, setAdding] = useState<Adding>(null);
  const local = groups.filter(g => !g.entra);

  // Each list shows the other: a group how many are in it, a person their groups
  const changed = () => { users.reload(); router.refresh(); };
  const close = () => setAdding(null);
  const add = (round: boolean) => <AddMenu what={tab === "groups" ? "Group" : "User"} round={round} onAdd={from => setAdding(tab === "groups" ? (from === "local" ? "group" : "entra-groups") : (from === "local" ? "user" : "entra-users"))} />;

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className={pageTitle}>Security</h1>
        <div className="md:hidden">{add(true)}</div>
      </div>
      <TabCard tab={tab} onTab={setTab} tabs={[
        { value: "users", label: "Users", content: <UsersTab users={users} groups={groups} selfId={selfId} add={add(false)} onChanged={changed} /> },
        { value: "groups", label: "Groups", content: <GroupsTab groups={groups} add={add(false)} onChanged={changed} /> },
      ]} />

      {adding === "user" && <UserDialog groups={groups} onClose={close} onDone={changed} />}
      {adding === "entra-users" && <EntraUsersDialog groups={local} onClose={close} onDone={changed} />}
      {adding === "group" && <GroupDialog onClose={close} onDone={changed} />}
      {adding === "entra-groups" && <EntraGroupsDialog onClose={close} onDone={changed} />}
    </>
  );
}

function AddMenu({ what, round, onAdd }: { what: "User" | "Group"; round: boolean; onAdd: (from: "local" | "entra") => void }) {
  const Local = what === "User" ? UserRound : UsersRound;
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        {round
          ? <Button size="icon" className="rounded-full" aria-label={`Add ${what}`}><Plus className="h-5 w-5" /></Button>
          : <Button size="sm" className="shrink-0"><Plus className="mr-1.5 h-4 w-4" />Add {what}<ChevronDown className="ml-1.5 h-3.5 w-3.5" /></Button>}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={6} collisionPadding={16} className={cn(menuContent, "min-w-44")}>
          <Menu.Item onSelect={() => onAdd("local")} className={menuItem}><Local className="h-4 w-4 text-muted-foreground" />Local {what.toLowerCase()}</Menu.Item>
          <Menu.Item onSelect={() => onAdd("entra")} className={menuItem}><CloudDownload className="h-4 w-4 text-muted-foreground" />From Entra ID</Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
