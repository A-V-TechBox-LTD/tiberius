// Captures the What's New screenshots (light + dark WebP) into public/whats-new/.
// Usage: copy (with villa.mjs) into a scratch dir with playwright installed, start the app on :8028 (admin / pass) and load the generic sample data (references/sample-data.sql),
// then: node whats-new-shots.mjs /home/user/webapp/public/whats-new [image ...]   (no image names = all scenes)
// For a new feature: add a scene here and an entry in src/lib/whats-new.ts with the same image name.
// All data in shots is generic: no real people, places, companies, domains or IPs, and no names from anyone's home.
// A scene that needs other data can change the test database (MariaDB container `testdb`) in `before` and undo it in `after`.
import { chromium } from "playwright";
import { writeFileSync } from "fs";
import { execSync } from "child_process";
import crypto from "crypto";
import { ON_VILLA, VILLA } from "./villa.mjs";

// MARIADB: the command that opens the test database, when it isn't that container
const sql = q => execSync(`${process.env.MARIADB ?? "docker exec testdb mariadb -uroot -ppw webapp"} -N -e "${q}"`).toString().trim();

const base = process.env.BASE ?? "http://localhost:8028";   // look first whose app that is: sample rows replace the real ones
const [outDir, ...only] = process.argv.slice(2);

// The map of the pictures is drawn, and its places are in the middle of an ocean: no real streets. A town that repeats every
// 1024 px of zoom 16: a river, a park, avenues and streets
const TOWN = (() => {
  const line = (d, w, c) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
  const small = [90, 170, 330, 410, 580, 660, 820, 910].map(n => `M${n} 0V1024M0 ${n + 14}H1024`).join(""), wide = "M250 0V1024M740 0V1024M0 256H1024M0 768H1024", slant = "M0 512C260 512 400 600 512 1024M512 0C600 300 800 512 1024 512";
  const houses = [...Array(100)].map((_, n) => { const x = n % 10 * 102 + 14, y = Math.floor(n / 10) * 102 + 20; return (n * 7) % 5 ? `<rect x="${x}" y="${y}" width="${26 + n * 13 % 30}" height="${20 + n * 11 % 26}" fill="#ddd6cb"/>` : ""; }).join("");
  return `<rect width="1024" height="1024" fill="#f1eee8"/>${houses}<rect x="424" y="286" width="300" height="205" rx="24" fill="#c5e3b4"/><circle cx="560" cy="390" r="38" fill="#a9d3df"/><rect x="60" y="800" width="170" height="150" rx="16" fill="#c5e3b4"/>
    ${line("M0 640C200 700 300 560 512 640S820 720 1024 640", 46, "#a9d3df")}${line(small, 11, "#d9d3c8")}${line(small, 8, "#fff")}${line(wide, 20, "#dcc58a")}${line(wide, 16, "#fbe9b0")}${line(slant, 20, "#d9a47a")}${line(slant, 16, "#f9cda6")}`;
})();
const drawTile = r => {
  const [, z, x, y] = r.request().url().match(/\/(\d+)\/(\d+)\/(\d+)\.png/).map(Number), size = 256 * 2 ** (16 - z), at = n => n * size % 1024;
  const copies = Math.min(4, Math.ceil(size / 1024) + 1), range = [...Array(copies).keys()];
  return r.fulfill({ contentType: "image/svg+xml", body: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="256" height="256" viewBox="${at(x)} ${at(y)} ${size} ${size}"><defs><g id="t">${TOWN}</g></defs>${range.flatMap(i => range.map(j => `<use href="#t" x="${i * 1024}" y="${j * 1024}"/>`)).join("")}</svg>` });
};
const newContext = async options => {
  const c = await b.newContext({ deviceScaleFactor: 2, serviceWorkers: "block", timezoneId: "UTC", ...options });
  await c.route(/tile\.openstreetmap\.org/, drawTile);
  return c;
};

// Phone scenes: each screen (a path, or { path, run } to act on the page first) is captured on an iPhone-sized screen
// (393×852 CSS px, touch), then the page shows them side by side.
// (The app can't be framed: its headers forbid iframes.)
const phones = async (p, paths) => {
  const dark = await p.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  const c = await newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, colorScheme: dark ? "dark" : "light", storageState: adminState });
  const shots = [];
  for (const screen of paths) {
    const { path, run } = typeof screen === "string" ? { path: screen } : screen;
    const page = await c.newPage();
    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.waitForTimeout(400);
    if (run) { await run(page); await page.waitForTimeout(700); }
    shots.push((await page.screenshot()).toString("base64"));
  }
  await c.close();
  await p.evaluate(({ shots, dark }) => {
    document.documentElement.innerHTML = `<body style="margin:0;height:100vh;display:flex;gap:2.5rem;align-items:center;justify-content:center;background:${dark ? "#16161a" : "#e9e9ef"}">${
      shots.map(s => `<img src="data:image/png;base64,${s}" style="width:262px;height:568px;border-radius:2.25rem;box-shadow:0 1rem 2.5rem -0.5rem rgb(0 0 0/.35),0 0 0 0.375rem ${dark ? "#2a2a30" : "#fff"}">`).join("")}</body>`;
  }, { shots, dark });
  await p.waitForFunction(() => [...document.images].every(i => i.complete));
};

// Integrations with sample devices (the platforms are unreachable, so each page's device calls are answered here)
async function addSampleIntegrations() {
  const add = data => auth.request.post(base + "/api/management/integrations", { data, timeout: 60_000 });
  await add({ provider: "shelly", name: "Home", method: "key", host: "shelly-12-eu.shelly.cloud", authKey: "shot" });
  await add({ provider: "tuya", name: "Smart Life", region: "eu", accessId: "shot", accessSecret: "shot" });
  sql("INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('reolink', 'Front Door Camera', 'x', 'connected')");   // adding it properly waits 30 s for a camera
  await add({ provider: "broadlink", name: "Living Room Remote", hosts: "192.0.2.30\n192.0.2.31" });
  sql("UPDATE webapp_integrations SET status='connected', checked_at=NOW(), status_message=CASE provider WHEN 'shelly' THEN '4 devices' WHEN 'tuya' THEN '3 devices' WHEN 'broadlink' THEN '2 devices' ELSE '1 device' END");
  const ids = Object.fromEntries(sql("SELECT provider, id FROM webapp_integrations").split("\n").map(l => l.split("\t")));
  // How the devices were reached on the last read (the cards' Local / Cloud pill); data is unreadable on purpose
  sql(`REPLACE INTO webapp_integration_links (integration_id, data, local, total) VALUES (${ids.shelly}, 'x', 4, 4), (${ids.tuya}, 'x', 1, 3), (${ids.reolink}, 'x', 1, 1), (${ids.broadlink}, 'x', 2, 2)`);
  return ids;
}

// The same integrations as bare rows, for scenes that only need their ids: adding them properly waits for the unreachable platforms
async function answerWeather(p) {
  const days = [0, 2, 61, 3].map((code, n) => ({ date: `2026-06-1${n}`, code, max: 26 - n, min: 15 + n }));
  await p.route("**/weather", r => r.fulfill({ json: { weather: { now: { temperature: 21.4, humidity: 56, wind: 12, code: 2, day: true }, days } } }));
}

// A made-up wall display's screen
function displayScreen() {
  const T=(x,y,w,h,on,icon,name,val)=>`<g transform="translate(${x} ${y})"><rect width="${w}" height="${h}" rx="22" fill="${on?"#2f7df6":"#22262e"}"/><g transform="translate(24 24) scale(1.7)" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icon}</g><text x="24" y="${h-52}" font-size="23" fill="#fff" font-weight="600">${name}</text><text x="24" y="${h-22}" font-size="20" fill="${on?"#dbe8ff":"#9aa3b2"}">${val}</text></g>`;
  const bulb='<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.500 1 2.500h6c0-1 .3-1.800 1-2.500A6 6 0 0 0 12 3Z"/>',blind='<path d="M3 4h18M5 4v13h14V4M5 8h14M5 12h14"/>',therm='<path d="M14 14V5a2 2 0 0 0-4 0v9a4 4 0 1 0 4 0Z"/>',plug='<path d="M9 3v5M15 3v5M7 8h10v3a5 5 0 0 1-10 0ZM12 16v5"/>',cam='<path d="M3 7h12v10H3zM15 11l6-3v8l-6-3"/>',music='<path d="M9 18V5l11-2v13"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="17.500" cy="16" r="2.500"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="752" viewBox="0 0 1280 752" font-family="Inter,DejaVu Sans,sans-serif"><rect width="1280" height="752" fill="#0d1016"/><text x="48" y="140" font-size="118" font-weight="300" fill="#fff">18:42</text><text x="52" y="188" font-size="27" fill="#9aa3b2">Thursday, 24 December</text><text x="1232" y="112" font-size="58" font-weight="300" fill="#fff" text-anchor="end">16°</text><text x="1232" y="150" font-size="24" fill="#9aa3b2" text-anchor="end">Partly cloudy</text>${T(48,232,282,206,true,bulb,"Livingroom Light","On")}${T(349,232,282,206,false,bulb,"Kitchen Light","Off")}${T(650,232,282,206,false,blind,"Blinds","Open 40 %")}${T(951,232,281,206,false,therm,"Thermostat","21.500 °C".replace("500","5"))}${T(48,457,282,206,false,plug,"Coffee machine","Off")}${T(349,457,282,206,true,bulb,"Hallway","On")}${T(650,457,282,206,false,cam,"Front door","Live")}${T(951,457,281,206,false,music,"Radio","Paused")}<circle cx="616" cy="710" r="7" fill="#fff"/><circle cx="640" cy="710" r="7" fill="#4a5160"/><circle cx="664" cy="710" r="7" fill="#4a5160"/></svg>`;
}

// Settings the app can read (TIBERIUS_ENCRYPTION_KEY: the app's own)
const encrypt = config => {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", crypto.createHash("sha256").update(process.env.TIBERIUS_ENCRYPTION_KEY ?? "").digest(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(config), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map(x => x.toString("hex")).join(":");
};
// Anthropic and OpenAI as signed in, without signing in
function addAis() {
  const rows = [["anthropic", "Anthropic", { method: "oauth", signIn: { ".credentials.json": "{}" }, account: "alex@example.com", model: "opus", modelLabel: "Opus 5.6" }],
    ["openai", "OpenAI", { method: "oauth", signIn: { "auth.json": "{}" }, account: "alex@example.com", model: "gpt-6.3-astra", modelLabel: "GPT-6.3 Astra" }]];
  for (const [provider, name, config] of rows) sql(`INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('${provider}', '${name}', '${encrypt(config)}', 'connected')`);
  return Object.fromEntries(sql("SELECT provider, id FROM webapp_integrations").split("\n").map(l => l.split("\t")));
}
const removeAis = () => sql("DELETE FROM webapp_integrations WHERE provider IN ('anthropic', 'openai')");

function sampleRows() {
  sql("INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('shelly', 'Home', 'x', 'connected'), ('tuya', 'Smart Life', 'x', 'connected'), ('reolink', 'Front Door Camera', 'x', 'connected'), ('broadlink', 'Living Room Remote', 'x', 'connected')");
  return Object.fromEntries(sql("SELECT provider, id FROM webapp_integrations").split("\n").map(l => l.split("\t")));
}

// A dashboard with gauges, graphs, blinds and a wall display, its devices and their past answered here
function livelyHome() {
  sql("INSERT INTO webapp_integrations (provider, name, config, status, checked_at) VALUES ('shelly', 'Home', 'x', 'connected', NOW())");
  const id = Number(sql("SELECT MAX(id) FROM webapp_integrations")), d = o => ({ online: true, via: "local", model: "Sample", details: [], changedAt: null, readings: [], controls: [], ...o });
  const blind = (key, name, value) => d({ id: key, name, kind: "cover", readings: [{ key: "state", label: "State", value: value === 0 ? "Closed" : value === 100 ? "Open" : "Partly open", group: "sensor", track: true, quiet: true }], controls: [...["Open", "Stop", "Close"].map(x => ({ type: "button", key: `cover:0:${x.toLowerCase()}`, label: x })), { type: "number", key: "cover:0:position", label: "Position", value, min: 0, max: 100, step: 1, unit: "%" }] });
  const devices = [blind("a", "Living Room", 100), blind("b", "Bedroom", 40), blind("c", "Kitchen", 0), blind("e", "Office", 60),
    d({ id: "m", name: "Home", kind: "plug", power: 1450, readings: [{ key: "power", label: "Power", value: "1450 W", group: "sensor" }, { key: "temp", label: "Temperature", value: "21.6 °C", group: "sensor" }] }),
    d({ id: "disp", name: "Hall Display", model: "Shelly Wall Display XL", kind: "display", screen: true, live: "mjpeg", controls: [{ type: "button", key: "ui:on", label: "Screen on" }, { type: "button", key: "ui:off", label: "Screen off" }] })];
  const integration = { id, number: 1, provider: "shelly", name: "Home", method: "key", status: "connected", hosts: [], checkedAt: new Date().toISOString() };
  const r = (deviceId, o = {}) => ({ integrationId: id, deviceId, ...o }), k = (key, type, x, y, w, h, o) => ({ id: key, type, x, y, w, h, alert: "auto", ...o }), at = { control: "cover:0:position" };
  const layout = { grid: 24, pages: [
    { id: "e", name: "Energy", cards: [k("g1", "gauge", 0, 0, 8, 7, { name: "Power now", entity: r("m", { reading: "power" }), min: 0, max: 3000 }), k("g2", "gauge", 8, 0, 8, 7, { name: "Indoors", entity: r("m", { reading: "temp" }), min: 0, max: 40, color: "teal" }), k("s1", "sensor", 16, 0, 8, 7, { name: "Power", entity: r("m", { reading: "power" }) }), k("h1", "history", 0, 7, 24, 8, { name: "Power today", entities: [r("m", { reading: "power" })] })] },
    { id: "b", name: "Blinds", cards: ["a", "b", "c", "e"].map((x, n) => k(`b${n}`, "tile", n % 2 * 12, Math.floor(n / 2) * 7, 12, 7, { name: devices[n].name, entity: r(x, at), parts: ["slider", "buttons"], look: "window" })) }] };
  const past = Array.from({ length: 118 }, (_, i) => [Date.now() - (118 - i) * 72e4, Math.round(900 + 600 * Math.sin(i / 9) + 200 * Math.sin(i / 2))]);
  return { id, devices, layout, async answer(p, dash) {
    await p.route("**/api/live**", x => x.abort());
    await p.route("**/api/management/devices**", x => x.fulfill({ json: { groups: [{ integration, devices }] } }));
    await p.route("**/history**", x => x.fulfill({ json: { series: { [`${id}:m:r:power@24`]: past } } }));
    await p.route("**/events", x => x.fulfill({ contentType: "text/event-stream", body: "event: hello\ndata: {}\n\n" }));
    await p.route("**/devices/disp?*", x => x.fulfill({ json: { integration, device: devices.at(-1), events: [], total: 0 } }));
    await p.route("**/snapshot**", x => x.fulfill({ contentType: "image/svg+xml", headers: { "X-Picture": "1" }, body: displayPicture }));
    if (dash) await p.route(`**/api/kiosk/${dash.token}`, x => x.fulfill({ json: { name: "Home", layout, devices: Object.fromEntries(devices.map(device => [`${id}:${device.id}`, { integration, device }])), onMap: [], zones: [], scenes: [], failed: {}, prefs: { timezone: "UTC", dateFormat: "DD/MM/YYYY", timeFormat: "24h" } } }));
  } };
}
const displayPicture = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" font-family="sans-serif" fill="#fff"><rect width="1280" height="800" fill="#10202c"/><text x="70" y="150" font-size="96" font-weight="bold">18:42</text><text x="70" y="205" font-size="34" opacity=".7">Living room 21.6 °C</text>${["Lights", "Blinds", "Heating", "Music", "Doors", "Scenes"].map((n, i) => `<rect x="${70 + i % 3 * 390}" y="${270 + Math.floor(i / 3) * 245}" width="360" height="215" rx="28" fill="${i % 4 ? "#1d3646" : "#2f7fd6"}"/><text x="${105 + i % 3 * 390}" y="${440 + Math.floor(i / 3) * 245}" font-size="44" font-weight="bold">${n}</text>`).join("")}</svg>`;
// A UniFi console: its hardware and the network's clients
function unifiDevices() {
  const d = (id, name, model, readings, more = {}) => ({ id, name, model, kind: "network", online: true, via: "local", controls: [], readings: readings.map(([key, label, value]) => ({ key, label, value, group: "sensor", track: key === "network" })), changedAt: null, details: [], ...more });
  const clients = [["Alex's phone", "Living Room AP · Home"], ["Desktop computer", "Office Switch, port 2"], ["Doorbell", "Garden AP · Home"], ["Kitchen speaker", "Living Room AP · Home"], ["Living room TV", "Living Room AP · Home"], ["Office laptop", "Office Switch, port 4"], ["Printer", "Office Switch, port 7"], ["Sam's phone", "Bedroom AP · Home"], ["Games console", null], ["Guest phone", null], ["Mia's tablet", null]];
  return [
    d("1", "Gateway", "UniFi Dream Machine Pro", [["internet", "Internet", "Connected"], ["clients", "Clients", "8"]]), d("2", "Office Switch", "UniFi Switch 24 PoE", [["clients", "Clients", "3"]]),
    d("3", "Living Room AP", "UniFi U6 Pro", [["clients", "Clients", "3"]]), d("4", "Bedroom AP", "UniFi U6 Lite", [["clients", "Clients", "1"]]), d("5", "Garden AP", "UniFi U6 Mesh", [["clients", "Clients", "1"]]),
    ...clients.map(([name, where], n) => d(`client-00:00:5e:00:53:${String(n + 10)}`, name, "Network client", [["network", "Network", where ? "Connected" : "Not connected"], ...(where ? [["where", "Connected to", where]] : [])], { ip: `192.0.2.${20 + n}`, ...(where ? {} : { seen: new Date(Date.now() - (n - 7) * 864e5).toISOString() }) })),
  ];
}
function sampleDevices(ids) {
  const summary = (provider, name, method, extra = {}) => ({ id: Number(ids[provider]), provider, name, method, status: "connected", statusMessage: "Connected", checkedAt: new Date().toISOString(), ...extra });
  const sw = (key, label, on) => ({ type: "switch", key, label, on });
  const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
  const dev = d => ({ online: true, via: "local", controls: [], readings: [], details: [], changedAt: null, ...d });
  const groups = [
    { integration: summary("shelly", "Home", "key", { address: "shelly-12-eu.shelly.cloud", link: { local: 4, total: 4 } }), devices: [
      dev({ id: "s1", name: "Kitchen Lights", model: "S3SW-001P16EU", kind: "light", power: 64, energy: 330, controls: [sw("light:0", "Light", true), { type: "button", key: "sys:restart", label: "Restart" }, { type: "button", key: "sys:update", label: "Update firmware" }], changedAt: ago(12),
        readings: [{ key: "fw", label: "Firmware", value: "Update available: 1.7.0", group: "diagnostic", track: true }, { key: "rssi", label: "Wi-Fi signal", value: "-58 dBm", group: "diagnostic" }],
        details: [["Model", "S3SW-001P16EU"], ["Generation", "Gen 3"], ["IP address", "192.0.2.42"]].map(([label, value]) => ({ label, value })) }),
      dev({ id: "s2", name: "Garden Pump", model: "S3PL-00112EU", kind: "plug", power: 412, energy: 182400, controls: [sw("switch:0", "Power", true)], changedAt: ago(34),
        readings: [["Power", "412 W"], ["Energy total", "182 kWh"], ["Voltage", "231 V"], ["Current", "1.79 A"], ["Temperature", "41.2 °C"], ["Wi-Fi signal", "-58 dBm"]].map(([label, value], n) => ({ key: `r${n}`, label, value })),
        details: [["Model", "S3PL-00112EU"], ["Generation", "Gen 3"], ["IP address", "192.0.2.41"], ["Uptime", "3 d 4 h"]].map(([label, value]) => ({ label, value })) }),
      dev({ id: "s4", name: "Living Room Blinds", model: "S3SH-0A2P4EU", kind: "cover", power: 0, energy: 1200, changedAt: ago(8),
        controls: [...["Open", "Stop", "Close"].map(x => ({ type: "button", key: `cover:0:${x.toLowerCase()}`, label: x })),
          { type: "number", key: "cover:0:position", label: "Position", value: 40, min: 0, max: 100, step: 1, unit: "%" },
          { type: "number", key: "cover:0:slat", label: "Slats", value: 10, min: 0, max: 100, step: 1, unit: "%" }],
        readings: [{ key: "state", label: "State", value: "Stopped", track: true }, { key: "temp", label: "Device temperature", value: "38.4 °C", group: "diagnostic" },
          { key: "src", label: "Last command source", value: "Cloud", group: "diagnostic" }, { key: "fw", label: "Firmware", value: "Update available: 1.6.0", group: "diagnostic", track: true },
          { key: "restart", label: "Restart required", value: "No", group: "diagnostic", track: true }, { key: "rssi", label: "Wi-Fi signal", value: "-61 dBm", group: "diagnostic" }],
        details: [["Model", "S3SH-0A2P4EU"], ["IP address", "192.0.2.44"]].map(([label, value]) => ({ label, value })) }),
      dev({ id: "s3", name: "Bedroom Blinds", model: "S3SH-0A2P4EU", kind: "cover", online: false, controls: ["Open", "Stop", "Close"].map(x => ({ type: "button", key: `cover:0:${x.toLowerCase()}`, label: x })) }),
    ] },
    { integration: summary("tuya", "Smart Life", "api", { account: "shot", region: "eu", link: { local: 1, total: 3 } }), devices: [
      dev({ id: "t1", name: "Desk Lamp", model: "Smart Bulb", kind: "light", controls: [sw("switch_led", "Power", true)], changedAt: ago(95) }),
      dev({ id: "t3", name: "Desk Socket", model: "Socket (T34)", kind: "plug", changedAt: ago(40),
        controls: [sw("switch_1", "Power", true), sw("child_lock", "Child lock", false), { type: "select", key: "relay_status", label: "Power-on state", value: "memory", options: [{ value: "power_off", label: "Power off" }, { value: "power_on", label: "Power on" }, { value: "memory", label: "Memory" }] },
          { type: "select", key: "light_mode", label: "Indicator light", value: "relay", options: [{ value: "relay", label: "Relay" }, { value: "pos", label: "Pos" }, { value: "none", label: "None" }] },
          { type: "number", key: "countdown_1", label: "Countdown 1", value: 0, min: 0, max: 86400, step: 1, unit: "s", scale: 0 }],
        details: [{ label: "Product", value: "Socket (T34)" }, { label: "Category", value: "Socket (cz)" }, { label: "Device id", value: "bf0123456789abcdefghij" },
          { label: "Connection", value: "Local network: 192.0.2.61" }, { label: "Protocol", value: "3.4" }] }),
      dev({ id: "t2", name: "Power Strip", model: "Smart Power Strip", kind: "plug", controls: [sw("switch_1", "Outlet 1", true), sw("switch_2", "Outlet 2", false), sw("switch_3", "Outlet 3", true), sw("switch_usb1", "USB 1", false), { type: "select", key: "relay_status", label: "After a power cut", value: "memory", options: [{ value: "power_on", label: "On" }, { value: "power_off", label: "Off" }, { value: "memory", label: "As before" }] }],
        readings: [{ key: "cur_power", label: "Power", value: "36.5 W" }, { key: "cur_voltage", label: "Voltage", value: "230.1 V" }], details: [{ label: "Product", value: "Smart Power Strip" }, { label: "Category", value: "pc" }] }),
    ] },
    { integration: summary("reolink", "Front Door Camera", "local", { address: "192.0.2.20", account: "admin", https: true }), devices: [
      dev({ id: "0", name: "Front Door", model: "RLC-810A", kind: "camera", live: true }),
    ] },
    { integration: summary("broadlink", "Living Room Remote", "local", { address: "192.0.2.30", hosts: ["192.0.2.30", "192.0.2.31"], link: { local: 2, total: 2 } }), devices: [
      dev({ id: "192.0.2.31", name: "Kitchen Outlet", model: "BG800/BG900", kind: "plug", changedAt: ago(6),
        controls: [sw("bg:pwr1", "Socket 1", true), sw("bg:pwr2", "Socket 2", false), { type: "number", key: "bg:idcbrightness", label: "LED brightness", value: 50, min: 0, max: 100, step: 1, unit: "%" }],
        details: [["Model", "BG800/BG900"], ["Address", "192.0.2.31"], ["MAC", "a1:b2:c3:d4:e5:f6"]].map(([label, value]) => ({ label, value })) }),
      dev({ id: "192.0.2.30", name: "Living Room", model: "RM4 mini", kind: "remote", learn: true, controls: ["TV Power", "Volume Up", "Volume Down"].map((label, n) => ({ type: "button", key: `cmd:${n}`, label })) }),
    ] },
  ];
  const events = [
    { id: 3, text: "Power turned on", userEmail: "admin", at: ago(34) },
    { id: 2, text: "Power turned off", userEmail: null, at: ago(190) },
    { id: 1, text: "Went offline", userEmail: null, at: ago(1500) },
  ];
  const answer = async page => {
    // A page opened before has checked the (unreachable) platforms
    sql("UPDATE webapp_integrations SET status='connected', checked_at=NOW(), status_message=CASE provider WHEN 'shelly' THEN '4 devices' WHEN 'tuya' THEN '3 devices' WHEN 'broadlink' THEN '2 devices' ELSE '1 device' END");
    await page.route("**/api/live", r => r.abort());
    await page.route("**/api/management/devices", r => r.fulfill({ json: { groups } }));
    await page.route("**/api/management/integrations/*/devices", r => r.fulfill({ json: groups.find(g => r.request().url().includes(`/integrations/${g.integration.id}/`)) }));
    await page.route("**/api/management/integrations/*/devices/*", r => {
      const g = groups.find(x => r.request().url().includes(`/integrations/${x.integration.id}/`));
      const device = g?.devices.find(d => r.request().url().split("?")[0].endsWith(`/${d.id}`)) ?? null;
      r.fulfill({ json: { integration: g?.integration, device, events: device?.id === "s2" ? events : [], more: false } });
    });
    await page.reload({ waitUntil: "networkidle" });
  };
  answer.groups = groups;
  return answer;
}

// The sample dashboards are drawn on 4 columns; dashboards have 24 (rows a quarter as tall)
const fine = layout => ({ grid: 24, pages: layout.pages.map(p => ({ ...p, cards: p.cards.map(c => ({ ...c, x: c.x * 6, y: c.y * 4, w: c.w * 6, h: c.h * 4 })) })) });

// A dashboard over the sample devices; its wall screen reads them on the server (unreachable here), so the screen's
// refresh is answered with them
async function addSampleDashboard(ids) {
  const e = (provider, deviceId, k) => ({ integrationId: Number(ids[provider]), deviceId, ...k });
  const layout = fine({ pages: [
    { id: "home", name: "Home", cards: [
      { id: "clock", type: "clock", x: 0, y: 0, w: 2, h: 2, alert: "never", show: "both" },
      { id: "kitchen", type: "tile", x: 2, y: 0, w: 1, h: 1, alert: "auto", entity: e("shelly", "s1", { control: "light:0" }), parts: ["toggle"], color: "state" },
      { id: "blinds", type: "tile", x: 3, y: 0, w: 1, h: 1, alert: "never", entity: e("shelly", "s4", { control: "cover:0:position" }), name: "Living Room Blinds", parts: ["slider"], color: "state" },
      { id: "lamp", type: "button", x: 2, y: 1, w: 1, h: 1, alert: "auto", entity: e("tuya", "t1", { control: "switch_led" }), name: "Desk Lamp", action: "toggle", icon: "lightbulb", color: "state" },
      { id: "outlet", type: "tile", x: 3, y: 1, w: 1, h: 1, alert: "never", entity: e("broadlink", "192.0.2.31", { control: "bg:idcbrightness" }), name: "Outlet LEDs", parts: ["slider"], color: "amber" },
      { id: "strip", type: "entities", x: 0, y: 2, w: 2, h: 2, alert: "never", name: "Power Strip", entities: ["switch_1", "switch_2", "switch_3", "switch_usb1"].map(control => e("tuya", "t2", { control })) },
      { id: "pump", type: "gauge", x: 2, y: 2, w: 1, h: 2, alert: "never", entity: e("shelly", "s2", { reading: "r0" }), name: "Garden Pump", min: 0, max: 1000, bands: { green: 0, yellow: 600, red: 850 } },
      { id: "socket", type: "tile", x: 3, y: 2, w: 1, h: 2, alert: "on", entity: e("broadlink", "192.0.2.31", { control: "bg:pwr1" }), name: "Kitchen Outlet", parts: ["toggle"], color: "state" },
    ] },
    { id: "garden", name: "Garden", cards: [{ id: "g1", type: "tile", x: 0, y: 0, w: 1, h: 1, alert: "on", entity: e("shelly", "s2", { control: "switch:0" }), parts: ["toggle"] }] },
    { id: "bedroom", name: "Bedroom", cards: [{ id: "b1", type: "tile", x: 0, y: 0, w: 1, h: 1, alert: "offline", entity: e("shelly", "s3") }] },
    { id: "living", name: "Living Room", cards: [{ id: "l1", type: "tile", x: 0, y: 0, w: 1, h: 1, alert: "never", entity: e("tuya", "t3", { control: "switch_1" }), parts: ["toggle"] }] },
  ] });
  const { id } = await (await auth.request.post(base + "/api/management/dashboards", { data: { name: "Hallway Panel" } })).json();
  await auth.request.put(`${base}/api/management/dashboards/${id}`, { data: { layout } });
  const token = sql(`SELECT token FROM webapp_dashboards WHERE id=${id}`);
  return { id, token, layout };
}

// A dashboard with these cards, on the 24-column grid
async function addDashboard(name, cards) {
  const layout = { grid: 24, pages: [{ id: "home", name: "Home", cards: cards.map(c => ({ alert: "never", ...c })) }] };
  const { id } = await (await auth.request.post(base + "/api/management/dashboards", { data: { name } })).json();
  await auth.request.put(`${base}/api/management/dashboards/${id}`, { data: { layout } });
  return { id, token: sql(`SELECT token FROM webapp_dashboards WHERE id=${id}`), layout };
}
const vacuum = (id, name, state) => ({ id, name, model: "S7", kind: "vacuum", online: true, via: "local", details: [], changedAt: null, readings: [{ key: "state", label: "State", value: state, track: true }],
  controls: [["start", "Start"], ["pause", "Pause"], ["stop", "Stop"], ["dock", "Return to dock"]].map(([key, label]) => ({ type: "button", key, label })) });
const person = id => ({ integrationId: 0, deviceId: id });   // people are devices of integration 0

// The wall screen's read answered with the sample devices (it reads them when its live stream opens, so it is reloaded)
async function answerKiosk(page, dash, groups, name = "Hallway Panel", { zones = [], onMap = [] } = {}) {
  const devices = Object.fromEntries(groups.flatMap(g => g.devices.map(device => [`${g.integration.id}:${device.id}`, { integration: g.integration, device }])));
  await page.route(`**/api/kiosk/${dash.token}`, r => r.fulfill({ json: { name, layout: dash.layout, devices, onMap, zones, scenes: [], failed: {}, prefs: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, dateFormat: "DD/MM/YYYY", timeFormat: "24h" } } }));
  await page.route("**/events", r => r.fulfill({ contentType: "text/event-stream", body: "event: hello\ndata: {}\n\n" }));   // no word from platforms that aren't there
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(1500);
}

