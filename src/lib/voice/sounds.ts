import crypto from "crypto";
import { shared } from "@/lib/shared";

// Sound for speakers that fetch it by an address (satellite.ts). They can't sign in, so the address is a secret: long,
// random, and gone after a minute or two
const KEPT = 2 * 60_000;
interface Sound { type: string; data: Buffer; until: number }
const kept = shared("voice sounds", () => new Map<string, Sound>());

export function keepSound(type: string, data: Buffer): string {
  const now = Date.now(), id = crypto.randomBytes(24).toString("base64url");
  for (const [k, s] of kept) if (s.until < now) kept.delete(k);
  kept.set(id, { type, data, until: now + KEPT });
  return id;
}
export const soundOf = (id: string) => { const s = kept.get(id); return s && s.until > Date.now() ? s : null; };

// 16-bit mono sound as a file
export function wav(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// "Done": the two notes the microphone button plays too (components/voice/record.ts)
export function doneSound(rate: number): Buffer {
  const pcm = Buffer.alloc(Math.round(rate * 0.55) * 2);
  for (let n = 0; n < pcm.length / 2; n++) {
    const v = [[660, 0.03], [990, 0.14]].reduce((sum, [pitch, from]) => {
      const t = n / rate - from;
      return t < 0 ? sum : sum + Math.sin(2 * Math.PI * pitch * t) * 0.25 * Math.min(1, t / 0.015) * Math.exp(-t * 14);
    }, 0);
    pcm.writeInt16LE(Math.round(v * 32767), n * 2);
  }
  return pcm;
}
