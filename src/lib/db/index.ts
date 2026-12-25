import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";

// One pool per process. Next.js bundles this module into several server chunks (route handlers, server rendering,
// instrumentation); each copy used to create its own pool, so one process held 3 pools and up to 30 connections.
// globalThis is shared by every chunk in the process, so the first copy creates the pool and the others reuse it.
// maxIdle + idleTimeout close connections that sit unused (mysql2's default keeps every one open forever).
function createPool() {
  const pool = mysql.createPool({
    host: process.env.TIBERIUS_DB_HOST!,
    port: Number(process.env.TIBERIUS_DB_PORT ?? 3306),
    user: process.env.TIBERIUS_DB_USER!,
    password: process.env.TIBERIUS_DB_PASSWORD!,
    database: process.env.TIBERIUS_DB_NAME!,
    waitForConnections: true,
    connectionLimit: 10,
    maxIdle: 2,
    idleTimeout: 60_000,
    enableKeepAlive: true,
    // MySQL's sha256_password and caching_sha2_password logins send the password encrypted with a key the server hands
    // out. Without this mysql2 (3.27) refuses to ask for it, and such a database can't be used without TLS
    allowPublicKeyRetrieval: true,
    // Read and write timestamps as UTC so neither the DB server's nor the container's timezone shifts them
    timezone: "Z",
  });
  pool.on("connection", connection => { connection.query("SET time_zone = '+00:00'"); });
  return pool;
}

const shared = globalThis as typeof globalThis & { __webappDbPool?: mysql.Pool };
const pool = (shared.__webappDbPool ??= createPool());

export const db = drizzle(pool, { schema, mode: "default" });
export type DB = typeof db;

// True when the database is not answering (not started yet, restarting, network down), as opposed to answering
// with an error such as a wrong password or a missing database
export function isDbUnreachable(err: unknown): boolean {
  const codes = new Set(["ECONNREFUSED", "ETIMEDOUT", "ENOTFOUND", "EHOSTUNREACH", "EAI_AGAIN", "PROTOCOL_CONNECTION_LOST", "ECONNRESET"]);
  for (let e = err as { code?: string; cause?: unknown } | undefined, i = 0; e && i < 5; e = e.cause as typeof e, i++) if (e.code && codes.has(e.code)) return true;
  return false;
}
