import crypto from "crypto";
import http from "http";
import type { AddressInfo } from "net";
import { shared } from "./shared";

// A Shelly Wall Display opens only the address of a Home Assistant: it asks a few questions first (who signs people in
// here, a sign-in form) and then shows the address in its browser. These answers let it show a Tiberius dashboard. They
// say what any Home Assistant says to a stranger and hold nothing of this home; nobody is signed in to Tiberius by them:
// the codes are random, kept nowhere and open nothing.
const VERSION = "2026.12.0", HANDLER = ["homeassistant", null];
const code = () => crypto.randomBytes(16).toString("hex");

const MANIFEST = {   // what it knows a Home Assistant by; Tiberius' own is /manifest.webmanifest (app/manifest.ts)
  background_color: "#FFFFFF", description: "Home automation platform that puts local control and privacy first.", dir: "ltr", display: "standalone", icons: [],
  id: "/?homescreen=1", lang: "en-US", name: "Home Assistant", prefer_related_applications: true, related_applications: [{ id: "io.homeassistant.companion.android", platform: "play" }],
  short_name: "Home Assistant", start_url: "/?homescreen=1", theme_color: "#2980b9",
};
const CONFIG = {
  components: ["api", "auth", "config", "frontend", "http", "lovelace", "websocket_api"], config_dir: "/config", config_source: "storage", location_name: "Tiberius",
  latitude: 0, longitude: 0, elevation: 0, time_zone: "UTC", language: "en", state: "RUNNING", safe_mode: false, recovery_mode: false, version: VERSION,
};

// Asked at the address itself or below it (http://…/kiosk/1/auth/providers)
const questionOf = (url: string) => url.split("?")[0].replace(/^\/kiosk\/[^/]+\/+(?=.)/, "/");

// Null: a question of Home Assistant's that has no answer here. Undefined: not one of them, Tiberius' own request
function answerTo(method: string, path: string): object | null | undefined {
  if (path === "/manifest.json") return method === "GET" ? MANIFEST : null;
  if (path === "/api/config") return method === "GET" ? CONFIG : null;
  if (path === "/api/websocket") return null;
  if (!path.startsWith("/auth/")) return undefined;
  if (method === "GET" && path === "/auth/providers") return { providers: [{ name: "Home Assistant Local", id: null, type: "homeassistant" }], preselect_remember_me: true };
  if (method !== "POST") return null;
  if (path === "/auth/login_flow") return {
    type: "form", flow_id: code(), handler: HANDLER, data_schema: [{ type: "string", name: "username", required: true }, { type: "string", name: "password", required: true }],
    errors: {}, description_placeholders: null, last_step: null, preview: null, step_id: "init",
  };
  if (/^\/auth\/login_flow\/[^/]+$/.test(path)) return { version: 1, type: "create_entry", flow_id: code(), handler: HANDLER, title: "Tiberius", result: code(), description: null, description_placeholders: null };
  if (path === "/auth/token") return { access_token: code(), token_type: "Bearer", refresh_token: code(), expires_in: 1800 };
  return null;
}

const told = shared("home assistant questions", () => new Map<string, number>());
const QUIET_MS = 60_000, MOST = 100;

// What a display asks, once a minute for each question: the first thing to read when one still refuses the address
function note(req: http.IncomingMessage, path: string, answered: boolean) {
  const what = `${req.method} ${path.replace(/[^\w\-./]/g, "").slice(0, 80)}`, now = Date.now();
  for (const [k, at] of told) if (now - at > QUIET_MS) told.delete(k);
  if (told.has(what) || told.size >= MOST) return;
  told.set(what, now);
  console.log(`[wall display] ${what}: ${answered ? "answered as Home Assistant" : "no answer for this"} (${(req.headers["user-agent"] ?? "no name").replace(/[^\x20-\x7e]/g, "").slice(0, 200)})`);
}

// Before Next.js, which sends every answer of a route in pieces without its length: a display's own client then waits for
// the connection to close and gives up
export function answerDisplays() {
  const server = http.Server.prototype as typeof http.Server.prototype & { __displays?: boolean };
  if (server.__displays) return;
  server.__displays = true;
  const emit = server.emit as (event: string, ...args: unknown[]) => boolean;
  server.emit = function (this: http.Server, event: string, ...args: unknown[]) {
    if ((event === "request" || event === "upgrade") && (this.address() as AddressInfo | null)?.port === Number(process.env.PORT ?? 3000)) {
      const req = args[0] as http.IncomingMessage, path = questionOf(req.url ?? ""), body = answerTo(req.method ?? "", path);
      if (body !== undefined) note(req, path, !!body);
      if (body !== undefined && event === "request") {
        const res = args[1] as http.ServerResponse, text = JSON.stringify(body ?? { message: "Not found" });
        req.resume();
        res.writeHead(body ? 200 : 404, { "Content-Type": path === "/manifest.json" ? "application/manifest+json" : "application/json", "Content-Length": Buffer.byteLength(text), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY" });
        res.end(req.method === "HEAD" ? undefined : text);
        return true;
      }
    }
    return emit.call(this, event, ...args);
  } as typeof server.emit;
}
