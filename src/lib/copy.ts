// Copies text. Browsers give the clipboard only to https pages; over http it is copied from a hidden field instead.
// False when the browser refused
export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* http, or not allowed */ }
  // Inside the open dialog: one keeps the focus to itself
  const focused = document.activeElement as HTMLElement | null, field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.className = "sr-only";
  (focused?.closest("[role=dialog]") ?? document.body).append(field);
  try { field.select(); return document.execCommand("copy"); } catch { return false; }
  finally { field.remove(); focused?.focus(); }
}
