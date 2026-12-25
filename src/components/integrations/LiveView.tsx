"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// Why a camera's picture didn't come, in the server's words
export async function pictureError(res: Response | null): Promise<string> {
  const e = (await res?.json().catch(() => null) as { error?: string } | null)?.error;
  return `No picture: ${e ?? (res ? `the answer came without a reason (HTTP ${res.status})` : "the connection to Tiberius was lost")}`;
}

// Another stream takes over in the same view: its last frame stays until the new one plays
function keepFrame(view: HTMLVideoElement) {
  if (!view.videoWidth) return;
  const canvas = document.createElement("canvas");
  canvas.width = view.videoWidth;
  canvas.height = view.videoHeight;
  canvas.getContext("2d")?.drawImage(view, 0, 0);
  view.poster = canvas.toDataURL("image/jpeg", 0.8);
}

// Fragmented MP4 (Frigate, a camera by its address), as it arrives, played by the browser's own Media Source (on an iPhone: ManagedMediaSource).
// Kept close to now: more than 3 s behind jumps ahead, and what is long past leaves the memory
async function playMp4(view: HTMLVideoElement, url: string, signal: AbortSignal) {
  const Source = (window as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource ?? window.MediaSource;
  if (!Source) throw new Error("no Media Source");
  const res = await fetch(Source.isTypeSupported('video/mp4; codecs="hvc1.1.6.L153.B0"') ? `${url}&hevc=1` : url, { signal, cache: "no-store" });
  const type = res.headers.get("Content-Type") ?? "";
  if (!res.ok || !res.body || !Source.isTypeSupported(type)) { await res.body?.cancel(); throw new Error("not playable"); }
  const source = new Source(), address = URL.createObjectURL(source);
  const opened = new Promise(done => source.addEventListener("sourceopen", done, { once: true }));
  view.disableRemotePlayback = true;   // ManagedMediaSource opens only so
  view.src = address;
  try {
    await opened;
    const buffer = source.addSourceBuffer(type), reader = res.body.getReader();
    const settled = (work: () => void) => new Promise<void>((done, no) => {
      buffer.addEventListener("updateend", () => done(), { once: true });
      buffer.addEventListener("error", () => no(new Error("not playable")), { once: true });
      work();
    });
    view.play().catch(() => {});
    for (;;) {
      const { done, value } = await reader.read();
      if (done || signal.aborted) return;
      await settled(() => buffer.appendBuffer(value));
      const n = buffer.buffered.length;
      if (!n) continue;
      const first = buffer.buffered.start(0), now = buffer.buffered.end(n - 1);
      if (view.currentTime < first) view.currentTime = first;   // the video was running before this page came
      if (now - view.currentTime > 3) view.currentTime = Math.max(first, now - 0.5);
      if (view.currentTime - first > 30) await settled(() => buffer.remove(first, view.currentTime - 10));
    }
  } finally {
    URL.revokeObjectURL(address);
  }
}

// A camera's live video: the FLV stream through Tiberius, played with mpegts.js, or fragmented MP4 (mp4). Where that can't play (RTMP off on the
// camera, a browser without Media Source, or a stream with no picture in it), the picture is fetched again as soon as the last one arrives (about once a
// second), so the view stays live either way.
// live / picture: the stream's and the picture's addresses (the device's page, or a dashboard's kiosk API)
// Nothing is fetched while the page isn't on screen (another tab, a phone put away). After a video that played well has failed
// (the camera started again), it is tried again now and then
// large: a sharper stream to play instead, while the view is large; when it doesn't play, the usual one does
export function LiveView({ live, mp4, large, picture: pictureUrl, name, className }: { live: string; mp4?: boolean; large?: string; picture: string; name: string; className?: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const src = large && !failed.includes(large) ? large : live;
  const mode = failed.includes(src) ? "pictures" : "video";
  const [run, setRun] = useState(0);   // the stream asked for again
  const [picture, setPicture] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [away, setAway] = useState(false);
  const played = useRef(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = () => { clearTimeout(timer); if (document.hidden) timer = setTimeout(() => setAway(true), 10_000); else setAway(false); };
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => { clearTimeout(timer); document.removeEventListener("visibilitychange", seen); };
  }, []);
  useEffect(() => {
    if (mode !== "pictures" || away || !played.current) return;
    const timer = setTimeout(() => setFailed(f => f.filter(x => x !== src)), 15_000);
    return () => clearTimeout(timer);
  }, [mode, away, src]);

  useEffect(() => {
    if (mode !== "video" || away) return;
    let player: { destroy(): void } | null = null;
    let gone = false;
    const view = video.current;
    // One that played well and then ended (Tuya's cloud ends a stream after about 10 minutes) is opened again
    let since = 0;
    const fail = () => {
      if (gone) return;
      gone = true;
      if (since && Date.now() - since > 30_000) setRun(n => n + 1); else setFailed(f => f.includes(src) ? f : [...f, src]);
    };
    // No new frame for 8 s, at the start or later: pictures instead. A stream may need longer to start (a camera asleep)
    let last = -1, still = 0, started = false;
    const watch = setInterval(() => {
      const t = video.current?.currentTime ?? 0;
      const moving = t > 0 && t !== last;
      last = t;
      started ||= moving;
      if (moving) { since ||= Date.now(); played.current = true; }
      still = moving || document.hidden ? 0 : still + 1;
      if (still >= (started || view?.readyState ? 8 : 45)) fail();
    }, 1000);
    const leave = new AbortController();
    if (mp4 && view) playMp4(view, src, leave.signal).then(fail, fail);   // it ends only when the camera or the way to it does
    else (async () => {
      const mpegts = (await import("mpegts.js")).default;
      if (gone) return;
      if (!mpegts.isSupported() || !video.current) { fail(); return; }
      const p = mpegts.createPlayer({ type: "flv", isLive: true, hasAudio: false, url: src },
        { enableStashBuffer: false, liveBufferLatencyChasing: true });
      player = p;
      p.on(mpegts.Events.ERROR, fail);
      p.on(mpegts.Events.LOADING_COMPLETE, fail);
      p.attachMediaElement(video.current);
      p.load();
      Promise.resolve(p.play()).catch(() => {});
    })();
    return () => {
      gone = true;
      clearInterval(watch);
      if (view) keepFrame(view);
      leave.abort();
      player?.destroy();
      if (mp4 && view) { view.removeAttribute("src"); view.load(); }
    };
  }, [src, mode, run, mp4, away]);

  useEffect(() => {
    if (mode !== "pictures" || away) return;
    let gone = false;
    let url: string | null = null, missed = 0;
    const next = async () => {
      while (!gone) {
        const started = Date.now();
        const res = await fetch(`${pictureUrl}&t=${started}`, { cache: "no-store" }).catch(() => null);
        if (gone) return;
        if (res?.ok) {
          const fresh = URL.createObjectURL(await res.blob());
          if (url) URL.revokeObjectURL(url);
          url = fresh;
          missed = 0;
          setPicture(fresh);
          setError(null);
        } else {
          const why = await pictureError(res);
          if (!gone && (++missed > 1 || !url)) setError(why);   // one missed picture keeps the last
        }
        await new Promise(r => setTimeout(r, Math.max(0, (res?.ok ? 1000 : 5000) - (Date.now() - started))));
      }
    };
    next();
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [pictureUrl, mode, away]);

  return mode === "video" ? (
    <video ref={video} muted playsInline autoPlay aria-label={`Live video from ${name}`} className={cn("aspect-video w-full rounded-lg bg-muted object-contain", className)} />
  ) : error || !picture ? (
    <div className={cn("flex aspect-video w-full items-center justify-center rounded-lg bg-muted p-3 text-center text-sm text-muted-foreground", className)}>{error}</div>
  ) : (
    // A camera picture through Tiberius; not a logo or icon, so no BrandMark
    // eslint-disable-next-line @next/next/no-img-element
    <img src={picture} alt={`Live picture from ${name}`} className={cn("aspect-video w-full rounded-lg bg-muted object-contain", className)} />
  );
}
