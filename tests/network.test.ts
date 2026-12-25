import assert from "node:assert/strict";
import { test } from "node:test";
import type { NextRequest } from "next/server";
import { getClientIp } from "@/lib/client-ip";
import { shownAddress } from "@/lib/integrations/rtsp";

// x-tiberius-peer: the address the connection comes from, set by the server itself (markPeers)
const from = (peer: string, forwarded?: string) => getClientIp({ headers: new Headers({ "x-tiberius-peer": peer, ...(forwarded ? { "x-forwarded-for": forwarded } : {}) }) } as NextRequest);

test("a proxy on the network says who the visitor is", () => {
  assert.equal(from("192.168.1.2", "198.51.100.7"), "198.51.100.7");
  assert.equal(from("127.0.0.1", "203.0.113.9, 198.51.100.7"), "198.51.100.7");
});

test("a visitor who comes straight from the internet can't give another address", () => {
  assert.equal(from("8.8.8.8", "192.168.1.5"), "8.8.8.8");
  assert.equal(from("::ffff:8.8.8.8", "192.168.1.5"), "8.8.8.8");
});

test("a camera's address is shown without its login", () => {
  assert.equal(shownAddress("rtsp://192.0.2.4/live?user=admin&password=secret&channel=1"), "rtsp://192.0.2.4/live?user=•••&password=•••&channel=1");
  assert.equal(shownAddress("rtsp://192.0.2.4/stream1"), "rtsp://192.0.2.4/stream1");
});
