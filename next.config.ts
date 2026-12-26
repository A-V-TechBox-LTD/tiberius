import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["bcrypt", "mysql2", "@azure/msal-node", "ws", "@sonn-audio/node-airplay", "@matter/main", "@matter/node", "@matter/nodejs", "@matter/protocol", "@matter/general", "@matter/types", "mqtt"],
  // No page uses next/image, so sharp (37 MB, a native binary for the build machine's architecture only)
  // stays out of the standalone output; the arm64 image then carries no amd64-only binary
  images: { unoptimized: true },
  outputFileTracingExcludes: { "*": ["node_modules/sharp/**", "node_modules/@img/**"] },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(self)" },
          { key: "Content-Security-Policy", value: `default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://tile.openstreetmap.org https://*.scdn.co https://*.spotifycdn.com; media-src 'self' blob:; connect-src 'self'` },
        ],
      },
    ];
  },
};

export default nextConfig;
