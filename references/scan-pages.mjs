// Opens every page with long names and states at several widths and lists cut-off text, controls outside their card,
// text over text, holes beside tiles, pages wider than the screen and rounded corners that look squared off (in every design theme). Run it after every layout change.
// Setup as in whats-new-shots.mjs (app at BASE, test database: its sample rows are DELETED), plus lib.mjs beside this file:
//   the part of whats-new-shots.mjs before `const scenes`, then its browser, `auth` and `adminState` lines, with everything exported.
// Usage: JOBS=5 node scan-pages.mjs [widths, comma separated] [page name regex] [shots]   (shots: also saves s/<page>-<width>.png)
// SPACE lines: how far each page (or a part of it) scrolls, and how much of the first screen holds something. Without `shots` the
// glass effects are off, which is much faster.
// "COULD NOT OPEN" means a click timed out on a busy machine: run that page again with a lower JOBS.
import { b, adminState, auth, sql, base, addAis, encrypt, sampleDevices, answerVacuumMap, mediaGroups, answerKiosk, drawPlan } from "./lib.mjs";

// The number in an address: a dashboard's own, anything else its place among those there are (src/lib/numbers.ts)
const place = (table, id) => sql(table === "dashboard_numbers" ? `SELECT number FROM webapp_dashboard_numbers WHERE dashboard_id=${id}` : `SELECT COUNT(*) FROM webapp_${table} WHERE id<=${id}`);

