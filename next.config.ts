import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["bcrypt", "mysql2", "@azure/msal-node", "ws", "@sonn-audio/node-airplay", "@matter/main", "@matter/node", "@matter/nodejs", "@matter/protocol", "@matter/general", "@matter/types", "mqtt"],
  // No page uses next/image, so sharp (37 MB, a native binary for the build machine's architecture only)
  // stays out of the standalone output; the arm64 image then carries no amd64-only binary
  images: { unoptimized: true },
  outputFileTracingExcludes: { "*": ["node_modules/sharp/**", "node_modules/@img/**"] },
  // There is no landing page: the site root opens the login screen. The smart-home pages were in the Admin Area until v0.1.174
  async redirects() {
    return [
      { source: "/", destination: "/login", permanent: false },
      { source: "/admin/:section(management|automations|location)/:path*", destination: "/user/:section/:path*", permanent: false },
      // The System pages' addresses before v0.1.191 (bookmarks, installed apps); the first match counts
      { source: "/admin/settings/general", destination: "/admin/settings/name", permanent: false },
      { source: "/admin/settings/appearance", destination: "/admin/settings/themes", permanent: false },
      { source: "/admin/settings/date-time/:path*", destination: "/admin/settings/timezone/:path*", permanent: false },
      { source: "/admin/settings/permissions", destination: "/admin/security?tab=groups", permanent: false },
      { source: "/admin/settings/permissions/:id", destination: "/admin/security/groups/:id", permanent: false },
      { source: "/admin/notifications/:path*", destination: "/admin/settings/notifications/:path*", permanent: false },
      { source: "/admin/users/:source/:id", destination: "/admin/security/users/:id", permanent: false },
      { source: "/admin/users/:path*", destination: "/admin/security", permanent: false },
      { source: "/admin/m365/:path*", destination: "/admin/connectivity/m365/:path*", permanent: false },
      { source: "/admin/email", destination: "/admin/connectivity/email", permanent: false },
      // Connectivity was called Integrations until v0.1.211
      { source: "/admin/integrations/:path*", destination: "/admin/connectivity/:path*", permanent: false },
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
          { key: "Content-Security-Policy", value: `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://api.iconify.design https://tile.openstreetmap.org https://*.scdn.co https://*.spotifycdn.com; media-src 'self' blob:; connect-src 'self' https://api.iconify.design` },
        ],
      },
    ];
  },
};

export default nextConfig;