// Spotify and a HomePod with sample players (album art and a vacuum's map drawn here: no real covers, homes or people)
async function addMediaIntegrations() {
  const add = data => auth.request.post(base + "/api/management/integrations", { data });
  await add({ provider: "spotify", name: "Spotify", clientId: "0123456789abcdef0123456789abcdef" });
  sql("INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('homepod', 'Apple HomePod', 'x', 'connected')");
  sql("UPDATE webapp_integrations SET status='connected', checked_at=NOW(), status_message='1 device'");
  return Object.fromEntries(sql("SELECT provider, id FROM webapp_integrations").split("\n").map(l => l.split("\t")));
}

const art = (a, b) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="44" cy="22" r="11" fill="#fff" opacity=".25"/><path d="M0 48 Q20 30 40 46 T64 40 V64 H0Z" fill="#000" opacity=".18"/></svg>`;
const ARTWORK = { shot1: art("#f97316", "#7c3aed"), shot2: art("#0ea5e9", "#14b8a6"), shot3: art("#e11d48", "#f59e0b"), shot4: art("#22c55e", "#0f172a") };
async function answerArtwork(page) {
  await page.route(/^https:\/\/i\.scdn\.co\//, r => r.fulfill({ contentType: "image/svg+xml", body: ARTWORK[r.request().url().split("/").pop()] ?? ARTWORK.shot1 }));
}

// A made-up flat as the vacuum would draw it: rooms in their colours, walls, its path, the dock and the vacuum
const ROOMS = [["Living room", "#8ec5ff", "10,10 120,10 120,90 10,90"], ["Kitchen", "#ffc98e", "120,10 190,10 190,60 120,60"], ["Hallway", "#a6e3a1", "120,60 190,60 190,90 120,90"], ["Bedroom", "#f5a3c7", "10,90 100,90 100,150 10,150"], ["Bathroom", "#c6b5ff", "100,90 150,90 150,150 100,150"], ["Office", "#8fe0d8", "150,90 190,90 190,150 150,150"]];
const VACUUM_MAP = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 160">${ROOMS.map(([, c, pts]) => `<polygon points="${pts}" fill="${c}"/>`).join("")
}<path d="M10 10H190V150H10Z M120 10V40 M120 52V90 M10 90H60 M72 90H150 M100 90V150 M150 90V115 M150 127V150 M120 60H150 M162 60H190" fill="none" stroke="#5b6676" stroke-width="2.5"/>
<polyline points="30,80 30,20 45,20 45,80 60,80 60,20 75,20 75,80 90,80 90,20 105,20 105,80 128,75 150,40 175,40" fill="none" stroke="rgba(30,41,59,.55)" stroke-width="1.2" stroke-linejoin="round"/>
<rect x="165" y="125" width="30" height="20" fill="rgba(239,68,68,.22)" stroke="rgba(220,38,38,.85)"/><circle cx="20" cy="84" r="3.5" fill="rgb(22,163,74)" stroke="#fff" stroke-width="1"/><circle cx="175" cy="40" r="4.5" fill="rgb(37,99,235)" stroke="#fff" stroke-width="1.2"/></svg>`;
async function answerVacuumMap(page) {
  await page.route(/\/map\?device=/, r => r.request().url().includes("info=1")
    ? r.fulfill({ json: { at: Date.now(), moving: true, room: "Kitchen", rooms: ROOMS.map(([name, color], n) => ({ id: 16 + n, name, color })).sort((a, b) => a.name.localeCompare(b.name)) } })
    : r.fulfill({ contentType: "image/svg+xml", body: VACUUM_MAP }));
}

function mediaGroups(ids) {
  const summary = (provider, name, method, extra = {}) => ({ id: Number(ids[provider]), provider, name, method, status: "connected", statusMessage: "1 device", checkedAt: new Date().toISOString(), ...extra });
  const at = Date.now();
  const spotify = { state: "playing", title: "Northern Lights", artist: "The Sample Band", album: "Night Drive", artwork: "https://i.scdn.co/image/shot1", position: 74, duration: 211, at,
    volume: 45, shuffle: true, repeat: "all", source: "d1", sources: [{ value: "d1", label: "Living Room Speaker" }, { value: "d2", label: "Kitchen Speaker" }, { value: "d3", label: "Laptop" }],
    supports: (["play", "pause", "next", "previous", "seek", "volume", "shuffle", "repeat", "source"]) };
  const controls = m => [
    ...["play", "pause", "previous", "next"].filter(k => m.supports.includes(k)).map(k => ({ type: "button", key: `media:${k}`, label: k[0].toUpperCase() + k.slice(1) })),
    { type: "number", key: "media:volume", label: "Volume", value: m.volume, min: 0, max: 100, step: 1, unit: "%" },
  ];
  const player = (id, name, model, m, details) => ({ id, name, model, kind: "media", online: true, via: id === "sp" ? "cloud" : "local", media: m, controls: controls(m),
    readings: [{ key: "media_state", label: "State", value: m.state === "playing" ? "Playing" : "Paused", group: "sensor", track: true }, { key: "media_title", label: "Now playing", value: `${m.title} · ${m.artist}`, group: "sensor" }],
    details: details.map(([label, value]) => ({ label, value })) });
  const homepod = () => {
    const d = player("0a1b2c3d4e5f", "Bedroom HomePod", "HomePod mini", { state: "playing", title: "Evening Walk", artist: "Example Trio", album: "Weekdays", artwork: "https://i.scdn.co/image/shot3", position: 96, duration: 251, at,
      volume: 35, shuffle: false, repeat: "off", supports: ["play", "pause", "next", "previous", "seek", "volume", "shuffle", "repeat"] }, [["Model", "HomePod mini"], ["Address", "192.0.2.60"], ["Software", "24J1"], ["Found", "On the network"]]);
    d.controls.push(...[["test", "Test sound"], ["doorbell", "Doorbell sound"], ["alert", "Alert sound"]].map(([key, label]) => ({ type: "button", key: `sound:${key}`, label })));
    d.readings.push({ key: "app", label: "Source", value: "Spotify", track: true }, { key: "clock", label: "Clock", value: "In step", group: "diagnostic" });
    return d;
  };
  return [
    { integration: summary("spotify", "Spotify", "oauth", { account: "Sample Listener", clientId: "0123456789abcdef0123456789abcdef" }), devices: [
      player("sp", "Spotify · Sample Listener", "Spotify", spotify, [["Account", "Sample Listener"], ["Plan", "Premium"], ["Spotify Connect devices", "3"]]) ] },
    ...(ids.homepod ? [{ integration: summary("homepod", "Apple HomePod", "local", { address: "Found on the network", hosts: [], discover: true }), devices: [homepod()] }] : []),
  ];
}
function answerMedia(groups) {
  return async page => {
    await answerArtwork(page);
    await page.route("**/api/live", r => r.abort());
    await page.route("**/api/management/devices", r => r.fulfill({ json: { groups } }));
    await page.route("**/api/management/integrations/*/devices", r => r.fulfill({ json: groups.find(g => r.request().url().includes(`/integrations/${g.integration.id}/`)) }));
    await page.route("**/api/management/integrations/*/devices/*", r => {
      const g = groups.find(x => r.request().url().includes(`/integrations/${x.integration.id}/`));
      const device = g?.devices.find(d => r.request().url().split("?")[0].endsWith(`/${d.id}`)) ?? null;
      r.fulfill({ json: { integration: g?.integration, device, events: [], total: 0 } });
    });
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(1200);
  };
}

// A wall screen with the new cards: Media control and the vacuum's map
async function addMediaDashboard(ids, groups) {
  const vacuum = { integration: { ...groups[0].integration, id: 990, provider: "roborock", name: "Roborock", method: "code" }, devices: [{
    id: "rr1", name: "Robot Vacuum", model: "S7", kind: "vacuum", online: true, via: "local", map: true, controls: [],
    readings: [{ key: "state", label: "State", value: "Room cleaning", track: true }, { key: "battery", label: "Battery", value: "82 %" }], details: [] }] };
  const e = (integrationId, deviceId) => ({ integrationId: Number(integrationId), deviceId });
  const layout = fine({ pages: [{ id: "home", name: "Home", cards: [
    { id: "music", type: "media", x: 0, y: 0, w: 2, h: 4, alert: "never", entity: e(ids.spotify, "sp") },
    { id: "map", type: "vacuum", x: 2, y: 0, w: 2, h: 4, alert: "never", entity: e(990, "rr1") },
    { id: "speaker", type: "media", x: 0, y: 4, w: 2, h: 2, alert: "never", entity: e(ids.homepod, "0a1b2c3d4e5f"), volume: false },
    { id: "clock", type: "clock", x: 2, y: 4, w: 2, h: 2, alert: "never", show: "both" },
  ] }] });
  const { id } = await (await auth.request.post(base + "/api/management/dashboards", { data: { name: "Living Room Panel" } })).json();
  await auth.request.put(`${base}/api/management/dashboards/${id}`, { data: { layout } });
  return { id, token: sql(`SELECT token FROM webapp_dashboards WHERE id=${id}`), layout, groups: [...groups, vacuum] };
}

// What the sample camera sees
const GARDEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#8fc4ea"/><stop offset="1" stop-color="#dcecf5"/></linearGradient></defs><path fill="url(#s)" d="M0 0h160v50H0z"/><circle cx="132" cy="14" r="6" fill="#fff3c4"/><path fill="#8fb08c" d="M0 46q30-14 62-4t98-6v20H0z"/><path fill="#6f9e63" d="M0 52h160v38H0z"/><path fill="#cdbfa5" d="M66 90q4-24 20-36h8q-4 18 14 36z"/><path fill="#efe7da" d="M84 26h44v30H84z"/><path fill="#a4553f" d="M80 27l26-15 26 15z"/><path fill="#5b7f95" d="M91 33h9v9h-9zM112 33h9v9h-9z"/><path fill="#7a5138" d="M102 42h8v14h-8z"/><path fill="#6b4c35" d="M27 40h4v18h-4z"/><circle cx="29" cy="32" r="13" fill="#4f8250"/><circle cx="21" cy="37" r="8" fill="#5a8f59"/><path stroke="#f5f1e8" stroke-width="1.4" d="M0 62h58M0 67h58M6 58v14M16 58v14M26 58v14M36 58v14M46 58v14M56 58v14"/><circle cx="142" cy="60" r="5" fill="#5a8f59"/><circle cx="150" cy="62" r="6" fill="#4f8250"/></svg>';

