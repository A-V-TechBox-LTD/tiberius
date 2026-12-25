import { isIP } from "node:net";
import type { NextRequest } from "next/server";

// The rightmost X-Forwarded-For entry is the address the nearest proxy saw;
// entries to its left are supplied by the client and can be forged.
export function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",").map(s => s.trim()).filter(Boolean);
  const ip = forwarded?.at(-1) ?? req.headers.get("x-real-ip")?.trim() ?? "";
  return isIP(ip) ? ip : "unknown";
}
