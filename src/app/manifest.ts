import type { MetadataRoute } from "next";
import { APP_NAME } from "@/lib/webapp-shared";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: APP_NAME,
    description: `${APP_NAME} application`,
    id: "/user",   // what an installed app is known by: another one would make it a second app
    start_url: "/",
    display: "standalone",
    background_color: "#09090b",
    theme_color: "#09090b",
    icons: ([192, 512] as const).flatMap(size => ([["any", "app"], ["maskable", "maskable"]] as const).map(([purpose, file]) => ({
      src: `/icons/${file}-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose,
    }))),
  };
}
