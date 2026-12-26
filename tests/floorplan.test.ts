import assert from "node:assert/strict";
import { test } from "node:test";
import { kioskAllows, kioskDevice, scenesOf } from "@/lib/dashboards/allowed";
import type { Dashboard } from "@/lib/dashboards/store";
import type { DeviceMap } from "@/lib/dashboards/entities";
import { resolve } from "@/lib/dashboards/entities";
import { planOf, plansShown, refsOf } from "@/lib/dashboards/types";
import { defaultIcon } from "@/lib/dashboards/default-icon";
import { floorplan, isLamp, placesOf, pressOf, type Placed } from "@/lib/floorplan/types";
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
