import assert from "node:assert/strict";
import { test } from "node:test";
import { hints, problemOf, readAloud } from "@/lib/integrations/elevenlabs";
import { described, everything, letsIn, namesOf, planOf, toConfirm, type HomeNow } from "@/lib/voice/home";
import { listener } from "@/lib/voice/listener";
import type { Device } from "@/lib/integrations/types";

// Loudness every 50 ms: [how loud, for how many ms]…
const heard = (...parts: [number, number][]) => {
  const l = listener();
  let at = 0;
  for (const [level, ms] of parts) for (let t = 0; t < ms; t += 50) { at += 50; const now = l(level, at); if (now === "done" || now === "nothing") return `${now} at ${at}`; }
  return "still listening";
};

test("a recording ends when it is quiet after somebody spoke, not in a pause between words", () => {
  assert.equal(heard([0.003, 600], [0.1, 1500], [0.003, 600], [0.1, 800], [0.003, 2000]), "done at 4650");
  assert.equal(heard([0.003, 9000]), "nothing at 7050");
  assert.equal(heard([0.003, 500], [0.2, 50], [0.003, 9000]), "nothing at 7050", "a knock isn't a voice");
  assert.match(heard([0.03, 25_000]), /^done/, "a fan that never stops doesn't keep it open");
});

test("names go to ElevenLabs as it takes them", () => {
  assert.deepEqual(hints(["Kitchen", "Kitchen", "A [wall] lamp", "x", "one two three four five six", "y".repeat(51)]), ["Kitchen", "A wall lamp"]);
  assert.equal(hints(Array.from({ length: 300 }, (_, n) => `Lamp ${n}`)).length, 100);
});

test("a long answer is read up to the end of a sentence, without formatting", () => {
  assert.equal(readAloud("**Hello**\n\nthere"), "Hello there");
  const long = readAloud("This is a sentence. ".repeat(60));
  assert.ok(long.length <= 600 && long.endsWith("sentence."));
});

test("ElevenLabs's refusals say what to do", () => {
  const no = (status: number, detail: unknown) => problemOf(status, { detail }, "hear").message;
  assert.match(no(401, { status: "missing_permissions", message: "…" }), /allow Speech to Text/);
  assert.match(no(401, { type: "authentication_error", code: "unauthorized", status: "invalid_api_key" }), /doesn't accept this API key/);
  assert.match(no(401, { status: "quota_exceeded" }), /used up/);
  assert.match(no(402, { code: "paid_plan_required" }), /paid ElevenLabs plan/);
  assert.match(no(422, [{ msg: "x" }]), /HTTP 422/);
  assert.match(no(500, undefined), /HTTP 500/);
});

const device = (d: Partial<Device>): Device => ({ id: "x", name: "x", kind: "switch", online: true, controls: [], readings: [], details: [], ...d });
const home = (...list: Device[]): HomeNow => ({ devices: new Map(list.map(d => [`1:${d.id}`, { integrationId: 1, device: d }])), areas: [{ name: "Kitchen", devices: ["1:lamp"] }], scenes: [{ id: 3, name: "Movie" }], flows: [], people: [], now: "Monday" });
const lamp = device({ id: "lamp", name: "Ceiling", kind: "light", controls: [{ type: "switch", key: "on", label: "Light", on: false }, { type: "number", key: "level", label: "Brightness", value: 300, min: 0, max: 1000, step: 10, scale: 1, unit: "%" }], readings: [{ key: "rssi", label: "Signal", value: "-60 dBm", group: "diagnostic" }] });
const garage = device({ id: "garage", name: "Garage Door", kind: "cover", controls: [{ type: "button", key: "open", label: "Open" }] });
const phone = device({ id: "client-1", name: "Phone", kind: "network", readings: [{ key: "network", label: "Network", value: "Connected" }] });

test("what the AI is told: every device once, its state, and nothing about itself unless asked", () => {
  const h = home(lamp, garage, phone), text = described(h);
  assert.match(text, /1:lamp \| Ceiling \| light \| Kitchen \| on "Light" switch=off; level "Brightness" number=30 % from 0 to 100/);
  assert.doesNotMatch(text, /-60 dBm/);
  assert.match(text, /On the network now: Phone/);
  assert.doesNotMatch(text, /1:client-1/);
  assert.match(everything(h, ["1:lamp", "1:none"]), /-60 dBm[\s\S]*no such device/);
  assert.deepEqual(namesOf(h), ["Kitchen", "Movie", "Ceiling", "Garage Door"]);
});

test("what it may do is checked against the home", () => {
  const h = home(lamp, garage);
  const ok = planOf(h, { settings: [{ device: "1:lamp", key: "on", value: true }, { device: "1:lamp", key: "level", value: 45 }], scenes: [3, 3] });
  assert.ok("plan" in ok);
  assert.deepEqual(ok.plan.actions.map(a => a.value), [true, 450]);
  assert.deepEqual(ok.plan.scenes, [3]);
  const bad = planOf(h, { settings: [{ device: "1:lamp", key: "level", value: 140 }, { device: "1:nope", key: "on", value: true }], scenes: [9] });
  assert.ok("errors" in bad && bad.errors.length === 3);
  assert.ok("errors" in planOf(h, {}));
});

test("doors, gates, locks and alarms are asked about first, lights and blinds beside them aren't", async () => {
  const yes: [string, Device["kind"], string?][] = [["Garage Door", "cover"], ["Garage", "switch"], ["Front Gate", "other"], ["Entrance", "other", "Unlock"], ["Γκαραζόπορτα", "cover"], ["Πόρτα εισόδου", "switch"], ["Gate remote", "remote"], ["House alarm", "switch"], ["Haustür", "other"], ["Kitchen speaker", "media", "Garage door"], ["Hall", "light", "Gate"]];
  const no: [string, Device["kind"], string?][] = [["Outdoor plug", "plug"], ["Garage light", "switch"], ["Front Door Camera", "camera", "Siren"], ["Kitchen", "cover"], ["Balcony door blind", "cover"], ["Garage", "light"], ["Φως γκαράζ", "switch"], ["Outlet", "plug", "Child lock"], ["Clock", "plug"], ["Doorstep vacuum", "vacuum"], ["Kitchen speaker", "media", "Alarm volume"]];
  for (const [name, kind, label = ""] of yes) assert.ok(letsIn({ name, kind }, label), name);
  for (const [name, kind, label = ""] of no) assert.ok(!letsIn({ name, kind }, label), name);
  const h = home(lamp, garage), plan = planOf(h, { settings: [{ device: "1:lamp", key: "on", value: true }, { device: "1:garage", key: "open" }] });
  assert.ok("plan" in plan);
  assert.deepEqual(await toConfirm(h, plan.plan), ["Garage Door: Open"]);
});
