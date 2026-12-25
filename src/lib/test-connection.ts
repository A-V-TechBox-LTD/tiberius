import { toast } from "sonner";

// Test Connection of Email Settings and Microsoft 365: the result is a toast (a failure stays up longer, with a close
// button, so the reason can be read)
export async function testConnection(url: string, success: string): Promise<void> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
  if (r?.ok) { toast.success(success); return; }
  const why = r ? (await r.json().catch(() => null))?.error ?? "Test failed" : "Tiberius can't be reached. Check the connection";
  toast.error(why, { duration: 15000, closeButton: true });
}
