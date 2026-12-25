"use client";

import { useEffect, useRef, useState } from "react";
import { Music, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { buttonVariants } from "@/components/ui/button-variants";
import { Range } from "@/components/ui/range";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MEDIA_LABELS, mediaStateText, mediaTitle, positionNow, REPEAT_OPTIONS } from "@/lib/integrations/media";
import { formatDuration } from "@/lib/datetime";
import type { MediaKey, MediaState, Speaker } from "@/lib/integrations/types";
import { cn } from "@/lib/utils";

// One command to the player (the caller shows it at once and puts it back if the player refused); valueLabel is the
// history's words for the value
export type MediaRun = (key: MediaKey, value?: boolean | number | string, valueLabel?: string) => Promise<unknown>;

// Where the song is, moved on every second while it plays (on screen only: nothing is read again)
export function useMediaPosition(m: MediaState | undefined) {
  const [now, setNow] = useState(() => Date.now());
  const playing = m?.state === "playing";
  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [playing]);
  return m ? positionNow(m, Math.max(now, m.at ?? 0)) : null;   // `now` may be from before a pause
}

// The album or show artwork; a note when there is none or it doesn't load
export function MediaArt({ media, className }: { media?: MediaState; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const url = media?.artwork && failed !== media.artwork ? media.artwork : null;
  return (
    <span className={cn("flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground", className)}>
      {/* Artwork from the platform's own image server; not a logo or icon, so no BrandMark */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} referrerPolicy="no-referrer" alt={media?.album ? `${media.album} artwork` : "Artwork"} className="h-full w-full object-cover" onError={() => setFailed(url)} /> : <Music className="h-1/2 w-1/2" aria-hidden />}
    </span>
  );
}

const has = (m: MediaState, k: MediaKey) => m.supports.includes(k);
const nextRepeat = (r: MediaState["repeat"]) => r === "off" || !r ? "all" : r === "all" ? "one" : "off";
const repeatLabel = (r: string) => REPEAT_OPTIONS.find(o => o.value === r)?.label ?? r;

// A round icon button; `big`: play / pause
function IconButton({ label, onClick, disabled, active, big, className, children }: {
  label: string; onClick: () => void; disabled?: boolean; active?: boolean; big?: boolean; className?: string; children: React.ReactNode;
}) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} aria-pressed={active}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-40",
        big ? "bg-primary text-primary-foreground hover:bg-primary/90" : "hover:bg-foreground/10",
        active && "text-brand",
        className,
      )}>
      {children}
    </button>
  );
}

// Previous, play or pause, next; with `extra`, shuffle and repeat on either side
export function MediaButtons({ media: m, run, disabled, extra, size = "h-10 w-10", bigSize = "h-12 w-12" }: {
  media: MediaState; run: MediaRun; disabled?: boolean; extra?: boolean; size?: string; bigSize?: string;
}) {
  const playing = m.state === "playing";
  const icon = "h-1/2 w-1/2";
  return (
    <div className="flex items-center justify-center gap-[clamp(0.25rem,3cqi,1rem)]">
      {extra && has(m, "shuffle") && (
        <IconButton label={MEDIA_LABELS.shuffle} active={m.shuffle} disabled={disabled} className={size} onClick={() => run("shuffle", !m.shuffle, m.shuffle ? "off" : "on")}><Shuffle className="h-[45%] w-[45%]" /></IconButton>
      )}
      {has(m, "previous") && <IconButton label={MEDIA_LABELS.previous} disabled={disabled} className={size} onClick={() => run("previous")}><SkipBack className={icon} /></IconButton>}
      {(has(m, playing ? "pause" : "play")) && (
        <IconButton big label={playing ? MEDIA_LABELS.pause : MEDIA_LABELS.play} disabled={disabled} className={bigSize} onClick={() => run(playing ? "pause" : "play")}>
          {playing ? <Pause className={icon} /> : <Play className={cn(icon, "translate-x-[6%]")} />}
        </IconButton>
      )}
      {has(m, "next") && <IconButton label={MEDIA_LABELS.next} disabled={disabled} className={size} onClick={() => run("next")}><SkipForward className={icon} /></IconButton>}
      {extra && has(m, "repeat") && (
        <IconButton label={`${MEDIA_LABELS.repeat}: ${repeatLabel(m.repeat ?? "off")}`} active={!!m.repeat && m.repeat !== "off"} disabled={disabled} className={size}
          onClick={() => { const r = nextRepeat(m.repeat); run("repeat", r, repeatLabel(r)); }}>
          {m.repeat === "one" ? <Repeat1 className="h-[45%] w-[45%]" /> : <Repeat className="h-[45%] w-[45%]" />}
        </IconButton>
      )}
    </div>
  );
}

