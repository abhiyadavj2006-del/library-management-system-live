// Seed script: creates the tables and seeds the demo data (see
// server/src/seed-data.ts). Idempotent — safe to re-run.
//
// Usage:  DATABASE_URL=postgres://... bun run seed
import pg from "pg";
const { Pool } = pg;
import { seedDatabase } from "../server/src/seed-data.js";

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("DATABASE_URL env var is required (Supabase Postgres connection string).");
  process.exit(1);
}

async function main() {
  const pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
  try {
    const counts = await seedDatabase(pool);
    console.log("Tables ready.");
    console.log(`Books seeded: ${counts.books}`);
    console.log(`Members seeded: ${counts.members}`);
    console.log(`Users seeded: ${counts.users}`);
    console.log(`Transactions seeded: ${counts.transactions}`);
    console.log("Done. Seed complete.");
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
