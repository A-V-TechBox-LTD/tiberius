// Takes a picture of every page for the Gallery of the documentation: docs/src/assets/gallery/<name>-light.webp and -dark.webp.
// Setup as scan-pages.mjs (app at BASE, a test database whose sample rows are DELETED, lib.mjs and villa.mjs beside this file).
// Usage: node gallery-shots.mjs <folder> [page name regex]. What is in it: docs/src/data/gallery.json (a new page of the app goes in both).
// One invented home for all of them: no real people, places or addresses.
import { writeFileSync } from "fs";
import { b, adminState, auth, sql, base, addAis, encrypt, sampleDevices, mediaGroups, unifiDevices, answerVacuumMap, answerArtwork, answerWeather, vacuum, drawPlan, planGroup, ON_PLAN, addPeople, GARDEN, newContext, phones, showcase, addDashboard } from "./lib.mjs";

const [folder, pick] = process.argv.slice(2), wanted = new RegExp(pick ?? "");
const place = (table, id) => sql(`SELECT COUNT(*) FROM webapp_${table} WHERE id<=${id}`), ago = m => new Date(Date.now() - m * 6e4).toISOString();
const post = async (path, data) => { const r = await auth.request.post(base + path, { data }), j = await r.json(); if (!r.ok()) console.error(path, j); return j; };
const put = async (path, data) => { const r = await auth.request.put(base + path, { data }); if (!r.ok()) console.error(path, await r.text()); };

// ---- The home ----
const empty = () => sql(["dashboards", "dashboard_images", "flow_runs", "flows", "scenes", "device_areas", "areas", "zones", "integration_links", "integrations", "floorplans", "push_subscriptions", "audit_logs"].map(t => `DELETE FROM webapp_${t}`).join(";") + ";DELETE FROM webapp_users WHERE email LIKE '%@example.com';DELETE FROM webapp_permission_groups WHERE name IN ('Operations','Support','Household','IT Admins')");
empty();
for (const [p, n, of] of [["shelly", "Home", "4 devices"], ["tuya", "Smart Life", "3 devices"], ["reolink", "Front Door Camera", "1 device"], ["broadlink", "Living Room Remote", "2 devices"], ["roborock", "Roborock", "1 device"], ["unifi", "UniFi", "13 devices"], ["spotify", "Spotify", "1 device"], ["homepod", "Apple HomePod", "1 device"], ["matter", "Matter", "2 devices"], ["weather", "Weather", "Forecast up to date"]])
  sql(`INSERT INTO webapp_integrations (provider, name, config, status, status_message, checked_at) VALUES ('${p}', '${n}', 'x', 'connected', '${of}', NOW())`);
addAis();
sql(`INSERT INTO webapp_integrations (provider, name, config, status, checked_at) VALUES ('elevenlabs', 'ElevenLabs', '${encrypt({ provider: "elevenlabs", apiKey: "shot", voice: "v1", language: "en", voices: [] })}', 'connected', NOW())`);
const ids = Object.fromEntries(sql("SELECT provider, id FROM webapp_integrations").split("\n").map(l => l.split("\t"))), G = [...sampleDevices(ids).groups, ...mediaGroups(ids)];
const about = (provider, name, n) => ({ ...G[0].integration, id: Number(ids[provider]), provider, name, method: "local", address: "192.0.2.40", link: undefined, statusMessage: `${n} devices` }), dev = o => ({ online: true, via: "local", controls: [], readings: [], details: [], changedAt: ago(9), ...o });
G.push({ integration: about("roborock", "Roborock", 1), devices: [{ ...vacuum("vac", "Robot Vacuum", "Cleaning"), map: true }] }, { integration: about("unifi", "UniFi", 13), devices: unifiDevices() },
  { integration: about("matter", "Matter", 2), devices: [dev({ id: "door", name: "Front Door", kind: "sensor", readings: [{ key: "door", label: "Door", value: "Closed", group: "sensor", track: true }] }), dev({ id: "climate", name: "Bedroom Climate", kind: "sensor", readings: [{ key: "t", label: "Temperature", value: "21.4 °C", group: "sensor" }, { key: "h", label: "Humidity", value: "47 %", group: "sensor" }] })] });
const all = G.flatMap(g => g.devices.map(d => ({ g, d }))), of = id => { const x = all.find(y => y.d.id === id); return `/devices/${place("integrations", x.g.integration.id)}-${encodeURIComponent(id)}`; }, ref = (p, deviceId) => ({ integrationId: Number(ids[p]), deviceId });

