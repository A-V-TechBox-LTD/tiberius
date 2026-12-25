import { createHash, hkdfSync, randomBytes, timingSafeEqual } from "crypto";
import net from "net";
import { HapSession, RtspConnection, buildBinaryPlist, parseBinaryPlist, type PlistInput, type PlistValue } from "@sonn-audio/node-airplay";

// An encrypted AirPlay 2 connection to a HomePod. @sonn-audio/node-airplay has the framing, the property lists and the
// audio path; the pairing is done here because the remote-control and event channels need the whole 64-byte pairing key,
// which the library keeps to itself. "Transient" pairing: a HomePod takes it without a code or anything stored.

export type Dict = { [key: string]: PlistValue };
export const PORT = 7000;
export const PLIST = "application/x-apple-binary-plist";
const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && !Array.isArray(v) && !Buffer.isBuffer(v) && !(v instanceof Date);
export const dict = (v: unknown): Dict => isDict(v) ? v : {};
export const plistOf = (body: Buffer): Dict => { try { return dict(parseBinaryPlist(body)); } catch { return {}; } };

export const hkdf = (secret: Buffer, salt: string, info: string) => Buffer.from(hkdfSync("sha512", secret, Buffer.from(salt), Buffer.from(info), 32));

// ---- Pairing: SRP-6a (RFC 5054, 3072-bit group, SHA-512) as HomeKit uses it ----

const N = BigInt("0x" +
  "FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F1437" +
  "4FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF05" +
  "98DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3B" +
  "E39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AAAC42DAD33170D04507A33" +
  "A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864" +
  "D87602733EC86A64521F2B18177B200CBBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF");
const G = 5n;
const sha512 = (...parts: Buffer[]) => { const h = createHash("sha512"); for (const p of parts) h.update(p); return h.digest(); };
const big = (b: Buffer) => BigInt(`0x${b.toString("hex") || "0"}`);
const bytes = (v: bigint) => { const h = v.toString(16); return Buffer.from(h.length % 2 ? `0${h}` : h, "hex"); };
const padded = (v: bigint) => { const b = bytes(v); return Buffer.concat([Buffer.alloc(384 - b.length), b]); };
function modPow(base: bigint, exp: bigint) {
  let r = 1n, b = base % N;
  for (let e = exp; e > 0n; e >>= 1n) { if (e & 1n) r = r * b % N; b = b * b % N; }
  return r;
}

// Our side of the exchange: A and the proof to send, the proof to expect back and the session key. The values hashed
// into the proofs are minimal-length, those hashed into k and u padded to the modulus: both as the HomePod does it
function srp(salt: Buffer, serverKey: Buffer, pin: string) {
  const B = big(serverKey);
  if (B % N === 0n) throw new Error("the HomePod sent an invalid pairing key");
  const a = big(randomBytes(32)), A = modPow(G, a);
  const k = big(sha512(padded(N), padded(G))), u = big(sha512(padded(A), padded(B)));
  const user = Buffer.from("Pair-Setup"), x = big(sha512(salt, sha512(Buffer.from(`Pair-Setup:${pin}`))));
  const S = modPow(((B - k * modPow(G, x)) % N + N) % N, a + u * x);
  const key = sha512(bytes(S)), hn = sha512(bytes(N)), hg = sha512(bytes(G));
  const proof = sha512(Buffer.from(hn.map((v, n) => v ^ hg[n])), sha512(user), salt, bytes(A), bytes(B), key);
  return { publicKey: bytes(A), proof, expected: sha512(bytes(A), proof, key), key };
}

const TLV = { method: 0, salt: 2, publicKey: 3, proof: 4, state: 6, error: 7, flags: 0x13 };
function tlv(items: [number, Buffer][]) {
  const out: Buffer[] = [];
  for (const [type, value] of items) for (let at = 0; at === 0 || at < value.length; at += 255) {
    const part = value.subarray(at, at + 255);
    out.push(Buffer.from([type, part.length]), part);
  }
  return Buffer.concat(out);
}
function readTlv(data: Buffer) {
  const out = new Map<number, Buffer>();
  for (let at = 0; at + 2 <= data.length; at += 2 + data[at + 1]) out.set(data[at], Buffer.concat([out.get(data[at]) ?? Buffer.alloc(0), data.subarray(at + 2, at + 2 + data[at + 1])]));
  return out;
}

async function pair(rtsp: RtspConnection): Promise<Buffer> {
  const step = async (body: Buffer) => {
    const res = await rtsp.request("POST", { uri: "/pair-setup", headers: { "X-Apple-HKP": "4" }, contentType: "application/octet-stream", body });
    const answer = readTlv(res.body);
    // 470, or an authentication error: "Allow Speaker Access" is limited to the people sharing the home, or a password is set
    if (res.status !== 200 || answer.has(TLV.error)) {
      throw new Error("The HomePod refused the connection. In the Home app: Home Settings → Speakers & TV → Allow Speaker Access: Anyone on the Same Network, with no password");
    }
    return answer;
  };
  const m2 = await step(tlv([[TLV.state, Buffer.from([1])], [TLV.method, Buffer.from([0])], [TLV.flags, Buffer.from([0x10])]]));
  const salt = m2.get(TLV.salt), serverKey = m2.get(TLV.publicKey);
  if (!salt || !serverKey) throw new Error("the HomePod's pairing answer was incomplete");
  const s = srp(salt, serverKey, "3939");
  const m4 = await step(tlv([[TLV.state, Buffer.from([3])], [TLV.publicKey, s.publicKey], [TLV.proof, s.proof]]));
  const proof = m4.get(TLV.proof);
  if (!proof || proof.length !== s.expected.length || !timingSafeEqual(proof, s.expected)) throw new Error("the HomePod's pairing proof didn't match");
  return s.key;
}