// Sample people and groups, local and from Entra ID (more: 260 people in all); removePeople takes them away again
const addPeople = more => {
  const first = ["Alex", "Avery", "Casey", "Charlie", "Dana", "Drew", "Jamie", "Jesse", "Jordan", "Kim", "Morgan", "Riley", "Robin", "Sam", "Taylor", "Terry", "Toni", "Vic", "Whitney", "Yuri"];
  const last = ["Morgan", "Adams", "Baker", "Brown", "Chen", "Clark", "Garcia", "Hill", "King", "Lee", "Moore", "Reed", "Taylor"];
  const names = more ? first.flatMap(f => last.map(l => [f, l])) : [["Alex", "Morgan"], ["Avery", "Clark"], ["Jordan", "Lee"]];
  const user = (f, l, entra) => `('${`${f}.${l}@example.com`.toLowerCase()}', ${entra ? "NULL" : `'${`${f}.${l}`.toLowerCase()}'`}, '${f} ${l}', '${entra ? "azure" : "local"}', ${entra ? `'shot-${f}'` : "NULL"})`;
  sql(`INSERT INTO webapp_users (email, username, display_name, source, azure_oid) VALUES ${[...names.map(n => user(...n)), user("Casey", "Bell", true), user("Riley", "Shaw", true), user("Sam", "Price", true)].join(",")}`);
  const group = (name, permission) => { sql(`INSERT INTO webapp_permission_groups (name, permissions) VALUES ('${name}', '[\\"${permission}\\"]')`); return sql(`SELECT id FROM webapp_permission_groups WHERE name='${name}'`); };
  const join = (id, where) => sql(`INSERT INTO webapp_user_groups (user_id, group_id) SELECT id, ${id} FROM webapp_users WHERE ${where}`);
  const users = sql("SELECT id FROM webapp_permission_groups WHERE name='Users'");
  join(users, "email LIKE '%@example.com' AND source='local'");
  for (const name of ["Operations", "Support"]) join(group(name, "user"), "username='alex.morgan'");
  for (const [name, permission, who] of [["Household", "user", "'Casey Bell','Riley Shaw','Sam Price'"], ["IT Admins", "administrator", "'Casey Bell'"]]) {
    const id = group(name, permission);
    sql(`INSERT INTO webapp_entra_groups (group_id, oid) VALUES (${id}, 'shot-${id}')`);
    join(id, `display_name IN (${who})`);
  }
};
const removePeople = () => { sql("DELETE FROM webapp_permission_groups WHERE name IN ('Operations','Support','Household','IT Admins')"); sql("DELETE FROM webapp_users WHERE email LIKE '%@example.com'"); };
const people = { before: () => addPeople(), after: removePeople };

// A flat seen from above, drawn: nobody's home. floors, then furniture with a shadow, then the walls
const PLAN = (() => {
  const box = (x, y, w, h, fill, r = 8, more = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${more}/>`;
  const wood = "url(#wood)", tile = "url(#tile)", soft = "#7b8796", cloth = "#9aa5b3", oak = "#8d6f52", white = "#d5dae0";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="800" viewBox="0 0 1400 800"><defs>
    <pattern id="wood" width="120" height="28" patternUnits="userSpaceOnUse"><rect width="120" height="28" fill="#8a7059"/><path d="M0 0H120M0 14H120M40 0V14M95 14V28" stroke="#7a624d" stroke-width="1.5"/></pattern>
    <pattern id="tile" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="#7d8792"/><path d="M0 0H40M0 0V40" stroke="#6c7681" stroke-width="2"/></pattern>
    <filter id="up" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="5" dy="7" stdDeviation="7" flood-opacity=".45"/></filter></defs>
    <rect width="1400" height="800" fill="#5f7a5c"/>${box(20, 20, 1360, 760, "#3b424b", 4)}
    ${box(40, 40, 640, 400, wood, 0)}${box(40, 460, 400, 300, wood, 0)}${box(460, 460, 220, 300, tile, 0)}${box(700, 40, 380, 300, tile, 0)}${box(700, 360, 380, 400, wood, 0)}${box(1100, 40, 260, 720, "#a39a8c", 0)}
    <g filter="url(#up)">
      ${box(70, 70, 330, 95, soft, 18)}${box(70, 70, 95, 280, soft, 18)}${box(175, 85, 100, 70, cloth, 12)}${box(285, 85, 100, 70, cloth, 12)}${box(85, 175, 70, 160, cloth, 12)}${box(220, 215, 150, 95, oak, 10)}${box(600, 110, 50, 260, "#2f353d", 6)}<circle cx="490" cy="350" r="52" fill="#4f7a55"/><circle cx="490" cy="350" r="24" fill="#6b9a70"/>
      ${box(70, 500, 200, 230, white, 14)}${box(80, 510, 180, 60, "#f1f3f5", 12)}${box(70, 590, 200, 140, "#6f86a8", 14)}${box(285, 500, 50, 50, oak, 6)}${box(385, 570, 40, 170, oak, 4)}
      ${box(480, 480, 90, 180, white, 26)}${box(494, 494, 62, 152, "#b9d0dd", 20)}${box(600, 480, 60, 60, white, 12)}<ellipse cx="630" cy="690" rx="26" ry="36" fill="${white}"/>
      ${box(720, 60, 340, 62, white, 4)}${box(1000, 122, 60, 150, white, 4)}${box(760, 72, 74, 38, "#5b6570", 6)}${box(900, 70, 70, 42, "#23282e", 4)}${box(780, 190, 170, 90, oak, 10)}${[790, 850, 910].map(x => `<circle cx="${x}" cy="172" r="16" fill="${cloth}"/><circle cx="${x}" cy="298" r="16" fill="${cloth}"/>`).join("")}
      ${box(870, 510, 190, 230, white, 14)}${box(1000, 520, 50, 210, "#f1f3f5", 12)}${box(870, 510, 120, 230, "#a87f7f", 14)}${box(720, 380, 220, 55, oak, 6)}${box(790, 440, 60, 50, "#2f353d", 14)}
      ${box(1160, 90, 150, 130, "#c4b49a", 14)}${box(1175, 105, 120, 50, "#e4d8c2", 10)}<circle cx="1230" cy="420" r="58" fill="#c4b49a"/><circle cx="1165" cy="650" r="42" fill="#4f7a55"/><circle cx="1290" cy="690" r="34" fill="#4f7a55"/></g>
    <g fill="#e8e5df">${[[20, 20, 1360, 20], [20, 760, 1360, 20], [20, 20, 20, 760], [1360, 20, 20, 760], [40, 440, 420, 20], [540, 440, 160, 20], [440, 460, 20, 300], [680, 40, 20, 90], [680, 230, 20, 230], [680, 560, 20, 200], [700, 340, 150, 20], [940, 340, 160, 20], [1080, 40, 20, 240], [1080, 360, 20, 400]].map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join("")}</g>
    <g fill="#9fd0e8">${[[150, 24, 200, 12], [780, 24, 200, 12], [24, 560, 12, 130], [860, 764, 160, 12]].map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`).join("")}</g></svg>`;
})();
// Draws it and makes a floorplan of it in Tiberius: its id and its picture's
const drawPlan = async (name = "Ground Floor", flip = false) => {
  const page = await b.newPage({ viewport: { width: 1400, height: 800 } });
  await page.setContent(`<body style="margin:0${flip ? ";transform:scale(-1)" : ""}">${PLAN}`);
  const file = { name: "plan.png", mimeType: "image/png", buffer: await page.screenshot() };
  await page.close();
  const { id: plan } = await (await auth.request.post(base + "/api/management/floorplans", { data: { name } })).json();
  const { id: image } = await (await auth.request.post(`${base}/api/management/floorplans/${plan}/images`, { multipart: { file } })).json();
  return { plan, image };
};
// What stands on it: [id, name, kind, x, y, on or its state]
const ON_PLAN = [["l1", "Living Room Light", "light", 27, 34, true], ["l2", "Kitchen Light", "light", 62, 20, true], ["l3", "Bedroom Light", "light", 25, 80, false], ["l4", "Bathroom Light", "light", 42, 76, false], ["l5", "Office Light", "light", 60, 68, true],
  ["p1", "TV", "plug", 45, 30, true], ["p2", "Coffee Machine", "plug", 74, 26, false], ["p3", "Desk", "plug", 53, 52, true], ["p4", "Bedside", "plug", 20, 62, false], ["b1", "Living Room Blinds", "cover", 18, 6, "Open"], ["b2", "Bedroom Blinds", "cover", 4.5, 77, "Closed"],
  ["c1", "Terrace Camera", "camera", 94, 9, null], ["v1", "Vacuum", "vacuum", 36, 51, "Charging"], ["s1", "Living Room Sensor", "sensor", 36, 13, "21.6 °C"], ["d1", "Terrace Door", "sensor", 77.8, 40, "Open"], ["m1", "Kitchen Speaker", "media", 54, 9, null]];
const planGroup = (on = ON_PLAN) => ({ integration: { id: 900, number: 1, provider: "shelly", name: "Home", method: "key", status: "connected", statusMessage: null, hosts: [], checkedAt: null }, devices: on.map(([id, name, kind, , , now]) => ({
  id, name, kind, online: true, via: "local", model: "Sample", details: [], changedAt: null,
  readings: kind === "sensor" ? [{ key: "r", label: id === "d1" ? "Door" : "Temperature", value: now, ...(id === "d1" ? { track: true } : {}) }] : kind === "cover" || kind === "vacuum" ? [{ key: "state", label: "State", value: now, track: true, quiet: true }] : [],
  controls: ["light", "plug"].includes(kind) ? [{ type: "switch", key: "on", label: "Power", on: now }] : kind === "cover" ? [["open", "Open"], ["stop", "Stop"], ["close", "Close"]].map(([k, label]) => ({ type: "button", key: `cover:0:${k}`, label })).concat({ type: "number", key: "cover:0:position", label: "Position", value: now === "Open" ? 70 : 0, min: 0, max: 100, step: 1, unit: "%" }) : [],
  ...(kind === "camera" ? { live: "mp4" } : {}), ...(kind === "media" ? { media: { state: "playing", title: "Morning", supports: [] } } : {}) })) });

// A made-up home as the AI describes it (src/lib/floorplan/home.ts), after a sketch with a kitchen, a living room, a hall, a bedroom and
// a bath, and "add a terrace, and make the sofa green"
const HOME_3D = {"light":"evening","walls":[{"from":[0,0],"to":[11,0],"outer":true},{"from":[11,0],"to":[11,7.25],"outer":true},{"from":[11,7.25],"to":[0,7.25],"outer":true},{"from":[0,7.25],"to":[0,0],"outer":true},{"from":[0,3.63],"to":[11,3.63],"outer":false},{"from":[4.5,0],"to":[4.5,7.25],"outer":false},{"from":[8,3.63],"to":[8,7.25],"outer":false}],"openings":[{"type":"window","at":[2,0],"width":1.75},{"type":"sliding_door","at":[7.5,0],"width":2.5},{"type":"window","at":[0,5.44],"width":1.38},{"type":"window","at":[11,5.5],"width":1.5},{"type":"door","at":[2.88,3.63],"width":1},{"type":"door","at":[6.75,3.63],"width":1},{"type":"passage","at":[4.5,4.25],"width":1},{"type":"passage","at":[8,5.75],"width":1}],"rooms":[{"name":"Kitchen","polygon":[[0,0],[4.5,0],[4.5,3.63],[0,3.63]],"floor":"tile"},{"name":"Living room","polygon":[[4.5,0],[11,0],[11,3.63],[4.5,3.63]],"floor":"wood"},{"name":"Bedroom","polygon":[[0,3.63],[4.5,3.63],[4.5,7.25],[0,7.25]],"floor":"light_wood"},{"name":"Hall","polygon":[[4.5,3.63],[8,3.63],[8,7.25],[4.5,7.25]],"floor":"wood"},{"name":"Bath","polygon":[[8,3.63],[11,3.63],[11,7.25],[8,7.25]],"floor":"dark_tile"},{"name":"Terrace","polygon":[[4.5,-3],[11,-3],[11,0],[4.5,0]],"floor":"decking"}],"furniture":[{"type":"fridge","at":[0.5,0.47],"size":[0.6,0.6],"face":"down"},{"type":"counter","at":[1.2,0.47],"size":[0.8,0.6],"face":"down"},{"type":"kitchen_sink","at":[2,0.47],"size":[0.8,0.6],"face":"down"},{"type":"counter","at":[2.7,0.47],"size":[0.6,0.6],"face":"down"},{"type":"hob","at":[3.3,0.47],"size":[0.6,0.6],"face":"down"},{"type":"counter","at":[4,0.47],"size":[0.8,0.6],"face":"down"},{"type":"table","at":[1.2,2.3],"size":[1.4,0.8],"face":"down"},{"type":"chair","at":[0.85,1.65],"size":[0.45,0.45],"face":"down"},{"type":"chair","at":[1.55,1.65],"size":[0.45,0.45],"face":"down"},{"type":"chair","at":[0.85,2.95],"size":[0.45,0.45],"face":"up"},{"type":"chair","at":[1.55,2.95],"size":[0.45,0.45],"face":"up"},{"type":"rug","at":[9,1.75],"size":[2.4,2.6],"face":"right"},{"type":"sofa","at":[7.9,1.75],"size":[0.95,2.2],"face":"right","color":"#4f7a57"},{"type":"coffee_table","at":[9.1,1.75],"size":[0.6,1.1],"face":"right"},{"type":"tv","at":[10.62,1.75],"size":[0.4,1.8],"face":"left"},{"type":"armchair","at":[9.2,3.05],"size":[0.85,0.85],"face":"up"},{"type":"plant","at":[10.5,3.2],"size":[0.45,0.45],"face":"left"},{"type":"bookshelf","at":[4.76,1.9],"size":[0.35,1.6],"face":"right"},{"type":"armchair","at":[5.7,0.75],"size":[0.85,0.85],"face":"down"},{"type":"plant","at":[4.87,0.5],"size":[0.45,0.45],"face":"down"},{"type":"rug","at":[2,5.3],"size":[2.4,1.6],"face":"up"},{"type":"bed","at":[2,6.07],"size":[1.6,2],"face":"up"},{"type":"nightstand","at":[0.95,6.85],"size":[0.45,0.45],"face":"up"},{"type":"nightstand","at":[3.05,6.85],"size":[0.45,0.45],"face":"up"},{"type":"wardrobe","at":[4.12,6.1],"size":[0.6,1.7],"face":"left"},{"type":"dresser","at":[1.1,3.93],"size":[1.2,0.45],"face":"down"},{"type":"rug","at":[6.2,5.3],"size":[1.6,2],"face":"up"},{"type":"dresser","at":[6.2,6.88],"size":[1.2,0.4],"face":"up"},{"type":"plant","at":[4.95,6.75],"size":[0.45,0.45],"face":"up"},{"type":"washer","at":[8.42,4.02],"size":[0.6,0.6],"face":"down"},{"type":"bath","at":[9.95,4.1],"size":[1.7,0.75],"face":"down"},{"type":"sink","at":[9.3,6.84],"size":[0.8,0.48],"face":"up"},{"type":"toilet","at":[10.3,6.74],"size":[0.38,0.68],"face":"up"},{"type":"table","at":[9.3,-1.6],"size":[1.4,0.8],"face":"down"},{"type":"chair","at":[8.95,-2.25],"size":[0.45,0.45],"face":"down"},{"type":"chair","at":[9.65,-2.25],"size":[0.45,0.45],"face":"down"},{"type":"chair","at":[8.95,-0.95],"size":[0.45,0.45],"face":"up"},{"type":"chair","at":[9.65,-0.95],"size":[0.45,0.45],"face":"up"},{"type":"plant","at":[4.9,-0.45],"size":[0.45,0.45],"face":"up"},{"type":"plant","at":[10.6,-0.45],"size":[0.45,0.45],"face":"up"}]};
// The page draws it itself, which needs WebGL: a browser of its own does it once for both pictures and leaves it saved
async function draw3d(items, { home = HOME_3D, on = ON_PLAN, name = "Ground Floor", talk = true, lights = true } = {}) {
  const { id } = await (await auth.request.post(base + "/api/management/floorplans", { data: { name } })).json();
  await auth.request.put(`${base}/api/management/floorplans/${id}`, { data: { name, plan: { imageId: null, ratio: 1.5, items } } });
  const gl = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium", args: ["--use-gl=angle", "--use-angle=gl-egl", "--ignore-gpu-blocklist", "--disable-gpu-compositing"] });
  try {
    const p = await (await gl.newContext({ viewport: { width: 1280, height: 800 }, storageState: adminState, serviceWorkers: "block" })).newPage();
    await p.route("**/api/management/devices**", r => r.fulfill({ json: { groups: [planGroup(on)] } }));
    await p.route("**/floorplans/*/assistant", r => r.fulfill({ contentType: "application/x-ndjson", body: JSON.stringify({ type: "result", result: { home } }) + "\n" }));
    await p.goto(`${base}/floorplans/${num("floorplans", id)}`, { waitUntil: "networkidle" });
    await p.getByRole("button", { name: "AI", exact: true }).click();
    await p.getByLabel("Message to the AI").fill("My home"); await p.keyboard.press("Enter");
    // One light for each lamp; without a graphics card this takes minutes
    const lamps = lights ? items.filter(i => i.entity.deviceId.startsWith("l")).length : 0;
    for (let n = 0; n < 1800 && (!JSON.parse(sql(`SELECT plan FROM webapp_floorplans WHERE id=${id}`)).imageId || (await saved(id)).filter(i => i.drawn).length < lamps); n++) await p.waitForTimeout(2000);
  } finally { await gl.close(); }
  if (!talk) return id;
  const said = [{ role: "user", text: "Make my home in 3D from this drawing\n\n*sketch.png*" }, { role: "assistant", text: "Your home is ready, with the walls, doors and windows where you drew them. I took it as 11 m wide, as written." }, { role: "user", text: "Add a terrace, and make the sofa green" }, { role: "assistant", text: "Done: a wooden terrace behind the living room, with a sliding door to it, and a green sofa. The rest is as it was." }];
  sql(`INSERT INTO webapp_ai_talks (kind, target_id, messages) VALUES ('floorplan', ${id}, '${JSON.stringify(said).replace(/\\/g, "\\\\\\\\").replace(/"/g, '\\"')}')`);
  return id;
}
const saved = async id => JSON.parse(sql(`SELECT plan FROM webapp_floorplans WHERE id=${id}`)).items;

// A home worth showing: two full pages with a camera, music, a vacuum's map, graphs and weather. For the README and the documentation
function showcase() {
  sql("INSERT INTO webapp_integrations (provider, name, config, status, checked_at) VALUES ('shelly', 'Home', 'x', 'connected', NOW())");
  const id = Number(sql("SELECT MAX(id) FROM webapp_integrations")), d = o => ({ online: true, via: "local", model: "Sample", details: [], changedAt: null, readings: [], controls: [], ...o });
  const onOff = on => ({ type: "switch", key: "on", label: "Power", on }), num = (key, label, value, min, max, unit, step = 1) => ({ type: "number", key, label, value, min, max, step, unit }), val = (key, label, value, more = {}) => ({ key, label, value, group: "sensor", ...more });
  const light = (key, name, on, level) => d({ id: key, name, kind: "light", controls: [onOff(on), num("level", "Brightness", level, 0, 100, "%")] });
  const cover = (key, name, at) => d({ id: key, name, kind: "cover", readings: [val("state", "State", at ? "Partly open" : "Closed", { track: true, quiet: true })], controls: [...["Open", "Stop", "Close"].map(x => ({ type: "button", key: `cover:0:${x.toLowerCase()}`, label: x })), num("cover:0:position", "Position", at, 0, 100, "%")] });
  const devices = [light("l1", "Living Room", true, 70), light("l2", "Kitchen", true, 100), light("l3", "Bedroom", false, 40), light("l4", "Terrace", true, 55), cover("b1", "Living Room Blinds", 60), cover("b2", "Bedroom Blinds", 0),
    d({ id: "cam", name: "Garden", kind: "camera", live: "mjpeg" }), d({ id: "heat", name: "Living Room Heating", kind: "climate", controls: [num("target", "Target", 21.5, 5, 30, "°C", 0.5)], readings: [val("t", "Temperature", "20.9 °C")] }),
    d({ id: "pow", name: "Home", kind: "plug", power: 860, readings: [val("power", "Power", "860 W"), val("day", "Today", "7.4 kWh")] }), d({ id: "in", name: "Living Room", kind: "sensor", readings: [val("t", "Temperature", "20.9 °C"), val("h", "Humidity", "47 %")] }),
    d({ id: "out", name: "Garden", kind: "sensor", readings: [val("t", "Temperature", "14.2 °C")] }), d({ id: "door", name: "Front Door", kind: "sensor", readings: [val("door", "Door", "Closed", { track: true })] }), d({ id: "tv", name: "TV", kind: "plug", power: 92, controls: [onOff(true)] }), d({ id: "coffee", name: "Coffee Machine", kind: "plug", controls: [onOff(false)] }),
    { ...vacuum("vac", "Robot Vacuum", "Cleaning"), map: true },
    d({ id: "hp", name: "Living Room HomePod", kind: "media", media: { state: "playing", title: "Northern Lights", artist: "The Sample Band", album: "Night Drive", artwork: "https://i.scdn.co/image/shot2", position: 74, duration: 211, at: Date.now(), volume: 35, shuffle: false, repeat: "off", supports: ["play", "pause", "next", "previous", "seek", "volume", "shuffle", "repeat"] },
      controls: [num("media:volume", "Volume", 35, 0, 100, "%")], readings: [val("media_state", "State", "Playing", { track: true })] })];
  const r = (deviceId, o = {}) => ({ integrationId: id, deviceId, ...o }), k = (key, type, x, y, w, h, o = {}) => ({ id: key, type, x, y, w, h, alert: "never", ...o });
  const lamp = (n, x, y, w, h) => k("t" + n, "tile", x, y, w, h, { entity: r("l" + n, { control: "on" }), name: devices[n - 1].name, icon: "lightbulb", color: "state", parts: ["toggle"] });
  const plug = (key, dev, icon, name, x, y) => k(key, "tile", x, y, 4, 2, { entity: r(dev, { control: "on" }), name, icon, color: "state", parts: ["toggle"] });
  const layout = { grid: 24, pages: [
    { id: "home", name: "Home", cards: [
      k("c", "clock", 0, 0, 5, 5, { show: "both" }), k("w", "weather", 5, 0, 8, 5, { days: 5 }), k("cam", "camera", 13, 0, 11, 9, { entity: r("cam") }),
      lamp(1, 0, 5, 5, 2), lamp(2, 5, 5, 4, 2), lamp(3, 9, 5, 4, 2), lamp(4, 0, 7, 5, 2),
      plug("tv", "tv", "tv", "TV", 5, 7), plug("co", "coffee", "coffee", "Coffee", 9, 7),
      k("b", "tile", 0, 9, 7, 7, { entity: r("b1", { control: "cover:0:position" }), name: "Living Room Blinds", parts: ["slider", "buttons"], look: "window" }), k("m", "media", 7, 9, 6, 7, { entity: r("hp"), volume: true }),
      k("g", "gauge", 13, 9, 5, 7, { entity: r("pow", { reading: "power" }), name: "Power now", min: 0, max: 3000, bands: { yellow: 1500, red: 2400 } }), k("th", "thermostat", 18, 9, 6, 7, { entity: r("heat", { control: "target" }), current: r("in", { reading: "t" }), name: "Heating" }),
      k("h", "history", 0, 16, 11, 6, { entities: [r("in", { reading: "t" }), r("out", { reading: "t" })], hours: 24, name: "Temperature today" }), k("v", "vacuum", 11, 16, 7, 6, { entity: r("vac") }), k("e", "entities", 18, 16, 6, 6, { name: "At a glance", entities: [r("door", { reading: "door" }), r("in", { reading: "h" }), r("pow", { reading: "day" })] }),
    ] },
    { id: "living", name: "Living Room", cards: [
      lamp(1, 0, 0, 6, 3), lamp(4, 6, 0, 6, 3), k("in", "sensor", 0, 3, 6, 5, { entity: r("in", { reading: "t" }), name: "Living Room" }), k("g", "gauge", 6, 3, 6, 5, { entity: r("pow", { reading: "power" }), name: "Power now", min: 0, max: 3000, bands: { yellow: 1500, red: 2400 } }),
      k("m", "media", 12, 0, 12, 8, { entity: r("hp"), volume: true }), k("b", "tile", 0, 8, 12, 11, { entity: r("b1", { control: "cover:0:position" }), name: "Living Room Blinds", parts: ["slider", "buttons"], look: "window" }), k("cam", "camera", 12, 8, 12, 11, { entity: r("cam") }),
    ] },
    { id: "garden", name: "Garden", cards: [lamp(4, 0, 0, 6, 3)] }] };
  const wave = (mid, high, turn) => Array.from({ length: 118 }, (_, i) => [Date.now() - (118 - i) * 72e4, Math.round((mid + high * Math.sin(i / 19 + turn) + high / 9 * Math.sin(i / 3)) * 10) / 10]);
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), svg = body => ({ contentType: "image/svg+xml", headers: { "X-Picture": "1" }, body });
  const integration = { id, number: 1, provider: "shelly", name: "Home", method: "key", status: "connected", hosts: [], checkedAt: new Date().toISOString() }, groups = [{ integration, devices }];
  return { id, layout, groups, async answer(p, dash) {
    await answerVacuumMap(p);
    await p.route("https://i.scdn.co/**", x => x.fulfill(svg(ARTWORK[x.request().url().split("/").pop()])));
    await p.route("**/history**", x => x.fulfill({ json: { series: { [`${id}:in:r:t@24`]: wave(20.6, 0.9, 2), [`${id}:out:r:t@24`]: wave(12.5, 4, 1.4) } } }));
    await p.route("**/events", x => x.fulfill({ contentType: "text/event-stream", body: "event: hello\ndata: {}\n\n" }));
    await p.route("**/snapshot**", x => x.fulfill(svg(GARDEN))); await p.route(/\/live\?/, x => x.fulfill(svg(GARDEN)));
    await p.route("**/weather", x => x.fulfill({ json: { weather: { now: { temperature: 14.2, humidity: 62, wind: 9, code: 2, day: true }, days: [2, 0, 61, 3, 0].map((code, n) => ({ date: day(n), code, max: 17 - n % 3, min: 8 + n % 2 })) } } }));
    await answerKiosk(p, { token: dash.token, layout }, groups, "Home");
  } };
}

