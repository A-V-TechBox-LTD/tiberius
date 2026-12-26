import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["bcrypt", "mysql2", "@azure/msal-node", "ws", "@sonn-audio/node-airplay", "@matter/main", "@matter/node", "@matter/nodejs", "@matter/protocol", "@matter/general", "@matter/types", "mqtt"],
  // No page uses next/image, so sharp (37 MB, a native binary for the build machine's architecture only)
  // stays out of the standalone output; the arm64 image then carries no amd64-only binary
  images: { unoptimized: true },
  outputFileTracingExcludes: { "*": ["node_modules/sharp/**", "node_modules/@img/**"] },
  async redirects() {
    const to = (source: string, destination: string, has?: { type: "query"; key: string; value: string }[]) => ({ source, destination, permanent: false, ...(has ? { has } : {}) });
    const C = "/configuration", tab = (value: string) => [{ type: "query" as const, key: "tab", value }];
    return [
      // Every address began with /user until v0.1.233
      to("/configuration/settings/name", `${C}/settings/branding`),   // until v0.1.235
      to("/configuration/floorplan", "/management/floorplans"),   // in v0.1.239
      to("/user", "/"),   // with the line below alone it would lead to an empty address
      to("/user/:path+", "/:path+"),
      // The Admin Area, there until v0.1.232, and the addresses its pages had before (bookmarks, installed apps); the first
      // match counts
      to("/admin/:section(management|automations|location)/:path*", "/:section/:path*"),
      to("/admin/settings", `${C}/settings/visual`, tab("themes")),
      to("/admin/settings", `${C}/settings/branding`, tab("name")),
      to("/admin/settings", `${C}/settings/:tab`, tab("(?<tab>timezone|notifications)")),
      to("/admin/settings/(general|name)", `${C}/settings/branding`),
      to("/admin/settings/(appearance|themes)", `${C}/settings/visual`),
      to("/admin/settings/(date-time|timezone)/:path*", `${C}/settings/timezone/:path*`),
      to("/admin/settings/permissions", `${C}/security?tab=groups`),
      to("/admin/settings/permissions/:id", `${C}/security/groups/:id`),
      to("/admin/(settings/notifications|notifications)/:path*", `${C}/settings/notifications`),
      to("/admin/users/:source/:id", `${C}/security/users/:id`),
      to("/admin/users/:path*", `${C}/security`),
      to("/admin/m365/:path*", `${C}/connectivity/m365/:path*`),
      to("/admin/email", `${C}/connectivity/email`),
      to("/admin/integrations/:path*", `${C}/connectivity/:path*`),
      to("/admin/:page(audit|connectivity|security)/:path*", `${C}/:page/:path*`),
      to("/admin/:page(account|whats-new)", "/:page"),
      to("/admin/system", "/management"),
      to("/admin/:path*", `${C}/settings`),
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
          { key: "Content-Security-Policy", value: `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://tile.openstreetmap.org https://*.scdn.co https://*.spotifycdn.com; media-src 'self' blob:; connect-src 'self'` },
        ],
      },
    ];
  },
};

export default nextConfig;
