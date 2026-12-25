import { randomUUID } from "crypto";
import dns from "dns/promises";
import { FRAMES_PER_PACKET, PlistInt64, RealtimeSender, buildBinaryPlist, flush, setArtwork, setMetadata, setProgress, setVolume, setupRealtimeStream, progressPoints, type PlistInput } from "@sonn-audio/node-airplay";
import { askedTheTime, clockId, joinClock } from "./clock";
import { encode } from "./remote";
import { PLIST, openSession, type AirPlaySession, type Dict } from "./session";

// Sound on a HomePod: an AirPlay 2 session with a realtime ALAC stream. Packets of 352 frames go out at the pace they are
// played, LEAD ms ahead, on a timeline tied to our clock

export const FRAME_BYTES = 4;                              // 16-bit stereo
export const RATE = 44_100;
export const PACKET = FRAMES_PER_PACKET * FRAME_BYTES;
export const LEAD = 2000;                                  // ms between sending a sample and hearing it

export interface Song { id: string; title: string; artist?: string; album?: string; artwork?: string; duration?: number }
export type SpeakerCommand = "play" | "pause" | "toggle" | "next" | "previous";
const COMMANDS: Record<string, SpeakerCommand> = { play: "play", paus: "pause", plps: "toggle", nitm: "next", pitm: "previous" };

export class Output {
  private artworkFor = "";
  private constructor(readonly host: string, readonly ip: string, private session: AirPlaySession, private sender: RealtimeSender, private release: () => void) {}

  // The speaker keeps time with the address its connection comes from: this server's own on that network
  static async open(host: string, o: { volume: () => number | null; onCommand: (c: SpeakerCommand) => void; onClose: (reason: string) => void }): Promise<Output> {
    const ip = (await dns.lookup(host, 4)).address;
    const { engine, release } = await joinClock(ip);
    let session: AirPlaySession | null = null, sender: RealtimeSender | null = null, out: Output | null = null;
    try {
      const s = session = await openSession(ip);
      const hex = [...clockId()].map(v => v.toString(16).padStart(2, "0"));
      const peer = { ID: randomUUID().toUpperCase(), DeviceType: 0, ClockID: new PlistInt64(engine.clockId), SupportsClockPortMatchingOverride: false, Addresses: [s.localAddress] };
      const answer = await s.setup({
        timingProtocol: "PTP", deviceID: hex.join(":"), macAddress: hex.slice(0, 6).join(":"), sessionUUID: randomUUID().toUpperCase(), groupUUID: randomUUID().toUpperCase(),
        name: "Tiberius", groupContainsGroupLeader: false, isMultiSelectAirPlay: true, senderSupportsRelay: true, timingPeerInfo: peer, timingPeerList: [peer],
      } as { [key: string]: PlistInput });
      // A tap on the HomePod, or Siri, sends its command here
      if (answer.eventPort) await s.openEvents(Number(answer.eventPort), c => { const x = c.type === "sendMediaRemoteCommand" ? COMMANDS[String(c.value)] : undefined; if (x) o.onCommand(x); });
      s.keepAlive();
      const audioKey = s.key.subarray(0, 32);
      const sockets = await RealtimeSender.bindSockets();
      for (const x of [sockets.data, sockets.control]) x.on("error", () => {});
      try {
        const ports = await setupRealtimeStream(s.rtsp, s.url, { audioKey, localDataPort: sockets.dataPort, localControlPort: sockets.controlPort, streamConnectionId: Math.floor(Math.random() * 0x7fff_ffff) });
        sender = new RealtimeSender({ host: ip, ...ports, audioKey, ptp: engine, leadMs: LEAD }, sockets.data, sockets.control);
      } catch (err) { sockets.data.close(); sockets.control.close(); throw err; }
      const made = out = new Output(host, ip, s, sender, release);
      s.onClose(reason => { made.free(); o.onClose(reason); });
      const volume = o.volume();                              // as it is now, not when the session was asked for
      if (volume !== null) await made.setVolume(volume);
      return made;
    } catch (err) { session?.close(); if (out) out.free(); else release(); throw err; }
  }

  // The timeline starts here (again after a pause): the next packet is heard LEAD ms from now
  start() {
    clearInterval(this.sender["syncTimer"] ?? undefined);
    this.sender.start();
    this.sender.markDiscontinuity();
  }
  send(pcm: Buffer) { this.sender.sendPacket(pcm); }