// A bar to drag (position, volume): moves freely, sent once when released. `drag` is the value under the finger (null:
// not dragging), kept by the caller, whose number follows it
function Bar({ label, value, max, disabled, drag, setDrag, onCommit, className }: { label: string; value: number; max: number; disabled?: boolean; drag: number | null; setDrag: (v: number | null) => void; onCommit: (v: number) => void; className?: string }) {
  const commit = () => {
    if (drag === null) return;
    const v = drag;
    setDrag(null);
    if (v !== Math.round(value)) onCommit(v);
  };
  return (
    <Range aria-label={label} min={0} max={max} step={1} value={drag ?? Math.round(value)} disabled={disabled}
      onChange={e => setDrag(Number(e.target.value))} onPointerUp={commit} onPointerCancel={() => setDrag(null)} onKeyUp={commit} onBlur={commit}
      className={cn("min-w-0 flex-1", className)} />
  );
}

// The song's place: drag to move (where the player allows it), with the time gone and its length
export function MediaProgress({ media: m, run, disabled, className }: { media: MediaState; run: MediaRun; disabled?: boolean; className?: string }) {
  const pos = useMediaPosition(m);
  const [drag, setDrag] = useState<number | null>(null);
  if (!m.duration || pos === null) return null;
  return (
    <div className={cn("flex items-center gap-2 text-xs tabular-nums text-muted-foreground", className)}>
      <span className="shrink-0">{formatDuration(drag ?? pos)}</span>
      {has(m, "seek")
        ? <Bar label={MEDIA_LABELS.seek} value={pos} max={Math.round(m.duration)} disabled={disabled} drag={drag} setDrag={setDrag} onCommit={v => run("seek", v, formatDuration(v))} />
        : <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-foreground/15"><span className="block h-full bg-primary transition-[width] duration-1000 ease-linear" style={{ width: `${Math.min(100, pos / m.duration * 100)}%` }} /></span>}
      <span className="shrink-0">{formatDuration(m.duration)}</span>
    </div>
  );
}

// The volume bar
export function MediaVolume({ media: m, run, disabled, className }: { media: MediaState; run: MediaRun; disabled?: boolean; className?: string }) {
  const [drag, setDrag] = useState<number | null>(null);
  if (!has(m, "volume")) return null;
  const Icon = (drag ?? m.volume) === 0 ? VolumeX : Volume2;
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      <Bar label={MEDIA_LABELS.volume} value={m.volume ?? 0} max={100} disabled={disabled} drag={drag} setDrag={setDrag} onCommit={v => run("volume", v, `${v} %`)} />
      <span className="w-[3ch] shrink-0 text-right text-xs tabular-nums text-muted-foreground">{drag ?? m.volume ?? "—"}</span>
    </div>
  );
}

// Spotify lets a new speaker in through its own app only, once. A page can't ask whether the app is there: when the link
// leaves this page in front, it isn't
function PairSteps({ name }: { name: string }) {
  const [missing, setMissing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const tried = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMissing(!document.hidden && document.hasFocus()), 2000);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <p>1. Open the Spotify app on a phone or computer on this network.</p>
      {missing && <p role="status" className="text-foreground">The Spotify app didn&apos;t open on this device. Use your phone, or get the app.</p>}
      <div className="flex flex-wrap gap-2">
        <a href="spotify:" onClick={tried} className={buttonVariants({ variant: "outline", size: "sm" })}>Open Spotify</a>
        {missing && <a href="https://www.spotify.com/download/" target="_blank" rel="noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>Get the app</a>}
      </div>
      <p>2. Play a song, press the devices icon and choose <span className="font-medium text-foreground">{name}</span>.</p>
      <p>Once only: Spotify adds a new speaker through its app, never through its website. Then it is on spotify.com and here too.</p>
    </div>
  );
}