const scenes = [
  // Configuration → Security: groups, two of them from Entra ID
  { image: "security", path: "/security?tab=groups", admin: true, ...people, run: async () => {} },
  // The Microsoft button needs M365 set up and at least one Entra ID user
  { image: "logo", path: "/login", admin: false, run: async p => { await p.evaluate(() => document.activeElement?.blur()); } },
  { image: "themes-simple", path: "/settings/visual", admin: true, run: p => p.getByRole("button", { name: "Fine-tune" }).waitFor() },
  // Integrations and Devices (phone): the platforms can't be reached from a test app, so the integrations are added through
  // the API (their checks fail), marked connected in the database, and the device lists are answered with sample devices
  { image: "integrations", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, [
        { path: "/integrations", run: answer },
        { path: "/devices", run: answer },
        { path: `/devices/${num("integrations", this.ids.tuya)}-t2`, run: answer },
      ]);
    } },
  { image: "devices", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, [
        { path: "/devices", run: answer },
        { path: `/devices/${num("integrations", this.ids.shelly)}-s2`, run: answer },
        { path: "/integrations", run: async page => {
          await page.getByRole("button", { name: "Add Integration" }).click();
          await page.getByRole("dialog").getByText("Shelly", { exact: true }).click();
        } },
      ]);
    } },
  { image: "device-capabilities", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, [
        { path: `/devices/${num("integrations", this.ids.shelly)}-s4`, run: answer },
        { path: `/integrations/${num("integrations", this.ids.shelly)}`, run: answer },
        { path: "/integrations", run: async page => {
          await page.getByRole("button", { name: "Add Integration" }).click();
          await page.getByRole("dialog").getByText("Broadlink", { exact: true }).click();
          await page.getByRole("dialog").locator("textarea").fill("192.0.2.30\n192.0.2.31\n192.0.2.32");
        } },
      ]);
    } },
  { image: "bg-outlets", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, [
        { path: `/integrations/${num("integrations", this.ids.broadlink)}`, run: answer },
        { path: `/devices/${num("integrations", this.ids.broadlink)}-192.0.2.31`, run: answer },
      ]);
    } },
  { image: "local-first", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, [
        { path: "/integrations", run: answer },
        { path: `/devices/${num("integrations", this.ids.shelly)}-s1`, run: answer },
        { path: `/devices/${num("integrations", this.ids.tuya)}-t3`, run: answer },
      ]);
    } },
  { image: "dashboards", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); this.dash = await addSampleDashboard(this.ids); },
    after: () => { sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      await p.goto(`${base}/kiosk/${numberOf(this.dash.token)}`, { waitUntil: "networkidle" });
      await answerKiosk(p, this.dash, sampleDevices(this.ids).groups);
    } },
  { image: "dashboard-cards", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); this.dash = await addSampleDashboard(this.ids); },
    after: () => { sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.dash.id)}`, { waitUntil: "networkidle" });
      await sampleDevices(this.ids)(p);
      await p.locator(".react-grid-item", { hasText: "Kitchen Lights" }).first().click({ position: { x: 12, y: 12 } });
    } },
  { image: "flows", path: "/api/health", admin: true,
    async before() {
      const card = (id, type, x, y, params) => ({ id, type, x, y, params });
      const graph = {
        cards: [card("w", "sun", 0, 0, { event: "sunset", offset: -15 }), card("a", "days", 300, 0, { days: [0, 1, 2, 3, 4] }),
          card("t1", "device_set", 600, -90, { device: "1:s1", key: "light:0", value: true }), card("t2", "delay", 600, 90, { seconds: 1800 }),
          card("t3", "notify", 900, 90, { title: "Garden", message: "The lights are on for the evening" })],
        wires: [{ from: "w", to: "a" }, { from: "a", to: "t1", branch: "yes" }, { from: "a", to: "t2", branch: "no" }, { from: "t2", to: "t3" }],
      };
      const { id } = await (await auth.request.post(base + "/api/automations/flows", { data: { name: "Evening lights", enabled: true, graph } })).json();
      this.id = id;
    },
    after: () => { sql("DELETE FROM webapp_flow_runs"); sql("DELETE FROM webapp_flows"); },
    async run(p) {
      await p.route("**/api/automations/flows/catalog", r => r.fulfill({ json: {
        devices: [{ ref: "1:s1", name: "Kitchen Lights", integration: "Home", kind: "light", online: true, values: [{ key: "light:0", label: "Light", kind: "switch", value: true }] }],
        scenes: [], areas: [], flows: [{ id: this.id, name: "Evening lights" }], zones: [], people: [], brokers: [], unread: [], home: true,
      } }));
      await p.goto(`${base}/flows/${num("flows", this.id)}`, { waitUntil: "networkidle" });
    } },
  { image: "scenes-zones", path: "/api/health", admin: true,
    async before() {
      this.ids = await addSampleIntegrations();
      const a = (deviceId, deviceName, key, label, value) => ({ integrationId: Number(this.ids.shelly), deviceId, deviceName, key, label, value });
      const { id } = await (await auth.request.post(base + "/api/automations/scenes", { data: { name: "Movie night", icon: "movie", actions: [a("s1", "Kitchen Lights", "light:0", "Light", false), a("s4", "Living Room Blinds", "cover:0:position", "Position", 0)] } })).json();
      this.scene = id;
      await auth.request.post(base + "/api/automations/scenes", { data: { name: "Good morning", icon: "sunrise", actions: [a("s4", "Living Room Blinds", "cover:0:position", "Position", 100)] } });
      await auth.request.post(base + "/api/location/zones", { data: { name: "Home", latitude: 40.0000, longitude: -30.0000, radius: 120, home: true } });
      await auth.request.post(base + "/api/location/zones", { data: { name: "Office", latitude: 40.0026, longitude: -29.9950, radius: 200, home: false } });
    },
    after: () => { sql("DELETE FROM webapp_scenes"); sql("DELETE FROM webapp_zones"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, ["/scenes", { path: `/scenes/${num("scenes", this.scene)}`, run: answer }, "/zones"]);
    } },
  // The scene chat: the AI's answer is given here
  { image: "scene-ai", path: "/api/health", admin: true,
    async before() {
      this.ids = { ...sampleRows(), ...addAis() };
      this.id = (await (await auth.request.post(base + "/api/automations/scenes", { data: { name: "Scene 1", icon: "sparkles", actions: [] } })).json()).id;
    },
    after: () => { sql("DELETE FROM webapp_scenes"); sql("DELETE FROM webapp_ai_talks"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      const a = (provider, deviceId, deviceName, key, label, value) => ({ integrationId: Number(this.ids[provider]), deviceId, deviceName, key, label, value });
      const actions = [a("shelly", "s1", "Kitchen Lights", "light:0", "Light", false), a("tuya", "t1", "Desk Lamp", "switch_led", "Light", true), a("shelly", "s4", "Living Room Blinds", "cover:0:position", "Position", 0)];
      await p.route("**/api/automations/scenes/*/assistant", r => r.fulfill({ contentType: "application/x-ndjson", body: [{ type: "result", result: { name: "Movie night", icon: "movie", actions } }, { type: "text", text: "**Movie night** is ready:\n\n- Kitchen lights off\n- Desk lamp on\n- Living room blinds closed\n\nCheck it and press Save." }].map(e => JSON.stringify(e) + "\n").join("") }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/scenes/${num("scenes", this.id)}`, { waitUntil: "networkidle" });
      await sampleDevices(this.ids)(p);
      if (!await p.getByLabel("Message to the AI").isVisible()) await p.getByRole("button", { name: "AI", exact: true }).click();
      await p.getByLabel("Message to the AI").fill("Movie night: kitchen dark, the desk lamp on, blinds closed");
      await p.keyboard.press("Enter");
      await p.getByText("Check it and press Save").waitFor();
    } },
  { image: "areas", path: "/api/health", admin: true,
    async before() {
      this.ids = await addSampleIntegrations();
      const put = async (name, icon, devices) => {
        const { id } = await (await auth.request.post(base + "/api/location/areas", { data: { name, icon } })).json();
        await auth.request.put(`${base}/api/location/areas/${id}`, { data: { devices: devices.map(([p, deviceId]) => ({ integrationId: Number(this.ids[p]), deviceId })) } });
        return id;
      };
      this.living = await put("Living Room", "living", [["shelly", "s4"], ["tuya", "t1"], ["tuya", "t3"], ["broadlink", "192.0.2.30"]]);
      await put("Kitchen", "kitchen", [["shelly", "s1"], ["broadlink", "192.0.2.31"]]);
      await put("Bedroom", "bedroom", [["shelly", "s3"]]);
      await put("Garden", "garden", [["shelly", "s2"]]);
    },
    after: () => { sql("DELETE FROM webapp_device_areas"); sql("DELETE FROM webapp_areas"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, [{ path: "/areas", run: answer }, { path: `/areas/${num("areas", this.living)}`, run: answer }, "/management"]);
    } },
  // Home: the areas with their devices as they are now, over two more sensors (a climate one and an open door)
  { image: "home", path: "/", admin: true,
    async before() {
      this.ids = sampleRows();
      const put = async (name, icon, devices) => {
        const { id } = await (await auth.request.post(base + "/api/location/areas", { data: { name, icon } })).json();
        await auth.request.put(`${base}/api/location/areas/${id}`, { data: { devices: devices.map(([p, deviceId]) => ({ integrationId: Number(this.ids[p]), deviceId })) } });
      };
      await put("Living Room", "living", [["shelly", "s4"], ["shelly", "c1"], ["tuya", "t1"], ["tuya", "t3"], ["broadlink", "192.0.2.30"]]);
      await put("Kitchen", "kitchen", [["shelly", "s1"], ["broadlink", "192.0.2.31"], ["tuya", "t2"]]);
      await put("Hallway", "hall", [["shelly", "d1"], ["reolink", "0"]]);
      await put("Bedroom", "bedroom", [["shelly", "s3"]]);
      await put("Garden", "garden", [["shelly", "s2"]]);
      const a = (deviceId, deviceName, key, label, value) => ({ integrationId: Number(this.ids.shelly), deviceId, deviceName, key, label, value });
      for (const [name, icon, value] of [["Good morning", "sunrise", 100], ["Movie night", "movie", 0]]) await auth.request.post(base + "/api/automations/scenes", { data: { name, icon, actions: [a("s4", "Living Room Blinds", "cover:0:position", "Position", value)] } });
    },
    after: () => { sql("DELETE FROM webapp_scenes"); sql("DELETE FROM webapp_device_areas"); sql("DELETE FROM webapp_areas"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      const answer = sampleDevices(this.ids), at = new Date(Date.now() - 240000).toISOString();
      const sensor = (id, name, model, readings) => ({ id, name, model, kind: "sensor", online: true, via: "local", controls: [], details: [], changedAt: at, readings });
      answer.groups[0].devices.push(
        sensor("c1", "Living Room Climate", "H&T", [{ key: "t", label: "Temperature", value: "21.4 °C" }, { key: "h", label: "Humidity", value: "48 %" }]),
        sensor("d1", "Front Door Contact", "Door Sensor", [{ key: "door", label: "Door", value: "Open", track: true, alert: true }]),
        { ...sensor("weather", "Weather", "Open-Meteo", []), via: "cloud", weather: { now: { temperature: 21.4, humidity: 56, wind: 12, code: 2, day: true }, days: [] } });
      await p.setViewportSize({ width: 1280, height: 800 });
      await answer(p);
    } },
  { image: "frigate-roborock", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, [
        { path: `/integrations/${num("integrations", this.ids.shelly)}`, run: answer },
        { path: "/integrations", run: page => page.getByRole("button", { name: "Add Integration" }).click() },
        { path: "/integrations", run: async page => {
          await page.getByRole("button", { name: "Add Integration" }).click();
          await page.getByRole("dialog").getByText("Roborock", { exact: true }).click();
        } },
      ]);
    } },
  { image: "media-control", path: "/api/health", admin: true,
    async before() { this.ids = await addMediaIntegrations(); this.dash = await addMediaDashboard(this.ids, mediaGroups(this.ids)); },
    after: () => { sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      await answerArtwork(p);
      await answerVacuumMap(p);
      await p.goto(`${base}/kiosk/${numberOf(this.dash.token)}`, { waitUntil: "load" });
      await answerKiosk(p, this.dash, this.dash.groups, "Living Room Panel");
    } },
  { image: "spotify", path: "/api/health", admin: true,
    async before() { this.ids = await addMediaIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = answerMedia(mediaGroups(this.ids));
      return phones(p, [
        { path: `/devices/${num("integrations", this.ids.spotify)}-sp`, run: answer },
        { path: "/integrations", run: async page => {
          await page.getByRole("button", { name: "Add Integration" }).click();
          await page.getByRole("dialog").getByText("Spotify", { exact: true }).click();
        } },
      ]);
    } },
  // A HomePod: what plays with its controls, then its sounds
  { image: "homepod", path: "/api/health", admin: true,
    async before() { this.ids = await addMediaIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = answerMedia(mediaGroups(this.ids)), path = `/devices/${num("integrations", this.ids.homepod)}-0a1b2c3d4e5f`;
      return phones(p, [
        { path, run: answer },
        { path, run: async page => {
          await answer(page);
          await page.getByText("Test sound").first().evaluate(e => { e.scrollIntoView({ block: "start" }); scrollBy(0, -innerHeight / 4); });
        } },
      ]);
    } },
  // Spotify playing on a HomePod: its page on a computer
  { image: "spotify-goes-on", path: "/api/health", admin: true,
    async before() { this.ids = await addMediaIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/devices/${num("integrations", this.ids.homepod)}-0a1b2c3d4e5f`, { waitUntil: "load" });
      await answerMedia(mediaGroups(this.ids))(p);
      await p.waitForTimeout(800);
    } },
  // Spotify on HomePods: the key and the sign-in's end in Spotify's settings, then the HomePods in the list of where it plays
  { image: "homepod-spotify", path: "/api/health", admin: true,
    async before() { this.ids = await addMediaIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const groups = mediaGroups(this.ids), spotify = groups.find(g => g.integration.provider === "spotify"), path = `/devices/${num("integrations", this.ids.spotify)}-sp`;
      Object.assign(spotify.integration, { link: { local: 0, total: 1 }, soloist: true, signInEnds: "2027-06-21T10:00:00Z", reminderEmail: "alex@example.com", reminderDays: 14 });
      spotify.devices[0].details.push({ label: "Sign in again by", value: "21/06/2027" });
      spotify.devices[0].speakers = [{ name: "Living Room HomePod", state: "pair", text: "Waiting for the Spotify app" }];
      const answer = answerMedia(groups);
      return phones(p, [
        { path, run: async page => { await answer(page); await page.getByRole("button", { name: "Edit" }).click(); await page.getByText("Soloist key").scrollIntoViewIfNeeded(); await page.getByRole("dialog").evaluate(d => { const s = [d, ...d.querySelectorAll("*")].find(e => e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY !== "visible"); if (s) s.scrollTop = s.scrollHeight; }); } },
        { path, run: async page => { await answer(page); await page.getByRole("combobox", { name: /plays/i }).first().click(); } },
      ]);
    } },
  { image: "vacuum-map", path: "/api/health", admin: true,
    async before() { this.ids = await addMediaIntegrations(); this.dash = await addMediaDashboard(this.ids, mediaGroups(this.ids)); },
    after: () => { sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const kiosk = async page => { await answerArtwork(page); await answerVacuumMap(page); await answerKiosk(page, this.dash, this.dash.groups, "Living Room Panel"); };
      return phones(p, [
        { path: `/kiosk/${numberOf(this.dash.token)}`, run: async page => { await kiosk(page); await page.getByText("Robot Vacuum").evaluate(e => e.scrollIntoView({ block: "start" })); } },
        { path: `/dashboards/${num("dashboard_numbers", this.dash.id)}`, run: async page => {
          await answerVacuumMap(page); await answerMedia(this.dash.groups)(page);
          await page.getByRole("button", { name: "Add cards" }).click();
          await page.getByRole("dialog").getByRole("button", { name: /Robot Vacuum/ }).first().click();
        } },
      ]);
    } },
  { image: "live-updates", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      return phones(p, [
        { path: "/devices", run: answer },
        { path: `/devices/${num("integrations", this.ids.tuya)}-t3`, run: async page => { await answer(page); await page.getByText("Protocol", { exact: true }).scrollIntoViewIfNeeded(); } },
        { path: `/devices/${num("integrations", this.ids.shelly)}-s2`, run: answer },
      ]);
    } },
  // The glass themes, one per phone: Liquid Glass on Devices, Spatial on a wall screen, Expressive's customization
  { image: "glass-themes", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); this.dash = await addSampleDashboard(this.ids); },
    after: () => { sql("DELETE FROM webapp_user_themes"); sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const theme = (page, value) => page.request.post(`${base}/api/theme`, { data: { design: value } });
      const answer = sampleDevices(this.ids);
      return phones(p, [
        { path: "/devices", run: async page => { await theme(page, "liquid"); await answer(page); } },
        { path: "/api/health", run: async page => {
          await theme(page, "spatial");
          await page.goto(`${base}/kiosk/${numberOf(this.dash.token)}`, { waitUntil: "networkidle" });
          await answerKiosk(page, this.dash, answer.groups);
        } },
        { path: "/settings/visual", run: async page => {
          await theme(page, "expressive");
          await page.reload({ waitUntil: "networkidle" });
          await page.getByRole("heading", { name: "Colours" }).evaluate(e => { e.scrollIntoView({ block: "start" }); scrollBy(0, -innerHeight / 3); });
        } },
      ]);
    } },
  // One user's theme on two devices
  { image: "theme-everywhere", path: "/api/health", admin: true,
    before: () => auth.request.post(`${base}/api/theme`, { data: { design: "expressive" } }),
    after: () => sql("DELETE FROM webapp_user_themes"),
    run: p => phones(p, ["/settings", "/settings/visual"]) },
  // Tuya's Search for Devices: the button on the integration's page, and what it found
  { image: "tuya-search", path: "/api/health", admin: true,
    async before() { this.ids = await addSampleIntegrations(); },
    after: () => { sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    run(p) {
      const answer = sampleDevices(this.ids);
      const page = `/integrations/${num("integrations", this.ids.tuya)}`;
      return phones(p, [
        { path: page, run: answer },
        { path: page, run: async q => {
          await answer(q);
          await q.route("**/search", r => r.fulfill({ json: { message: "No new devices in the Tuya account; found 1 of 1 on the local network (heard 2 broadcasts; found 1 of 1)" } }));
          await q.getByRole("button", { name: "Search for Devices" }).click();
          await q.waitForTimeout(600);
        } },
      ]);
    } },
  // Claude's backup token: waiting, and in use after the sign-in ended
  { image: "claude-backup", path: "/api/health", admin: true,
    before() { this.ids = addAis(); },
    after: removeAis,
    run(p) {
      const page = used => ({ path: "/api/health", run: async q => {
        removeAis(); const ids = addAis();
        const integration = { id: ids.anthropic, provider: "anthropic", name: "Anthropic", method: "oauth", status: "connected", signedIn: true, account: "alex@example.com", model: "opus", effort: "high", signInEnds: "2027-01-20T10:00:00.000Z", backup: { ends: "2027-12-23T10:00:00.000Z", used }, checkedAt: new Date().toISOString() };
        await q.route(`**/api/management/integrations/${ids.anthropic}/devices`, r => r.fulfill({ json: { integration, devices: [], models: [{ value: "opus", label: "Opus 5.6", efforts: ["low", "medium", "high", "xhigh", "max"] }], answers: { id: ids.anthropic, name: "Anthropic" } } }));
        await q.goto(`${base}/integrations/${num("integrations", ids.anthropic)}`, { waitUntil: "networkidle" });
      } });
      return phones(p, [page(false), page(true)]);
    } },
  // The flow chat: the AI's answer is given here. The chat is shown only with an AI connected: addAis()
  { image: "flow-ai", path: "/api/health", admin: true,
    async before() { this.ais = addAis(); this.id = (await (await auth.request.post(base + "/api/automations/flows", { data: { name: "New flow", enabled: true, graph: { cards: [], wires: [] } } })).json()).id; },
    after: () => { sql("DELETE FROM webapp_flow_runs"); sql("DELETE FROM webapp_flows"); removeAis(); },
    async run(p) {
      const card = (id, type, x, y, params) => ({ id, type, x, y, params });
      const graph = {
        cards: [card("w", "sun", 0, 0, { event: "sunset", offset: 0 }), card("t1", "device_set", 260, -60, { device: "1:s1", key: "light:0", value: true }),
          card("t2", "notify", 260, 60, { title: "Home", message: "The kitchen lights are on" })],
        wires: [{ from: "w", to: "t1" }, { from: "w", to: "t2" }],
      };
      await p.route("**/api/automations/flows/catalog", r => r.fulfill({ json: {
        devices: [{ ref: "1:s1", name: "Kitchen Lights", integration: "Home", kind: "light", online: true, values: [{ key: "light:0", label: "Light", kind: "switch", value: true }] }],
        scenes: [], areas: [], flows: [{ id: this.id, name: "Evening lights" }], zones: [], people: [], brokers: [], unread: [], home: true,
      } }));
      const answer = [{ type: "result", result: { name: "Evening lights", graph } }, { type: "text", text: "At sunset the kitchen lights turn on and you get a notification. Check it and press Save." }];
      await p.route("**/api/automations/flows/*/assistant", r => r.fulfill({ contentType: "application/x-ndjson", body: answer.map(e => JSON.stringify(e) + "\n").join("") }));
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/flows/${num("flows", this.id)}`, { waitUntil: "networkidle" });
      await p.getByRole("button", { name: "AI", exact: true }).click();
      await p.getByLabel("Message to the AI").fill("At sunset turn on the kitchen lights and tell me");
      await p.keyboard.press("Enter");
      await p.getByText("Check it and press Save").waitFor();
    } },
  // The AI integrations: each one's page, then the chooser in the flow chat
  { image: "ai-integrations", path: "/api/health", admin: true,
    before() { this.ids = addAis(); },
    after: () => { sql("DELETE FROM webapp_flows"); removeAis(); },
    run(p) {
      const page = (provider, more) => ({ path: `/integrations/${num("integrations", this.ids[provider])}`, run: async q => {
        await q.route("**/devices", r => r.fulfill({ json: { integration: { id: Number(this.ids[provider]), provider, name: provider === "openai" ? "OpenAI" : "Anthropic", method: "oauth", status: "connected", statusMessage: null, checkedAt: new Date().toISOString(), signedIn: true, ...more.integration }, devices: [], models: more.models } }));
        await q.reload({ waitUntil: "networkidle" });
      } });
      return phones(p, [
        page("openai", { integration: { account: "alex@example.com", model: "gpt-6.3-astra" }, models: [{ value: "gpt-6.3-astra", label: "GPT-6.3 Astra", efforts: ["low", "medium", "high", "xhigh"] }] }),
        page("anthropic", { integration: { account: "alex@example.com", model: "opus", effort: "high" }, models: [{ value: "opus", label: "Opus 5.6", efforts: ["low", "medium", "high", "xhigh", "max"] }] }),
        { path: "/flows", run: async q => {
          removeAis(); this.ids = addAis();   // opening its page found that nobody is signed in
          const { id } = await (await auth.request.post(base + "/api/automations/flows", { data: { name: "Evening lights", enabled: true, graph: { cards: [], wires: [] } } })).json();
          await q.goto(`${base}/flows/${num("flows", id)}`, { waitUntil: "networkidle" });
          await q.getByRole("button", { name: "AI", exact: true }).click();
          await q.waitForTimeout(400);
          await q.getByRole("button", { name: /^Who answers/ }).click();
        } },
      ]);
    } },
  // A file in the chat and a formatted answer
  { image: "flow-chat-files", path: "/api/health", admin: true,
    before() { return scenes.find(s => s.image === "flow-ai").before.call(this); },
    after: () => scenes.find(s => s.image === "flow-ai").after(),
    async run(p) {
      const card = (id, type, x, y, params) => ({ id, type, x, y, params });
      const graph = { cards: [card("w", "time", 0, 0, { at: 1350, days: [] }), card("d", "days", 280, 0, { days: [0, 1, 2, 3, 4] }), card("n", "notify", 560, 0, { title: "Bedtime", message: "Time to sleep" })], wires: [{ from: "w", to: "d" }, { from: "d", to: "n", branch: "yes" }] };
      const answer = [{ type: "result", result: { name: "Bedtime reminder", graph } }, { type: "text", text: "I rebuilt the flow from your file:\n\n- **When:** every day at `22:30`\n- **And:** only on weekdays\n- **Then:** a notification\n\nCheck it and press Save." }];
      await p.route("**/api/automations/flows/*/assistant", r => r.fulfill({ contentType: "application/x-ndjson", body: answer.map(e => JSON.stringify(e) + "\n").join("") }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/flows/${num("flows", this.id)}`, { waitUntil: "networkidle" });
      await p.getByRole("button", { name: "AI", exact: true }).click();
      const file = [{ id: "a1", type: "inject", name: "22:30", crontab: "30 22 * * *", wires: [["b2"]] }, { id: "b2", type: "switch", name: "Weekday?", wires: [["c3"], []] }, { id: "c3", type: "notify", name: "Bedtime", wires: [] }];
      await p.locator("input[type=file]").setInputFiles({ name: "bedtime.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
      await p.getByRole("button", { name: "Remove bedtime.json" }).waitFor();
      await p.getByLabel("Message to the AI").fill("Rebuild this flow");
      await p.keyboard.press("Enter");
      await p.getByText("Check it and press Save").waitFor();
    } },
  // Small cards beside large ones, with one card's size and alignment open
  { image: "dashboard-grid", path: "/api/health", admin: true,
    async before() {
      this.ids = sampleRows();
      const e = (provider, deviceId, k) => ({ integrationId: Number(this.ids[provider]), deviceId, ...k });
      const light = e("shelly", "s1", { control: "light:0" }), lamp = e("tuya", "t1", { control: "switch_led" }), pump = e("shelly", "s2", { reading: "r0" });
      const c = (id, type, x, y, w, h, more) => ({ id, type, x, y, w, h, alert: "never", ...more });
      const layout = { grid: 24, pages: [{ id: "home", name: "Home", cards: [
        c("clock", "clock", 0, 0, 8, 5, { show: "both" }), c("kitchen", "tile", 8, 0, 8, 3, { entity: light, parts: ["toggle"], color: "state" }),
        c("b1", "button", 8, 3, 2, 2, { entity: lamp, action: "toggle", color: "state" }), c("b2", "button", 10, 3, 2, 2, { entity: lamp, action: "toggle", icon: "power", color: "state" }),
        c("b3", "button", 12, 3, 2, 2, { entity: light, action: "toggle", color: "state" }), c("b4", "button", 14, 3, 2, 2, { entity: lamp, action: "toggle", icon: "fan", color: "state" }),
        c("weather", "weather", 16, 0, 8, 5, { days: 4 }),
        c("strip", "entities", 0, 5, 8, 6, { name: "Power Strip", entities: ["switch_1", "switch_2", "switch_3", "switch_usb1"].map(control => e("tuya", "t2", { control })) }),
        c("pump", "gauge", 8, 5, 8, 6, { entity: pump, name: "Garden Pump", min: 0, max: 1000 }),
        c("blinds", "tile", 16, 5, 8, 3, { entity: e("shelly", "s4", { control: "cover:0:position" }), name: "Blinds", parts: ["slider"], color: "state" }),
        c("power", "sensor", 16, 8, 8, 3, { entity: pump, graph: false }),
      ] }] };
      const { id } = await (await auth.request.post(base + "/api/management/dashboards", { data: { name: "Hallway Panel" } })).json();
      const saved = await auth.request.put(`${base}/api/management/dashboards/${id}`, { data: { layout } });
      if (!saved.ok()) throw new Error(await saved.text());
      this.id = id;
    },
    after: () => { sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      await answerWeather(p);
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.id)}`, { waitUntil: "networkidle" });
      await sampleDevices(this.ids)(p);
      await p.locator(".react-grid-item", { hasText: "Kitchen Lights" }).first().click({ position: { x: 12, y: 12 } });
    } },
  // The same page where it is built and on a wall screen, side by side
  { image: "dashboard-same", path: "/api/health", admin: true,
    async before() { this.ids = sampleRows(); this.dash = await addSampleDashboard(this.ids); },
    after: () => { sql("DELETE FROM webapp_dashboard_numbers"); sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      const answer = sampleDevices(this.ids), shots = [];
      await p.setViewportSize({ width: 1240, height: 1000 });
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.dash.id)}`, { waitUntil: "load" });
      await answer(p);
      shots.push((await p.screenshot()).toString("base64"));
      await p.goto(`${base}/kiosk/${numberOf(this.dash.token)}`, { waitUntil: "load" });
      await answerKiosk(p, this.dash, answer.groups);
      shots.push((await p.screenshot()).toString("base64"));
      const dark = await p.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
      await p.setViewportSize({ width: 960, height: 600 });
      await p.goto(base + "/api/health");
      await p.evaluate(({ shots, dark }) => {
        document.documentElement.innerHTML = `<body style="margin:0;height:100vh;display:flex;gap:1.5rem;align-items:center;justify-content:center;background:${dark ? "#16161a" : "#e9e9ef"}">${
          shots.map(s => `<img src="data:image/png;base64,${s}" style="width:47.5%;border-radius:.75rem;box-shadow:0 1rem 2.5rem -.5rem rgb(0 0 0/.35)">`).join("")}</body>`;
      }, { shots, dark });
      await p.waitForFunction(() => [...document.images].every(i => i.complete));
    } },
  // A dashboard built by the AI, with the talk beside it; and a battery's gauge with where it turns yellow and red
  { image: "dashboard-ai", path: "/api/health", admin: true,
    async before() {
      this.ids = sampleRows(); addAis();
      this.id = (await (await auth.request.post(base + "/api/management/dashboards", { data: { name: "Dashboard 1" } })).json()).id;
    },
    after() { removeAis(); scenes.find(s => s.image === "dashboard-grid").after(); },
    layout() {
      const e = (provider, deviceId, k) => ({ integrationId: Number(this.ids[provider]), deviceId, ...k });
      const c = (id, type, x, y, w, h, more) => ({ id, type, x, y, w, h, alert: "never", ...more });
      const heading = (id, y, text) => c(id, "text", 0, y, 24, 2, { size: "heading", text });
      const battery = (n, x) => c(`g${n}`, "gauge", x, 12, 6, 4, { entity: e("tuya", `b${n}`, { reading: "battery" }), min: 0, max: 100, bands: { low: true, yellow: 40, red: 20 } });
      return { pages: [{ id: "home", name: "Home", cards: [
        c("clock", "clock", 0, 0, 12, 5, { show: "both" }), c("weather", "weather", 12, 0, 12, 5, { days: 4 }),
        heading("h1", 5, "Lights and blinds"), c("l1", "tile", 0, 7, 8, 3, { entity: e("shelly", "s1"), parts: ["toggle"], color: "state" }),
        c("l2", "tile", 8, 7, 8, 3, { entity: e("tuya", "t1"), parts: ["toggle"], color: "state" }), c("l3", "tile", 16, 7, 8, 3, { entity: e("shelly", "s4", { control: "cover:0:position" }), name: "Blinds", parts: ["slider"], color: "state" }),
        heading("h2", 10, "Batteries"), battery(1, 0), battery(2, 6), battery(3, 12), battery(4, 18),
      ] }, { id: "energy", name: "Energy", cards: [] }, { id: "cameras", name: "Cameras", cards: [] }] };
    },
    async open(p) {
      await answerWeather(p);
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.id)}`, { waitUntil: "networkidle" });
      const answer = sampleDevices(this.ids);
      [["Front Door", 82], ["Bedroom Window", 64], ["Garage Door", 33], ["Balcony Door", 12]].forEach(([name, value], n) => answer.groups[1].devices.push({ id: `b${n + 1}`, name, model: "Door Sensor", kind: "sensor", online: true, via: "local", changedAt: null, details: [], controls: [], readings: [{ key: "battery", label: "Battery", value: `${value} %` }] }));
      await answer(p);
    },
    async run(p) {
      removeAis(); addAis();   // the app has found out meanwhile that nobody is signed in
      const words = "Your panel has three pages:\n\n- **Home:** the time, the weather, lights, blinds and batteries\n- **Energy:** what uses power now\n- **Cameras:** the front door";
      await p.route("**/api/management/dashboards/*/assistant", r => r.fulfill({ contentType: "application/x-ndjson", body: [{ type: "result", result: { name: "Hallway Panel", layout: this.layout() } }, { type: "text", text: words }].map(e => JSON.stringify(e) + "\n").join("") }));
      await this.open(p);
      if (!await p.getByLabel("Message to the AI").isVisible()) await p.getByRole("button", { name: "AI", exact: true }).click();
      await p.getByLabel("Message to the AI").fill("A panel for the hallway: what I need every day on the first page, then energy and the cameras");
      await p.keyboard.press("Enter");
      await p.getByText("Your panel has three pages").waitFor();
    } },
  { image: "gauge-colours", path: "/api/health", admin: true,
    async before() {
      const ai = scenes.find(s => s.image === "dashboard-ai");
      await ai.before.call(this); removeAis();
      await auth.request.put(`${base}/api/management/dashboards/${this.id}`, { data: { name: "Hallway Panel", layout: { grid: 24, ...ai.layout.call(this) } } });
    },
    after: () => scenes.find(s => s.image === "dashboard-grid").after(),
    async run(p) {
      await scenes.find(s => s.image === "dashboard-ai").open.call(this, p);
      await p.locator("[data-card=g3]").click();
      await p.getByRole("button", { name: "Colours", exact: true }).click();
    } },
  // The menu, the chat and the page as the same panels, with the chat's menu open
  { image: "panels", path: "/api/health", admin: true,
    async before() {
      this.ais = addAis();
      const graph = { cards: [{ id: "w", type: "sun", x: 0, y: 0, params: { event: "sunset", offset: 0 } }, { id: "n", type: "notify", x: 280, y: 0, params: { title: "Home", message: "The lights are on" } }], wires: [{ from: "w", to: "n" }] };
      this.id = (await (await auth.request.post(base + "/api/automations/flows", { data: { name: "Evening lights", enabled: true, graph } })).json()).id;
      await auth.request.put(base + "/api/management/ai-chat", { data: { id: Number(this.ais.openai) } });
    },
    after: () => scenes.find(s => s.image === "flow-ai").after(),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/flows/${num("flows", this.id)}`, { waitUntil: "networkidle" });
      await p.getByRole("button", { name: "AI", exact: true }).click();
      await p.getByRole("button", { name: /^Who answers/ }).click();
    } },
  // The page buttons' panel: name, size and order of each
  { image: "page-buttons", path: "/api/health", admin: true,
    async before() {
      const ai = scenes.find(s => s.image === "dashboard-ai");
      await ai.before.call(this); removeAis();
      await auth.request.put(`${base}/api/management/dashboards/${this.id}`, { data: { name: "Hallway Panel", layout: { grid: 24, buttons: 140, ...ai.layout.call(this) } } });
    },
    after: () => scenes.find(s => s.image === "dashboard-grid").after(),
    async run(p) {
      await scenes.find(s => s.image === "dashboard-ai").open.call(this, p);
      await p.locator("nav[aria-label='Dashboard pages'] [aria-current=page]").click();
      await p.getByRole("group", { name: "Page buttons" }).waitFor();
    } },
  // The dashboard editor: a pressed card with every type it can be
  { image: "dashboard-editor", path: "/api/health", admin: true,
    before() { return scenes.find(s => s.image === "dashboard-grid").before.call(this); },
    after: () => scenes.find(s => s.image === "dashboard-grid").after(),
    async run(p) {
      await answerWeather(p);
      await p.route("**/snapshot?*", r => r.fulfill({ contentType: "image/svg+xml", body: GARDEN }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.id)}`, { waitUntil: "networkidle" });
      await sampleDevices(this.ids)(p);
      await p.locator("[data-card=blinds]").click();
      const add = p.getByRole("group", { name: "On the card" }).getByRole("button", { name: "Buttons" });
      if (await add.getAttribute("aria-pressed") !== "true") await add.click();   // on the card already in the dark pass
      await p.waitForTimeout(800);
    } },
  // A card on its way to its new place
  { image: "dashboard-drag", path: "/api/health", admin: true,
    before() { return scenes.find(s => s.image === "dashboard-grid").before.call(this); },
    after: () => scenes.find(s => s.image === "dashboard-grid").after(),
    async run(p) {
      await answerWeather(p);
      await p.route("**/snapshot?*", r => r.fulfill({ contentType: "image/svg+xml", body: GARDEN }));
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.id)}`, { waitUntil: "networkidle" });
      await sampleDevices(this.ids)(p);
      const { x, y, width, height } = await p.locator("[data-card=blinds]").boundingBox();
      await p.mouse.move(x + width / 3, y + 14); await p.mouse.down();
      await p.mouse.move(x - width / 2, y + height, { steps: 12 });
      await p.waitForTimeout(500);
    } },
  // Choosing what a card shows: devices under their areas
  { image: "card-chooser", path: "/api/health", admin: true,
    before() { return scenes.find(s => s.image === "home").before.call(this).then(async () => { this.dash = await addDashboard("My Home", []); }); },
    after: () => { sql("DELETE FROM webapp_dashboards"); return scenes.find(s => s.image === "home").after(); },
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.dash.id)}`, { waitUntil: "networkidle" });
      await sampleDevices(this.ids)(p);
      await p.getByRole("button", { name: "Add cards" }).first().click();
      await p.getByRole("dialog").getByRole("button", { name: /Kitchen Lights/ }).first().click();
      await p.waitForTimeout(600);
    } },
  // Adding cards: power use, a meter, and its cards with two of them chosen
  { image: "add-cards", path: "/api/health", admin: true,
    before() { return scenes.find(s => s.image === "dashboard-grid").before.call(this); },
    after: () => scenes.find(s => s.image === "dashboard-grid").after(),
    async run(p) {
      await answerWeather(p);
      await p.route("**/snapshot?*", r => r.fulfill({ contentType: "image/svg+xml", body: GARDEN }));
      // Each graph around the value it ends with
      const now = Date.now(), at = { power: 96.8, energy: 512, "m1:power": 96.8, "m2:power": 0, "m1:voltage": 231, "m1:current": 0.8 };
      await p.route("**/dashboards/history", r => r.fulfill({ json: { series: Object.fromEntries(r.request().postDataJSON().items.map(({ ref: e, hours }) => {
        const end = at[e.reading] ?? 20, swing = e.reading === "energy" ? 0 : end * (/voltage/.test(e.reading) ? 0.01 : 0.3);
        const points = Array.from({ length: 48 }, (_, n) => [now - (47 - n) * 1800_000, end + (e.reading === "energy" ? (n - 47) * 0.05 : swing * Math.sin((n - 47) / 5) * Math.cos(n / 9))]);
        return [`${e.integrationId}:${e.deviceId}${e.control ? `:c:${e.control}` : e.reading ? `:r:${e.reading}` : ""}@${hours}`, points];
      })) } }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.id)}`, { waitUntil: "networkidle" });
      const answer = sampleDevices(this.ids);
      answer.groups[0].devices.push({ id: "s9", name: "House Meter", model: "Shelly EM Gen3", kind: "switch", online: true, via: "local", changedAt: null, power: 96.8, energy: 512000, details: [],
        controls: [{ type: "switch", key: "switch:0", label: "Power", on: false }],
        readings: [["power", "Power", "96.8 W"], ["energy", "Energy total", "512 kWh"], ["m1:power", "Channel 1 power", "96.8 W"], ["m2:power", "Channel 2 power", "0 W"], ["m1:voltage", "Voltage", "231 V"], ["m1:current", "Current", "0.8 A"]].map(([key, label, value]) => ({ key, label, value, group: "sensor" })) });
      await answer(p);
      await p.getByRole("button", { name: "Add cards" }).click();
      const window = p.getByRole("dialog");
      await window.getByRole("combobox", { name: "Kind" }).click();
      await p.getByRole("option", { name: /^Power use/ }).click();
      await window.getByRole("group", { name: "Devices" }).getByRole("button", { name: /House Meter/ }).click();
      for (const name of ["House Meter Power", "House Meter Energy total"]) await window.getByRole("button", { name, exact: true }).click();
      await p.mouse.move(5, 5);
      await p.waitForTimeout(900);
    } },
  // A camera in its large window (a drawn garden)
  { image: "camera-large", path: "/api/health", admin: true,
    before() { this.ids = sampleRows(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const integration = { id: Number(this.ids.reolink), provider: "reolink", name: "Front Door Camera", method: "local", status: "connected", statusMessage: "1 device", checkedAt: new Date().toISOString() };
      const device = { id: "0", name: "Garden Camera", model: "RLC-810A", kind: "camera", online: true, via: "local", live: true, changedAt: null, controls: [], readings: [], details: [] };
      await p.route("**/api/live", r => r.abort());
      await p.route("**/live?*", r => r.abort());
      await p.route("**/snapshot?*", r => r.fulfill({ contentType: "image/svg+xml", body: GARDEN }));
      await p.route("**/devices/0?*", r => r.fulfill({ json: { integration, device, events: [], total: 0 } }));
      await p.setViewportSize({ width: 1280, height: 720 });
      await p.goto(`${base}/devices/${num("integrations", this.ids.reolink)}-0`, { waitUntil: "load" });
      await p.locator("img[alt^=Live]").waitFor();
      await p.getByRole("button", { name: /^Open .* large$/ }).click();
      await p.mouse.move(860, 420);
      await p.keyboard.down("Control"); await p.mouse.wheel(0, -100); await p.keyboard.up("Control");
    } },
  // A camera by its address: the form, and the camera's page (a drawn garden)
  { image: "camera-address", path: "/api/health", admin: true,
    before() { this.ids = sampleRows(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    run(p) {
      const integration = { id: Number(this.ids.reolink), provider: "rtsp", name: "Camera", method: "local", status: "connected", statusMessage: "1 device", checkedAt: new Date().toISOString() };
      const device = { id: "0", name: "Garden", kind: "camera", online: true, via: "local", live: "mp4", changedAt: null, controls: [], readings: [], details: [{ label: "IP address", value: "192.0.2.20" }] };
      const add = async page => {
        await page.getByRole("button", { name: "Add Integration" }).click();
        await page.getByRole("dialog").getByRole("button", { name: "Camera", exact: true }).click();
        await page.getByLabel("Name", { exact: true }).fill("Garden");
        await page.getByLabel(/^Stream address/).fill("rtsp://192.0.2.20:554/live");
        await page.getByLabel(/^Username/).fill("viewer");
        await page.getByLabel(/^Password/).fill("sample-only");
        await page.getByLabel(/^Password/).blur();
      };
      const open = async page => {
        await page.route("**/api/live", r => r.abort());
        await page.route("**/live?*", r => r.abort());
        await page.route("**/snapshot?*", r => r.fulfill({ contentType: "image/svg+xml", body: GARDEN }));
        await page.route("**/devices/0?*", r => r.fulfill({ json: { integration, device, events: [], total: 0 } }));
        await page.goto(`${base}/devices/${num("integrations", this.ids.reolink)}-0`, { waitUntil: "load" });
        await page.locator("img[alt^=Live]").waitFor();
      };
      return phones(p, [{ path: "/integrations", run: add }, { path: "/api/health", run: open }]);
    } },
  // Everything a device reports (a made-up doorbell)
  { image: "device-report", path: "/api/health", admin: true,
    before() { this.ids = sampleRows(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const integration = { id: Number(this.ids.reolink), provider: "reolink", name: "Front Door Camera", method: "local", status: "connected", statusMessage: "1 device", checkedAt: new Date().toISOString() };
      const items = (group, list) => list.map(([label, value], n) => ({ key: group + n, label, value, group }));
      const device = { id: "0", name: "Front Doorbell", model: "Video Doorbell WiFi", kind: "camera", online: true, via: "local", live: true, changedAt: null,
        controls: [{ type: "switch", key: "a", label: "Record sound", on: true }, { type: "switch", key: "b", label: "Privacy mask", on: false }, { type: "select", key: "c", label: "Button light", value: "on", options: [{ value: "on", label: "On" }] }, { type: "number", key: "d", label: "Chime volume", value: 3, min: 0, max: 4, step: 1 }],
        readings: [...items("sensor", [["Doorbell button", "Not pressed"], ["Person", "Clear"], ["Motion", "Clear"]]), ...items("diagnostic", [["CPU usage", "14 %"], ["Wi-Fi signal", "3 of 4"], ["Main stream", "2560 × 1920, 20 fps"], ["Network traffic", "2154 kbit/s"]])],
        details: [["Model", "Video Doorbell WiFi"], ["IP address", "192.0.2.20"]].map(([label, value]) => ({ label, value })),
        report: { more: [["Day to night threshold", "40"], ["Face detection", "Not supported"], ["Schedule version", "1"]].map(([label, value]) => ({ label, value })), missed: [{ what: "SD card", why: "This device doesn't have it" }] } };
      await p.route("**/api/live", r => r.abort());
      await p.route("**/live?*", r => r.abort());
      await p.route("**/snapshot?*", r => r.fulfill({ contentType: "image/svg+xml", body: GARDEN }));
      await p.route("**/devices/0?*", r => r.fulfill({ json: { integration, device, events: [], total: 0 } }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/devices/${num("integrations", this.ids.reolink)}-0`, { waitUntil: "load" });
      await p.locator("img[alt^=Live]").waitFor();
      await p.getByText(/^Everything else it reports/).click();
    } },
  // Spotify's search on its page (made-up songs)
  { image: "spotify-search", path: "/api/health", admin: true,
    before() { sql("INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('spotify', 'Spotify', 'x', 'connected')"); this.id = Number(sql("SELECT MAX(id) FROM webapp_integrations")); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const cover = (a, b) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="80" height="80" fill="url(#g)"/><circle cx="54" cy="30" r="16" fill="#fff" opacity=".55"/><path d="M0 62 Q24 42 44 58 T80 52 V80 H0z" fill="#000" opacity=".25"/></svg>`)}`;
      const song = (title, by, a, b, kind = "song") => ({ play: title, kind, title, by, artwork: cover(a, b) });
      const results = [song("Morning Light", "The Harbour", "#f59e0b", "#ef4444"), song("Morning Light (Live)", "The Harbour", "#0ea5e9", "#6366f1"), song("Light in the Morning", "Ada North", "#10b981", "#0f766e"), song("Early Light", "Paper Boats", "#a855f7", "#ec4899"), song("The Harbour", undefined, "#f59e0b", "#7c3aed", "artist"), song("Slow Mornings", "Paper Boats", "#64748b", "#0ea5e9", "album")];
      const integration = { id: this.id, provider: "spotify", name: "Spotify", method: "cloud", status: "connected", statusMessage: null, checkedAt: new Date().toISOString() };
      const media = { state: "playing", title: "Evening Tide", artist: "Paper Boats", album: "Slow Mornings", artwork: cover("#64748b", "#0ea5e9"), duration: 214, position: 71, at: Date.now(), volume: 18, shuffle: false, repeat: "off", source: "k", sources: [{ value: "k", label: "Kitchen HomePod" }], supports: ["play", "pause", "previous", "next", "seek", "volume", "shuffle", "repeat", "source"] };
      const device = { id: "player", name: "Spotify", model: "Spotify Connect", kind: "media", online: true, via: "cloud", changedAt: null, controls: [], media, details: [{ label: "Plan", value: "Premium" }],
        readings: [{ key: "media_state", label: "State", value: "Playing", group: "sensor" }, { key: "media_title", label: "Now playing", value: "Evening Tide · Paper Boats", group: "sensor" }, { key: "output", label: "Playing on", value: "Kitchen HomePod (Speaker)", group: "sensor" }] };
      await p.route("**/songs?*", r => r.fulfill({ json: { results } }));
      await p.route("**/devices/player?*", r => r.fulfill({ json: { integration, device, events: [], total: 0 } }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/devices/${num("integrations", this.id)}-player`, { waitUntil: "load" });
      await p.getByLabel("Search a song to play").fill("morning light");
      await p.getByRole("option").first().waitFor();
    } },
  // A Shelly Wall Display: its page, and its screen opened large (a made-up home)
  { image: "wall-display", path: "/api/health", admin: true,
    before() { this.ids = sampleRows(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const integration = { id: Number(this.ids.shelly), provider: "shelly", name: "Home", method: "key", status: "connected", statusMessage: "4 devices", checkedAt: new Date().toISOString() };
      const items = (group, list) => list.map(([label, value], n) => ({ key: group + n, label, value, group }));
      const sw = (key, label, on) => ({ type: "switch", key, label, on }), slider = (key, label, value) => ({ type: "number", key, label, value, min: 0, max: 100, step: 1, unit: "%" });
      const device = { id: "wd", name: "Hallway Display", model: "Shelly Wall Display XL", kind: "display", online: true, via: "local", live: true, screen: true, changedAt: null,
        controls: [sw("switch:0", "Hallway Light", true), { type: "button", key: "ui:on", label: "Turn screen on" }, { type: "button", key: "ui:off", label: "Turn screen off" }, sw("ui:auto", "Auto brightness", false), sw("ui:saver", "Screen saver", true),
          { type: "select", key: "ui:lock", label: "Screen lock", value: "none", options: [{ value: "none", label: "Not locked" }] }, slider("ui:level", "Brightness", 70), slider("sound:volume", "Volume", 30),
          { type: "select", key: "sound:radio", label: "Radio station", value: "", options: [{ value: "1", label: "Jazz" }] }, { type: "button", key: "sys:restart", label: "Restart" }],
        readings: [...items("sensor", [["Wall switch", "Off"], ["Illuminance", "45 lx"], ["Motion", "Detected"], ["Side button", "Not pressed"]]), ...items("diagnostic", [["Wi-Fi signal", "-52 dBm"], ["Firmware", "Up to date"], ["Uptime", "9 d 3 h"]])],
        details: [["Model", "Shelly Wall Display XL"], ["IP address", "192.0.2.59"]].map(([label, value]) => ({ label, value })) };
      await p.route("**/api/live", r => r.abort());
      await p.route("**/snapshot?*", r => r.fulfill({ contentType: "image/svg+xml", body: displayScreen() }));
      await p.route("**/devices/wd?*", r => r.fulfill({ json: { integration, device, events: [], total: 0 } }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/devices/${num("integrations", this.ids.shelly)}-wd`, { waitUntil: "load" });
      await p.locator("img[alt^='Screen of']").waitFor();
      await p.waitForTimeout(500);
    } },
  // A device page in four columns (a made-up vacuum and home)
  { image: "full-width", path: "/api/health", admin: true,
    before() { sampleRows(); sql("INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('roborock', 'Roborock', 'x', 'connected')"); this.id = sql("SELECT id FROM webapp_integrations WHERE provider='roborock'"); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const at = m => new Date(Date.now() - m * 60000).toISOString();
      const items = (group, list) => list.map(([label, value], n) => ({ key: group + n, label, value, group }));
      const integration = { id: Number(this.id), provider: "roborock", name: "Roborock", method: "code", status: "connected", statusMessage: "1 device", checkedAt: at(0) };
      const device = { id: "rr1", name: "Robot Vacuum", model: "Q5 Pro", kind: "vacuum", online: true, via: "local", map: true, changedAt: at(4),
        controls: [...[["start", "Start"], ["pause", "Pause"], ["dock", "Return to dock"], ["find", "Find"]].map(([key, label]) => ({ type: "button", key, label })),
          { type: "select", key: "fan", label: "Suction", value: "b", options: [{ value: "b", label: "Balanced" }] }, { type: "select", key: "mop", label: "Mop mode", value: "s", options: [{ value: "s", label: "Standard" }] }],
        readings: [...items("sensor", [["State", "Room cleaning"], ["Battery", "82 %"], ["Cleaning time", "12 min"], ["Cleaned area", "14 m²"], ["Current room", "Kitchen"], ["Error", "None"]]),
          ...items("diagnostic", [["Main brush left", "182 h"], ["Side brush left", "82 h"], ["Filter left", "32 h"], ["Wi-Fi signal", "-49 dBm"]])],
        details: [["Model", "Q5 Pro"], ["IP address", "192.0.2.60"], ["Firmware", "02.04.66"]].map(([label, value]) => ({ label, value })) };
      const events = [["Room cleaning", 12, "admin"], ["Charging", 95, null], ["Returning to dock", 98, null], ["Room cleaning", 140, "admin"]].map(([text, m, userEmail], id) => ({ id, text: `Status changed to ${text}`, userEmail, at: at(m) }));
      await p.route("**/api/live", r => r.abort());
      await answerVacuumMap(p);
      await p.route("**/devices/rr1?*", r => r.fulfill({ json: { integration, device, events, total: events.length } }));
      await p.setViewportSize({ width: 1600, height: 1060 });
      await p.goto(`${base}/devices/${num("integrations", this.id)}-rr1`, { waitUntil: "networkidle" });
    } },
  // A device's Activity, one page at a time (a made-up light)
  { image: "activity-pages", path: "/api/health", admin: true,
    before() { sampleRows(); this.id = sql("SELECT id FROM webapp_integrations WHERE provider='shelly'"); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const integration = { id: Number(this.id), provider: "shelly", name: "Home", method: "local", status: "connected", statusMessage: "4 devices", checkedAt: new Date().toISOString() };
      const device = sampleDevices({ shelly: this.id }).groups[0].devices.find(d => d.id === "s1");
      const events = Array.from({ length: 10 }, (_, n) => ({ id: n, text: `Turned ${n % 2 ? "on" : "off"}`, userEmail: n % 3 ? null : "admin", at: new Date(Date.now() - (n * n * 9 + 4) * 60000).toISOString() }));
      await p.route("**/api/live", r => r.abort());
      await p.route("**/devices/s1?*", r => r.fulfill({ json: { integration, device, events, total: 47 } }));
      await p.setViewportSize({ width: 1600, height: 1000 });
      await p.goto(`${base}/devices/${num("integrations", this.id)}-s1`, { waitUntil: "networkidle" });
    } },
  // Long names and states in full on an integration's device cards (made-up devices)
  { image: "full-names", path: "/api/health", admin: true,
    before() { sampleRows(); this.id = sql("SELECT id FROM webapp_integrations WHERE provider='tuya'"); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const integration = { id: Number(this.id), provider: "tuya", name: "Smart Life", method: "cloud", status: "connected", statusMessage: "7 devices", checkedAt: new Date().toISOString() };
      const buttons = [["start", "Start"], ["pause", "Pause"], ["stop", "Stop"], ["dock", "Return to dock"]].map(([key, label]) => ({ type: "button", key, label }));
      const dev = (id, name, kind, state, controls = [], more = []) => ({ id, name, kind, model: "Generic", online: true, via: "local", changedAt: integration.checkedAt, controls, details: [],
        readings: [...(state ? [{ key: "state", label: "State", value: state, group: "sensor", track: true }] : []), ...more] });
      const sw = (key, label, on) => ({ type: "switch", key, label, on });
      const devices = [
        dev("v1", "Ground Floor Robot Vacuum", "vacuum", "Charger disconnected", buttons), dev("v2", "Upstairs Vacuum", "vacuum", "Returning to dock", buttons),
        dev("p1", "Living Room Media Cabinet Socket", "plug", null, [sw("a", "Socket 1", true), sw("b", "Socket 2", false)]), dev("p2", "Garden Lights Power Strip", "plug", null, [sw("a", "Socket 1", true), sw("b", "Socket 2", true), sw("c", "USB 1", false)]),
        dev("c1", "Living Room Balcony Blinds", "cover", "Partially open", [{ type: "number", key: "percent_control", label: "Position", value: 40, min: 0, max: 100, step: 1, unit: "%" }]),
        dev("o1", "Kitchen Refrigerator", "other", "Compressor running normally"), dev("o2", "Utility Room Washing Machine", "other", "Rinse and spin cycle"),
      ];
      await p.route("**/api/live", r => r.abort());
      await p.route("**/api/management/integrations/*/devices", r => r.fulfill({ json: { integration, devices } }));
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/integrations/${num("integrations", this.id)}`, { waitUntil: "networkidle" });
    } },
  // Suggestions while an address is typed, then the picked one on the map
  { image: "zone-search", path: "/api/health", admin: true,
    before: () => auth.request.post(base + "/api/location/zones", { data: { name: "Home", latitude: 40.0000, longitude: -30.0000, radius: 120, home: true } }),
    after: () => sql("DELETE FROM webapp_zones"),
    run(p) {
      const type = async q => {
        await q.route("**/api/location/zones/search**", r => r.fulfill({ json: { results: [
          { name: "Main Street 1, Sample Town", latitude: 40.0021, longitude: -30.0014 }, { name: "Main Street 12, Sample Town", latitude: 40.0044, longitude: -29.9962 }, { name: "Main Square, Example City", latitude: 40.0112, longitude: -29.9905 },
        ] } }));
        await q.getByRole("button", { name: "Add Zone" }).click();
        await q.getByRole("combobox", { name: "Search an address" }).fill("main str");
        await q.getByRole("option").first().waitFor();
      };
      return phones(p, [
        { path: "/zones", run: type },
        { path: "/zones", run: async q => { await type(q); await q.getByRole("option").first().click(); await q.waitForTimeout(2500); } },
      ]);
    } },
  // Two people on the map, one at Home, with what their phones tell
  { image: "people", path: "/api/health", admin: true,
    async before() {
      await auth.request.post(base + "/api/location/zones", { data: { name: "Home", latitude: 40.0000, longitude: -30.0000, radius: 120, home: true } });
      const add = (email, name, phone, latitude, longitude) => {
        sql(`INSERT INTO webapp_users (email, display_name) VALUES ('${email}', '${name}')`);
        sql(`INSERT INTO webapp_people (user_id, phone, latitude, longitude, accuracy, altitude, located_at, seen_at) SELECT id, '${JSON.stringify(phone).replaceAll('"', '\\"')}', ${latitude}, ${longitude}, 12, 14, NOW(), NOW() FROM webapp_users WHERE email = '${email}'`);
      };
      const phone = { language: "en-GB", timezone: "UTC", notifications: true };
      add("alex@example.com", "Alex", { ...phone, model: "iPhone", system: "iOS 26.1", app: "Home Screen app", screen: "393 × 852" }, 40.0002, -29.9997);
      add("sam@example.com", "Sam", { ...phone, model: "Pixel 10", system: "Android 16", app: "Home Screen app", screen: "412 × 915", battery: 82, network: "Mobile data" }, 40.0026, -29.9950);
      sql("INSERT INTO webapp_people_zones (user_id, zone_id, inside, since) SELECT u.id, z.id, 1, NOW() - INTERVAL 95 MINUTE FROM webapp_users u JOIN webapp_zones z WHERE u.email = 'alex@example.com'");
    },
    after: () => { sql("DELETE FROM webapp_users WHERE email IN ('alex@example.com', 'sam@example.com')"); sql("DELETE FROM webapp_zones"); },
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/people`, { waitUntil: "networkidle" });
      await p.getByRole("button", { name: /^Sam/ }).click();
      await p.waitForTimeout(1800);
    } },
  // People on a wall screen: who's home, each person and the map
  { image: "people-cards", path: "/api/health", admin: true,
    async before() { this.dash = await addDashboard("Hallway Panel", [
      { id: "map", type: "map", people: true, x: 0, y: 0, w: 14, h: 20 },
      { id: "who", type: "entities", name: "Who's home", entities: ["1", "2", "3"].map(person), x: 14, y: 0, w: 10, h: 8 },
      ...["1", "2", "3"].map((id, n) => ({ id: `p${id}`, type: "tile", parts: [], entity: person(id), x: 14, y: 8 + n * 4, w: 10, h: 4 })),
    ]); },
    after: () => sql("DELETE FROM webapp_dashboards"),
    async run(p) {
      const one = (id, name, state, where) => ({ id, name, model: "", kind: "person", online: true, controls: [], readings: [], details: [], changedAt: null, person: { state, where } });
      const people = [{ integration: { id: 0, provider: "people", name: "People" }, devices: [one("1", "Alex", "Home · 17:42", "home"), one("2", "Sam", "Away · 08:15", "away"), one("3", "Mia", "Office · 09:05", "zone")] }];
      await p.goto(`${base}/kiosk/${numberOf(this.dash.token)}`, { waitUntil: "load" });
      await answerKiosk(p, this.dash, people, "Hallway Panel", {
        zones: [{ id: 1, name: "Home", latitude: 40.0000, longitude: -30.0000, radius: 120, home: true }, { id: 2, name: "Office", latitude: 40.0048, longitude: -29.9914, radius: 110, home: false }],
        onMap: [{ id: 1, name: "Alex", latitude: 40.0001, longitude: -29.9999 }, { id: 2, name: "Sam", latitude: 40.0036, longitude: -30.0016 }, { id: 3, name: "Mia", latitude: 40.0049, longitude: -29.9912 }] });
      await p.waitForTimeout(1500);
    } },
  // Spotify's card with its list of players open, over a blind's slider
  { image: "spotify-card", path: "/api/health", admin: true,
    async before() {
      this.ids = await addMediaIntegrations();
      const e = (integrationId, deviceId) => ({ integrationId: Number(integrationId), deviceId });
      this.dash = await addDashboard("Living Room Panel", [
        { id: "music", type: "media", entity: e(this.ids.spotify, "sp"), x: 0, y: 0, w: 24, h: 13 },
        { id: "blinds", type: "tile", parts: ["slider", "buttons"], entity: e(991, "s4"), x: 0, y: 13, w: 24, h: 7 },
      ]);
    },
    after: () => { sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integration_links"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      const blinds = { id: "s4", name: "Living Room Blinds", kind: "cover", online: true, via: "local", details: [], changedAt: null, readings: [{ key: "state", label: "State", value: "Stopped", track: true }],
        controls: [...["Open", "Stop", "Close"].map(x => ({ type: "button", key: `cover:0:${x.toLowerCase()}`, label: x })), { type: "number", key: "cover:0:position", label: "Position", value: 40, min: 0, max: 100, step: 1, unit: "%" }] };
      await answerArtwork(p);
      await p.goto(`${base}/kiosk/${numberOf(this.dash.token)}`, { waitUntil: "load" });
      await answerKiosk(p, this.dash, [...mediaGroups(this.ids), { integration: { id: 991, provider: "shelly", name: "Home" }, devices: [blinds] }], "Living Room Panel");
      await p.getByRole("combobox", { name: /Plays on/ }).click();
    } },
  // Devices behind a hub or gateway, with what they speak
  { image: "radio-chips", path: "/api/health", admin: true,
    before() { this.ids = sampleRows(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const of = (provider, name) => ({ id: Number(this.ids[provider]), provider, name, method: "key", status: "connected", statusMessage: "Connected", checkedAt: new Date().toISOString() });
      const d = (id, name, model, kind, via, radio, value) => ({ id, name, model, kind, online: true, via, radio, changedAt: null, details: [], controls: value ? [] : [{ type: "switch", key: "switch", label: "Power", on: true }], readings: value ? [{ key: "state", label: "State", value, group: "sensor", track: true }] : [] });
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/devices`, { waitUntil: "load" });
      await answerMedia([
        { integration: of("shelly", "Home"), devices: [d("1", "Balcony Door", "Shelly BLU Door/Window", "sensor", "cloud", "bluetooth", "Closed"), d("2", "Bedroom Window", "Shelly BLU Door/Window", "sensor", "cloud", "bluetooth", "Open"), d("3", "Hall Relay", "Shelly Plus 1", "switch", "local"), d("4", "Garden Pump", "Shelly Plug S", "plug", "cloud")] },
        { integration: of("tuya", "Smart Life"), devices: [d("5", "Garage Sensor", "Door sensor", "sensor", "cloud", "zigbee", "Closed"), d("6", "Leak Sensor", "Water sensor", "sensor", "cloud", "hub", "Dry"), d("7", "Desk Lamp", "Smart Bulb", "light", "local")] },
      ])(p);
    } },
  // Home showing a dashboard, with its menu open
  { image: "home-choice", path: "/api/health", admin: true,
    async before() {
      const e = deviceId => ({ integrationId: 991, deviceId }), head = (id, text, x, y) => ({ id, type: "text", size: "heading", text, x, y, w: 12, h: 1 });
      const tile = (id, x, y, parts = ["switch"]) => ({ id, type: "tile", parts, entity: e(id), x, y, w: 6, h: 4 });
      await addDashboard("Hallway Panel", []);
      this.dash = await addDashboard("My Home", [head("a", "Living Room", 0, 0), tile("l1", 0, 1), tile("l2", 6, 1), { ...tile("s4", 0, 5, ["slider"]), w: 12 }, head("b", "Kitchen", 12, 0), tile("k1", 12, 1), tile("k2", 18, 1), { ...tile("rr1", 12, 5, ["buttons"]), w: 12 }]);
      await auth.request.put(base + "/api/home", { data: { dashboardId: this.dash.id } });
    },
    after: () => sql("DELETE FROM webapp_dashboards"),
    async run(p) {
      const one = (id, name, kind, on) => ({ id, name, kind, online: true, via: "local", details: [], changedAt: null, readings: [], controls: [{ type: "switch", key: "switch", label: "Power", on }] });
      const blinds = { ...one("s4", "Living Room Blinds", "cover"), readings: [{ key: "state", label: "State", value: "Stopped", track: true }], controls: [{ type: "number", key: "cover:0:position", label: "Position", value: 40, min: 0, max: 100, step: 1, unit: "%" }] };
      await p.goto(`${base}/`, { waitUntil: "load" });
      await answerKiosk(p, this.dash, [{ integration: { id: 991, provider: "shelly", name: "Home" }, devices: [one("l1", "Floor Lamp", "light", true), one("l2", "Desk Lamp", "light", false), blinds, one("k1", "Counter Lights", "light", true), one("k2", "Coffee Machine", "plug", false), vacuum("rr1", "Robot Vacuum", "Cleaning")] }], "My Home");
      await p.getByRole("combobox", { name: "What Home shows" }).click();
    } },
  // Vacuums, each with the same four buttons
  { image: "vacuum-buttons", path: "/api/health", admin: true,
    async before() { this.dash = await addDashboard("Hallway Panel", ["cleaning", "paused", "returning", "docked"].map((id, n) => ({ id, type: "tile", parts: ["buttons"], entity: { integrationId: 991, deviceId: id }, x: n % 2 * 12, y: n < 2 ? 0 : 10, w: 12, h: 10 }))); },
    after: () => sql("DELETE FROM webapp_dashboards"),
    async run(p) {
      await p.goto(`${base}/kiosk/${numberOf(this.dash.token)}`, { waitUntil: "load" });
      await answerKiosk(p, this.dash, [{ integration: { id: 991, provider: "roborock", name: "Roborock" }, devices: [vacuum("cleaning", "Downstairs", "Cleaning"), vacuum("paused", "Upstairs", "Paused"), vacuum("returning", "Kitchen", "Returning"), vacuum("docked", "Garage", "Docked")] }]);
    } },
  // A dashboard with two pages, their buttons hidden on screens
  { image: "no-page-buttons", path: "/api/health", admin: true,
    async before() {
      const card = (id, x) => ({ id, type: "clock", show: id === "t" ? "time" : "date", x, y: 0, w: 12, h: 10, alert: "never" });
      this.dash = await addDashboard("Hallway Panel", []);
      await auth.request.put(`${base}/api/management/dashboards/${this.dash.id}`, { data: { layout: { grid: 24, bar: false, pages: [{ id: "home", name: "Home", cards: [card("t", 0), card("d", 12)] }, { id: "two", name: "Upstairs", cards: [] }] } } });
    },
    after: () => sql("DELETE FROM webapp_dashboards"),
    async run(p) {
      await p.goto(`${base}/dashboards/${num("dashboard_numbers", this.dash.id)}`, { waitUntil: "networkidle" });
      await p.locator("nav[aria-label='Dashboard pages'] [aria-current=page]").click();
    } },
  // Gauges and graphs, open blinds on the page buttons, and the buttons' sizes: one dashboard
  ...["dashboard-motion", "blinds-notice", "button-sizes"].map(image => ({ image, path: "/api/health", admin: true,
    async before() {
      this.home = livelyHome();
      const { id } = await (await auth.request.post(base + "/api/management/dashboards", { data: { name: "Home" } })).json();
      await auth.request.put(`${base}/api/management/dashboards/${id}`, { data: { layout: this.home.layout } });
      this.dash = { id, token: sql(`SELECT token FROM webapp_dashboards WHERE id=${id}`) };
    },
    after: () => { sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integrations"); },
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await this.home.answer(p, this.dash);
      await p.goto(base + (image === "button-sizes" ? `/dashboards/${num("dashboard_numbers", this.dash.id)}` : `/kiosk/${numberOf(this.dash.token)}`), { waitUntil: "load" });
      await p.waitForTimeout(2500);
      if (image === "blinds-notice") await p.getByRole("button", { name: /Blinds/ }).first().click();
      if (image === "button-sizes") {
        await p.locator("[data-page][aria-current=page]").click();
        for (const [name, v] of [["Width", 250], ["Height", 170]]) await p.getByLabel(`${name} of all buttons`).fill(String(v));
      }
      await p.waitForTimeout(1500);
    } })),
  { image: "display-in-place", path: "/api/health", admin: true,
    before() { this.home = livelyHome(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await this.home.answer(p);
      await p.route("**/screen?*", x => x.fulfill({ json: { ok: true } }));
      await p.goto(`${base}/devices/1-disp`, { waitUntil: "load" });
      const at = await p.locator("[data-screen]").boundingBox();
      await p.mouse.move(at.x + at.width * 0.5, at.y + at.height * 0.47);
      await p.mouse.down();
    } },
  // A UniFi console's clients, on their own tab
  { image: "unifi-clients", path: "/api/health", admin: true,
    before() { sql("INSERT INTO webapp_integrations (provider, name, config, status, checked_at) VALUES ('unifi', 'UniFi', 'x', 'connected', NOW())"); this.id = Number(sql("SELECT MAX(id) FROM webapp_integrations")); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const integration = { id: this.id, number: 1, provider: "unifi", name: "UniFi", method: "local", status: "connected", statusMessage: null, checkedAt: new Date().toISOString(), address: "192.0.2.1" };
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.route("**/api/live", r => r.abort());
      await p.route("**/api/management/integrations/*/devices*", r => r.fulfill({ json: { integration, devices: unifiDevices() } }));
      await p.goto(`${base}/integrations/1?tab=clients`, { waitUntil: "load" });
      await p.locator("table").getByText("Alex's phone").waitFor();
    } },
  // What docker-compose.yml can bring
  { image: "compose-integrations", path: "/api/health", admin: true,
    before: () => { sampleRows(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.route("**/api/live", r => r.abort());
      await p.goto(`${base}/integrations`, { waitUntil: "load" });
    } },
  { image: "export-import", path: "/api/health", admin: true,
    async before() {
      const add = (path, data) => auth.request.post(base + path, { data });
      for (const [name, icon] of [["Living room", "living"], ["Kitchen", "kitchen"], ["Bedroom", "bedroom"]]) await add("/api/location/areas", { name, icon });
      for (const [name, icon] of [["Movie night", "movie"], ["Good morning", "sun"]]) await add("/api/automations/scenes", { name, icon, actions: [] });
      for (const name of ["Lights at sunset", "Door left open"]) await add("/api/automations/flows", { name, enabled: false, graph: { cards: [], wires: [] } });
      for (const name of ["Home", "Hallway"]) await add("/api/management/dashboards", { name });
    },
    after: () => { for (const t of ["areas", "scenes", "flows", "dashboards"]) sql(`DELETE FROM webapp_${t}`); },
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/settings/backup`, { waitUntil: "load" });
      await p.getByText("Good morning").waitFor();
    } },
  // The three integrations of v0.1.211: a Matter device being added; what a broker and a UniFi console bring
  { image: "matter", path: "/api/health", admin: true,
    before: () => auth.request.post(base + "/api/management/integrations", { data: { provider: "matter", name: "Matter" } }),
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      await p.goto(`${base}/integrations/1`, { waitUntil: "networkidle" });
      await p.getByRole("button", { name: "Add Device" }).click();
    } },
  ...[["mqtt", "Broker", "MQTT", (d, sw, say) => [
    d("1", "Hall Lamp", "TRADFRI bulb", "light", [sw("light:1", "Light", true), { type: "number", key: "brightness:1", label: "Brightness", value: 60, min: 1, max: 100, step: 1, unit: "%" }], [], { via: undefined, radio: "zigbee" }),
    d("2", "Back Door", "PARASOLL", "sensor", [], [say("door:1", "Door", "Closed")], { via: undefined, radio: "zigbee" }), d("3", "Desk Plug", "Nous A1T", "plug", [sw("switch:1", "Relay", true)], [], { power: 41.3 }),
    d("4", "Office Blind", "ESPHome", "cover", [...["open", "stop", "close"].map(x => ({ type: "button", key: `cover:1:${x}`, label: x[0].toUpperCase() + x.slice(1) })), { type: "number", key: "cover:1:position", label: "Position", value: 40, min: 0, max: 100, step: 1, unit: "%" }], [say("cover:1", "State", "Partly open")]),
    d("5", "Living Room Remote", "Infrared remote", "remote", ["Warm", "Neutral", "Cold", "Off"].map(label => ({ type: "button", key: `button:${label}`, label })), []) ]],
  ["unifi", "UniFi", "UniFi", (d, sw, say) => [
    d("1", "Gateway", "UniFi Cloud Gateway Ultra", "network", [], [say("internet", "Internet", "Connected")]), d("2", "Hall Access Point", "UniFi U7 Lite", "network", [], [say("state", "State", "Connected")]),
    d("3", "Desk Switch", "UniFi USW Lite 8 PoE", "network", [sw("set:poe:1", "Port 1 power (PoE)", true)], [say("state", "State", "Connected")], { power: 9.5 }), d("wifi", "Wi-Fi networks", "UniFi Network", "network", [sw("set:wlan:1", "Home", true), sw("set:wlan:2", "Guests", false)], []),
    d("4", "Alex's Phone", "Network client", "network", [], [say("network", "Network", "Connected")]), d("5", "Office PC", "Network client", "network", [], [say("network", "Network", "Not connected")]) ]],
  ].map(([image, name, , devices]) => ({ image, path: "/api/health", admin: true,
    before() { sql(`INSERT INTO webapp_integrations (provider, name, config, status, checked_at) VALUES ('${image}', '${name}', 'x', 'connected', NOW())`); this.id = Number(sql("SELECT MAX(id) FROM webapp_integrations")); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const d = (id, name, model, kind, controls, readings, more = {}) => ({ id, name, model, kind, online: true, via: "local", controls, readings, changedAt: null, details: [], ...more });
      const sw = (key, label, on) => ({ type: "switch", key, label, on }), say = (key, label, value) => ({ key, label, value, group: "sensor", track: true });
      const integration = { id: this.id, number: 1, provider: image, name, method: image === "mqtt" ? "broker" : "local", status: "connected", statusMessage: null, checkedAt: new Date().toISOString(), address: image === "mqtt" ? "192.0.2.50" : "192.0.2.1" };
      await p.route("**/api/live", r => r.abort());
      await p.route("**/api/management/integrations/*/devices*", r => r.fulfill({ json: { integration, devices: devices(d, sw, say) } }));
      await p.goto(`${base}/integrations/1`, { waitUntil: "load" });
      await p.getByText("Desk Switch").or(p.getByText("Hall Lamp")).first().waitFor();
    } })),
  // Sockets as buttons, on a dashboard
  { image: "sockets", path: "/api/health", admin: true,
    async before() {
      const names = [["Kitchen Socket", [1, 0]], ["Bedroom Socket", [0, 0]], ["Living Room Socket", [1, 1]], ["Desk Plug", [1], 41.3], ["Power Strip", [1, 0, 1, 0]], ["Hall Lights", [1, 0]]];
      const integration = { id: 901, number: 1, provider: "tuya", name: "Smart Life", method: "api", status: "connected", statusMessage: "", checkedAt: new Date().toISOString() };
      this.devices = Object.fromEntries(names.map(([name, on, power], n) => [`901:p${n}`, { integration, device: { id: `p${n}`, name, model: "Socket", kind: name === "Hall Lights" ? "light" : "plug", online: true, via: "local", power, details: [], changedAt: null, readings: [],
        controls: on.map((v, i) => ({ type: "switch", key: `switch_${i + 1}`, label: `Socket ${i + 1}`, on: !!v })) } }]));
      this.layout = { grid: 24, pages: [{ id: "home", name: "Home", cards: names.map((_, n) => ({ id: `k${n}`, alert: "never", type: "device", entity: { integrationId: 901, deviceId: `p${n}` }, x: n % 3 * 8, y: Math.floor(n / 3) * 7, w: 8, h: 7 })) }] };
      this.id = (await (await auth.request.post(base + "/api/management/dashboards", { data: { name: "Home" } })).json()).id;
      await auth.request.put(`${base}/api/management/dashboards/${this.id}`, { data: { name: "Home", layout: this.layout } });
      this.token = sql(`SELECT token FROM webapp_dashboards WHERE id=${this.id}`);
    },
    after: () => sql("DELETE FROM webapp_dashboards"),
    async run(p) {
      await p.route(`**/api/kiosk/${this.token}`, r => r.fulfill({ json: { name: "Home", layout: this.layout, devices: this.devices, onMap: [], zones: [], scenes: [], failed: {}, prefs: { timezone: "UTC", dateFormat: "DD/MM/YYYY", timeFormat: "24h" } } }));
      await p.setViewportSize({ width: 1280, height: 640 });
      await p.goto(`${base}/kiosk/${numberOf(this.token)}`, { waitUntil: "load" });
      await p.getByText("Power Strip").waitFor();
      await p.waitForTimeout(800);
    } },
  // What is on or wrong on each page, on its button
  { image: "page-notices", path: "/api/health", admin: true,
    async before() {
      const integration = { id: 901, number: 1, provider: "shelly", name: "Home", method: "api", status: "connected", statusMessage: "", checkedAt: new Date().toISOString() };
      const sw = (label, on, n = 0) => ({ type: "switch", key: `switch:${n}`, label, on: !!on }), state = (label, value) => ({ key: label.toLowerCase(), label, value, group: "sensor", track: true });
      const all = {
        l1: ["Living Room Light", "light", [sw("Light", 1)]], l2: ["Reading Lamp", "light", [sw("Light", 0)]], tv: ["TV Outlet", "plug", [sw("Power", 1)], [], { power: 84 }], bal: ["Balcony Door", "sensor", [], [state("Door", "Closed")]], fan: ["Fan", "switch", [sw("Power", 0)]], temp: ["Living Room", "sensor", [], [{ key: "t", label: "Temperature", value: "22.4 °C", group: "sensor" }]],
        ks: ["Kitchen Socket", "plug", [sw("Socket 1", 1), sw("Socket 2", 1, 1)]], bs: ["Bedroom Socket", "plug", [sw("Power", 0)]],
        ed: ["Entrance Door", "sensor", [], [state("Door", "Open")]], el: ["Entrance Light", "light", [sw("Light", 1)]], hl: ["Hall Light", "switch", [sw("Power", 1)]],
        cam: ["Basement Camera", "camera", [], [], { online: false }],
      };
      this.devices = Object.fromEntries(Object.entries(all).map(([id, [name, kind, controls = [], readings = [], more = {}]]) => [`901:${id}`, { integration, device: { id, name, model: "Sample", kind, online: true, via: "local", details: [], changedAt: null, controls, readings, ...more } }]));
      const page = (id, name, ids, alert = "auto") => ({ id, name, cards: ids.map((deviceId, n) => ({ id: `${id}${n}`, alert, type: deviceId === "cam" ? "camera" : "tile", entity: { integrationId: 901, deviceId }, parts: deviceId === "cam" ? undefined : ["toggle"], color: "state", x: n % 3 * 8, y: Math.floor(n / 3) * 6, w: 8, h: 6 })) });
      this.layout = { grid: 24, pages: [page("lr", "Living Room", ["l1", "l2", "tv", "bal", "fan", "temp"]), page("k", "Kitchen", ["ks", "ks"]), page("b", "Bedroom", ["bs"]), page("e", "Entrance", ["ed", "el", "hl"]), page("c", "Basement", ["cam"], "never")] };
      this.id = (await (await auth.request.post(base + "/api/management/dashboards", { data: { name: "Home" } })).json()).id;
      await auth.request.put(`${base}/api/management/dashboards/${this.id}`, { data: { name: "Home", layout: this.layout } });
      this.token = sql(`SELECT token FROM webapp_dashboards WHERE id=${this.id}`);
    },
    after: () => sql("DELETE FROM webapp_dashboards"),
    async run(p) {
      await p.route(`**/api/kiosk/${this.token}`, r => r.fulfill({ json: { name: "Home", layout: this.layout, devices: this.devices, onMap: [], zones: [], scenes: [], failed: {}, prefs: { timezone: "UTC", dateFormat: "DD/MM/YYYY", timeFormat: "24h" } } }));
      await p.setViewportSize({ width: 1280, height: 720 });
      await p.goto(`${base}/kiosk/${numberOf(this.token)}`, { waitUntil: "load" });
      await p.getByText("TV Outlet").waitFor();
      await p.waitForTimeout(800);
    } },
  // A dashboard on a display on the wall (the frame is drawn here)
  { image: "wall-dashboard", path: "/api/health", admin: true,
    before() { return scenes.find(x => x.image === "showcase").before.call(this); },
    after: () => scenes.find(x => x.image === "showcase").after(),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/kiosk/${numberOf(this.dash.token)}`, { waitUntil: "load" });
      await this.home.answer(p, this.dash);
      await p.getByRole("button", { name: /^Living Room/ }).last().click(); await p.waitForTimeout(1800);
      const shot = (await p.screenshot()).toString("base64"), dark = await p.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
      await p.setViewportSize({ width: 960, height: 600 });
      await p.goto(base + "/api/health");
      await p.evaluate(({ shot, dark }) => {
        document.documentElement.innerHTML = `<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:${dark ? "#26262c" : "#dcdce3"}"><img src="data:image/png;base64,${shot}" style="width:78%;border:1.1rem solid #0c0c0e;border-radius:1.6rem;box-shadow:0 1.5rem 3rem -.75rem rgb(0 0 0/.55)">`;
      }, { shot, dark });
      await p.waitForFunction(() => [...document.images].every(i => i.complete));
    } },
  // The Weather integration's page, with a made-up forecast
  { image: "weather", path: "/api/health", admin: true,
    before() { sql("INSERT INTO webapp_integrations (provider, name, config, status, checked_at) VALUES ('weather', 'Weather', 'x', 'connected', NOW())"); this.id = sql("SELECT id FROM webapp_integrations WHERE provider='weather'"); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      const readings = [["Now", "Partly cloudy"], ["Temperature", "18.4 °C"], ["Feels like", "17.1 °C"], ["Humidity", "62 %"], ["Rain today", "20 %"], ["Rain amount", "0.4 mm"], ["Wind", "12 km/h"], ["Gusts", "25 km/h"],
        ["UV index", "3"], ["Clouds", "41 %"], ["Pressure", "1021 hPa"], ["Sunrise", "07:52"], ["Sunset", "16:40"], ["Sun", "Up"]].map(([label, value]) => ({ key: label, label, value, group: "sensor" }));
      const days = [[0, 19, 9, 20], [2, 18, 8, 10], [61, 15, 9, 80], [2, 16, 7, 30], [0, 18, 7, 0], [0, 19, 8, 0], [3, 17, 9, 15]].map(([code, max, min, rain], n) => ({ date: `2026-12-${24 + n}`, code, max, min, rain }));
      const device = { id: "weather", name: "Weather", model: "Open-Meteo", kind: "sensor", online: true, via: "cloud", controls: [], readings, details: [{ label: "Source", value: "Open-Meteo, no account needed" }, { label: "Place", value: "Home (zone)" }],
        weather: { now: { temperature: 18.4, code: 2, humidity: 62, wind: 12, day: true }, days } };
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.route("**/api/live**", r => r.abort());
      await p.route("**/devices/weather?*", r => r.fulfill({ json: { integration: { id: Number(this.id), provider: "weather", name: "Weather", method: "home", status: "connected", statusMessage: "1 device", checkedAt: new Date().toISOString() }, device, events: [], total: 0 } }));
      await p.goto(`${base}/devices/${num("integrations", this.id)}-weather`, { waitUntil: "load" });
      await p.getByText("Feels like").waitFor();
    } },
  { image: "add-integration", path: "/api/health", admin: true,
    before: () => { sampleRows(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/integrations`, { waitUntil: "load" });
      await p.getByRole("button", { name: "Add Integration" }).click();
    } },
  { image: "lasting-links", path: "/api/health", admin: true,
    before: async () => {
      sql("DELETE FROM webapp_people; DELETE FROM webapp_people_zones; DELETE FROM webapp_zones");
      await auth.request.post(base + "/api/location/zones", { data: { name: "Home", latitude: 40.0000, longitude: -30.0000, radius: 120, home: true } });
      await auth.request.post(base + "/api/location/zones", { data: { name: "Office", latitude: 40.0026, longitude: -29.9950, radius: 200, home: false } });
    },
    after: () => sql("DELETE FROM webapp_zones; DELETE FROM webapp_phone_links"),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      // What every real installation answers; a test key can be too simple for it
      await p.route("**/api/location/phone/link", async r => { const a = await r.fetch(); await r.fulfill({ json: { ...await a.json(), lasting: true } }); });
      await p.goto(`${base}/people`, { waitUntil: "load" });
      await p.getByRole("button", { name: "My phone" }).click();
      await p.getByText("they stay the same").waitFor();
    } },
  { image: "theme-mode", path: "/settings/visual", admin: true,
    after: () => sql("DELETE FROM webapp_user_themes"),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.getByRole("heading", { name: "Mode" }).waitFor();
    } },
  { image: "configuration-settings", path: "/api/health", admin: true,
    before: () => sql("INSERT INTO webapp_push_subscriptions (user_id,endpoint,p256dh,auth,label,enabled,created_at) VALUES (1,'https://web.push.apple.com/shot1','k','a','iPhone',1,NOW()); REPLACE INTO webapp_notification_prefs (user_id,prefs) VALUES (1,'{\\\"offline\\\":true,\\\"integrations\\\":true}')"),
    after: () => sql("DELETE FROM webapp_push_subscriptions WHERE endpoint LIKE '%/shot_'; DELETE FROM webapp_notification_prefs"),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/settings/notifications`, { waitUntil: "load" });
      await p.getByText("iPhone", { exact: true }).waitFor();
    } },
  { image: "settings-card", path: "/api/health", admin: true,
    before: () => sql("INSERT INTO webapp_push_subscriptions (user_id,endpoint,p256dh,auth,label,enabled,created_at) VALUES (1,'https://web.push.apple.com/shot1','k','a','iPhone',1,NOW()); REPLACE INTO webapp_notification_prefs (user_id,prefs) VALUES (1,'{\\\"offline\\\":true,\\\"integrations\\\":true}')"),
    after: () => sql("DELETE FROM webapp_push_subscriptions WHERE endpoint LIKE '%/shot_'; DELETE FROM webapp_notification_prefs"),
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/settings/notifications`, { waitUntil: "load" });
      await p.getByText("iPhone", { exact: true }).waitFor();
    } },
  // Notifications on for this phone, with its test (the browser here has no push service: its subscription is made up)
  { image: "notifications-test", path: "/api/health", admin: true,
    before() { return scenes.find(s => s.image === "settings-card").before.call(this); },
    after() { return scenes.find(s => s.image === "settings-card").after.call(this); },
    async run(p) {
      const subscribed = async page => {
        await page.addInitScript(() => Object.defineProperty(navigator, "serviceWorker", { value: { register: async () => ({}), addEventListener() {}, ready: Promise.resolve({ pushManager: { getSubscription: async () => ({ endpoint: "https://web.push.apple.com/shot1" }) } }) } }));
        await page.reload({ waitUntil: "load" });
        await page.getByRole("button", { name: "Send Test" }).waitFor();
      };
      return phones(p, [{ path: "/settings/notifications", run: subscribed }]);
    } },
  { image: "dashboard-links", path: "/api/health", admin: true,
    before: async () => { sql("DELETE FROM webapp_dashboard_numbers"); for (const name of ["Hallway Panel", "Kitchen Tablet"]) await auth.request.post(base + "/api/management/dashboards", { data: { name } }); },
    after: () => { sql("DELETE FROM webapp_dashboards"); },
    async run(p) {
      await p.setViewportSize({ width: 1280, height: 800 });
      await p.goto(`${base}/dashboards`, { waitUntil: "load" });
      await p.getByRole("button", { name: "Copy local link of Hallway Panel" }).click();
      await p.getByText(/^http.*kiosk\/1$/).evaluate(e => { e.textContent = "http://192.0.2.10:8028/kiosk/1"; });
    } },
  { image: "floorplan", path: "/api/health", admin: true,
    async before() {
      const { plan, image } = await drawPlan();
      this.plan = plan;
      await auth.request.put(`${base}/api/management/floorplans/${plan}`, { data: { name: "Ground Floor", plan: { imageId: image, ratio: 1.75, items: ON_PLAN.map(([d, , , x, y]) => ({ id: d, entity: { integrationId: 900, deviceId: d }, x, y })) } } });
    },
    async run(p) {
      await p.route("**/api/management/devices**", r => r.fulfill({ json: { groups: [planGroup()] } }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/floorplans/${num("floorplans", this.plan)}`, { waitUntil: "networkidle" });
      await p.locator('[data-item="b2"]').click();
    },
    after: () => sql("DELETE FROM webapp_floorplans; DELETE FROM webapp_dashboard_images WHERE dashboard_id<0") },
  { image: "floorplans", path: "/api/health", admin: true,
    before: async () => {
      for (const [name, flip] of [["Ground Floor", false], ["Upstairs", true]]) {
        const { plan, image } = await drawPlan(name, flip);
        await auth.request.put(`${base}/api/management/floorplans/${plan}`, { data: { name, plan: { imageId: image, ratio: 1.75, items: ON_PLAN.slice(0, flip ? 9 : 15).map(([d, , , x, y]) => ({ id: d, entity: { integrationId: 900, deviceId: d }, x, y })) } } });
      }
    },
    async run(p) { await p.setViewportSize({ width: 1280, height: 720 }); await p.goto(base + "/floorplans", { waitUntil: "networkidle" }); },
    after: () => sql("DELETE FROM webapp_floorplans; DELETE FROM webapp_dashboard_images WHERE dashboard_id<0") },
  { image: "floorplan-3d", path: "/api/health", admin: true,
    async before() {
      addAis();
      const at = { l1: [59, 52], l2: [32, 47], l3: [37, 70], l4: [82, 78], l5: [56, 87], p1: [89, 45], p2: [15, 43], b1: [66, 30], b2: [8, 76], c1: [47, 14], v1: [66, 82], s1: [50, 40], m1: [38, 34] };
      this.plan = await draw3d(Object.entries(at).map(([id, [x, y]]) => ({ id, entity: { integrationId: 900, deviceId: id }, x, y })));
    },
    async run(p) {
      removeAis(); addAis();
      await p.route("**/api/management/devices**", r => r.fulfill({ json: { groups: [planGroup()] } }));
      await p.setViewportSize({ width: 1440, height: 900 });
      await p.goto(`${base}/floorplans/${num("floorplans", this.plan)}`, { waitUntil: "networkidle" });
      await p.getByRole("button", { name: "AI", exact: true }).click();
      await p.getByText("The rest is as it was").waitFor();
    },
    after: () => { sql("DELETE FROM webapp_floorplans; DELETE FROM webapp_ai_talks; DELETE FROM webapp_dashboard_images WHERE dashboard_id<0"); removeAis(); } },
  // The villa: in the evening with its lamps on (dark), and by day (light). For the README and the documentation; goes to docs/src/assets
  { image: "floorplan-villa", path: "/api/health", admin: true,
    async before() {
      addAis();
      this.plans = {};
      for (const [mode, light] of [["dark", "evening"], ["light", "day"]]) this.plans[mode] = await draw3d(ON_VILLA.map(([id, , , x, y]) => ({ id, entity: { integrationId: 900, deviceId: id }, x, y })), { home: VILLA(light), on: ON_VILLA, name: "Villa", talk: false, lights: light === "evening" });
      removeAis();
    },
    async run(p) {
      const dark = await p.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
      await p.route("**/api/management/devices**", r => r.fulfill({ json: { groups: [planGroup(ON_VILLA.map(d => dark || d[2] !== "light" ? d : [...d.slice(0, 5), false]))] } }));
      await p.setViewportSize({ width: 1600, height: 1000 });
      await p.goto(`${base}/floorplans/${num("floorplans", this.plans[dark ? "dark" : "light"])}`, { waitUntil: "networkidle" });
      await p.waitForTimeout(1500);
    },
    after: () => sql("DELETE FROM webapp_floorplans; DELETE FROM webapp_dashboard_images WHERE dashboard_id<0") },
  // The microphone button: something done, a question answered, a door that asks first. What is said and what comes of it are given here
  { image: "voice", path: "/api/health", admin: true,
    before() {
      addAis();
      sql(`INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('elevenlabs', 'ElevenLabs', '${encrypt({ provider: "elevenlabs", apiKey: "shot", voice: "", language: "en", voices: [] })}', 'connected')`);
    },
    after: () => sql("DELETE FROM webapp_integrations"),
    run(p) {
      const talk = events => ({ path: "/management", run: async q => {
        await q.route("**/api/voice", r => r.fulfill({ contentType: "application/x-ndjson", body: events.map(e => JSON.stringify(e) + "\n").join("") }));
        await q.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), to = c.createMediaStreamDestination(), tone = c.createOscillator(); tone.connect(to); tone.start(); return to.stream; }; });
        await q.getByRole("button", { name: "Talk to Tiberius" }).filter({ visible: true }).click();
        await q.getByText("Listening…").waitFor();
        await q.waitForTimeout(400);
        await q.getByRole("button", { name: "Send" }).click();
        await q.getByRole("button", { name: "Speak again" }).waitFor();
      } });
      return phones(p, [
        talk([{ type: "heard", text: "Turn on the kitchen light." }, { type: "did", done: ["Kitchen light: On"], failed: [] }]),
        talk([{ type: "heard", text: "Is a window open?" }, { type: "answer", text: "Yes, the one in the bedroom. All the others are closed." }]),
        talk([{ type: "heard", text: "Open the garage." }, { type: "confirm", what: ["Garage door: Open"], plan: { actions: [{}], scenes: [], flows: [] } }]),
      ]);
    } },
  // A speaker in the room: its form, its page, and what was said to it on the light's page
  { image: "speaker", path: "/api/health", admin: true,
    before() { this.ids = sampleRows(); },
    after: () => sql("DELETE FROM webapp_integrations"),
    run(p) {
      const at = new Date().toISOString(), group = (provider, name) => ({ id: Number(this.ids.reolink), provider, name, method: "local", status: "connected", statusMessage: "1 device", checkedAt: at });
      const page = (integration, device, events) => ({ path: "/api/health", run: async q => {
        await q.route("**/api/live", r => r.abort());
        await q.route("**/devices/0?*", r => r.fulfill({ json: { integration, device: { id: "0", online: true, via: "local", readings: [], ...device }, events: events.map(([text, userEmail], n) => ({ id: n + 1, at, text, userEmail })), total: events.length } }));
        await q.goto(`${base}/devices/${num("integrations", this.ids.reolink)}-0`, { waitUntil: "load" });
        await q.getByText("Device info").waitFor();
      } });
      const add = async q => {
        await q.getByRole("button", { name: "Add Integration" }).click();
        await q.getByRole("dialog").getByRole("button", { name: "ESPHome", exact: true }).click();
        await q.getByLabel("Name", { exact: true }).fill("Kitchen speaker");
        await q.getByLabel(/^Address/).fill("192.0.2.70");
        await q.getByLabel(/^Encryption key/).fill("sample-only");
        await q.getByLabel(/^Encryption key/).blur();
        await q.waitForTimeout(600);
      };
      return phones(p, [{ path: "/integrations", run: add },
        page(group("esphome", "ESPHome"), { name: "Kitchen speaker", kind: "media", model: "Echo Dot", media: { state: "idle", volume: 40, supports: ["volume"] },
          controls: [{ type: "number", key: "media:volume", label: "Volume", value: 40, min: 0, max: 100, step: 1, unit: "%" }, { type: "switch", key: "light:1", label: "Light ring", on: true }, { type: "select", key: "wake", label: "Wake word", value: "a", options: [{ value: "a", label: "Hey Jarvis" }] }],
          details: [{ label: "Address", value: "192.0.2.70" }, { label: "Voice", value: "Ready: say “Hey Jarvis”" }, { label: "Connection", value: "ESPHome, encrypted" }] }, []),
        page(group("shelly", "Shelly"), { name: "Kitchen light", kind: "light", controls: [{ type: "switch", key: "switch:0", label: "Power", on: true }], details: [{ label: "Address", value: "192.0.2.31" }] }, [["Turned on", "Voice by Kitchen speaker"]])]);
    } },
  // The front picture of the README and the documentation: a dashboard as Home, on a full-size screen. Goes to docs/src/assets
  { image: "showcase", path: "/api/health", admin: true,
    async before() {
      this.home = showcase();
      this.dash = await addDashboard("My Home", []);
      await auth.request.put(`${base}/api/management/dashboards/${this.dash.id}`, { data: { name: "My Home", layout: this.home.layout } });
      await auth.request.put(base + "/api/home", { data: { dashboardId: this.dash.id } });
    },
    after: () => { sql("DELETE FROM webapp_dashboards"); sql("DELETE FROM webapp_integrations"); },
    async run(p) { await p.setViewportSize({ width: 1600, height: 1080 }); await p.goto(base + "/", { waitUntil: "load" }); await this.home.answer(p, this.dash); await p.waitForTimeout(1500); } },
];