// In the page: text cut off, a count ("2 pages · 5 cards") on two lines, text over text, and rows of tiles that leave a hole
const probe = () => {
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && +s.opacity > 0.05; };
  const root = document.querySelector("[role=dialog]") ?? document.querySelector("main") ?? document.body;
  const cls = e => String(e.className?.baseVal ?? e.className).split(" ").slice(0, 5).join(".");
  const cut = [];
  for (const e of root.querySelectorAll("*")) { if (!vis(e) || e.matches("input,textarea,.sr-only,.leaflet-container *")) continue; const s = getComputedStyle(e);
    const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if ((s.textOverflow === "ellipsis" || s.webkitLineClamp !== "none") && (e.scrollWidth > e.clientWidth + 1 || (own && s.textOverflow === "ellipsis" && s.whiteSpace.includes("nowrap") && (r => (r.selectNodeContents(e), r.getBoundingClientRect().width > e.getBoundingClientRect().width + .03))(document.createRange())) || (s.webkitLineClamp !== "none" && e.scrollHeight > e.clientHeight + 2))) cut.push(`"${e.textContent.slice(0, 48)}" ${e.clientWidth}/${e.scrollWidth}`);
    else if (own && s.textOverflow !== "ellipsis" && e.clientWidth && e.scrollWidth > e.clientWidth + 2 && s.overflowX !== "auto" && s.display !== "inline") cut.push(`SPILL "${e.textContent.slice(0, 48)}" ${e.clientWidth}/${e.scrollWidth} ${cls(e)}`); }
  for (const e of root.querySelectorAll("button,input[type=range],[role=switch]")) { if (!vis(e) || e.closest(".leaflet-container,.react-flow")) continue; const b = e.getBoundingClientRect(); for (let q = e.parentElement; q && q !== root; q = q.parentElement) { const s = getComputedStyle(q); if (s.overflowY === "auto" || s.overflowX === "auto") break; if (s.overflowX === "hidden" || s.overflowY === "hidden") { const c = q.getBoundingClientRect(); if (b.bottom > c.bottom + 2 || b.top < c.top - 2 || b.right > c.right + 2 || b.left < c.left - 2) cut.push(`CONTROL "${(e.getAttribute("aria-label") ?? e.textContent).slice(0, 40)}" outside its card`); break; } } }
  for (const e of root.querySelectorAll("span,p")) { if (!vis(e) || !/^\d+ [a-z]+( · [\d.,]+ (k?W )?[a-z]+)*$/.test(e.textContent.trim())) continue; const r = document.createRange(); r.selectNodeContents(e); if (r.getBoundingClientRect().height > parseFloat(getComputedStyle(e).fontSize) * 2) cut.push(`WRAPPED "${e.textContent.trim()}"`); }
  const T = []; const w = document.createTreeWalker(root, 4);
  while (w.nextNode()) { const n = w.currentNode; if (!n.textContent.trim() || !n.parentElement || !vis(n.parentElement) || n.parentElement.closest(".leaflet-container,[aria-hidden=true],.sr-only,svg,.react-flow,option")) continue; let p = n.parentElement, op = 1; for (let q = p; q; q = q.parentElement) op *= +getComputedStyle(q).opacity; if (op < .2) continue;
    const r = document.createRange(); r.selectNodeContents(n); for (const b of r.getClientRects()) { let [l, t, rr, bb] = [b.left, b.top, b.right, b.bottom]; for (let q = p; q && q !== root; q = q.parentElement) if (getComputedStyle(q).overflowX !== "visible") { const c = q.getBoundingClientRect(); l = Math.max(l, c.left); rr = Math.min(rr, c.right); t = Math.max(t, c.top); bb = Math.min(bb, c.bottom); } if (rr - l > 2 && bb - t > 2) T.push({ l, t, r: rr, b: bb, n }); } }
  const over = []; for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) { const a = T[i], c = T[j]; if (a.n !== c.n && Math.min(a.r, c.r) - Math.max(a.l, c.l) > 2 && Math.min(a.b, c.b) - Math.max(a.t, c.t) > 4) over.push(`"${a.n.textContent.trim().slice(0, 25)}" over "${c.n.textContent.trim().slice(0, 25)}"`); }
  const holes = []; for (const g of root.querySelectorAll("section *")) { const s = getComputedStyle(g); if (!/grid|flex/.test(s.display) || !g.children.length || !vis(g)) continue; const k = [...g.children].filter(x => /bg-muted\/50/.test(x.className)); if (!k.length || k.length !== g.children.length) continue; const box = g.getBoundingClientRect(), last = k.at(-1).getBoundingClientRect(); if (box.right - last.right > 60) holes.push(`${k.length} tiles, ${Math.round(box.right - last.right)}px empty`); }
  const scrolls = []; for (const e of document.querySelectorAll("*")) { if (!vis(e) || e.closest(".leaflet-container,nav,select,textarea")) continue; const s = getComputedStyle(e), page = e.matches(".ui-page,html,body"); for (const [o, a, c, n] of [[s.overflowY, e.scrollHeight, e.clientHeight, "down"], [s.overflowX, e.scrollWidth, e.clientWidth, "across"]]) if (a > c + 2 && c && (/auto|scroll/.test(o) || (e === document.documentElement && o !== "hidden"))) scrolls.push({ n, by: a - c, of: c, page, what: page ? "page" : cls(e) }); }
  const P = (document.querySelector(".ui-page") ?? root).getBoundingClientRect(), H = Math.min(innerHeight, P.bottom), things = [...root.querySelectorAll(".ui-card,.ui-list,h1,h2,p,table,button,[role=tablist],a")].filter(vis).map(e => e.getBoundingClientRect()); let full = 0, cells = 0;
  for (let x = P.left + 40; x < P.right - 32; x += 24) for (let y = P.top + 90; y < H - 24; y += 24) { cells++; if (things.some(t => x >= t.left - 14 && x <= t.right + 14 && y >= t.top - 14 && y <= t.bottom + 14)) full++; }
  window.__space = { scrolls, full: Math.round(full / Math.max(1, cells) * 100) };
  return { cut: [...new Set(cut)], over: [...new Set(over)], holes, wide: document.documentElement.scrollWidth > innerWidth ? [document.documentElement.scrollWidth - innerWidth + "px"] : [] };
};

