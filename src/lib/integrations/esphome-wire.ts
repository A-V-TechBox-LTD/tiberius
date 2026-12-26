import crypto from "crypto";

// How ESPHome devices talk (their "native API", TCP 6053): messages in protobuf, each in a frame, the frames encrypted
// with Noise (NNpsk0, X25519, ChaCha20-Poly1305, SHA-256) and a key both sides have. The numbers of the messages and
// their fields are ESPHome's (api.proto). Nothing here knows about sockets, so all of it can be tested by itself

// ---- Protobuf, as much of it as is needed ----

export type Value = string | number | boolean | Buffer | { float: number } | { fixed: number } | Fields | (string | Fields)[];
export interface Fields { [field: number]: Value | undefined }

function varint(n: number): Buffer {
  const out: number[] = [];
  let v = BigInt.asUintN(64, BigInt(Math.trunc(n)));   // a negative number takes ten bytes
  do { const b = Number(v & BigInt(127)); v >>= BigInt(7); out.push(v ? b | 128 : b); } while (v);
  return Buffer.from(out);
}
const isPlain = (v: object, key: "float" | "fixed"): boolean => key in v;

export function encode(fields: Fields): Buffer {
  const parts: Buffer[] = [];
  const bytes = (field: number, b: Buffer) => parts.push(varint(field << 3 | 2), varint(b.length), b);
  const one = (field: number, v: Value) => {
    if (typeof v === "number" || typeof v === "boolean") parts.push(varint(field << 3), varint(Number(v)));
    else if (typeof v === "string") bytes(field, Buffer.from(v));
    else if (Buffer.isBuffer(v)) bytes(field, v);
    else if (Array.isArray(v)) v.forEach(x => one(field, x));
    else if (isPlain(v, "float") || isPlain(v, "fixed")) {
      const b = Buffer.alloc(4);
      if ("float" in v) b.writeFloatLE(v.float as number); else b.writeUInt32LE((v as { fixed: number }).fixed);
      parts.push(varint(field << 3 | 5), b);
    } else bytes(field, encode(v as Fields));
  };
  for (const [field, v] of Object.entries(fields)) if (v !== undefined) one(Number(field), v);
  return Buffer.concat(parts);
}

// A message as it came: what a field is, is up to who reads it. A field that isn't there is its empty value, as in protobuf
export class Message {
  private readonly fields = new Map<number, (number | Buffer)[]>();
  constructor(data: Buffer) {
    let at = 0;
    const next = () => {
      let v = BigInt(0), shift = BigInt(0);
      for (;;) {
        if (at >= data.length || shift > BigInt(63)) throw new Error("The device sent a message that can't be read");
        const b = data[at++];
        v |= BigInt(b & 127) << shift;
        if (b < 128) return Number(BigInt.asIntN(64, v));
        shift += BigInt(7);
      }
    };
    const take = (n: number) => { if (n < 0 || at + n > data.length) throw new Error("The device sent a message that can't be read"); at += n; return data.subarray(at - n, at); };
    while (at < data.length) {
      const tag = next(), field = tag >>> 3, kind = tag & 7;
      const v = kind === 0 ? next() : kind === 2 ? take(next()) : kind === 5 ? take(4) : kind === 1 ? take(8) : null;
      if (v === null) throw new Error("The device sent a message that can't be read");
      this.fields.set(field, [...this.fields.get(field) ?? [], v]);
    }
  }
  private last(field: number) { return this.fields.get(field)?.at(-1); }
  num(field: number): number { const v = this.last(field); return typeof v === "number" ? v : v?.length === 4 ? v.readUInt32LE() : 0; }   // also fixed32
  float(field: number): number { const v = this.last(field); return Buffer.isBuffer(v) && v.length === 4 ? v.readFloatLE() : 0; }
  bool(field: number): boolean { return this.num(field) !== 0; }
  bytes(field: number): Buffer { const v = this.last(field); return Buffer.isBuffer(v) ? v : Buffer.alloc(0); }
  text(field: number): string { return this.bytes(field).toString("utf8"); }
  texts(field: number): string[] { return (this.fields.get(field) ?? []).filter(Buffer.isBuffer).map(b => b.toString("utf8")); }
  messages(field: number): Message[] { return (this.fields.get(field) ?? []).filter(Buffer.isBuffer).map(b => new Message(b)); }
  // A list of numbers comes one by one or packed together
  nums(field: number): number[] {
    return (this.fields.get(field) ?? []).flatMap(v => {
      if (typeof v === "number") return [v];
      const out: number[] = [];
      for (let n = 0, x = 0, s = 0; n < v.length; n++) { x += (v[n] & 127) * 2 ** s; s += 7; if (v[n] < 128) { out.push(x); x = 0; s = 0; } }
      return out;
    });
  }
}

