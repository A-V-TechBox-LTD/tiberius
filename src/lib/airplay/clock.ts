import { randomBytes } from "crypto";
import { PtpEngine } from "@sonn-audio/node-airplay";

// The clock HomePods play by (PTP, UDP 319 and 320): one for the whole server, whatever number of speakers. A HomePod
// that follows it asks it the time over and over; one that never asks can't reach it, and stays silent

interface Clock { id: Buffer; engine: PtpEngine | null; starting: Promise<PtpEngine> | null; users: Map<string, number>; asked: Map<string, number> }
const g: Clock = ((globalThis as { __tiberiusClock?: Clock }).__tiberiusClock ??= { id: randomBytes(8), engine: null, starting: null, users: new Map(), asked: new Map() });

export const clockId = () => g.id;
export const askedTheTime = (ip: string, since: number) => (g.asked.get(ip) ?? 0) >= since;

export async function joinClock(ip: string): Promise<{ engine: PtpEngine; release: () => void }> {
  g.users.set(ip, (g.users.get(ip) ?? 0) + 1);
  const release = () => {
    const n = (g.users.get(ip) ?? 1) - 1;
    if (n > 0) { g.users.set(ip, n); return; }
    g.users.delete(ip);
    g.engine?.removePeer(ip);
    if (!g.users.size) { g.engine?.stop(); g.engine = null; }
  };
  try {
    if (!g.engine) g.starting ??= (async () => {
      const engine = new PtpEngine({ clockId: g.id.readBigUInt64BE(), peers: [], onLog: () => {} });
      const answer = engine["onEvent"].bind(engine);
      engine["onEvent"] = (msg: Buffer, from: { address: string; port: number }) => { g.asked.set(from.address, Date.now()); answer(msg, from); };
      try { await engine.start(); }
      catch (err) { engine.stop(); throw new Error(`The clock HomePods play by couldn't start (UDP ports 319 and 320): ${(err as Error).message}`); }
      return g.engine = engine;
    })().finally(() => { g.starting = null; });
    const engine = g.engine ?? await g.starting!;
    engine.addPeer(ip);
    return { engine, release };
  } catch (err) { release(); throw err; }
}
