"use client";

import Link from "next/link";
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { ChevronsUpDown, LogOut, Sparkles } from "lucide-react";
import { logout } from "@/lib/logout";
import { Avatar } from "@/components/BrandMark";
import { menuContent, menuItem } from "@/lib/ui-conventions";
import { cn } from "@/lib/utils";

interface Props {
  user: { email: string; displayName?: string | null };
  adminAccess: boolean;
  otherArea: { href: string; label: string; icon: React.ElementType }; // shown to admin sessions
}

// Account button at the bottom of the sidebar (both areas): the other area and What's New (admins), Log out
export function AccountMenu({ user, adminAccess, otherArea }: Props) {
  const name = user.displayName || user.email;

  return (
    <DropdownMenuPrimitive.Root modal={false}>
      <DropdownMenuPrimitive.Trigger
        aria-label="Account menu"
        className="flex w-full min-w-0 items-center gap-2.5 rounded-md p-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/40 data-[state=open]:bg-accent"
      >
        <Avatar name={name} />
        <span className="min-w-0 flex-1">
          <span className="block wrap-break-word text-sm font-medium leading-tight">{name}</span>
          {user.displayName && <span className="block wrap-break-word text-xs text-muted-foreground">{user.email}</span>}
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={16}
          className={cn(menuContent, "w-[var(--radix-dropdown-menu-trigger-width)] min-w-52")}
        >
          {adminAccess && (
            <>
              <DropdownMenuPrimitive.Item asChild className={menuItem}>
                <Link href="/admin/whats-new"><Sparkles className="h-4 w-4 text-muted-foreground" />What&apos;s New</Link>
              </DropdownMenuPrimitive.Item>
              <DropdownMenuPrimitive.Separator className="my-1 h-px bg-border" />
              <DropdownMenuPrimitive.Item asChild className={menuItem}>
                <Link href={otherArea.href}><otherArea.icon className="h-4 w-4 text-muted-foreground" />{otherArea.label}</Link>
              </DropdownMenuPrimitive.Item>
              <DropdownMenuPrimitive.Separator className="my-1 h-px bg-border" />
            </>
          )}
          <DropdownMenuPrimitive.Item onSelect={logout} className={menuItem}>
            <LogOut className="h-4 w-4 text-muted-foreground" />
            Log out
          </DropdownMenuPrimitive.Item>
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
