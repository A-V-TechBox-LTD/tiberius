import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Inter } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";
import { AppToaster } from "@/components/AppToaster";
import { FreshOnBack } from "@/components/FreshOnBack";
import { ThemeSync } from "@/components/ThemeSync";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import { UpdateOverlay } from "@/components/UpdateOverlay";
import { getWebappInfo } from "@/lib/webapp";
import { APP_NAME, brandCssVars } from "@/lib/webapp-shared";
import { bootTime } from "@/lib/boot";
import { glassVars, serializeGlassStyles } from "@/lib/design-themes";
import { shownTheme } from "@/lib/user-theme";

// Exposed as CSS variables; globals.css picks the UI font per design theme (--font-ui).
// Inter (the open font closest to SF and Adwaita Sans) is only downloaded when a platform theme uses it.
const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", preload: false });
// Geist Mono: the Spatial theme's HUD lettering (also downloaded only when used)
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", preload: false });

export async function generateMetadata(): Promise<Metadata> {
  const webapp = await getWebappInfo();
  return {
    title: webapp.title ? `${APP_NAME} · ${webapp.title}` : APP_NAME,
    description: webapp.title || `${APP_NAME} application`,
    // Browsers take the SVG (older ones the .ico); iPhones only take a PNG for the home-screen icon
    icons: {
      icon: [{ url: "/favicon.ico", sizes: "48x48" }, { url: "/favicon.svg", type: "image/svg+xml", sizes: "any" }],
      apple: { url: "/icons/apple-180.png", sizes: "180x180", type: "image/png" },
    },
  };
}

export const viewport: Viewport = {
  // Content runs under the iPhone's status bar and home indicator; the shell pads itself with env(safe-area-inset-*)
  viewportFit: "cover",
  themeColor: [
    // The phone's status bar matches the iOS grouped background; MobileShell keeps it in step with the app's theme
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // The signed-in user's theme; signed out, the one this browser showed last
  const { own, theme, design: dataDesign, glass: styles } = await shownTheme(await cookies());
  const dataTheme = theme === "system" ? undefined : theme;
  // The design theme's customization (Settings → Themes), as CSS variables. It can be always dark (Mode: Dark; Spatial is by
  // default), whatever Light / Dark / System says
  const glass = glassVars(dataDesign, styles[dataDesign]);
  const forcedDark = styles[dataDesign].dark;
  const webapp = await getWebappInfo();

  return (
    <html
      lang="en"
      className={`${geist.variable} ${inter.variable} ${geistMono.variable}`}
      {...(dataTheme ? { "data-theme": dataTheme } : {})}
      data-design-theme={dataDesign}
      {...(forcedDark ? { "data-glass-dark": "" } : {})}
      style={{ ...brandCssVars(webapp.primaryColor, webapp.accentColor), ...glass } as React.CSSProperties}
    >
      <head>
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        {/* The name under the home-screen icon (otherwise iOS uses the browser tab title) */}
        <meta name="apple-mobile-web-app-title" content={APP_NAME} />
      </head>
      <body>
        <div aria-hidden className="brand-rule pointer-events-none fixed inset-x-0 top-0 z-[60] h-0.5" />
        {/* app-root is made inert while the update screen is up */}
        <div id="app-root">{children}</div>
        {/* boot: the server process this page came from; the live stream reports the current one */}
        <UpdateOverlay brand={webapp.primaryColor} boot={bootTime()} />
        <AppToaster initial={forcedDark ? "dark" : dataTheme ?? "system"} />
        <ThemeSync own={own} glass={serializeGlassStyles(styles)} />
        <ServiceWorkerRegister />
        <FreshOnBack />
      </body>
    </html>
  );
}