// In the page, in every design theme: rounded corners that look squared off. CLIPPED: a card's shadow or outline is cut by a box
// around it that hides what passes its edges (it stays only in the four corners). UNDER / OVER: a box as large as the card, with
// other corners, painted behind or on top of it
const corners = () => {
  const out = new Set(), html = document.documentElement, off = document.getElementById("scan-off"), was = html.getAttribute("data-design-theme"), round = html.style.getPropertyValue("--g-round");
  if (off) off.disabled = true;
  const cls = e => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(" ").slice(0, 4).join(".")}`;
  const clear = c => /^transparent$|\/ 0\)$|, 0\)$/.test(c), px = v => parseFloat(v) || 0;
  const R = s => [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map(v => Math.min(px(v), px(s.width) / 2, px(s.height) / 2));   // as drawn: a pill's 9999px is half its height
  const outer = v => v === "none" ? [] : v.split(/,(?![^(]*\))/).filter(l => !/inset/.test(l)).map(l => { const [x, y, blur, spread] = l.replace(/[a-z-]+\([^)]*\)/g, "").match(/-?[\d.]+(?=px)/g).map(Number); return clear(l.match(/[a-z-]+\([^)]*\)/)?.[0] ?? "") ? [0, 0, 0, 0] : [blur + spread - y, blur + spread + x, blur + spread + y, blur + spread - x]; });
  const painted = s => !clear(s.backgroundColor) || s.backgroundImage !== "none" || (px(s.borderTopWidth) > 0 && px(s.borderLeftWidth) > 0 && !clear(s.borderTopColor)) || outer(s.boxShadow).some(l => l.some(v => v > 0));
  for (const theme of ["liquid", "spatial", "expressive"]) {
    html.setAttribute("data-design-theme", theme); html.style.setProperty("--g-round", "60");
    const all = [...document.body.querySelectorAll("*")].filter(e => !e.closest("svg,.leaflet-container,.react-flow__viewport") && e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map(e => ({ e, s: getComputedStyle(e), r: e.getBoundingClientRect() })).filter(x => x.r.width > 24 && x.r.height > 16);
    const info = new Map(all.map(x => [x.e, x]));
    for (const { e, s, r } of all) {
      const rad = R(s); if (Math.max(...rad) < 5 || !painted(s)) continue;
      const k = e.offsetWidth ? r.width / e.offsetWidth : 1, reach = [0, 1, 2, 3].map(i => Math.max(0, ...outer(s.boxShadow).map(l => l[i])) * k);
      for (let q = e.parentElement, fixed = s.position === "fixed"; q && q !== document.body && !fixed; q = q.parentElement) {
        const t = getComputedStyle(q), b = q.getBoundingClientRect(), all4 = /paint|content|strict/.test(t.contain);
        const x = all4 || t.overflowX !== "visible", y = all4 || t.overflowY !== "visible";
        if (x || y) {
          const same = Math.min(...R(t)) * (q.offsetWidth ? b.width / q.offsetWidth : 1) >= Math.max(...rad) * k - 3;
          const gap = [y && q.scrollTop < 1 ? r.top - b.top : 99, x && q.scrollWidth <= q.clientWidth + 1 ? b.right - r.right : 99, y && q.scrollHeight <= q.clientHeight + 1 ? b.bottom - r.bottom : 99, x && q.scrollLeft < 1 ? r.left - b.left : 99];
          const bad = gap.map((g, i) => g > -1.5 && g < Math.min(reach[i], 8) - 0.5 ? `${"top right bottom left".split(" ")[i]} ${Math.round(g)}px` : "").filter(Boolean);
          if (bad.length && !same) { out.add(`${theme} CLIPPED ${cls(e)} by ${cls(q)}: ${bad.join(", ")}`); break; }
          if (x && y) break;
        }
        fixed = t.position === "fixed";
      }
      for (let q = e.parentElement; q && q !== document.body; q = q.parentElement) {
        const o = info.get(q); if (!o) break;
        const near = [[r.left - o.r.left, r.top - o.r.top], [o.r.right - r.right, r.top - o.r.top], [o.r.right - r.right, o.r.bottom - r.bottom], [r.left - o.r.left, o.r.bottom - r.bottom]], rq = R(o.s), kq = q.offsetWidth ? o.r.width / q.offsetWidth : 1;
        if (near.every(([a, b]) => a > 2.5 || b > 2.5)) break;
        if (painted(o.s) && near.some(([a, b], i) => Math.abs(a) < 2.5 && Math.abs(b) < 2.5 && rad[i] * k - rq[i] * kq > 3)) out.add(`${theme} UNDER ${cls(e)} in ${cls(q)}`);
      }
    }
    for (const { e, s, r } of all) {
      if (!painted(s)) continue;
      const rad = R(s), k = e.offsetWidth ? r.width / e.offsetWidth : 1;
      for (let q = e.parentElement; q && q !== document.body; q = q.parentElement) {
        const o = info.get(q); if (!o || o.s.overflowX !== "visible") break;
        const rq = R(o.s), kq = q.offsetWidth ? o.r.width / q.offsetWidth : 1, near = [[r.left - o.r.left, r.top - o.r.top], [o.r.right - r.right, r.top - o.r.top], [o.r.right - r.right, o.r.bottom - r.bottom], [r.left - o.r.left, o.r.bottom - r.bottom]];
        if (painted(o.s) && near.some(([a, b], i) => Math.abs(a) < 2.5 && Math.abs(b) < 2.5 && rq[i] * kq - rad[i] * k > 3)) { out.add(`${theme} OVER ${cls(e)} on ${cls(q)}`); break; }
      }
    }
  }
  html.setAttribute("data-design-theme", was); html.style.setProperty("--g-round", round); if (off) off.disabled = false;
  return [...out];
};

for (const t of ["webapp_dashboards", "webapp_flows", "webapp_areas", "webapp_integrations", "webapp_scenes"]) sql(`DELETE FROM ${t}`);
for (const [p, n] of [["shelly", "Home"], ["tuya", "Smart Life"], ["reolink", "Front Door Camera"], ["broadlink", "Living Room Remote"], ["roborock", "Roborock"], ["unifi", "UniFi"]] ) sql(`INSERT INTO webapp_integrations (provider, name, config, status, status_message, checked_at) VALUES ('${p}', '${n}', 'x', 'connected', '4 devices', NOW())`);
for (const d of [{ provider: "spotify", name: "Spotify", clientId: "0123456789abcdef0123456789abcdef" }]) await auth.request.post(base + "/api/management/integrations", { data: d });
sql("INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('homepod', 'Apple HomePod', 'x', 'connected')");
addAis(); sql(`INSERT INTO webapp_integrations (provider, name, config, status) VALUES ('elevenlabs', 'ElevenLabs', '${encrypt({ provider: "elevenlabs", apiKey: "shot", voice: "v1", language: "en", voices: [{ value: "v1", label: "Alice - Clear, Engaging Educator", sample: true }] })}', 'connected')`);   // with these the microphone button is there
sql("UPDATE webapp_integrations SET status='connected', checked_at=NOW(), status_message='1 device'");
const ids = Object.fromEntries(sql("SELECT provider, id FROM webapp_integrations").split("\n").map(l => l.split("\t")));
const answer = sampleDevices(ids), G = answer.groups, ago = m => new Date(Date.now() - m * 6e4).toISOString();
const R = (g, l) => l.map(([label, value, track], n) => ({ key: g + n, label, value, group: g, track })), D = l => l.map(([label, value]) => ({ label, value }));
const btn = l => l.map(([key, label]) => ({ type: "button", key, label })), num = (key, label, value, max = 100, unit = "%") => ({ type: "number", key, label, value, min: 0, max, step: 1, unit }), sel = (key, label, v) => ({ type: "select", key, label, value: "v", options: [{ value: "v", label: v }] }), sw = (key, label, on) => ({ type: "switch", key, label, on });
const dev = o => ({ online: true, via: "local", controls: [], readings: [], details: [], changedAt: ago(9), model: "Generic", ...o });
G[1].devices.push(
  dev({ id: "door", name: "Entrance Door Sensor", kind: "sensor", via: "cloud", readings: R("sensor", [["Door", "Closed", true], ["Battery", "90 %"]]).map((r, i) => ({ ...r, key: i ? "battery" : "doorcontact_state" })) }),
  dev({ id: "climate", name: "Bedroom 1 Temperature", kind: "sensor", readings: R("sensor", [["Temperature", "21.4 °C"], ["Humidity", "56 %"], ["Battery", "Low"]]) }),
  dev({ id: "fridge", name: "Kitchen Refrigerator", kind: "other", controls: [num("f", "Freezer temperature", -18, 0, "°C"), sw("eco", "Super cooling mode", false), sel("m", "Operating mode", "Holiday mode")], readings: [...R("sensor", [["Status", "Compressor running normally", true], ["Fridge temperature", "4 °C"], ["Fault", "None"]]), ...R("diagnostic", [["Last command source", "Local network"]])] }),
  dev({ id: "blind", name: "Livingroom Blinds", kind: "cover", controls: [...btn([["cover:0:open", "Open"], ["cover:0:stop", "Stop"], ["cover:0:close", "Close"]]), num("percent_control", "Position", 40), sel("dir", "Motor direction", "Forward")], readings: R("sensor", [["State", "Partially open", true]]) }));
G[3].devices.push(dev({ id: "led1", name: "Livingroom Socket 1", model: "BG800/BG900", kind: "plug", controls: [sw("bg:pwr1", "Socket 1", true), sw("bg:pwr2", "Socket 2", false), num("bg:idcbrightness", "LED brightness", 100)], details: D([["Model", "BG800/BG900"]]) }));
const S = (k, l, v, max = 100, unit = "") => num(k, l, v, max, unit), kinds = ["Person", "Vehicle", "Animal", "Face", "Package"];
G.find(g => g.integration.provider === "reolink").devices.push(dev({ id: "bell", name: "Entrance Doorbell", model: "DB-100", kind: "camera", live: "mjpeg", controls: [sw("ir", "Infrared lights", true), sw("led", "Status LED", true), sel("dn", "Day and night", "Auto"), sel("hdr", "HDR", "Off"), sel("ex", "Exposure", "Auto"), sel("af", "Anti-flicker", "50 Hz"), sel("bl", "Backlight", "Off"), S("dt", "Day and night threshold", 50), S("ms", "Motion sensitivity", 41, 50), sw("si", "Siren on alarm", false), ...["Brightness", "Contrast", "Saturation", "Sharpness"].map(l => S(l, l, 128, 255)), sel("btl", "Button light", "Off"), sel("ar", "Automatic reply", "Off"), S("ara", "Automatic reply after", 15, 60, "s"), S("cv", "Chime volume", 4, 4), sw("cl", "Chime light", false), sw("rs", "Record sound", true),
  ...kinds.flatMap(k => [S(k + "s", `${k} sensitivity`, 60), S(k + "d", `${k} alarm delay`, 0, 8, "s")]), ...btn([["b1", "Sound siren"], ["b2", "Say I'm sorry. I think you've knocked on the wrong door."], ["b3", "Say Hi, we will be right there. Please wait a moment."], ["b4", "Say Hi, please leave the package at the door. We will get it later."], ["b5", "Ring chime"], ["b6", "Restart"]])],
  readings: [...R("sensor", [["Doorbell button", "Clear"], ["Motion", "Clear", true], ...kinds.map(k => [k, "Clear", true])]), ...R("diagnostic", [["Chime", "Online"], ["Main stream", "H264 · 2560×1920 · 20 fps · 4096 kbps"], ["Sub stream", "H264 · 640×480 · 10 fps · 256 kbps"], ["CPU usage", "45 %"], ["Wi-Fi signal", "-75 dBm"], ["SD card used", "99 %"]])],
  details: D([["Model", "DB-100"], ["Firmware", "v1.0.0.100_2601010000"], ["Hardware", "SAMPLE_HARDWARE_01"], ["Address", "192.0.2.60"]]), report: { more: [{ label: "x", value: "1" }], missed: [] } }));
const sum = (p, n, method) => ({ ...G[0].integration, id: Number(ids[p]), provider: p, name: n, method, statusMessage: "1 device" });
G.push({ integration: sum("roborock", "Roborock", "code"), devices: [dev({ id: "rr1", name: "Kitchen Vacuum", model: "roborock.vacuum.a72", kind: "vacuum", map: true, controls: [...btn([["start", "Start"], ["pause", "Pause"], ["stop", "Stop"], ["dock", "Return to dock"], ["find", "Find"]]), sel("fan", "Suction power", "Balanced"), sel("mop", "Mop mode", "Standard"), num("vol", "Volume", 60), sw("dnd", "Do not disturb", true), sw("lock", "Child lock", false)],
  readings: [...R("sensor", [["State", "Charger disconnected", true], ["Battery", "54 %"], ["Cleaning time", "42 min"], ["Cleaned area", "38 m²"], ["Last clean", "21/12/2026 16:11"], ["Current room", "Kitchen"], ["Error", "None"]]), ...R("diagnostic", [["Main brush left", "182 h"], ["Side brush left", "82 h"], ["Filter left", "32 h"], ["Sensors", "11 h"], ["Firmware", "02.04.66"], ["Wi-Fi signal", "-49 dBm"]])], details: D([["Model", "roborock.vacuum.a72"], ["Serial", "SAMPLE0001"], ["IP address", "192.0.2.60"]]) }),
  dev({ id: "rr2", name: "Hall Vacuum", kind: "vacuum", controls: btn([["start", "Start"], ["pause", "Pause"], ["stop", "Stop"], ["dock", "Return to dock"]]), readings: R("sensor", [["State", "Returning to dock", true], ["Battery", "20 %"]]) })] }, ...mediaGroups(ids));
const net = (id, name, model, where, more = {}) => dev({ id, name, model, kind: "network", readings: id.startsWith("client-") ? [{ key: "network", label: "Network", value: where ? "Connected" : "Not connected", group: "sensor", track: true }, ...(where ? [{ key: "where", label: "Connected to", value: where, group: "sensor" }] : [])] : R("sensor", [["Clients", "12"]]).map(r => ({ ...r, key: "clients" })), ...more });
G.push({ integration: sum("unifi", "UniFi", "local"), devices: [...["Gateway and Internet Connection", "Office Switch", "Living Room Access Point"].map((n, i) => net("hw" + i, n, "UniFi Dream Machine Pro")),
  ...Array.from({ length: 40 }, (_, i) => net(`client-00:00:5e:00:53:${i + 10}`, i % 7 ? `Client ${i}` : `Bedroom Television and Sound System ${i}`, i % 3 ? "Network client" : "Sample Electronics Ltd", i % 4 ? "Living Room Access Point · Home Wi-Fi" : null, { ip: `192.0.2.${i + 10}`, ...(i % 4 ? {} : { seen: ago(i * 900) }) }))] });
const all = G.flatMap(g => g.devices.map(d => ({ g, d })));
const dv = id => { const x = all.find(y => y.d.id === id); return `/devices/${place("integrations", x.g.integration.id)}-${encodeURIComponent(id)}`; };
sql("INSERT INTO webapp_areas (name, icon) VALUES ('Living Room and Kitchen', 'living'), ('Entrance', 'hall')"); const areas = sql("SELECT id FROM webapp_areas").split("\n");
const e = (i, d, k) => ({ integrationId: Number(ids[i]), deviceId: d, ...k });
const card = (id, x, y, w, h, i, d) => ({ id, type: "device", x, y, w, h, alert: "never", entity: e(i, d) }), tile = (id, x, y, w, h, en, o = {}) => ({ id, type: "tile", x, y, w, h, alert: "never", parts: ["toggle"], color: "state", entity: en, ...o });
const layout = { grid: 24, pages: [{ id: "home", name: "Home", cards: [card("a", 0, 0, 5, 4, "roborock", "rr1"), card("b", 5, 0, 5, 3, "tuya", "door"), card("c", 10, 0, 5, 3, "tuya", "blind"), card("d", 15, 0, 5, 3, "broadlink", "led1"), tile("e", 0, 4, 4, 2, e("tuya", "blind", { control: "percent_control" }), { parts: ["slider"] }), tile("f", 4, 4, 5, 2, e("tuya", "t3", { control: "switch_1" })), tile("g", 9, 4, 3, 2, e("broadlink", "led1", { control: "bg:idcbrightness" }), { parts: ["slider"] }), { id: "h", type: "entities", x: 12, y: 4, w: 6, h: 5, alert: "never", name: "Everything in the kitchen", entities: [e("tuya", "fridge", { control: "eco" }), e("tuya", "fridge", { reading: "sensor0" }), e("roborock", "rr1", { reading: "sensor0" })] }, { id: "i", type: "sensor", x: 18, y: 4, w: 5, h: 3, alert: "never", entity: e("roborock", "rr1", { reading: "sensor0" }), graph: false }] }] };
const mk = await auth.request.post(base + "/api/management/dashboards", { data: { name: "Hallway wall panel" } }); const did = (await mk.json()).id; const pr = await auth.request.put(`${base}/api/management/dashboards/${did}`, { data: { layout } }); if (!pr.ok()) console.log("layout", (await pr.text()).slice(0, 300));
const token = sql(`SELECT token FROM webapp_dashboards WHERE id=${did}`);
const kioskNumber = sql(`SELECT number FROM webapp_dashboard_numbers WHERE dashboard_id=${did}`);
sql(`INSERT INTO webapp_flows (name, enabled, graph) VALUES ('Turn on the hallway light when the door opens', 1, '{\\"cards\\":[{\\"id\\":\\"a\\",\\"type\\":\\"manual\\",\\"params\\":{},\\"x\\":0,\\"y\\":0}],\\"wires\\":[]}')`); const fid = sql("SELECT MAX(id) FROM webapp_flows");
try { sql("INSERT INTO webapp_scenes (name, icon, actions) VALUES ('Movie night in the living room', 'movie', '[]')"); } catch { console.log("no scene"); }
const at = Object.fromEntries(all.map(({ g, d }) => [`${g.integration.id}:${d.id}`, Number(areas[["door", "0"].includes(d.id) ? 1 : 0])]));
for (const [k, a] of Object.entries(at)) { const [i, ...d] = k.split(":"); sql(`REPLACE INTO webapp_device_areas (integration_id, device_id, area_id) VALUES (${i}, '${d.join(":")}', ${a})`); }
const { plan: planId, image: planPicture } = await drawPlan("Ground floor and terrace"), planPath = `/floorplans/${place("floorplans", planId)}`;
await auth.request.put(`${base}/api/management/floorplans/${planId}`, { data: { name: "Ground floor and terrace", plan: { imageId: planPicture, ratio: 1.75, items: all.filter(x => x.g.integration.provider !== "unifi").slice(0, 40).map((x, i) => ({ id: "p" + i, entity: { integrationId: Number(x.g.integration.id), deviceId: x.d.id }, x: 6 + i % 8 * 12.5, y: 10 + Math.floor(i / 8) * 20 })) } } });
// What the pages without devices are answered: the AIs and ElevenLabs
const models = [{ value: "opus", label: "Opus 5.6", efforts: ["low", "medium", "high"] }], quiet = Object.entries({
  anthropic: [{ name: "Anthropic", method: "oauth", signedIn: true, account: "alexandra.longname@example.com", model: "opus" }, { models }], openai: [{ name: "OpenAI", method: "oauth", signedIn: true, account: "alexandra.longname@example.com", model: "opus" }, { models }],
  elevenlabs: [{ name: "ElevenLabs", method: "key", voice: "v1", language: "en", answers: "" }, { speech: { voices: [{ value: "v1", label: "Alice - Clear, Engaging Educator", sample: true }], usage: { used: 4602, of: 10000, renews: "2027-01-15T00:00:00Z" }, ais: [{ value: "1:opus", label: "Anthropic · Opus 5.6" }] } }],
}).map(([provider, [i, more]]) => ({ integration: { id: Number(ids[provider]), number: 1, provider, status: "connected", hosts: [], checkedAt: ago(1), ...i }, devices: [], ...more }));
const press = n => async p => { await p.getByRole("button", { name: n }).first().click({ timeout: 6000 }); };
const pages = [...["bell", "sp", "0a1b2c3d4e5f", "rr1", "led1", "fridge", "blind", "s1", "s2", "s4", "t3", "t2", "door", "climate", "192.0.2.30", "0"].map(i => ["device " + i, dv(i)]),
  ...Object.entries(ids).map(([p, i]) => ["integration " + p, `/integrations/${place("integrations", i)}`]), ["devices", "/devices"], ["integrations", "/integrations"], ["unifi", `/integrations/${place("integrations", ids.unifi)}`], ["unifi clients", `/integrations/${place("integrations", ids.unifi)}?tab=clients`], ["config visual", "/settings/visual"], ["config notifications", "/settings/notifications"], ["config backup", "/settings/backup"], ["config", "/settings"], ["dashboards", "/dashboards"], ["dash editor", `/dashboards/${place("dashboard_numbers", did)}`],
  ["dash chooser", `/dashboards/${place("dashboard_numbers", did)}`, async p => { const add = p.getByRole("button", { name: "Add card" }).first(); await add.click({ timeout: 6000 }); }], ["dash card", `/dashboards/${place("dashboard_numbers", did)}`, async p => { await p.locator("[data-card=c]").click({ timeout: 6000 }); }],
  ["areas", "/areas"], ["area", `/areas/${place("areas", areas[0])}`], ["area2", `/areas/${place("areas", areas[1])}`], ["area devices", `/areas/${place("areas", areas[0])}`, press(/Choose Devices|Devices/)], ["zones", "/zones"], ["people", "/people"], ["scene", `/scenes/${place("scenes", sql("SELECT MAX(id) FROM webapp_scenes"))}`], ["scene devices", `/scenes/${place("scenes", sql("SELECT MAX(id) FROM webapp_scenes"))}`, press(/Add Device/)], ["flows", "/flows"], ["flow", `/flows/${place("flows", fid)}`], ["scenes", "/scenes"],
  ["news", "/whats-new"], ["account", "/account"], ["user", "/"], ["management", "/management"], ["add integration", "/integrations", press(/^Add/)], ["voice", "/management", async p => { await p.evaluate(() => { navigator.mediaDevices.getUserMedia = () => new Promise(() => {}); }); await p.getByRole("button", { name: "Talk to Tiberius" }).filter({ visible: true }).click({ timeout: 6000 }); }],
  ["floorplans", "/floorplans"], ["floorplan", planPath], ["floorplan edit", planPath, press("Edit")], ["floorplan tools", planPath, async p => { await press("Edit")(p); await p.locator("[data-item=p9]").click({ timeout: 6000 }); }], ["floorplan menu", planPath, async p => { const at = p.locator("[data-item]").filter({ has: p.locator("svg") }); await at.nth(3).click({ button: "right", timeout: 6000 }); }],
  ["settings", "/settings"], ...["visual", "notifications", "backup", "branding", "timezone"].map(t => ["settings " + t, `/settings/${t}`]), ["audit", "/audit"], ["users", "/security"], ["groups", "/security?tab=groups"], ["m365", "/connectivity"], ["email", "/connectivity?tab=email"], ["kiosk", `/kiosk/${kioskNumber}`]];
const widths = (process.argv[2] ?? "360,390,820,1024,1280,1600,1901,2560").split(",").map(Number), pick = process.argv[3] && new RegExp(process.argv[3]), shots = process.argv[4];
const space = {}, found = {}; let n = 0;
const ctx = {}; for (const w of widths) ctx[w] = await b.newContext({ viewport: { width: w, height: { 1280: 720, 1440: 900, 1536: 730, 1920: 950, 2000: 1112 }[w] ?? (w < 700 ? 844 : 950) }, storageState: adminState, serviceWorkers: "block", colorScheme: "dark" });
const one = async ([w, [name, path, run]]) => { const p = await ctx[w].newPage(); if (!shots) await p.addInitScript(() => addEventListener("DOMContentLoaded", () => { for (const [id, css] of [["scan-off", "*{backdrop-filter:none!important;box-shadow:none!important}"], ["scan-still", "*,*::before,*::after{animation-duration:1ms!important;transition:none!important}"]]) { const s = document.createElement("style"); s.id = id; s.textContent = css; document.head.append(s); } })); try {
  p.on("pageerror", x => { (found[`${name} PAGE ERROR ${x.message.slice(0, 90)}`] ??= []).push(w); });
  await answerVacuumMap(p); await p.route("**/api/live", r => r.abort());
  await p.route(/^https:\/\/(i\.scdn\.co|.*tile)/, r => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#77a"/></svg>' }));
  await p.route("**/snapshot?*", r => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#6b8f71"/></svg>' }));
  await p.route("**/api/management/devices", r => r.fulfill({ json: { groups: G } })); await p.route("**/api/management/integrations/*/devices", r => r.fulfill({ json: [...G, ...quiet].find(g => r.request().url().includes(`/integrations/${g.integration.id}/`)) ?? { devices: [] } }));
  await p.route("**/api/management/integrations/*/devices/*", r => { const u = decodeURIComponent(r.request().url().split("?")[0]); const x = all.find(y => u.endsWith(`/integrations/${y.g.integration.id}/devices/${y.d.id}`)); r.fulfill({ json: { integration: x?.g.integration, device: x?.d ?? null, report: undefined, events: Array.from({ length: 10 }, (_, i) => ({ id: i, text: ["Status changed to Charger disconnected", "Power turned on"][i % 2], userEmail: i % 3 ? null : "administrator@example.com", at: ago(i * i * 40 + 5) })), total: 47 } }); });
  await p.route("**/weather", r => r.fulfill({ json: { weather: null } }));
  if (name === "kiosk") { await p.goto(base + path); await answerKiosk(p, { token, layout }, G, "Hallway wall panel"); } else { await p.goto(base + path, { waitUntil: "load" }); await p.waitForFunction(() => !document.querySelector("[class*=animate-pulse]"), null, { timeout: 6000 }).catch(() => {}); await p.waitForTimeout(500); }
  if (run) { await run(p).catch(() => (found[`${name} COULD NOT OPEN`] ??= []).push(w)); await p.waitForTimeout(450); }
  const r = await p.evaluate(probe); r.corner = await p.evaluate(corners); n++; { const s = await p.evaluate(() => window.__space); (space[name] ??= {})[w] = (s.scrolls.map(x => `${x.n === "down" ? "↓" : "→"}${x.by}${x.page ? "" : "(" + x.what.slice(0, 40) + ")"}`).join(" ") || "fits") + ` ${s.full}%`; } for (const [k, l] of Object.entries(r)) for (const t of l) (found[`${name.padEnd(20)} ${k.padEnd(5)} ${t.replace(/ \d+\/\d+/, "")}`] ??= []).push(w);
  if (shots) await p.screenshot({ path: `s/${name.replace(/\W/g, "_")}-${w}.png` });
 } catch (x) { (found[`${name} FAILED ${x.message.slice(0, 80)}`] ??= []).push(w); } await p.close(); };
const jobs = widths.flatMap(w => pages.filter(x => !pick || pick.test(x[0])).map(x => [w, x])); await Promise.all(Array.from({ length: +(process.env.JOBS ?? 5) }, async () => { while (jobs.length) await one(jobs.shift()); }));
for (const [k, w] of Object.entries(found).sort()) console.log(k, "@", [...new Set(w)].sort((a, c) => a - c).join(",")); for (const [k, v] of Object.entries(space)) console.log("SPACE", k.padEnd(26), Object.entries(v).map(([w, t]) => `${w}: ${t}`).join(" | ")); console.log(n, "pages checked,", Object.keys(found).length, "problems"); await b.close(); process.exit(0);
