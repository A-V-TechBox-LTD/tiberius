import { redirect } from "next/navigation";

// The Admin Area has no page of its own: it opens on Settings
export default function AdminPage() {
  redirect("/admin/settings");
}