// Where it plays: one of the player's outputs (a Spotify Connect device, a speaker). speakers: Spotify's HomePods that aren't
// connected to it yet; choosing one says how
export function MediaSource({ media: m, run, disabled, className, speakers = [] }: { media: MediaState; run: MediaRun; disabled?: boolean; className?: string; speakers?: Speaker[] }) {
  const [asked, setAsked] = useState<string | null>(null);
  const sources = has(m, "source") ? m.sources ?? [] : [];
  if (!sources.length && !speakers.length) return null;
  const missing = speakers.map(s => ({ value: `speaker:${s.name}`, speaker: s }));
  const how = missing.find(x => x.value === asked)?.speaker;
  return (
    <div className="w-full">
      <Select value={how ? asked! : m.source ?? ""} disabled={disabled}
        onValueChange={v => { if (missing.some(x => x.value === v)) return setAsked(v); setAsked(null); run("source", v, sources.find(s => s.value === v)?.label); }}>
        <SelectTrigger aria-label={MEDIA_LABELS.source} className={cn("w-full", className)}><SelectValue placeholder="Choose where it plays" /></SelectTrigger>
        <SelectContent>
          {sources.filter(s => !speakers.some(x => x.name === s.label)).map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
          {missing.map(({ value, speaker }) => <SelectItem key={value} value={value}>{speaker.name}<span className="text-muted-foreground"> · {speaker.state === "pair" ? "connect it once" : speaker.text}</span></SelectItem>)}
        </SelectContent>
      </Select>
      {how && (
        <div className={cn("mt-1.5 text-sm", how.state === "problem" ? "text-destructive" : "text-muted-foreground")}>
          {how.state === "pair" ? <PairSteps name={how.name} /> : how.text}
        </div>
      )}
    </div>
  );
}

// Title, artist and album. Something can play without them: another device's sound over AirPlay
export function MediaTitle({ media: m, className, album = true }: { media: MediaState; className?: string; album?: boolean }) {
  if (!m.title) {
    const on = m.state === "playing" || m.state === "paused";
    return (
      <span className={cn("block min-w-0 text-muted-foreground", className)}>
        {on && <span className="block font-semibold text-foreground">{mediaStateText(m)}</span>}
        <span className={cn("block", on && "text-[0.875em]")}>{mediaTitle(m)}</span>
      </span>
    );
  }
  return (
    <span className={cn("block min-w-0", className)}>
      <span className="block wrap-break-word font-semibold">{m.title}</span>
      {m.artist && <span className="block wrap-break-word text-[0.875em] text-muted-foreground">{m.artist}</span>}
      {album && m.album && <span className="block wrap-break-word text-[0.8125em] text-muted-foreground">{m.album}</span>}
    </span>
  );
}

// The device page's player: `search` (Spotify), artwork and what plays, its place, the buttons, volume and where it plays
export function MediaPanel({ media: m, run, disabled, speakers, search }: { media: MediaState; run: MediaRun; disabled?: boolean; speakers?: Speaker[]; search?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      {search}
      <div className="flex items-center gap-3">
        <MediaArt media={m} className="w-[clamp(5rem,28%,8rem)]" />
        <MediaTitle media={m} className="flex-1 text-base" />
      </div>
      <MediaProgress media={m} run={run} disabled={disabled} />
      <MediaButtons media={m} run={run} disabled={disabled} extra size="h-10 w-10" bigSize="h-14 w-14" />
      <MediaVolume media={m} run={run} disabled={disabled} />
      <MediaSource media={m} run={run} disabled={disabled} speakers={speakers} />
    </div>
  );
}