const areas = {};
for (const [name, icon, list] of [["Living Room", "living", [["shelly", "s4"], ["tuya", "t1"], ["tuya", "t3"], ["broadlink", "192.0.2.30"], ["spotify", "sp"]]], ["Kitchen", "kitchen", [["shelly", "s1"], ["broadlink", "192.0.2.31"], ["roborock", "vac"]]], ["Bedroom", "bedroom", [["shelly", "s3"], ["homepod", "0a1b2c3d4e5f"], ["matter", "climate"]]], ["Garden", "garden", [["shelly", "s2"], ["reolink", "0"]]], ["Hall", "hall", [["matter", "door"], ["tuya", "t2"]]]]) {
  areas[name] = (await post("/api/location/areas", { name, icon })).id;
  await put(`/api/location/areas/${areas[name]}`, { devices: list.map(x => ref(...x)) });
}
for (const [name, latitude, longitude, radius, home] of [["Home", 40, -30, 120, true], ["Office", 40.0026, -29.995, 200, false]]) await post("/api/location/zones", { name, latitude, longitude, radius, home });
const act = (deviceId, deviceName, key, label, value) => ({ ...ref("shelly", deviceId), deviceName, key, label, value });
const movie = (await post("/api/automations/scenes", { name: "Movie night", icon: "movie", actions: [act("s1", "Kitchen Lights", "light:0", "Light", false), act("s4", "Living Room Blinds", "cover:0:position", "Position", 0)] })).id;
for (const [name, icon] of [["Good morning", "sunrise"], ["Good night", "moon"], ["Leaving home", "leave"]]) await post("/api/automations/scenes", { name, icon, actions: [act("s4", "Living Room Blinds", "cover:0:position", "Position", 100)] });
const c = (id, type, x, y, params) => ({ id, type, x, y, params }), lights = `${ids.shelly}:s1`;
const graph = { cards: [c("w", "sun", 0, 0, { event: "sunset", offset: -15 }), c("a", "days", 300, 0, { days: [0, 1, 2, 3, 4] }), c("t1", "device_set", 600, -90, { device: lights, key: "light:0", value: true }), c("t2", "delay", 600, 90, { seconds: 1800 }), c("t3", "notify", 900, 90, { title: "Garden", message: "The lights are on for the evening" })],
  wires: [{ from: "w", to: "a" }, { from: "a", to: "t1", branch: "yes" }, { from: "a", to: "t2", branch: "no" }, { from: "t2", to: "t3" }] };
const flow = (await post("/api/automations/flows", { name: "Evening lights", enabled: true, graph })).id;
for (const [name, enabled, type, params] of [["Good morning", true, "time", { at: 420, days: [0, 1, 2, 3, 4] }], ["Check the pump", true, "interval", { minutes: 30 }], ["Water the garden", false, "sun", { event: "sunrise", offset: 30 }]])
  await post("/api/automations/flows", { name, enabled, graph: { ...graph, cards: graph.cards.map(x => x.id === "w" ? { ...x, type, params } : x) } });
addPeople(); sql("DELETE FROM webapp_people");
for (const [email, phone, latitude, longitude] of [["alex.morgan@example.com", { model: "iPhone", system: "iOS 26.1", screen: "393 × 852" }, 40.0002, -29.9997], ["avery.clark@example.com", { model: "Pixel 10", system: "Android 16", screen: "412 × 915", battery: 82, network: "Mobile data" }, 40.0026, -29.995]])
  sql(`INSERT INTO webapp_people (user_id, phone, latitude, longitude, accuracy, altitude, located_at, seen_at) SELECT id, '${JSON.stringify({ language: "en-GB", timezone: "UTC", notifications: true, app: "Home Screen app", ...phone }).replaceAll('"', '\\"')}', ${latitude}, ${longitude}, 12, 14, NOW(), NOW() FROM webapp_users WHERE email = '${email}'`);
sql("INSERT INTO webapp_people_zones (user_id, zone_id, inside, since) SELECT u.id, z.id, 1, NOW() - INTERVAL 95 MINUTE FROM webapp_users u JOIN webapp_zones z WHERE (u.email = 'alex.morgan@example.com' AND z.name = 'Home') OR (u.email = 'avery.clark@example.com' AND z.name = 'Office')");
sql("INSERT INTO webapp_push_subscriptions (user_id,endpoint,p256dh,auth,label,enabled,created_at) VALUES (1,'https://web.push.apple.com/shot1','k','a','iPhone',1,NOW()); REPLACE INTO webapp_notification_prefs (user_id,prefs) VALUES (1,'{\\\"offline\\\":true,\\\"integrations\\\":true}')");
const plan = async (name, flip, n) => { const { plan, image } = await drawPlan(name, flip); await put(`/api/management/floorplans/${plan}`, { name, plan: { imageId: image, ratio: 1.75, items: ON_PLAN.slice(0, n).map(([d, , , x, y]) => ({ id: d, entity: { integrationId: 900, deviceId: d }, x, y })) } }); };
await plan("Ground Floor", false, 16); await plan("Upstairs", true, 9);
sql("DELETE FROM webapp_audit_logs"); sql(`INSERT INTO webapp_audit_logs (user_email, action, resource, detail, ip, created_at) VALUES ${[["alex.morgan", "login", "auth", "Signed in", 4], ["alex.morgan", "update", "scene", "Movie night", 22], ["avery.clark", "login", "auth", "Signed in", 95], ["avery.clark", "create", "flow", "Water the garden", 130], ["alex.morgan", "create", "area", "Hall", 260], ["alex.morgan", "update", "device", "Living Room Blinds: Position 40 %", 310], ["casey.bell@example.com", "login", "auth", "Signed in with Microsoft", 420], ["alex.morgan", "create", "integration", "Matter", 1500], ["alex.morgan", "update", "dashboard", "Hallway Panel", 1640], ["jordan.lee", "login", "auth", "Signed in", 1900]].map(([who, action, what, text, m]) => `('${who}', '${action}', '${what}', '${text}', '192.0.2.${20 + m % 60}', NOW() - INTERVAL ${m} MINUTE)`).join(",")}`);

