// The microphone, in the browser: records until it is quiet again, and plays what comes back
import { MAX_SECONDS } from "@/lib/voice/types";

const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];
const QUIET_AFTER = 1100, NOTHING_AFTER = 7000;   // ms: silence that ends what is said, and that means nothing was said

// iPhone: recording and playing are two kinds of sound to it; as "playback" an answer is also heard with the ringer off
const soundFor = (type: "play-and-record" | "playback" | "auto") => { const s = (navigator as { audioSession?: { type: string } }).audioSession; if (s) try { s.type = type; } catch { /* not this one */ } };

export interface Recording { stop: () => void; cancel: () => void; sound: Promise<Blob | null> }   // sound: null: nobody said anything, or it was cancelled

// Is someone speaking? Told from the loudness (0 to 1) every 50 ms, against how loud the room is by itself
export function listener() {
  let room = 0.01, loud = 0, spoke = false, last = 0;
  return (level: number, at: number): "waiting" | "speaking" | "done" | "nothing" => {
    const speaking = level > Math.max(0.012, room * 2.5);
    if (speaking) { loud++; last = at; if (loud >= 3) spoke = true; room *= 1.004; }   // a noise that stays is the room, not somebody
    else { loud = 0; room = room * 0.95 + level * 0.05; }
    if (spoke) return at - last > QUIET_AFTER ? "done" : "speaking";
    return at > NOTHING_AFTER ? "nothing" : "waiting";
  };
}

// Why the microphone can't be used, in words
export function micProblem(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  if (name === "NotAllowedError") return "Tiberius may not use the microphone. Allow it in the browser's settings for this site";
  if (name === "NotFoundError") return "No microphone was found";
  if (name === "NotReadableError") return "Another app is using the microphone";
  return "The microphone didn't start";
}

export async function record(context: AudioContext, onLevel: (level: number) => void): Promise<Recording> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("The microphone works only at Tiberius's HTTPS address");
  soundFor("play-and-record");
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  const type = FORMATS.find(f => MediaRecorder.isTypeSupported(f)), recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48_000 } : undefined);
  const parts: Blob[] = [], from = context.createMediaStreamSource(stream), meter = context.createAnalyser(), wave = new Float32Array(1024), hears = listener(), began = performance.now();
  meter.fftSize = 1024;
  from.connect(meter);
  let keep = true;
  const end = (kept: boolean) => { if (recorder.state === "inactive") return; keep = kept; recorder.stop(); };
  const look = setInterval(() => {
    meter.getFloatTimeDomainData(wave);
    const level = Math.sqrt(wave.reduce((n, v) => n + v * v, 0) / wave.length), at = performance.now() - began, now = hears(level, at);
    onLevel(Math.min(1, level * 8));
    if (now === "nothing") end(false); else if (now === "done" || at > MAX_SECONDS * 1000) end(true);
  }, 50);
  const sound = new Promise<Blob | null>(done => {
    recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
    recorder.onstop = () => {
      clearInterval(look);
      from.disconnect();
      stream.getTracks().forEach(t => t.stop());   // the microphone's light goes off
      onLevel(0);
      done(keep && parts.length ? new Blob(parts, { type: recorder.mimeType }) : null);
    };
  });
  stream.getAudioTracks()[0].addEventListener("ended", () => end(true));   // unplugged, or a call came in
  recorder.start();
  return { stop: () => end(true), cancel: () => end(false), sound };
}

// ---- What is heard back ----

const NOTES = { done: [[660, 0], [990, 0.11]], ask: [[784, 0]], failed: [[330, 0], [247, 0.14]] } as const;
export function chime(context: AudioContext, kind: keyof typeof NOTES) {
  soundFor("playback");
  context.resume().catch(() => {});
  for (const [pitch, after] of NOTES[kind]) {
    const t = context.currentTime + 0.02 + after, tone = context.createOscillator(), volume = context.createGain();
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0, t);
    volume.gain.linearRampToValueAtTime(0.18, t + 0.015);
    volume.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    tone.connect(volume).connect(context.destination);
    tone.start(t);
    tone.stop(t + 0.32);
  }
}

// Answers with a way to stop it
export async function play(context: AudioContext, mp3: string): Promise<() => void> {
  soundFor("playback");
  await context.resume();
  const bytes = Uint8Array.from(atob(mp3), c => c.charCodeAt(0)), from = context.createBufferSource();
  from.buffer = await context.decodeAudioData(bytes.buffer);
  from.connect(context.destination);
  from.start();
  return () => { try { from.stop(); } catch { /* over */ } };
}

// The iPhone's other sounds (music in another app) may go on
export const soundOver = () => soundFor("auto");
