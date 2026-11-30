# Library Management System — Live Deploy (Vercel + Supabase)

Port of the Muse space demo (React 19 + TypeScript, Bun server actions,
Drizzle ORM + SQLite) to free hosting that actually saves data:
**Vercel (static client + serverless API) + Supabase Postgres**.

## What was ported

All 36 actions from the live demo, including login with Admin / Faculty /
Student roles (salted PBKDF2 password hashes, session tokens), renewal
(max 2), hold / reserve queue, student My Account, WhatsApp reminders,
real scannable QR + Code 39 barcodes, fine Paid / Unpaid + daily
collection, CSV import / export + backup, ISBN Smart Add (Open Library /
Google Books), print receipts, admin settings, and the 159-book AKTU seed
catalogue.

### What the public GitHub repo did NOT have (gap vs the demo)

The repo at `github.com/hackathonrivals/library-management-system`
(commit `429a58c`) is the old pre-login build: only 3 tables
(books / members / transactions), 10 actions, pseudo-QR visual code only,
no users / holds / settings tables, no seed data. The missing features
were re-implemented here from the demo's verified behaviour (30 Nov 2026),
and the seed data (159 books, 6 members, 8 users, 12 transactions) was
extracted from the live demo itself — nothing was dropped.

## Deploy (free)

### 0. Supabase project (already created)

- Project: **library-management-system**, Free plan, region **Mumbai
  (ap-south-1)**, status Healthy.
- Dashboard: `https://supabase.com/dashboard/project/wtjmxmkrauswuvujyaac`
- The database is EMPTY (no tables yet) — seeding is step 1 below.

### 1. Seed the database (pick ONE path)

**Path A — Supabase SQL Editor (no deploy needed first).**
Open the Supabase dashboard → SQL Editor → paste the whole file
[`supabase-seed.sql`](sandbox://workspace/library-management-system-live-deploy/supabase-seed.sql)
→ Run. It creates all 7 tables and seeds 159 books, 6 members, 8 users,
12 transactions + settings. Safe to re-run (upserts).

**Path B — after Vercel deploy, one call to the seed route.**
```bash
curl -X POST https://<your-vercel-domain>/api/seed \
  -H 'Content-Type: application/json' \
  -d '{"secret":"<SEED_SECRET>"}'
```
Expected: `{"ok":true,"data":{"books":159,"members":6,"users":8,"transactions":12}}`.

**Path C — from a terminal (only works where the Postgres wire protocol
is not blocked).** `bun install && DATABASE_URL='...' bun run seed`.

> Network note (verified 30 Nov 2026): from THIS build VM the Postgres
> wire protocol to Supabase is intercepted — `psql` gets an invalid
> response (`m`) to the SSL/auth handshake on both port 5432 (direct)
> and 6543 (pooler), while HTTPS to the Supabase API works fine
> (PostgREST answers normally). That is a sandbox-egress limitation,
> not a Supabase problem: Vercel's network reaches Supabase Postgres
> normally, which is why Path A / Path B are the way to seed. The seed
> was verified end to end against a local Postgres 16 instead (see
> "Local checks").

### 2. Vercel — deploy the site
1. Push this folder to a GitHub repo (or use `vercel` CLI).
2. https://vercel.com → Add New → Project → import the repo.
3. Environment variables (Project → Settings → Environment Variables):
   - `DATABASE_URL` — Supabase **pooler** connection string, port **6543**,
     user `postgres.wtjmxmkrauswuvujyaac` (NOT the direct port-5432 URL —
     serverless functions must use the pooler).
   - `SEED_SECRET` — any long random string (only needed for Path B).
   Both values are already in [`.env.local`](sandbox://workspace/library-management-system-live-deploy/.env.local)
   in this folder (gitignored — copy them into Vercel, do not commit).
4. Deploy. Build command is `bun run build`, output directory `public/`.
   (Vercel auto-detects Bun from `packageManager` + `bun.lock`.)

### 3. Verify
- Open the site → login with `admin` / `admin123`.
- Dashboard should show 159 books, 367 copies, 6 members, 3 issued,
  2 overdue, ₹6 fine collected, ₹30 fine pending.
- Issue a book, return it late, check the fine — data persists on reload.

## Local checks (no cloud account needed)

```bash
bun install
bun run typecheck   # client + server
bun run build       # client bundle -> public/
bun run smoke       # migrations + seed + API flow against in-memory Postgres (pg-mem)
```

## Env vars (Vercel)

| Name | Value |
|---|---|
| `DATABASE_URL` | Supabase Postgres **pooler** connection string (port 6543, user `postgres.wtjmxmkrauswuvujyaac`, `?sslmode=require` optional — the code sets SSL itself). Do NOT use the direct port-5432 URL for serverless. |
| `SEED_SECRET` | Long random string, only for the one-time `POST /api/seed` call. |

That is all the app needs. No Supabase anon/service keys are used —
the app talks to Postgres directly, never to the Supabase REST API.

## Login accounts (demo data, seeded)

| Username | Password | Role |
|---|---|---|
| `admin` | `admin123` | Admin |
| `abhi` | `abhi123` | Student |
| `ankul` | `ankul123` | Student |
| `ankit` | `ankit123` | Student |
| `abhishek` | `abhishek123` | Student |
| `kamal` | `kamal123` | Faculty |
| `student1` | `student123` | Student (test member Rahul Verma) |
| `faculty1` | `faculty123` | Faculty (test member Dr. Neha Sharma) |

Change these passwords after the first login on a real deployment.

## Structure

- `client/src/` — React app (`App.tsx`, `api.ts` fetch client, `theme.css`)
- `server/src/` — Postgres schema (`schema.ts`), actions (`actions.ts`),
  auth (`auth.ts`), seed data (`seed-books.json`, `seed-data.ts`)
- `api/actions.ts` — Vercel serverless route: `POST /api/actions { action, args }`
- `api/seed.ts` — Vercel serverless route: `POST /api/seed { secret }` (one-time seed, needs `SEED_SECRET`)
- `supabase-seed.sql` — the same migration + seed as one SQL file (paste into Supabase SQL Editor)
- `scripts/seed.ts` — creates tables + seeds demo data
- `scripts/smoke-test.ts` — real-Postgres smoke test (needs a local Postgres; set `TEST_DATABASE_URL`)
- `scripts/dev-server.ts` — local HTTP dev server for end-to-end checks
- `drizzle/0001_postgres.sql` — the table migration
