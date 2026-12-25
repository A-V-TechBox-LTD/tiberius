import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import type { Readable } from "node:stream";

// FFmpeg (bundled with the image) for the camera streams no browser plays as they are

export const START = 18_000;   // a camera asleep takes a while to answer; two tries fit in the player's wait

const safe = (text: string) => text.replace(/[a-z]+:\/\/\S+/gi, "(stream address)");   // it carries the stream's login

export interface Run { child: ChildProcess; out: Readable; log: () => string }

// input: what comes before the output, "-i" included; "-i pipe:0" reads child.stdin
export function ffmpeg(input: string[], output: string[]): Run {
  const piped = input.includes("pipe:0");
  const child = spawn("ffmpeg", ["-hide_banner", "-nostats", ...(piped ? [] : ["-nostdin"]), ...input, "-an", ...output, "pipe:1"], { stdio: [piped ? "pipe" : "ignore", "pipe", "pipe"] });
  child.stdin?.on("error", () => {});   // it ended while more was being written
  let log = "";
  child.stderr!.on("data", (d: Buffer) => { log = (log + d).slice(-8000); });
  return { child, out: child.stdout!, log: () => log };
}

// Waits for the first bytes; anything else is an error with ffmpeg's last words
export async function started(run: Run, signal?: AbortSignal) {
  const { child, out } = run;
  const failed = new Promise<never>((_, reject) => {
    child.once("error", (err: NodeJS.ErrnoException) => reject(new Error(err.code === "ENOENT" ? "ffmpeg is missing from this installation" : err.message)));
    child.once("close", () => reject(new Error(safe(run.log().trim().split("\n").pop() ?? "") || "the stream ended")));
    signal?.addEventListener("abort", () => reject(new Error("closed")), { once: true });
  });
  failed.catch(() => {});
  const timer = setTimeout(() => child.kill("SIGKILL"), START);
  // A stream that ends without a byte is "readable" too
  try { await Promise.race([once(out, "readable").then(() => out.readableLength ? undefined : failed), failed]); }
  catch (err) { child.kill("SIGKILL"); throw err; }
  finally { clearTimeout(timer); }
}

// To H.264, at most 1280 wide, with as little work as possible
export const TO_H264 = ["-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency", "-pix_fmt", "yuv420p", "-g", "50"];
