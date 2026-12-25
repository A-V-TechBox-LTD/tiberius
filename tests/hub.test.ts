import assert from "node:assert/strict";
import { test } from "node:test";
import { configureHub, forget, publish, restart, startHub, watch } from "@/lib/integrations/hub";
import type { IntegrationDevices } from "@/lib/integrations/types";

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

test("an integration restarted while it is read is asked at its own pace, not without end", async () => {
  let reads = 0, slow = true;
  configureHub(async () => {
    reads++;
    const since = Date.now();
    await wait(slow ? 600 : 5);
    return publish({ integration: { id: 1, number: 1, name: "x" }, devices: [{ id: "d", name: "d", online: true, controls: [], readings: [] }] } as unknown as IntegrationDevices, since);
  }, async () => ({ provider: "shelly", sources: [] }) as never);
  const unwatch = watch("test", [1]);
  await startHub([1]);
  await wait(200);
  restart(1);
  await wait(1500);
  slow = false; reads = 0;
  await wait(4000);
  unwatch(); forget(1);
  assert.ok(reads <= 1, `${reads} reads in 4 s`);
});