// ---- The connection ----

// What the speaker tells anyone who asks, before pairing: name, model, id
export async function speakerInfo(host: string, timeout = 3000): Promise<Dict> {
  const rtsp = new RtspConnection(host, PORT, "0");
  await rtsp.connect(timeout);
  try { return plistOf((await rtsp.request("GET", { uri: "/info", timeoutMs: timeout })).body); }
  finally { rtsp.close(); }
}

export interface AirPlaySession {
  rtsp: RtspConnection;
  key: Buffer;                                            // the 64-byte pairing key
  url: string;                                            // rtsp://<our address>/<session>: the target of every request
  localAddress: string;
  setup(body: Dict | { [key: string]: PlistInput }): Promise<Dict>;
  openEvents(port: number, onCommand?: (command: Dict) => void): Promise<void>;
  keepAlive(): void;
  onClose(fn: (reason: string) => void): void;
  close(): void;
}

// A channel of its own next to the control connection (events, remote control), encrypted with keys derived from the pairing
export function openChannel(host: string, port: number, hap: HapSession, onData: (plain: Buffer) => void, onClose: (reason: string) => void): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const s = net.connect({ host, port });
    s.setTimeout(5000, () => s.destroy(new Error("no answer")));
    s.once("connect", () => { s.setTimeout(0); s.setNoDelay(true); resolve(s); });
    s.on("data", d => {
      try { const plain = hap.decrypt(d); if (plain.length) onData(plain); }
      catch { s.destroy(new Error("couldn't be decrypted")); }
    });
    s.on("error", err => { reject(err); onClose(err.message); });
    s.on("close", () => onClose("closed by the speaker"));
  });
}

export async function openSession(host: string): Promise<AirPlaySession> {
  const id = String(randomBytes(4).readUInt32BE(0));
  const closers: (() => void)[] = [], listeners: ((reason: string) => void)[] = [];
  let closed = false;
  // What ends with the session; it may have ended while this was being opened
  const atEnd = (fn: () => void) => { if (closed) fn(); else closers.push(fn); };
  const lost = (reason: string) => {
    if (closed) return;
    session.close();
    for (const fn of listeners) fn(reason);
  };
  const rtsp = new RtspConnection(host, PORT, id, lost);
  const session: AirPlaySession = {
    rtsp, key: Buffer.alloc(0), url: "", localAddress: "",
    async setup(body) {
      const res = await rtsp.request("SETUP", { uri: session.url, contentType: PLIST, body: buildBinaryPlist(body as PlistInput) });
      if (res.status !== 200) throw new Error(`The HomePod refused the session (${res.status})`);
      return plistOf(res.body);
    },
    // The speaker's requests to us: each one is answered, or it ends the session
    async openEvents(port, onCommand) {
      const hap = new HapSession(hkdf(session.key, "Events-Salt", "Events-Read-Encryption-Key"), hkdf(session.key, "Events-Salt", "Events-Write-Encryption-Key"), session.key);
      let buffer = Buffer.alloc(0);
      const socket = await openChannel(host, port, hap, plain => {
        buffer = Buffer.concat([buffer, plain]);
        for (;;) {
          const end = buffer.indexOf("\r\n\r\n");
          if (end < 0) return;
          const head = buffer.subarray(0, end).toString("latin1");
          const length = Number(/^content-length:\s*(\d+)/im.exec(head)?.[1] ?? 0);
          if (buffer.length < end + 4 + length) return;
          const body = buffer.subarray(end + 4, end + 4 + length);
          buffer = Buffer.from(buffer.subarray(end + 4 + length));
          const cseq = /^cseq:\s*(\d+)/im.exec(head)?.[1];
          socket.write(hap.encrypt(Buffer.from(`RTSP/1.0 200 OK\r\nContent-Length: 0\r\nAudio-Latency: 0\r\n${cseq ? `CSeq: ${cseq}\r\n` : ""}\r\n`)));
          if (length) onCommand?.(plistOf(Buffer.from(body)));
        }
      }, () => {});   // the control connection says when the session is over
      atEnd(() => socket.destroy());
    },
    // A session without this goes quiet after half a minute, with nothing said
    keepAlive() {
      let missed = 0;
      const t = setInterval(() => {
        rtsp.request("POST", { uri: "/feedback", timeoutMs: 6000 }).then(() => { missed = 0; }, () => { if (++missed >= 3) lost("the speaker stopped answering"); });
      }, 2000);
      atEnd(() => clearInterval(t));
    },
    onClose(fn) { listeners.push(fn); },
    close() {
      if (closed) return;
      closed = true;
      for (const fn of closers) fn();
      rtsp.close();
    },
  };
  try {
    await rtsp.connect(5000);
    session.key = await pair(rtsp);
    rtsp.enableEncryption(new HapSession(hkdf(session.key, "Control-Salt", "Control-Write-Encryption-Key"), hkdf(session.key, "Control-Salt", "Control-Read-Encryption-Key"), session.key.subarray(0, 32)));
    session.localAddress = rtsp.localAddress();
    session.url = `rtsp://${session.localAddress}/${id}`;
    return session;
  } catch (err) { session.close(); throw err; }
}
