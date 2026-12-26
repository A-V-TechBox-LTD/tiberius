import { NextResponse } from "next/server";
import { getWebappInfo } from "@/lib/webapp";
import { APP_NAME } from "@/lib/webapp-shared";

export async function GET() {
  const info = await getWebappInfo();
  return NextResponse.json({
    name: APP_NAME,
    title: info.title,
    colours: info.colours,
    ownColours: info.ownColours,
  });
}
