import { isIP } from "node:net";
import type { NextRequest } from "next/server";
import { outsidePeer } from "./internal-network";

// The rightmost X-Forwarded-For entry is the address the nearest proxy saw;
// entries to its left are supplied by the client and can be forged. Without a proxy all of it is.
export function getClientIp(req: NextRequest): string {
  const direct = outsidePeer(req.headers);
  if (direct) return direct;
  const forwarded = req.headers.get("x-forwarded-for")?.split(",").map(s => s.trim()).filter(Boolean);
  const ip = forwarded?.at(-1) ?? req.headers.get("x-real-ip")?.trim() ?? "";
  return isIP(ip) ? ip : "unknown";
}
