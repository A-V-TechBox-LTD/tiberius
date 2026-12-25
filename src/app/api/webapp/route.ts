import { NextResponse } from "next/server";
import { getWebappInfo, iconUrl } from "@/lib/webapp";

export async function GET() {
  const info = await getWebappInfo();
  return NextResponse.json({
    name: info.name,
    title: info.title,
    tabTitle: info.tabTitle,
    icon: info.icon,
    colours: info.colours,
    ownColours: info.ownColours,
    iconUrl: iconUrl(info.icon, encodeURIComponent(info.primaryColor)),
  });
}