// ---- What the pages are answered: the platforms themselves can't be reached ----
const svg = body => ({ contentType: "image/svg+xml", headers: { "X-Picture": "1" }, body }), page = o => ({ integration: o.integration, devices: [], ...o });
const models = [{ value: "opus", label: "Opus 5.6", efforts: ["low", "medium", "high"] }], quiet = Object.entries({
  anthropic: [{ name: "Anthropic", method: "oauth", signedIn: true, account: "alex@example.com", model: "opus" }, { models }], openai: [{ name: "OpenAI", method: "oauth", signedIn: true, account: "alex@example.com", model: "opus" }, { models }],
  elevenlabs: [{ name: "ElevenLabs", method: "key", voice: "v1", language: "en", answers: "" }, { speech: { voices: [{ value: "v1", label: "Alice - Clear, Engaging Educator", sample: true }], usage: { used: 4602, of: 10000, renews: "2027-01-15T00:00:00Z" }, ai: true } }],
}).map(([provider, [i, more]]) => page({ integration: { id: Number(ids[provider]), number: 1, provider, status: "connected", hosts: [], checkedAt: ago(1), ...i }, ...more }));
async function answer(p) {
  await p.route("**/api/location/here", r => r.abort());   // the browser taking the pictures is nobody here
  sql("UPDATE webapp_integrations SET status='connected', checked_at=NOW() - INTERVAL 1 MINUTE, status_message=IF(status_message LIKE '%device%', status_message, NULL)");   // a page opened before may have asked the platforms
  await answerVacuumMap(p); await answerArtwork(p); await answerWeather(p);
  await p.route("**/api/live", r => r.abort());
  await p.route("**/snapshot**", r => r.fulfill(svg(GARDEN)));
  await p.route("**/api/management/devices", r => r.fulfill({ json: { groups: [...G, ...(p.url().includes("/floorplans") ? [planGroup()] : [])] } }));
  await p.route("**/api/management/integrations/*/devices", r => r.fulfill({ json: [...G, ...quiet].find(g => r.request().url().includes(`/integrations/${g.integration.id}/`)) ?? { devices: [] } }));
  await p.route("**/api/management/integrations/*/devices/*", r => {
    const u = decodeURIComponent(r.request().url().split("?")[0]), x = all.find(y => u.endsWith(`/integrations/${y.g.integration.id}/devices/${y.d.id}`)), what = x?.d.kind === "cover" ? ["Opened to 40 %", "Closed", "Opened"] : x?.d.kind === "vacuum" ? ["Started cleaning", "Charging", "Returned to dock"] : x?.d.kind === "media" ? ["Playing", "Paused"] : x?.d.kind === "camera" ? ["Came back online", "Went offline"] : ["Turned on", "Turned off"];
    r.fulfill({ json: { integration: x?.g.integration, device: x?.d ?? null, events: Array.from({ length: 6 }, (_, i) => ({ id: i, text: what[i % what.length], userEmail: [null, "alex.morgan", "Scene: Movie night by avery.clark"][i % 3], at: ago(i * i * 40 + 5) })), total: 6 } });
  });
  await p.route("**/api/automations/flows/catalog", r => r.fulfill({ json: { devices: [{ ref: lights, name: "Kitchen Lights", integration: "Home", kind: "light", online: true, values: [{ key: "light:0", label: "Light", kind: "switch", value: true }] }], scenes: [], areas: [], flows: [{ id: flow, name: "Evening lights" }], zones: [], people: [], brokers: [], unread: [], home: true } }));
}

