import { NextRequest, NextResponse } from "next/server";
import { endSessions } from "@/lib/auth";
import { getBaseUrl } from "@/lib/base-url";

export async function POST(req: NextRequest) {
  const res = NextResponse.redirect(`${getBaseUrl(req)}/login`, 303);
  await endSessions(req, res);
  return res;
}
