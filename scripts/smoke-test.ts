// Smoke test: runs the migration + a slice of the seed + the main API flows
// against a REAL local Postgres. No cloud account, no network.
// Usage: TEST_DATABASE_URL='postgres://lms:lms-test-only@127.0.0.1:5432/lms_test' bun run smoke
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
const { Pool } = pg;
import * as schema from "../server/src/schema.js";
import { dispatchAction } from "../server/src/actions.js";
import { hashPassword } from "../server/src/auth.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..");

const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgres://lms:lms-test-only@127.0.0.1:5432/lms_test"; // local throwaway test DB only

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}`, extra ?? ""); }
}
async function expectErr(name: string, fn: () => Promise<unknown>, match: string) {
  try {
    await fn();
    fail++;
    console.log(`  FAIL ${name} (no error thrown)`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes(match)) { pass++; console.log(`  PASS ${name}`); }
    else { fail++; console.log(`  FAIL ${name} (wrong error: ${msg})`); }
  }
}

async function main() {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL, ssl: false });
  const db = drizzle(pool, { schema }) as NodePgDatabase<typeof schema>;
  // Clean slate for repeatable runs.
  await pool.query(`DROP TABLE IF EXISTS sessions, holds, users, transactions, members, books, settings CASCADE`);

  // 1. Migration
  const migration = readFileSync(join(root, "drizzle/0001_postgres.sql"), "utf8");
  await pool.query(migration);
  console.log("Migration applied.");

  // 2. Minimal seed (settings + 1 book + 2 members + 2 users)
  await pool.query(
    `INSERT INTO settings (id, institution_name, fine_per_day, loan_days, max_books, max_renewals)
     VALUES (1, 'Goel Institute of Technology and Management', 1, 14, 3, 2)`,
  );
  await pool.query(
    `INSERT INTO books (id, title, author, isbn, category, publisher, edition_year, total_copies, shelf, semester)
     VALUES (1, 'Let Us C', 'Yashavant Kanetkar', '9788183331630', 'First Year', 'BPB Publications', 2007, 2, 'FY-1', '1'),
            (2, 'The C Programming Language', 'Brian W. Kernighan, Dennis MacAlistair Ritchie', '9780131103627', 'CSE', 'Prentice Hall', 1988, 1, 'CSE-1', '3')`,
  );
  await pool.query(
    `INSERT INTO members (id, name, roll_no, branch, member_type, phone, class_section, semester)
     VALUES (1, 'Abhi Yadav', '2503600100006', 'CSE', 'Student', '', 'CSE-3A', '3'),
            (2, 'Ankul Rajbhar', '2503600100039', 'CSE', 'Student', '', 'CSE-3A', '3'),
            (3, 'Ankit Yadav', '2503600100038', 'CSE', 'Student', '', 'CSE-3A', '3')`,
  );
  await pool.query(
    `INSERT INTO users (id, name, username, password_hash, role, member_id)
     VALUES (1, 'Library Admin', 'admin', $1, 'Admin', NULL),
            (2, 'Abhi Yadav', 'abhi', $2, 'Student', 1)`,
    [hashPassword("admin123"), hashPassword("abhi123")],
  );
  console.log("Minimal seed inserted.");

  const call = (action: string, args: Record<string, unknown> = {}) => dispatchAction(db, action, args);

  // 3. Login
  const login = (await call("login", { username: "admin", password: "admin123" })) as { token: string; user: { username: string } };
  check("login admin works", login.user.username === "admin" && typeof login.token === "string");
  const adminTok = login.token;
  await expectErr("login wrong password refused", () => call("login", { username: "admin", password: "nope" }), "Galat username");

  const studentLogin = (await call("login", { username: "abhi", password: "abhi123" })) as { token: string };
  const stuTok = studentLogin.token;

  // 4. Dashboard + books
  const dash = (await call("getDashboard", { sessionToken: adminTok })) as { stats: { totalBooks: number; totalMembers: number } };
  check("dashboard counts", dash.stats.totalBooks === 2 && dash.stats.totalMembers === 3);
  await expectErr("dashboard blocked for student", () => call("getDashboard", { sessionToken: stuTok }), "Sirf Admin");
  const books = (await call("listBooks", { sessionToken: adminTok, query: "" })) as { books: Array<{ availableCopies: number }> };
  check("listBooks returns 2", books.books.length === 2);

  // 5. Issue / due date / renewal / return / fine
  const issue = (await call("issueBook", { sessionToken: adminTok, bookId: 2, memberId: 1, issueDate: "2026-11-10" })) as { id: number; dueDate: string };
  check("issue due date = +14 days", issue.dueDate === "2026-11-24", issue);
  await expectErr("duplicate issue refused", () => call("issueBook", { sessionToken: adminTok, bookId: 2, memberId: 1, issueDate: "2026-11-10" }), "No copy available");
  const renew = (await call("renewBook", { sessionToken: stuTok, transactionId: issue.id })) as { dueDate: string; renewals: number };
  check("student renews own loan", renew.renewals === 1);
  // Issue a second book to member 2, then student 1 tries to renew it -> refused
  const issue2 = (await call("issueBook", { sessionToken: adminTok, bookId: 1, memberId: 2, issueDate: "2026-11-30" })) as { id: number };
  await expectErr("cross-account renew refused", () => call("renewBook", { sessionToken: stuTok, transactionId: issue2.id }), "sirf apni khud ki book");
  const ret = (await call("returnBook", { sessionToken: adminTok, transactionId: 1, returnDate: "2026-11-30" })) as { fineAmount: number; overdueDays: number };
  // due was renewed to today+14, so returning 2026-11-30 is on time -> fine 0. Renewed due = 2026-11-30 + 14 = 2026-12-14.
  check("return after renewal: fine 0", ret.fineAmount === 0 && ret.overdueDays === 0, ret);
  await expectErr("double return refused", () => call("returnBook", { sessionToken: adminTok, transactionId: 1, returnDate: "2026-11-30" }), "already returned");

  // Late fine: issue with old date, return late
  const issue3 = (await call("issueBook", { sessionToken: adminTok, bookId: 2, memberId: 1, issueDate: "2026-11-01" })) as { id: number; dueDate: string };
  check("late issue due date", issue3.dueDate === "2026-11-15");
  const ret3 = (await call("returnBook", { sessionToken: adminTok, transactionId: issue3.id, returnDate: "2026-11-21" })) as { fineAmount: number; overdueDays: number };
  check("6 days late = ₹6 fine", ret3.fineAmount === 6 && ret3.overdueDays === 6, ret3);
  const paid = (await call("markFinePaid", { sessionToken: adminTok, transactionId: issue3.id, paidDate: "2026-11-21" })) as { ok: boolean };
  check("mark fine paid", paid.ok === true);
  await expectErr("double pay refused", () => call("markFinePaid", { sessionToken: adminTok, transactionId: issue3.id }), "pehle se paid");

  // 6. Holds: issue all copies of book 1 (2 copies) then place hold as member 3
  await call("issueBook", { sessionToken: adminTok, bookId: 1, memberId: 1, issueDate: "2026-11-30" });
  // book 1 now: 1 copy issued to member 2, 1 to member 1 -> 0 available
  const hold = (await call("placeHold", { sessionToken: adminTok, bookId: 1, memberId: 3 })) as { id: number; position: number };
  check("hold placed at position 1", hold.position === 1, hold);
  await expectErr("hold refused when copy available", () => call("placeHold", { sessionToken: adminTok, bookId: 2, memberId: 3 }), "copy available hai");
  // Return member 2's copy -> hold promotes to ready
  const member2Loans = (await call("listTransactions", { sessionToken: adminTok, filter: "issued" })) as { transactions: Array<{ id: number; bookId: number; memberId: number }> };
  const m2Loan = member2Loans.transactions.find((t) => t.bookId === 1 && t.memberId === 2)!;
  await call("returnBook", { sessionToken: adminTok, transactionId: m2Loan.id, returnDate: "2026-11-30" });
  const holds = (await call("listHolds", { sessionToken: adminTok })) as { holds: Array<{ status: string }>; pullList: unknown[] };
  check("hold promoted to ready on return", holds.pullList.length === 1 && holds.holds[0]?.status === "ready", holds);

  // 7. My data isolation
  const mine = (await call("getMyData", { sessionToken: stuTok })) as { member: { name: string } | null; transactions: Array<{ memberId: number }> };
  check("myData only own member", mine.member?.name === "Abhi Yadav" && mine.transactions.every((t) => t.memberId === 1));

  // 8. Report + reminders
  const report = (await call("getReport", { sessionToken: adminTok })) as { totalFineCollected: number; totalFineUnpaid: number };
  check("report collected = 6", report.totalFineCollected === 6, report);
  const reminders = (await call("getReminders", { sessionToken: adminTok })) as { reminders: unknown[] };
  check("reminders shape ok", Array.isArray(reminders.reminders));

  // 9. Users / settings
  const users = (await call("listUsers", { sessionToken: adminTok })) as { users: Array<{ username: string }> };
  check("listUsers has 2", users.users.length === 2);
  await expectErr("student cannot list users", () => call("listUsers", { sessionToken: stuTok }), "Sirf Admin");
  const settings = (await call("getSettings", {})) as { finePerDay: number; loanDays: number };
  check("settings defaults", settings.finePerDay === 1 && settings.loanDays === 14);

  await pool.end();
  console.log(`\nSmoke test: ${pass} passed, ${fail} failed.`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
