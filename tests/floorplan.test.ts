import assert from "node:assert/strict";
import { test } from "node:test";
import { kioskAllows, kioskDevice, scenesOf } from "@/lib/dashboards/allowed";
import type { Dashboard } from "@/lib/dashboards/store";
import type { DeviceMap } from "@/lib/dashboards/entities";
import { resolve } from "@/lib/dashboards/entities";
import { planOf, plansShown, refsOf } from "@/lib/dashboards/types";
import { defaultIcon } from "@/lib/dashboards/default-icon";
import { floorplan, isLamp, placesOf, planImages, pressOf, type Placed } from "@/lib/floorplan/types";
import { bounds, check, home, moved, view, type Point } from "@/lib/floorplan/home";
import type { Device, DeviceControl, IntegrationSummary } from "@/lib/integrations/types";

const sw = (key: string, on = false): DeviceControl => ({ type: "switch", key, label: key, on });
const button = (key: string): DeviceControl => ({ type: "button", key, label: key });
const device = (id: string, kind: Device["kind"], controls: DeviceControl[], more: Partial<Device> = {}): Device => ({ id, name: id, kind, online: true, controls, readings: [], details: [], ...more });
const lamp = device("lamp", "light", [sw("light:0")]), twin = device("twin", "plug", [sw("switch_1"), sw("switch_2")]), hidden = device("hidden", "plug", [sw("switch_1")]);
const robot = device("robot", "vacuum", [button("start"), button("dock"), sw("child_lock")]), camera = device("camera", "camera", [sw("siren")], { live: true });
const door = device("door", "cover", [sw("switch_1"), button("open"), button("sys:restart")]);
const devices: DeviceMap = Object.fromEntries([lamp, twin, robot, camera, door].map(d => [`1:${d.id}`, { integration: { id: 1 } as IntegrationSummary, device: d }]));
const item = (deviceId: string, more: Partial<Placed> = {}): Placed => ({ id: deviceId, entity: { integrationId: 1, deviceId }, x: 10, y: 10, ...more });
const plan = { imageId: 1, ratio: 1.5, items: [item("lamp"), item("twin", { entity: { integrationId: 1, deviceId: "twin", control: "switch_1" } }), item("robot"), item("camera"), item("door"), { id: "s", sceneId: 7, x: 1, y: 1 }] };
const upstairs = { id: 1, number: 1, name: "Upstairs", imageId: null, ratio: 1, items: [] };
const board = (type: "floorplan" | "clock"): Dashboard => ({ id: 1, name: "Hall", token: "", updatedAt: null, layout: { pages: [{ id: "a", name: "A", cards: [{ id: "c", type, planId: type === "floorplan" ? 2 : undefined, x: 0, y: 0, w: 6, h: 6 }] }] }, ...(type === "floorplan" ? { plans: [upstairs, { ...plan, id: 2, number: 2, name: "Ground" }] } : {}) } as Dashboard);
const allows = (d: Device, key: string, on = board("floorplan")) => kioskAllows(on, 1, d, d.controls.find(c => c.key === key)!);

test("a wall screen with the floorplan controls what is on it, and nothing else", () => {
  assert.ok(allows(lamp, "light:0"));
  assert.ok(allows(twin, "switch_1"));
  assert.ok(allows(robot, "start"));
  assert.ok(allows(door, "open"));
  assert.ok(!allows(hidden, "switch_1"), "a device that isn't placed");
  assert.ok(!allows(camera, "siren"), "a camera's siren");
  assert.ok(!allows(robot, "child_lock"), "a setting");
  assert.ok(!allows(door, "sys:restart"), "a restart");
  assert.ok(!allows(lamp, "light:0", board("clock")), "a dashboard without the floorplan");
  assert.deepEqual(kioskDevice(board("floorplan"), "1:camera", "live")?.deviceId, "camera");
  assert.equal(kioskDevice(board("clock"), "1:camera", "live"), null);
  assert.deepEqual([...scenesOf(board("floorplan"))], [7]);
  assert.equal(scenesOf(board("clock")).size, 0);
});

test("a press switches lights and outlets, and opens the menu of all else", () => {
  const does = (i: Placed) => pressOf(i, resolve(i.entity, devices));
  assert.deepEqual(plan.items.map(does), ["switch", "switch", "menu", "menu", "menu", "scene"]);
  assert.equal(does(item("lamp", { press: "menu" })), "menu");
  assert.equal(does(item("door", { press: "switch" })), "switch", "a garage door only when chosen");
  assert.equal(does(item("gone")), "menu");
});

