import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { LISTED, entityOf, esphomeDevice, type State } from "@/lib/integrations/esphome-entities";
import { Handshake, Message, Wire, encode, keyOf, type Fields } from "@/lib/integrations/esphome-wire";
import { buildEsphome } from "@/lib/integrations/input";
import { STEP, isQuestion, level, satellite, withoutWakeWord } from "@/lib/voice/satellite";
import { doneSound, keepSound, soundOf, wav } from "@/lib/voice/sounds";

const frame = (b: Buffer) => { const h = Buffer.from([1, 0, 0]); h.writeUInt16BE(b.length, 1); return Buffer.concat([h, b]); };
const KEY = Buffer.alloc(32, 7);

test("a message comes out as it went in", () => {
  const m = new Message(encode({ 1: { fixed: 0xdeadbeef }, 2: true, 3: "Λάμπα", 4: { float: 0.5 }, 5: ["a", "b"], 6: { 1: "in", 2: 300 }, 7: Buffer.from([10, 1, 2]), 8: -5, 9: undefined }));
  assert.deepEqual([m.num(1), m.bool(2), m.text(3), m.float(4), m.texts(5), m.messages(6)[0].text(1), m.messages(6)[0].num(2), m.num(8), m.text(9)], [0xdeadbeef, true, "Λάμπα", 0.5, ["a", "b"], "in", 300, -5, ""]);
  assert.deepEqual(new Message(encode({ 1: Buffer.from([3, 0xac, 0x02]) })).nums(1), [3, 300], "a packed list");
  assert.throws(() => new Message(Buffer.from([10, 200, 1])), /can't be read/);
});

test("an encrypted connection, byte by byte, and with the wrong key", () => {
  const wire = new Wire(KEY), first = wire.first();
  assert.deepEqual([...first.subarray(0, 3)], [1, 0, 0]);
  const device = new Handshake(KEY).answer(first.subarray(7));
  const hello = frame(Buffer.from("\x01speaker\0aabbcc\0")), answer = frame(Buffer.concat([Buffer.from([0]), device.message]));
  for (const b of Buffer.concat([hello, answer])) assert.deepEqual(wire.take(Buffer.from([b])), []);
  assert.ok(wire.ready);
  const out = wire.pack(33, encode({ 2: true })), open = device.receive.open(out.subarray(3));
  assert.deepEqual([open.readUInt16BE(0), new Message(open.subarray(4)).bool(2)], [33, true]);
  const body = encode({ 1: "hi" }), head = Buffer.alloc(4); head.writeUInt16BE(18, 0); head.writeUInt16BE(body.length, 2);
  const came = wire.take(frame(device.send.seal(Buffer.concat([head, body]))));
  assert.deepEqual([came.length, came[0].type, new Message(came[0].body).text(1)], [1, 18, "hi"]);

  assert.throws(() => new Handshake(crypto.randomBytes(32)).answer(new Wire(KEY).first().subarray(7)), "the device refuses another key");
  const other = new Wire(KEY);
  other.take(hello);
  assert.throws(() => other.take(frame(Buffer.from("\x01Handshake MAC failure"))), /key isn't this device's/);
  assert.throws(() => new Wire(KEY).take(Buffer.from([0, 0, 2])), /isn't encrypted/);
  assert.throws(() => new Wire(null).take(Buffer.from([1, 0, 0])), /is encrypted/);
  assert.throws(() => new Wire(null).take(Buffer.from("HTTP/1.1")), /isn't an ESPHome device/);
});

test("an unencrypted one, in pieces", () => {
  const wire = new Wire(null), all = Buffer.concat([wire.pack(7, Buffer.alloc(0)), wire.pack(300, encode({ 1: "x".repeat(200) }))]);
  assert.ok(wire.ready);
  assert.deepEqual(wire.take(all.subarray(0, 50)).map(m => m.type), [7]);
  assert.deepEqual(wire.take(all.subarray(50)).map(m => [m.type, new Message(m.body).text(1).length]), [[300, 200]]);
});

const read = (list: [number, Fields, Fields?][], more: Partial<Parameters<typeof esphomeDevice>[0]> = {}, at = Date.now()) => {
  const states = new Map<string, State>();
  const entities = list.map(([type, about, state], n) => {
    const e = entityOf(LISTED[type], new Message(encode({ 2: { fixed: n + 1 }, ...about })));
    if (state) states.set(e.id, { message: new Message(encode({ 1: { fixed: n + 1 }, ...state })), at });
    return e;
  });
  return esphomeDevice({ name: "Speaker", parts: new Map([[2, "Microphone"]]), voice: false, ...more }, entities, states);
};

test("what a device has becomes controls and readings", () => {
  const d = read([
    [63, { 3: "Media Player", 8: true }, { 2: 2, 3: { float: 0.4 } }],
    [15, { 3: "Ring", 12: [35], 11: ["Pulse"] }, { 2: true, 3: { float: 0.5 }, 4: { float: 1 } }],
    [49, { 3: "Gain", 6: { float: 0 }, 7: { float: 1 }, 8: { float: 0.01 }, 10: 1, 14: 2 }, { 2: { float: 0.97 } }],
    [12, { 3: "Muted" }, { 2: true }],
    [16, { 3: "Temperature", 6: "°C", 7: 1, 9: "temperature" }, { 2: { float: 21.46 } }],
    [16, { 3: "Lost" }, { 2: { float: NaN } }],
    [18, { 3: "Secret detail", 6: true }, { 2: "abc" }],
    [116, { 3: "Firmware", 7: 1 }, { 6: "1.0", 7: "1.1" }],
  ], { voice: true });
  assert.equal(d.kind, "media");
  assert.deepEqual([d.media?.state, d.media?.volume], ["playing", 40]);
  const by = (label: string) => d.controls.find(c => c.label === label)!;
  assert.deepEqual(by("Microphone: Gain"), { type: "number", key: "set:number:50_2_3", label: "Microphone: Gain", value: 97, min: 0, max: 100, step: 1, scale: 2 });
  assert.deepEqual([(by("Brightness") as { value: number }).value, (by("Hue") as { value: number }).value], [50, 0]);
  assert.deepEqual(d.readings.filter(r => !r.key.startsWith("media")).map(r => `${r.label}: ${r.value}`), ["Muted: On", "Temperature: 21.5 °C", "Firmware: Update available: 1.1"]);
  assert.deepEqual(d.more, [{ label: "Secret detail", value: "abc" }]);
  const sent = (label: string, value?: unknown) => { const { type, body } = d.sends.get(by(label).key)!(value); return { type, m: new Message(encode(body)) }; };
  const gain = sent("Microphone: Gain", 50);
  assert.deepEqual([gain.type, gain.m.num(1), gain.m.float(2), gain.m.num(3)], [51, 3, 0.5, 2]);
  const volume = sent("Volume", 25);
  assert.deepEqual([volume.type, volume.m.bool(4), volume.m.float(5)], [65, true, 0.25]);
  assert.deepEqual([sent("Update firmware").type, sent("Update firmware").m.num(2)], [118, 1]);
  assert.throws(() => sent("Effect", "Nope"), /Unsupported/);
  assert.throws(() => sent("Ring", "on"), /Unsupported/);
});

test("a cover, a lock and a press", () => {
  const cover = read([[13, { 3: "Garage", 6: true, 8: "garage", 12: true }, { 3: { float: 0.3 } }]]);
  assert.equal(cover.kind, "cover");
  assert.deepEqual(cover.controls.map(c => c.label), ["Garage: open", "Garage: stop", "Garage: close", "Garage: position"]);
  assert.equal(cover.readings[0].value, "Partly open");
  const lock = read([[58, { 3: "" }, { 2: 1 }]]);
  assert.deepEqual([lock.controls.map(c => c.label), lock.readings[0].value], [["Lock", "Unlock"], "Locked"]);
  assert.equal(read([[107, { 3: "Button" }, { 2: "double_press" }]]).readings[0].value, "Double press");
  assert.equal(read([[107, { 3: "Button" }, { 2: "double_press" }]], {}, Date.now() - 5000).readings[0].value, "Not pressed");
});

test("an address and a key as they are typed", () => {
  const key = KEY.toString("base64");
  assert.deepEqual(keyOf(key), KEY);
  assert.deepEqual(buildEsphome({ name: "A", host: "192.0.2.70:6053", key }), { name: "A", host: "192.0.2.70", key });
  assert.deepEqual(buildEsphome({ name: "A", host: "192.0.2.71" }, { id: "e1", name: "B", host: "192.0.2.70", key }), { name: "A", host: "192.0.2.71", key }, "the saved key stays");
  assert.match(String(buildEsphome({ name: "A", host: "192.0.2.70", key: "short" })), /ends with =/);
  assert.match(String(buildEsphome({ name: "A", host: "not an address" })), /IP address/);
});

test("what is said to a speaker", () => {
  assert.equal(withoutWakeWord("Hey, Jarvis! Turn on the light.", "Hey Jarvis"), "Turn on the light.");
  assert.equal(withoutWakeWord("Alexa.", "Alexa"), "");
  assert.equal(withoutWakeWord("Alexander is home", "Alexa"), "Alexander is home");
  assert.equal(withoutWakeWord("Turn it off", ""), "Turn it off");
  assert.ok(isQuestion("Which light?") && isQuestion("Ποιο φως;") && !isQuestion("It is 21 degrees."));
  assert.equal(level(Buffer.alloc(1600)), 0);
  assert.ok(Math.abs(level(doneSound(16000)) - 0.05) < 0.05);
  const file = wav(doneSound(24000), 24000);
  assert.deepEqual([file.toString("latin1", 0, 4), file.readUInt32LE(24), file.length - 44], ["RIFF", 24000, file.readUInt32LE(40)]);
  const id = keepSound("audio/wav", file);
  assert.equal(soundOf(id)?.data, file);
  assert.equal(soundOf("no"), null);
});

test("a speaker's question ends by itself when it is quiet, and a stop drops it", () => {
  const steps: number[] = [], s = satellite({ id: "t", name: "Speaker", step: e => steps.push(e), stream: null, address: () => "", told: () => {} });
  const loud = Buffer.alloc(3200), still = Buffer.alloc(3200);
  for (let n = 0; n < loud.length; n += 2) loud.writeInt16LE(Math.round(6000 * Math.sin(n / 5)), n);
  s.start("Alexa");
  for (let n = 0; n < 10; n++) s.audio(loud, false);
  for (let n = 0; n < 20; n++) s.audio(still, false);
  assert.deepEqual(steps, [STEP.begin, STEP.listen], "two seconds may be a pause to think");
  for (let n = 0; n < 5; n++) s.audio(still, false);
  assert.deepEqual(steps, [STEP.begin, STEP.listen, STEP.quiet]);
  s.stop();
  assert.ok(!s.busy());
  steps.length = 0;
  s.start("");
  for (let n = 0; n < 95; n++) s.audio(still, false);
  assert.deepEqual(steps, [STEP.begin, STEP.listen, STEP.error, STEP.over], "nobody said anything");
});
