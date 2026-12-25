import type { MetadataRoute } from "next";
import { getWebappInfo } from "@/lib/webapp";
import { APP_NAME, appIconUrl } from "@/lib/webapp-shared";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const webapp = await getWebappInfo();
  return {
    name: APP_NAME,
    short_name: APP_NAME,
    description: `${APP_NAME} application`,
    id: "/user",   // what an installed app is known by: another one would make it a second app
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: ([192, 512] as const).flatMap(size => (["any", "maskable"] as const).map(purpose => ({
      src: appIconUrl(webapp.icon, webapp.primaryColor, size), sizes: `${size}x${size}`, type: "image/png", purpose,
    }))),
  };
}