test("each outlet of a device is placed by itself; a place is a device or a scene", () => {
  const places = (d: string) => { const ref = { integrationId: 1, deviceId: d }; return placesOf(ref, resolve(ref, devices)).map(r => r.control); };
  assert.deepEqual(places("twin"), ["switch_1", "switch_2"]);
  assert.deepEqual(places("lamp"), [undefined]);
  assert.ok(floorplan.safeParse(plan).success);
  for (const bad of [{ id: "x", x: 1, y: 1 }, { ...item("lamp"), sceneId: 1 }, { ...item("lamp"), x: 101 }]) assert.ok(!floorplan.safeParse({ ...plan, items: [bad] }).success);
});

test("a card shows the floorplan chosen for it, one without a choice the first, one whose floorplan is gone none", () => {
  const plans = [{ ...plan, id: 3, number: 1, name: "Ground" }, { ...plan, id: 5, number: 2, name: "Upstairs", items: [item("robot")] }];
  assert.equal(planOf({ planId: 5 }, plans)?.name, "Upstairs");
  assert.equal(planOf({}, plans)?.name, "Ground");
  assert.equal(planOf({ planId: 4 }, plans), undefined);
  const layout = board("floorplan").layout, card = layout.pages[0].cards[0];
  assert.deepEqual(plansShown({ pages: [{ ...layout.pages[0], cards: [{ ...card, planId: 5 }] }] }, plans).map(p => p.id), [5]);
  assert.deepEqual(refsOf({ ...card, planId: 5 }, plans).map(r => r.deviceId), ["robot"]);
  assert.deepEqual(refsOf({ ...card, planId: 4 }, plans), []);
});

test("an icon says what it is", () => {
  const icon = (d: Device, control?: string) => { const ref = { integrationId: 1, deviceId: d.id, control }; return defaultIcon(resolve(ref, { [`1:${d.id}`]: { integration: { id: 1 } as IntegrationSummary, device: d } })); };
  const relay = (id: string, kind: Device["kind"], label = "Power") => device(id, kind, [{ ...sw("switch:0"), label } as DeviceControl]);
  assert.equal(icon(relay("Kitchen Lights", "switch"), "switch:0"), "lightbulb");
  assert.equal(icon(relay("Spotlights", "switch")), "lightbulb");
  assert.equal(icon(relay("Φωτιστικό", "switch")), "lightbulb");
  assert.equal(icon(relay("Hall", "light"), "switch:0"), "lightbulb");
  assert.equal(icon(relay("TV", "plug"), "switch:0"), "socket");
  assert.equal(icon(twin, "switch_2"), "socket");
  assert.equal(icon(relay("Boiler", "switch"), "switch:0"), "power");
  assert.equal(icon(relay("Garage", "cover")), "garage");
  const boiler = resolve({ integrationId: 1, deviceId: "Boiler" }, { "1:Boiler": { integration: { id: 1 } as IntegrationSummary, device: relay("Boiler", "switch") } });
  assert.ok(!isLamp(boiler) && isLamp(boiler, "ceiling"));
});

// Two rooms with a door between them, 6 by 4 m
const flat = (more: object = {}) => home.parse({
  walls: [[0, 0, 6, 0], [6, 0, 6, 4], [6, 4, 0, 4], [0, 4, 0, 0]].map(([a, b, c, d]) => ({ from: [a, b], to: [c, d], outer: true })).concat([{ from: [3, 0], to: [3, 4], outer: false }]),
  openings: [{ type: "door", at: [3, 2], width: 0.9 }, { type: "window", at: [1.5, 0], width: 1.2 }],
  rooms: [{ name: "A", polygon: [[0, 0], [3, 0], [3, 4], [0, 4]], floor: "wood" }, { name: "B", polygon: [[3, 0], [6, 0], [6, 4], [3, 4]], floor: "tile" }],
  furniture: [{ type: "bed", at: [1, 2.9], size: [1.6, 2], face: "up" }], ...more,
});
const near = (a: number, b: number, by = 0.02) => assert.ok(Math.abs(a - b) < by, `${a} isn't ${b}`);

