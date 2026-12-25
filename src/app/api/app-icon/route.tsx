import { NextRequest } from "next/server";
import { ImageResponse } from "next/og";
import { getWebappInfo } from "@/lib/webapp";
import { APP_NAME } from "@/lib/webapp-shared";
import { fetchIconSvg } from "@/lib/icon-svg";

// PNG app icon for the iPhone home screen (apple-touch-icon) and the install manifest: the Settings icon in the brand
// colour on a pale brand tint, like BrandMark. Opaque on purpose (iOS fills transparency with black). The icon takes
// 60 % of the square, inside the safe zone Android crops "maskable" icons to. Falls back to the name's first letter.
export const dynamic = "force-dynamic";

const SIZES = [180, 192, 512];

// The brand colour at 12 % over white, as an opaque hex (BrandMark's bg-primary/12 on a white card)
function tint(hex: string, amount = 0.12): string {
  const n = parseInt(hex.slice(1), 16);
  return "#" + [16, 8, 0].map(s => Math.round(255 + (((n >> s) & 255) - 255) * amount).toString(16).padStart(2, "0")).join("");
}

export async function GET(req: NextRequest) {
  const requested = Number(req.nextUrl.searchParams.get("size"));
  const size = SIZES.includes(requested) ? requested : 180;
  const webapp = await getWebappInfo();
  const { svg } = await fetchIconSvg(webapp.icon, webapp.primaryColor);
  const glyph = Math.round(size * 0.6);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: tint(webapp.primaryColor) }}>
        {svg ? (
          // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
          <img src={`data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`} width={glyph} height={glyph} />
        ) : (
          <span style={{ fontSize: Math.round(size * 0.5), fontWeight: 700, color: webapp.primaryColor }}>{APP_NAME[0]}</span>
        )}
      </div>
    ),
    { width: size, height: size, headers: { "Cache-Control": "public, max-age=86400" } },
  );
}
