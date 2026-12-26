import assert from "node:assert/strict";
import { test } from "node:test";
import { KINDS, readPrefs } from "@/lib/notifications/kinds";

test("Tiberius tells only what was chosen, whatever is stored", () => {
  assert.deepEqual(KINDS.map(k => k.value), ["offline", "integrations"]);
  for (const stored of [null, "", "{", '{"doors":true}']) assert.deepEqual(readPrefs(stored), { offline: false, integrations: false });
  assert.deepEqual(readPrefs('{"offline":true,"quiet":1}'), { offline: true, integrations: false });
});
