import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api-auth";

// Many icons in one request, as SVG markup: { icons: { "set:name": "<svg…>" } }. One Iconify call per icon set instead
// of one per icon, so the picker shows its results at once. Icons Iconify doesn't have are left out.
const ID = /^[a-z0-9-]+:[a-z0-9-]+$/;
const MAX = 200;

interface IconifyIcon { body: string; width?: number; height?: number; left?: number; top?: number }
interface IconifySet {
  icons?: Record<string, IconifyIcon>;
  aliases?: Record<string, { parent: string } & Partial<IconifyIcon>>;
  width?: number;
  height?: number;
}

function svgOf(set: IconifySet, name: string): string | null {
  const alias = set.aliases?.[name];
  const icon = set.icons?.[alias ? alias.parent : name];
  if (!icon) return null;
  const w = alias?.width ?? icon.width ?? set.width ?? 16;
  const h = alias?.height ?? icon.height ?? set.height ?? 16;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${icon.left ?? 0} ${icon.top ?? 0} ${w} ${h}" width="${w}" height="${h}">${icon.body}</svg>`;
}

export async function GET(req: NextRequest) {
  await requireUser();
  const ids = [...new Set((req.nextUrl.searchParams.get("icons") ?? "").split(",").filter(id => ID.test(id)))].slice(0, MAX);
  const bySet = new Map<string, string[]>();
  for (const id of ids) {
    const [prefix, name] = id.split(":");
    bySet.set(prefix, [...(bySet.get(prefix) ?? []), name]);
  }

  const icons: Record<string, string> = {};
  const results = await Promise.all([...bySet].map(async ([prefix, names]) => {
    try {
      const r = await fetch(`https://api.iconify.design/${prefix}.json?icons=${names.join(",")}`, { next: { revalidate: 86400 } });
      if (!r.ok) return false;
      const set = (await r.json()) as IconifySet;
      for (const name of names) {
        const svg = svgOf(set, name);
        if (svg) icons[`${prefix}:${name}`] = svg;
      }
      return true;
    } catch {
      return false;
    }
  }));

  // Every set failed: the icon library couldn't be reached
  if (ids.length && !results.some(Boolean)) return NextResponse.json({ icons }, { status: 502 });
  return NextResponse.json({ icons }, { headers: { "Cache-Control": "public, max-age=86400" } });
}
