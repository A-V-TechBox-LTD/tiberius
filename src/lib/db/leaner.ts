import { sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { decrypt, encryptBytes } from "@/lib/encryption";

// Until v0.1.242 every value of a graph repeated its device and name, twice, and a HomePod's Spotify sign-in was written as
// text of text. Brought over at startup; what is interrupted goes on at the next one, and nothing is removed before it is over there.

const rows = async <T>(q: SQL) => (await db.execute(q))[0] as unknown as T[];
const typeOf = async (table: string, column: string) =>
  (await rows<{ type: string }>(sql`SELECT DATA_TYPE AS type FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ${table} AND COLUMN_NAME = ${column}`))[0]?.type;

export async function makeLeaner() {
  if (await typeOf("webapp_device_samples", "value")) {
    await db.execute(sql`INSERT IGNORE INTO webapp_sample_series (integration_id, device_id, entity)
      SELECT DISTINCT integration_id, device_id COLLATE utf8mb4_bin, entity COLLATE utf8mb4_bin FROM webapp_device_samples`);
    await db.execute(sql`INSERT IGNORE INTO webapp_samples (series_id, at, value)
      SELECT s.id, o.at, o.value FROM webapp_device_samples o JOIN webapp_sample_series s
        ON s.integration_id = o.integration_id AND s.device_id = o.device_id COLLATE utf8mb4_bin AND s.entity = o.entity COLLATE utf8mb4_bin
      ORDER BY s.id, o.at`);
    await db.execute(sql`DROP TABLE webapp_device_samples`);
    console.log("[db] The values of graphs take less room now");
  }

  if (await typeOf("webapp_homepod_spotify", "data") === "mediumtext") await db.execute(sql`ALTER TABLE webapp_homepod_spotify MODIFY data mediumblob NOT NULL`);
  // The old text is "iv:tag:data" in hex: a colon after 24 and after 32 more
  const old = await rows<{ integration_id: number; device_id: string; data: Buffer }>(sql`SELECT * FROM webapp_homepod_spotify WHERE SUBSTRING(data, 25, 1) = ':' AND SUBSTRING(data, 58, 1) = ':'`);
  let done = 0;
  for (const r of old) {
    const text = r.data.toString("latin1");
    if (!/^[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/.test(text)) continue;
    let data: Buffer;
    try { data = encryptBytes(Buffer.from(decrypt(text), "base64")); } catch { continue; }   // saved with another encryption key: of no use, chosen in Spotify again
    await db.execute(sql`UPDATE webapp_homepod_spotify SET data = ${data} WHERE integration_id = ${r.integration_id} AND device_id = ${r.device_id}`);
    done++;
  }
  // Gives the room back: the table's file keeps its size otherwise
  if (done) { await db.execute(sql`OPTIMIZE TABLE webapp_homepod_spotify`); console.log("[db] The Spotify sign-ins of HomePods take less room now"); }
}
