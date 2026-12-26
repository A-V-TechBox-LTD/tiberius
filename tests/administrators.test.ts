import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import nextConfig from "../next.config";
import { APP_NAME } from "@/lib/webapp-shared";
import { sectionsFor, settingsFor } from "@/lib/nav";

const files = (dir: string, name: string) => (readdirSync(dir, { recursive: true }) as string[]).filter(f => f === name || f.endsWith(`/${name}`)).map(f => `${dir}/${f}`);
const configuration = (admin: boolean) => [...sectionsFor(admin).find(s => s.title === "Configuration")!.items, ...settingsFor(admin)].map(i => i.href);

test("the menu shows the administrators' pages only to them", () => {
  assert.deepEqual(configuration(false).map(h => h.split("/").at(-1)), ["floorplan", "settings", "visual", "notifications", "backup"]);
  assert.deepEqual(configuration(true).map(h => h.split("/").at(-1)), ["audit", "connectivity", "floorplan", "security", "settings", "visual", "notifications", "backup", "branding", "timezone"]);
});

test("each of the administrators' pages, and those under it, asks for one", () => {
  const theirs = configuration(true).filter(h => !configuration(false).includes(h)).flatMap(h => files(`src/app/(signed-in)${h}`, "page.tsx"));
  assert.ok(theirs.length >= 12, `${theirs.length} pages`);
  for (const f of theirs) assert.match(readFileSync(f, "utf8"), /\brequireAdmin\(\)/, f);
});

test("everything Configuration reads or saves asks for an administrator, but one's own notifications", () => {
  const routes = files("src/app/api/configuration", "route.ts").filter(f => !f.includes("/notifications/"));
  assert.ok(routes.length >= 11, `${routes.length} routes`);
  for (const f of routes) {
    const handlers = readFileSync(f, "utf8").split(/^export async function (?=GET|POST|PUT|PATCH|DELETE)/m).slice(1);
    assert.ok(handlers.length, f);
    for (const h of handlers) assert.match(h, /await requireAdmin\(\)|requireAdmin\(\),/, `${f}: ${h.slice(0, 6)}`);
  }
});

test("addresses before v0.1.234 lead to the pages, never to an empty address", async () => {
  const rules = await nextConfig.redirects!();
  assert.deepEqual(rules.filter(r => r.source.startsWith("/user")).map(r => [r.source, r.destination]), [["/user", "/"], ["/user/:path+", "/:path+"]]);
  for (const r of rules) assert.doesNotMatch(r.destination, /^\/(user|admin)(\/|$)/, r.source);
});

test("the name and the logo are fixed, and saving others does nothing", () => {
  assert.equal(APP_NAME, "Tiberius");
  assert.doesNotMatch(readFileSync("src/app/api/configuration/webapp/route.ts", "utf8"), /\bname:|tabTitle|\bicon:/);
});