const b = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
const auth = await b.newContext();
await auth.request.post(base + "/api/auth/login", { data: { username: "admin", password: "pass" } });
const adminState = await auth.storageState();

for (const scene of scenes.filter(s => !only.length || only.includes(s.image))) {
  // One that fails doesn't keep the others from being made
  try {
    await scene.before?.();
    for (const mode of ["light", "dark"]) {
      // 960×600 CSS px at 2× renders crisp text at the page's display width (8:5, matching the page's aspect class)
      const c = await newContext({ viewport: { width: 960, height: 600 }, colorScheme: mode, storageState: scene.admin ? adminState : undefined });
      const p = await c.newPage();
      await p.goto(base + scene.path, { waitUntil: "networkidle" });
      // The version is shown only in the live app, never in screenshots that outlive it
      await p.addStyleTag({ content: "[data-version]{visibility:hidden}" });
      await p.waitForTimeout(400);
      await scene.run(p);
      await p.waitForTimeout(600);
      const png = (await p.screenshot()).toString("base64");
      // Encode to WebP in the browser itself, so no image library is needed
      const webp = await p.evaluate(async src => {
        const img = new Image(); img.src = src; await img.decode();
        const cv = document.createElement("canvas"); cv.width = img.width; cv.height = img.height;
        cv.getContext("2d").drawImage(img, 0, 0);
        return cv.toDataURL("image/webp", 0.85).split(",")[1];
      }, `data:image/png;base64,${png}`);
      writeFileSync(`${outDir}/${scene.image}-${mode}.webp`, Buffer.from(webp, "base64"));
      console.log(scene.image, mode);
      await c.close();
    }
  } catch (e) { console.error(scene.image, "FAILED", e.message); process.exitCode = 1; }
  await scene.after?.();
}
await b.close();
// The number in an address (src/lib/numbers.ts): a dashboard's own, else the place among those there are
function num(table, id) { return sql(table === "dashboard_numbers" ? `SELECT number FROM webapp_dashboard_numbers WHERE dashboard_id=${id}` : `SELECT COUNT(*) FROM webapp_${table} WHERE id<=${id}`); }
function numberOf(token) { return sql(`SELECT number FROM webapp_dashboard_numbers n JOIN webapp_dashboards d ON d.id=n.dashboard_id WHERE d.token='${token}'`); }