  // What was sent and not heard yet is dropped
  async cut() {
    clearInterval(this.sender["syncTimer"] ?? undefined);
    await flush(this.session.rtsp, this.session.url, this.sender.flushPoint).catch(() => {});
  }

  setVolume(level: number) { return setVolume(this.session.rtsp, this.session.url, level); }
  follows(since: number) { return askedTheTime(this.ip, since); }

  // What plays, for the speaker and for the iPhones that show it: AirPlay's own tags, then the MediaRemote form Apple's
  // apps read (with it the speaker also passes on their commands). A speaker that refuses one goes on playing
  async describe(song: Song | null, playing: boolean, position = 0) {
    const { rtsp, url } = this.session, at = this.sender.rtpPosition;
    const post = (type: string, params: PlistInput) => rtsp.request("POST", { uri: "/command", contentType: PLIST, timeoutMs: 4000, body: buildBinaryPlist({ type, params }) });
    const art = song?.artwork && this.artworkFor !== song.artwork ? await picture(song.artwork) : null;
    const now = new Date(Math.floor(Date.now() / 1000) * 1000);
    try {
      if (song) {
        await setMetadata(rtsp, url, { title: song.title, artist: song.artist, album: song.album, durationMs: song.duration && song.duration * 1000 }, at);
        if (song.duration) await setProgress(rtsp, url, progressPoints(at, position * 1000, song.duration * 1000));
        if (art) { await setArtwork(rtsp, url, "image/jpeg", art, at); this.artworkFor = song.artwork!; }
        await post("updateMRNowPlayingInfo", { type: "npi-text", mergePolicy: art || !song.artwork ? "replace" : "update", params: {
          kMRMediaRemoteNowPlayingInfoTitle: song.title, kMRMediaRemoteNowPlayingInfoArtist: song.artist ?? "", kMRMediaRemoteNowPlayingInfoAlbum: song.album ?? "",
          ...(song.duration ? { kMRMediaRemoteNowPlayingInfoDuration: song.duration } : {}), kMRMediaRemoteNowPlayingInfoElapsedTime: position,
          kMRMediaRemoteNowPlayingInfoPlaybackRate: playing ? 1 : 0, kMRMediaRemoteNowPlayingInfoDefaultPlaybackRate: 1, kMRMediaRemoteNowPlayingInfoTimestamp: now,
          kMRMediaRemoteNowPlayingInfoMediaType: "MRMediaRemoteMediaTypeMusic",
          ...(art ? { kMRMediaRemoteNowPlayingInfoArtworkMIMEType: "image/jpeg", kMRMediaRemoteNowPlayingInfoArtworkIdentifier: song.artwork!, kMRMediaRemoteNowPlayingInfoArtworkData: art } : {}),
        } });
        // MRMediaRemoteCommand: 0 play, 1 pause, 2 toggle, 4 next, 5 previous
        await post("updateMRSupportedCommands", { mrSupportedCommandsFromSender: [5, 4, 2, 1, 0].map(c => buildBinaryPlist({ kCommandInfoCommandKey: c, kCommandInfoEnabledKey: true })) });
      }
      await post("updateMRPlaybackState", { mrPlaybackState: playing ? 1 : song ? 2 : 3 });
      if (song) await post("updateMRNowPlayingClient", { mrNowPlayingClient: encode([[1, process.pid], [2, "com.apple.Music"], [7, "Tiberius"]]) });
    } catch { /* closed meanwhile, or not taken: the sound doesn't depend on it */ }
  }

  private freed = false;
  private free() {
    if (this.freed) return;
    this.freed = true;
    clearInterval(this.sender["syncTimer"] ?? undefined);
    this.sender.stop();
    this.release();
  }
  async close() {
    if (this.freed) return;
    // Without this the speaker may go on saying it plays
    await this.session.rtsp.request("POST", { uri: "/command", contentType: PLIST, timeoutMs: 1000, body: buildBinaryPlist({ type: "updateMRPlaybackState", params: { mrPlaybackState: 3 } }) }).catch(() => {});
    await this.session.rtsp.request("TEARDOWN", { uri: this.session.url, contentType: PLIST, body: buildBinaryPlist({} as Dict), timeoutMs: 1500 }).catch(() => {});
    this.free();
    this.session.close();
  }
}

// Covers come from Spotify's own picture servers
async function picture(url: string): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    const data = res.ok && res.headers.get("content-type") === "image/jpeg" ? Buffer.from(await res.arrayBuffer()) : null;
    return data && data.length < 1_000_000 ? data : null;
  } catch { return null; }
}