// ---- The pages ----
const press = name => async p => { await p.getByRole("button", { name }).first().click(); };
const user = sql("SELECT id FROM webapp_users WHERE username='alex.morgan'"), group = sql("SELECT id FROM webapp_permission_groups WHERE name='Household'"), at = (p, tab = "") => `/integrations/${place("integrations", ids[p])}${tab}`;
const pages = [
  ["areas-home", "/", async p => { await p.waitForTimeout(500); }], ["devices", "/devices"], ["device-blinds", of("s4")], ["device-music", of("sp")], ["device-vacuum", of("vac")], ["device-camera", of("0")], ["integrations", "/integrations"], ["integration-network", at("unifi")], ["integration-ai", at("anthropic")],
  ["floorplans", "/floorplans"], ["flows", "/flows"], ["flow", `/flows/${place("flows", flow)}`], ["scenes", "/scenes"], ["scene", `/scenes/${place("scenes", movie)}`],
  ["areas", "/areas"], ["area", `/areas/${place("areas", areas["Living Room"])}`], ["zones", "/zones"], ["people", "/people", press(/^Avery/)],
  ["audit", "/audit"], ["microsoft-365", "/connectivity"], ["email", "/connectivity?tab=email"], ["users", "/security"], ["groups", "/security?tab=groups"], ["user", `/security/users/${place("users", user)}`], ["group", `/security/groups/${place("permission_groups", group)}`],
  ...["visual", "notifications", "backup", "branding", "timezone"].map(t => [`settings-${t}`, `/settings/${t}`]), ["whats-new", "/whats-new"], ["sign-in", "/login"],
];
async function save(p, name, mode) {
  const png = (await p.screenshot()).toString("base64");
  const webp = await p.evaluate(async src => { const i = new Image(); i.src = src; await i.decode(); const cv = document.createElement("canvas"); cv.width = i.width; cv.height = i.height; cv.getContext("2d").drawImage(i, 0, 0); return cv.toDataURL("image/webp", .8).split(",")[1]; }, `data:image/png;base64,${png}`);
  writeFileSync(`${folder}/${name}-${mode}.webp`, Buffer.from(webp, "base64"));
}
const take = async (name, mode, job, signedIn = true) => {
  const ctx = await newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5, colorScheme: mode, storageState: signedIn ? adminState : undefined }), p = await ctx.newPage(), wrong = [];
  p.on("pageerror", e => wrong.push(e.message));
  try { await job(p); await p.addStyleTag({ content: "[data-version]{visibility:hidden}" }); await p.waitForTimeout(900); await save(p, name, mode); console.log(name, mode, wrong.join(" ")); }
  catch (e) { console.error(name, mode, "FAILED", e.message.slice(0, 200)); process.exitCode = 1; }
  await ctx.close();
};
const jobs = pages.filter(x => wanted.test(x[0])).flatMap(([name, path, run]) => ["light", "dark"].map(mode => () => take(name, mode, async p => {
  await p.goto(base + "/api/health"); await answer(p);
  await p.goto(base + path, { waitUntil: "load" });
  await p.waitForFunction(() => !document.querySelector("[class*=animate-pulse]"), null, { timeout: 8000 }).catch(() => {});
  await p.waitForTimeout(700); await run?.(p); if (name === "zones" || name === "people") await p.waitForTimeout(1500);
}, name !== "sign-in")));
await Promise.all([0, 1].map(async () => { while (jobs.length) await jobs.shift()(); }));

// Those that need a dashboard come last: it becomes Home
if (/dashboard|phone/.test(pick ?? "dashboard")) {
  const mine = showcase(), dash = await addDashboard("My Home", []);
  await put(`/api/management/dashboards/${dash.id}`, { name: "My Home", layout: mine.layout }); await addDashboard("Hallway Panel", []);
  for (const mode of ["light", "dark"]) {
    await take("dashboards", mode, async p => { await p.goto(base + "/api/health"); await answer(p); await p.goto(base + "/dashboards", { waitUntil: "load" }); await p.waitForTimeout(800); });
    await take("dashboard-editor", mode, async p => { await p.route("**/api/management/devices", r => r.fulfill({ json: { groups: mine.groups } })); await p.goto(`${base}/dashboards/${sql(`SELECT number FROM webapp_dashboard_numbers WHERE dashboard_id=${dash.id}`)}`, { waitUntil: "load" }); await mine.answer(p, dash); await p.waitForTimeout(1200); });
    for (const [name, paths] of [["phone-1", ["/devices", of("s4"), of("sp")]], ["phone-2", ["/areas", "/floorplans/1", "/management"]], ["phone-3", ["/scenes", "/people", "/settings"]]])
      await take(name, mode, async p => { await p.setViewportSize({ width: 960, height: 600 }); await p.goto(base + "/api/health"); await phones(p, paths.map(path => ({ path: "/api/health", run: async q => { await answer(q); await q.goto(base + path, { waitUntil: "load" }); await q.waitForTimeout(1500); } }))); });
  }
}
empty();
await b.close();
process.exit();
