// Database connection for Vercel serverless (Node runtime).
// Uses a module-level pg Pool so warm invocations reuse connections.
// DATABASE_URL is the Supabase Postgres connection string (transaction
// pooler on port 6543 works best for serverless).
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import type { Pool as PoolType } from "pg";
const { Pool } = pg;
import * as schema from "./schema.js";

export type Db = NodePgDatabase<typeof schema>;

let pool: PoolType | null = null;
let db: Db | null = null;

export function getDb(): Db {
  if (db) return db;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL env var is not set. Add the Supabase Postgres connection string in Vercel.");
  }
  pool = new Pool({
    connectionString,
    // Supabase requires SSL; the pooler cert is not in the default trust
    // store, so we accept it (standard for Supabase serverless setups).
    ssl: { rejectUnauthorized: false },
    max: 5,
  });
  db = drizzle(pool, { schema });
  return db;
}

/** For tests/smoke-test only: use an already-built drizzle db. */
export function setDbForTest(testDb: Db) {
  db = testDb;
}