// ---- Noise ----

const NAME = "Noise_NNpsk0_25519_ChaChaPoly_SHA256";   // 36 letters: more than a hash, so it is hashed
const PROLOGUE = Buffer.from("NoiseAPIInit\0\0");
const TAG = 16;
const sha = (...parts: Buffer[]) => crypto.createHash("sha256").update(Buffer.concat(parts)).digest();
const mac = (key: Buffer, data: Buffer) => crypto.createHmac("sha256", key).update(data).digest();

class Cipher {
  private n = 0;
  constructor(private readonly key: Buffer) {}
  private nonce() { const b = Buffer.alloc(12); b.writeBigUInt64LE(BigInt(this.n++), 4); return b; }
  seal(data: Buffer, about: Buffer = Buffer.alloc(0)): Buffer {
    const c = crypto.createCipheriv("chacha20-poly1305", this.key, this.nonce(), { authTagLength: TAG });
    c.setAAD(about, { plaintextLength: data.length });
    return Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
  }
  open(data: Buffer, about: Buffer = Buffer.alloc(0)): Buffer {
    if (data.length < TAG) throw new Error("too short");
    const d = crypto.createDecipheriv("chacha20-poly1305", this.key, this.nonce(), { authTagLength: TAG }), text = data.subarray(0, -TAG);
    d.setAAD(about, { plaintextLength: text.length });
    d.setAuthTag(data.subarray(-TAG));
    return Buffer.concat([d.update(text), d.final()]);
  }
}

const X25519 = Buffer.from("302a300506032b656e032100", "hex");   // what comes before the 32 bytes of a public key (DER)
const publicKey = (raw: Buffer) => crypto.createPublicKey({ key: Buffer.concat([X25519, raw]), format: "der", type: "spki" });

// Both sides of the handshake: Tiberius begins it; the device's side is for the tests
export class Handshake {
  private chain: Buffer = sha(Buffer.from(NAME));
  private hash: Buffer = sha(this.chain, PROLOGUE);
  private cipher: Cipher | null = null;
  private readonly own = crypto.generateKeyPairSync("x25519");
  private readonly ownRaw = this.own.publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  constructor(private readonly psk: Buffer) {}
  private mix(input: Buffer) { const t = mac(this.chain, input); this.chain = mac(t, Buffer.from([1])); this.cipher = new Cipher(mac(t, Buffer.concat([this.chain, Buffer.from([2])]))); }
  private seen(data: Buffer) { this.hash = sha(this.hash, data); }
  private usePsk() {
    const t = mac(this.chain, this.psk);
    this.chain = mac(t, Buffer.from([1]));
    const h = mac(t, Buffer.concat([this.chain, Buffer.from([2])]));
    this.cipher = new Cipher(mac(t, Buffer.concat([h, Buffer.from([3])])));
    this.seen(h);
  }
  private publicPart(raw: Buffer) { this.seen(raw); this.mix(raw); }
  private shared(theirs: Buffer) { this.mix(crypto.diffieHellman({ privateKey: this.own.privateKey, publicKey: publicKey(theirs) })); }
  private sealed() { const c = this.cipher!.seal(Buffer.alloc(0), this.hash); this.seen(c); return c; }
  private opened(c: Buffer) { this.cipher!.open(c, this.hash); this.seen(c); }
  private split() { const t = mac(this.chain, Buffer.alloc(0)), a = mac(t, Buffer.from([1])); return [new Cipher(a), new Cipher(mac(t, Buffer.concat([a, Buffer.from([2])])))]; }

  begin(): Buffer { this.usePsk(); this.publicPart(this.ownRaw); return Buffer.concat([this.ownRaw, this.sealed()]); }
  finish(answer: Buffer) { const e = answer.subarray(0, 32); this.publicPart(e); this.shared(e); this.opened(answer.subarray(32)); const [send, receive] = this.split(); return { send, receive }; }
  answer(first: Buffer) {
    const e = first.subarray(0, 32);
    this.usePsk(); this.publicPart(e); this.opened(first.subarray(32));
    this.publicPart(this.ownRaw); this.shared(e);
    const message = Buffer.concat([this.ownRaw, this.sealed()]), [receive, send] = this.split();
    return { message, send, receive };
  }
}

