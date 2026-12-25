"use client";

import { ListSection, ListRow } from "@/components/ui/inset-list";
import { logout } from "@/lib/logout";

// Log out on the Account page
export function LogoutRow() {
  return (
    <ListSection>
      <ListRow label={<span className="block text-center">Log out</span>} tone="destructive" onClick={logout} />
    </ListSection>
  );
}
