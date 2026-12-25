// Whether a request comes from the internal network. Only for what may be seen there without signing in: when it isn't
// certain, it isn't internal.
import { readFileSync } from "fs";
import http from "http";
import net from "net";
import os from "os";

const INTERNAL = new net.BlockList(), OWN = new net.BlockList();
for (const [address, bits] of [["10.0.0.0", 8], ["172.16.0.0", 12], ["192.168.0.0", 16], ["169.254.0.0", 16]] as const) INTERNAL.addSubnet(address, bits, "ipv4");
for (const [address, bits] of [["fc00::", 7], ["fe80::", 10]] as const) INTERNAL.addSubnet(address, bits, "ipv6");
OWN.addSubnet("127.0.0.0", 8, "ipv4");
OWN.addAddress("::1", "ipv6");

const plain = (address: string) => address.trim().replace(/^\[|\]$/g, "").replace(/^::ffff:(?=\d+\.)/i, "").replace(/%.*$/, "");
const within = (list: net.BlockList, address: string) => { const v = net.isIP(address); return v > 0 && list.check(address, v === 6 ? "ipv6" : "ipv4"); };

// The gateway's address: a Docker network or a router that hides where a visitor comes from shows its own instead
function gateways(): string[] {
  try {
    return readFileSync("/proc/net/route", "utf8").split("\n").slice(1).map(l => l.split("\t")).filter(f => f[1] === "00000000" && f[2])
      .map(f => f[2].match(/../g)!.reverse().map(x => parseInt(x, 16)).join("."));
  } catch { return []; }
}

// Headers in which proxies and tunnels say who is behind them
const BEHIND = ["x-forwarded-for", "x-real-ip", "cf-connecting-ip", "cf-connecting-ipv6", "true-client-ip"];
const PEER = "x-tiberius-peer";

// Every request is marked with the address its connection really comes from, over anything the visitor sent: Next.js
// only passes on X-Forwarded-For, which a visitor can write as they like
export function markPeers() {
  const server = http.Server.prototype as typeof http.Server.prototype & { __peers?: boolean };
  if (server.__peers) return;
  server.__peers = true;
  const emit = server.emit as (event: string, ...args: unknown[]) => boolean;
  server.emit = function (this: http.Server, event: string, ...args: unknown[]) {
    if (event === "request") { const req = args[0] as http.IncomingMessage; req.headers[PEER] = req.socket.remoteAddress ?? ""; }
    return emit.call(this, event, ...args);
  } as typeof server.emit;
}

// The address a request's connection comes from when that is out on the internet: no proxy of this network is in between,
// so what the request says about itself (X-Forwarded-For) is only the visitor's word. null: a proxy may be, or it isn't known
export function outsidePeer(headers: { get(name: string): string | null }): string | null {
  const peer = plain(headers.get(PEER) ?? "");
  return net.isIP(peer) && !within(OWN, peer) && !within(INTERNAL, peer) ? peer : null;
}

// The connection's own address and every address a proxy names must be internal; this machine's own (a proxy or tunnel
// here) counts only when it says who is behind it
export function visitor(headers: { get(name: string): string | null }): { address: string; internal: boolean } {
  const peer = plain(headers.get(PEER) ?? "");
  const named = BEHIND.flatMap(h => headers.get(h)?.split(",") ?? []);
  // The same in RFC 7239's header: for=192.0.2.1, for="[2001:db8::1]:4711"
  const forwarded = [...(headers.get("forwarded") ?? "").matchAll(/for=("[^"]*"|[^;,\s]*)/gi)].map(m => m[1].replace(/"/g, "").replace(/^(\[[^\]]*\]|[\d.]+):\d+$/, "$1"));
  const behind = [...forwarded, ...named].map(plain).filter(Boolean);
  const others = [peer, ...behind].filter(a => !within(OWN, a)), gate = gateways();
  return {
    address: headers.get("cf-connecting-ip") ?? behind.at(-1) ?? peer,
    internal: !!peer && others.length > 0 && others.every(a => within(INTERNAL, a) && !gate.includes(a)),
  };
}

// Whether Tiberius was opened at an address of the internal network: a private IP address, or a name only a home network
// knows. Every host a proxy names must be one
const LOCAL_NAME = /^[^.]+$|\.(local|localdomain|lan|home|internal|intranet|home\.arpa)$/;
export function isLocalAddress(headers: { get(name: string): string | null }): boolean {
  const hosts = ["host", "x-forwarded-host"].flatMap(h => headers.get(h)?.split(",") ?? []).map(h => plain(h.trim().toLowerCase().replace(/:\d+$/, "")));
  return hosts.length > 0 && hosts.every(h => net.isIP(h) ? within(INTERNAL, h) || within(OWN, h) : LOCAL_NAME.test(h));
}

// Tiberius's address on the internal network
export function internalAddress(): string | null {
  const found = Object.entries(os.networkInterfaces()).filter(([name]) => !/^(docker|br-|veth|virbr|tailscale|wg|tun)/.test(name))
    .flatMap(([, list]) => list ?? []).find(a => a.family === "IPv4" && !a.internal && within(INTERNAL, a.address) && !a.address.startsWith("169.254."));
  return found ? `http://${found.address}:${process.env.PORT ?? 8028}` : null;
}
