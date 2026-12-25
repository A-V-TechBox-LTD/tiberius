import { promisify } from "util";
import { gunzip, gzip } from "zlib";
import { and, eq } from "drizzle-orm";
import type { Playing, SpotifySession } from "@/lib/airplay/spotify";
import { db } from "@/lib/db";
import { homepod_playing, homepod_spotify, homepod_volumes } from "@/lib/db/schema";
import { decrypt, encrypt } from "@/lib/encryption";
import { shared } from "@/lib/shared";
import { saveSpotify } from "./spotify";
import { getIntegration, listIntegrations, updateIntegration, type Integration } from "./store";

// What is kept of each HomePod apart from the integration's settings, as it changes by itself: its Spotify sign-in and
// the volume it is held at, and what Spotify plays on it

// The Soloist key belongs to the Spotify account, so it is kept with the Spotify integration, for every HomePod
export async function soloistKey(): Promise<string | null> {
  const all = await listIntegrations(), accounts = all.filter(i => i.config.provider === "spotify");
  const keyOf = (i?: Integration) => i && "soloistKey" in i.config ? i.config.soloistKey : undefined;
  const spotify = accounts.find(keyOf) ?? accounts.find(i => i.status === "connected") ?? accounts[0];
  let key = keyOf(spotify);
  // v0.1.182 kept it with the HomePods: moved as soon as there is a Spotify integration
  for (const i of all) {
    if (i.config.provider !== "homepod" || !i.config.soloistKey) continue;
    const old = i.config.soloistKey;
    if (spotify) {
      if (!key) await saveSpotify(spotify, { soloistKey: old });
      const config = { ...i.config };
      delete config.soloistKey;
      await updateIntegration(i.id, { config });
    }
    key ??= old;
  }
  return key ?? null;
}

export async function spotifySession(integrationId: number, deviceId: string): Promise<SpotifySession | null> {
  const [row] = await db.select().from(homepod_spotify).where(and(eq(homepod_spotify.integrationId, integrationId), eq(homepod_spotify.deviceId, deviceId))).limit(1);
  try { return row ? JSON.parse((await promisify(gunzip)(Buffer.from(decrypt(row.data), "base64"))).toString()) : null; }
  catch { return null; }                                  // unreadable (encryption key changed): chosen in Spotify again
}

export async function saveSpotifySession(integrationId: number, deviceId: string, session: SpotifySession) {
  if (!await getIntegration(integrationId)) return;
  const data = encrypt((await promisify(gzip)(JSON.stringify(session))).toString("base64"));
  await db.insert(homepod_spotify).values({ integrationId, deviceId, data }).onDuplicateKeyUpdate({ set: { data } });
}

export async function heldVolume(integrationId: number, deviceId: string): Promise<number | null> {
  const [row] = await db.select().from(homepod_volumes).where(and(eq(homepod_volumes.integrationId, integrationId), eq(homepod_volumes.deviceId, deviceId))).limit(1);
  return row?.volume ?? null;
}
export async function saveHeldVolume(integrationId: number, deviceId: string, volume: number) {
  if (!await getIntegration(integrationId)) return;
  await db.insert(homepod_volumes).values({ integrationId, deviceId, volume }).onDuplicateKeyUpdate({ set: { volume } });
}

// One after the other: the last word is the one kept, and reading waits for it
const saves = shared("homepod playing", () => ({ last: Promise.resolve() as Promise<unknown> }));
export function savePlaying(integrationId: number, deviceId: string, p: Playing | null): Promise<void> {
  const run = saves.last.then(async () => {
    const mine = and(eq(homepod_playing.integrationId, integrationId), eq(homepod_playing.deviceId, deviceId));
    if (!p) { await db.delete(homepod_playing).where(mine); return; }
    if (!await getIntegration(integrationId)) return;
    const playing = JSON.stringify(p);
    await db.insert(homepod_playing).values({ integrationId, deviceId, playing }).onDuplicateKeyUpdate({ set: { playing } });
  });
  saves.last = run.catch(() => {});
  return run;
}
export async function savedPlaying(integrationId: number, deviceId: string): Promise<Playing | null> {
  await saves.last;
  const [row] = await db.select().from(homepod_playing).where(and(eq(homepod_playing.integrationId, integrationId), eq(homepod_playing.deviceId, deviceId))).limit(1);
  return row ? JSON.parse(row.playing) : null;
}

export async function forgetHomePodStore(integrationId: number) {
  await db.delete(homepod_spotify).where(eq(homepod_spotify.integrationId, integrationId));
  await db.delete(homepod_volumes).where(eq(homepod_volumes.integrationId, integrationId));
  await db.delete(homepod_playing).where(eq(homepod_playing.integrationId, integrationId));
}
