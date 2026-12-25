import assert from "node:assert/strict";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { forgetMqtt, listMqttDevices, onMqttMessage, topicMatches, wantMqttTopics } from "@/lib/integrations/mqtt";
import type { Integration, MqttConfig } from "@/lib/integrations/store";

interface Packet { cmd: string; messageId?: number; topic?: string; payload?: Buffer; subscriptions?: { topic: string }[] }
const packets = createRequire(createRequire(import.meta.url).resolve("mqtt"))("mqtt-packet") as { parser(): { on(e: "packet", f: (p: Packet) => void): void; parse(b: Buffer): void }; generate(p: object): Buffer };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

// A broker that sends a message once for every subscription it fits, as some do
const filters: string[] = [];
let client: Socket | undefined;
const broker = createServer(socket => {
  client = socket;
  const parser = packets.parser();
  parser.on("packet", p => {
    if (p.cmd === "connect") socket.write(packets.generate({ cmd: "connack", returnCode: 0, sessionPresent: false }));
    if (p.cmd === "subscribe") { filters.push(...p.subscriptions!.map(s => s.topic)); socket.write(packets.generate({ cmd: "suback", messageId: p.messageId, granted: p.subscriptions!.map(() => 0) })); }
  });
  socket.on("data", d => parser.parse(d));
  socket.on("error", () => {});
});
const send = (topic: string, payload: string) => filters.filter(f => topicMatches(f, topic)).forEach(() => client!.write(packets.generate({ cmd: "publish", topic, payload, qos: 0, retain: false, dup: false })));
after(() => { forgetMqtt(1); client?.destroy(); broker.close(); });

test("which topics a subscription fits", () => {
  assert.equal(topicMatches("home/#", "home/door/state"), true);
  assert.equal(topicMatches("home/+/state", "home/door/state"), true);
  assert.equal(topicMatches("home/+", "home/door/state"), false);
});

test("a message sent twice by the broker is heard once, and a wrong topic doesn't stop the others", async () => {
  await new Promise<void>(r => broker.listen(0, "127.0.0.1", r));
  const heard: string[] = [];
  onMqttMessage(m => { heard.push(`${m.topic} ${m.payload}`); });
  wantMqttTopics(new Map([[1, new Set(["home/#", "home/door", "bad/#/topic"])]]));
  await listMqttDevices({ id: 1, name: "Broker" } as Integration, { provider: "mqtt", host: `127.0.0.1:${(broker.address() as AddressInfo).port}`, tls: false, prefix: "homeassistant", username: "", password: "" } as unknown as MqttConfig);
  await wait(200);
  assert.ok(filters.includes("home/#") && filters.includes("home/door"), filters.join());
  assert.ok(!filters.includes("bad/#/topic"));
  send("home/door", "open");
  await wait(200);
  send("home/door", "open");   // said again later: heard again
  send("home/door", "closed");
  await wait(100);
  assert.deepEqual(heard, ["home/door open", "home/door open", "home/door closed"]);
});
