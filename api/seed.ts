// One-time seed route: POST /api/seed { secret }.
// Runs the table migration + demo seed against DATABASE_URL. This exists
// because the seed cannot always run from a developer machine (some
// networks intercept the Postgres wire protocol) — Vercel's network reaches
// Supabase Postgres normally, so call this once right after deploy.
//
// Protected: requires the secret to match the SEED_SECRET env var. If
// SEED_SECRET is not set, seeding is refused outright. The seed itself is
// idempotent (upserts by id), so calling it twice is harmless.
import pg from "pg";
const { Pool } = pg;
import { seedDatabase } from "../server/src/seed-data.js";

type Req = { method?: string; body?: unknown };
type Res = {
  status: (code: number) => Res;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

function readBody(req: Req): { secret?: unknown } {
  const body = req.body;
  if (typeof body === "string") {
    try {
      return JSON.parse(body) as { secret?: unknown };
    } catch {
      return {};
    }
  }
  if (body && typeof body === "object") return body as { secret?: unknown };
  return {};
}

export default async function handler(req: Req, res: Res): Promise<void> {
  res.setHeader("Content-Type", "application/json");
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed. Use POST." });
    return;
  }
  const expected = process.env.SEED_SECRET;
  if (!expected) {
    res.status(403).json({ ok: false, error: "Seeding is disabled (SEED_SECRET is not set)." });
    return;
  }
  const { secret } = readBody(req);
  if (secret !== expected) {
    res.status(403).json({ ok: false, error: "Wrong seed secret." });
    return;
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    res.status(500).json({ ok: false, error: "DATABASE_URL is not set." });
    return;
  }
  const pool = new Pool({ connectionString, ssl: { rejectUnauthorized: false }, max: 2 });
  try {
    const counts = await seedDatabase(pool);
    res.status(200).json({ ok: true, data: counts });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Seed failed.";
    res.status(500).json({ ok: false, error: message });
  } finally {
    await pool.end();
  }
}
