import { shared } from "@/lib/shared";
type Entry = { count: number; resetAt: number };
const store = shared("rate limit store", () => new Map<string, Entry>());
const MAX_ENTRIES = 10_000;

export function isRateLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = store.get(key);

  if (!entry || now > entry.resetAt) {
    // Forged IPs or usernames would otherwise grow the map without bound
    if (store.size >= MAX_ENTRIES) for (const [k, e] of store) if (now > e.resetAt) store.delete(k);
    store.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }

  if (entry.count >= limit) return true;
  entry.count++;
  return false;
}