test("a home from the AI is checked before it is drawn", () => {
  assert.deepEqual(check(flat()), { wrong: [], poor: [] });
  const says = (more: object, what: RegExp, how: "wrong" | "poor" = "wrong") => assert.match(check(flat(more))[how].join("\n"), what);
  says({ openings: [{ type: "door", at: [2, 2], width: 0.9 }] }, /isn't on a wall/);
  says({ openings: [{ type: "window", at: [0.3, 0], width: 1.2 }] }, /wider than what is left/);
  says({ openings: [{ type: "door", at: [3, 2], width: 0.9 }, { type: "passage", at: [3, 2.5], width: 0.9 }] }, /overlaps/);
  says({ furniture: [{ type: "sofa", at: [9, 2], size: [2, 1], face: "up" }] }, /isn't in a room/);
  says({ furniture: [{ type: "sofa", at: [2.8, 3.4], size: [2, 0.9], face: "up" }] }, /goes through the wall/, "poor");
  says({ furniture: [{ type: "sofa", at: [2.4, 2], size: [1, 1], face: "up" }] }, /in the way of the door/, "poor");
  says({ furniture: [{ type: "bed", at: [1, 2.9], size: [1.6, 2], face: "up" }, { type: "desk", at: [1, 2.5], size: [1, 0.6], face: "up" }] }, /stand in each other/, "poor");
  // Under a window and on a rug is fine
  assert.deepEqual(check(flat({ furniture: [{ type: "desk", at: [1.5, 0.45], size: [1.2, 0.6], face: "down" }, { type: "rug", at: [1.5, 2], size: [2, 2] }, { type: "coffee_table", at: [1.5, 2], size: [1, 0.6] }] })), { wrong: [], poor: [] });
  assert.ok(!home.safeParse({ ...flat(), rooms: [] }).success);
  assert.ok(!home.safeParse({ ...flat(), furniture: [{ type: "spaceship", at: [1, 1], size: [1, 1] }] }).success);
});

test("a place on the picture of a home is a place in the home, and back; the whole home is on it", () => {
  const h = flat(), v = view(h);
  for (const p of [[0, 0], [6, 4], [1.2, 3.1]] as Point[]) { const on = v.toPicture(p); assert.ok(on.x > 0 && on.x < 100 && on.y > 0 && on.y < 100); const back = v.toHome(on); near(back[0], p[0]); near(back[1], p[1]); }
  assert.ok(v.ratio > 1.2 && v.ratio < 1.8);
  assert.ok(v.toPicture([5, 1]).x > v.toPicture([1, 1]).x && v.toPicture([1, 3]).y > v.toPicture([1, 1]).y);
});

test("devices keep their places when the home changes, and when it is first made from a picture", () => {
  const was = flat(), at = view(was).toPicture([1.2, 3.1]);
  // A terrace is added on the left and the front: the picture is another one, the lamp hangs where it hung
  const now = flat({ rooms: [...was.rooms, { name: "Terrace", polygon: [[-3, 0], [0, 0], [0, 7], [-3, 7]], floor: "decking" }] });
  assert.equal(bounds(now).left, -3);
  const [kept] = moved([{ id: "lamp", ...at }], was, now), back = view(now).toHome(kept);
  assert.ok(Math.abs(kept.x - at.x) > 5, "elsewhere on the picture");
  near(back[0], 1.2, 0.05); near(back[1], 3.1, 0.05);
  const drawn = flat({ picture: [10, 20, 90, 80] }), [placed] = moved([{ id: "lamp", x: 50, y: 50 }], undefined, drawn), middle = view(drawn).toHome(placed);
  near(middle[0], 3, 0.05); near(middle[1], 2, 0.05);
  assert.deepEqual(moved([{ x: 5, y: 5 }], undefined, flat()), [{ x: 5, y: 5 }], "nothing known about the picture");
});

test("a home in 3D is kept with its pictures; a wall screen gets only what it shows", () => {
  const plans = [{ ...floorplan.parse({ ...plan, home: flat(), sketch: 8, items: [{ ...plan.items[0], drawn: 9 }, { ...plan.items[1], light: 7 }] }), id: 3, number: 1, name: "Ground" }];
  assert.deepEqual(planImages(plans[0]).sort(), [1, 7, 8, 9]);
  const [shown] = plansShown(board("floorplan").layout, plans.map(p => ({ ...p, id: 2 })));
  assert.equal(shown.home, undefined);
  assert.deepEqual(planImages(shown).sort(), [1, 7, 9]);
  // An odd place on the drawing doesn't spoil the home
  assert.equal(flat({ picture: [50, 50, 40, 40] }).picture, undefined);
});