// ---- Frames ----

export class WrongKey extends Error {}

const frame = (data: Buffer) => { const head = Buffer.from([1, 0, 0]); head.writeUInt16BE(data.length, 1); return Buffer.concat([head, data]); };
const HELLO = frame(Buffer.alloc(0));
const LARGEST = 1024 * 1024;

// The key as it is typed: 32 bytes in base64
export function keyOf(text: string): Buffer | null {
  const b = /^[A-Za-z0-9+/]{43}=$/.test(text) ? Buffer.from(text, "base64") : null;
  return b?.length === 32 ? b : null;
}

// Tiberius's end of one connection: what to send first, what came in, and what goes out. key null: not encrypted
export class Wire {
  private got = Buffer.alloc(0);
  private readonly shake: Handshake | null;
  private step: "hello" | "handshake" | "open";
  private ciphers: { send: Cipher; receive: Cipher } | null = null;
  constructor(key: Buffer | null) { this.shake = key ? new Handshake(key) : null; this.step = key ? "hello" : "open"; }

  // Sent as soon as it is connected
  first(): Buffer { return this.shake ? Buffer.concat([HELLO, frame(Buffer.concat([Buffer.from([0]), this.shake.begin()]))]) : Buffer.alloc(0); }
  get ready() { return this.step === "open"; }

  pack(type: number, body: Buffer): Buffer {
    if (!this.ciphers) return Buffer.concat([Buffer.from([0]), varint(body.length), varint(type), body]);
    const head = Buffer.alloc(4);
    head.writeUInt16BE(type, 0);
    head.writeUInt16BE(body.length, 2);
    return frame(this.ciphers.send.seal(Buffer.concat([head, body])));
  }

  // The messages in what came, as far as they are complete
  take(data: Buffer): { type: number; body: Buffer }[] {
    this.got = Buffer.concat([this.got, data]);
    const out: { type: number; body: Buffer }[] = [];
    while (this.got.length) {
      if (this.got[0] === 0 && this.shake) throw new WrongKey("This device isn't encrypted: add it without an encryption key");
      if (this.got[0] === 1 && !this.shake) throw new WrongKey("This device is encrypted: enter its encryption key");
      if (this.got[0] > 1) throw new Error("This isn't an ESPHome device");
      const whole = this.shake ? this.secret() : this.plain();
      if (!whole) break;
      if (whole !== true) out.push(whole);
    }
    return out;
  }

  private plain() {
    let at = 1;
    const next = () => { for (let v = 0, s = 0; at < this.got.length; s += 7) { const b = this.got[at++]; v += (b & 127) * 2 ** s; if (b < 128) return v; if (s > 28) throw new Error("This isn't an ESPHome device"); } return null; };
    const size = next(), type = size === null ? null : next();
    if (size !== null && size > LARGEST) throw new Error("This isn't an ESPHome device");
    if (size === null || type === null || this.got.length < at + size) return null;
    const body = this.got.subarray(at, at + size);
    this.got = this.got.subarray(at + size);
    return { type, body };
  }

  private secret(): { type: number; body: Buffer } | true | null {
    if (this.got.length < 3) return null;
    const size = this.got.readUInt16BE(1);
    if (this.got.length < 3 + size) return null;
    const data = this.got.subarray(3, 3 + size);
    this.got = this.got.subarray(3 + size);
    if (this.step === "hello") {
      if (data[0] !== 1) throw new Error("This device asks for an encryption Tiberius doesn't know");
      this.step = "handshake";
      return true;
    }
    if (this.step === "handshake") {
      if (data[0] !== 0) {
        const why = data.subarray(1).toString("utf8");
        throw /mac|handshake/i.test(why) ? new WrongKey("The encryption key isn't this device's") : new Error(`The device refused the connection (${why.slice(0, 100)})`);
      }
      try { this.ciphers = this.shake!.finish(data.subarray(1)); } catch { throw new WrongKey("The encryption key isn't this device's"); }
      this.step = "open";
      return true;
    }
    const open = this.ciphers!.receive.open(data);
    if (open.length < 4) throw new Error("The device sent a message that can't be read");
    return { type: open.readUInt16BE(0), body: open.subarray(4, 4 + open.readUInt16BE(2)) };
  }
}
