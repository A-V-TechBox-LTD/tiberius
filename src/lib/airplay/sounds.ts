// Short sounds made here (44.1 kHz, 16-bit, stereo), so a flow or the test button needs no file and no internet

const RATE = 44_100;
interface Note { at: number; hz: number; length: number; level?: number }

// Soft bell tones: the note and two quieter overtones, each fading out
function render(notes: Note[], seconds: number): Buffer {
  const out = Buffer.alloc(Math.round(seconds * RATE) * 4);
  for (let n = 0; n < out.length / 4; n++) {
    let v = 0;
    for (const { at, hz, length, level = 0.4 } of notes) {
      const t = n / RATE - at;
      if (t < 0 || t > length) continue;
      const shape = Math.min(1, t / 0.005) * Math.exp(-4 * t / length) * Math.min(1, (length - t) / 0.02);
      v += level * shape * (Math.sin(2 * Math.PI * hz * t) + 0.35 * Math.sin(4 * Math.PI * hz * t) + 0.12 * Math.sin(6 * Math.PI * hz * t));
    }
    const s = Math.round(Math.max(-1, Math.min(1, v)) * 32_767);
    out.writeInt16LE(s, n * 4);
    out.writeInt16LE(s, n * 4 + 2);
  }
  return out;
}

export const SOUNDS = [
  { key: "test", label: "Test sound", make: () => render([{ at: 0, hz: 523.25, length: 1.2 }, { at: 0.2, hz: 659.25, length: 1.2 }, { at: 0.4, hz: 783.99, length: 1.6 }, { at: 0.6, hz: 1046.5, length: 2 }], 2.7) },
  { key: "doorbell", label: "Doorbell sound", make: () => render([{ at: 0, hz: 659.25, length: 1.6, level: 0.5 }, { at: 0.65, hz: 523.25, length: 2.2, level: 0.5 }], 3) },
  { key: "alert", label: "Alert sound", make: () => render([0, 0.22, 0.44, 1, 1.22, 1.44].map(at => ({ at, hz: 987.77, length: 0.3, level: 0.55 })), 1.9) },
] as const;
