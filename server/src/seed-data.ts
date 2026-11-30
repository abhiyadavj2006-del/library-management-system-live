// Shared seed data + seeding logic, used by BOTH:
//  - scripts/seed.ts (run from a terminal: bun run seed)
//  - api/seed.ts (Vercel route: POST /api/seed { secret }, for networks
//    that can reach Supabase Postgres — e.g. right after deploy)
// The data was extracted from the live Muse space demo on 30 Nov 2026:
// 159 AKTU books (seed-books.json), 6 members, 8 login users, 12
// transactions. Upserts by id, so re-running is safe.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { hashPassword } from "./auth";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "..", ".."); // server/src -> project root

export const MIGRATION_SQL = readFileSync(join(root, "drizzle/0001_postgres.sql"), "utf8");

type SeedBook = {
  id: number; title: string; author: string; isbn: string; category: string;
  publisher: string; editionYear: number | null; totalCopies: number;
  shelf: string; semester: string; coverUrl: string | null;
};

export const SEED_BOOKS = JSON.parse(
  readFileSync(join(root, "server/src/seed-books.json"), "utf8"),
) as SeedBook[];

// Members as in the live demo (ids kept so transactions stay linked).
export const MEMBERS = [
  { id: 1, name: "Rahul Verma", rollNo: "TEST-STU-001", branch: "CSE", memberType: "Student", phone: "9876543210", classSection: "CSE-3A", semester: "3" },
  { id: 2, name: "Dr. Neha Sharma", rollNo: "TEST-FAC-001", branch: "CSE", memberType: "Faculty", phone: "9876543211", classSection: "", semester: "" },
  { id: 4, name: "Abhi Yadav", rollNo: "2503600100006", branch: "CSE", memberType: "Student", phone: "", classSection: "CSE-3A", semester: "3" },
  { id: 5, name: "Kamal Nayan Tiwari", rollNo: "GUIDE-001", branch: "CSE", memberType: "Faculty", phone: "", classSection: "", semester: "" },
  { id: 6, name: "Ankul Rajbhar", rollNo: "2503600100039", branch: "CSE", memberType: "Student", phone: "", classSection: "CSE-3A", semester: "3" },
  { id: 7, name: "Ankit Yadav", rollNo: "2503600100038", branch: "CSE", memberType: "Student", phone: "", classSection: "CSE-3A", semester: "3" },
];

// Login accounts from the live demo. Passwords are the demo passwords;
// they are hashed here at seed time and only the hash is stored.
export const USERS = [
  { id: 1, name: "Library Admin", username: "admin", password: "admin123", role: "Admin", memberId: null as number | null },
  { id: 2, name: "Rahul Verma", username: "student1", password: "student123", role: "Student", memberId: 1 },
  { id: 3, name: "Dr. Neha Sharma", username: "faculty1", password: "faculty123", role: "Faculty", memberId: 2 },
  { id: 4, name: "Abhi Yadav", username: "abhi", password: "abhi123", role: "Student", memberId: 4 },
  { id: 5, name: "Abhishek Tripathi", username: "abhishek", password: "abhishek123", role: "Student", memberId: null },
  { id: 6, name: "Kamal Nayan Tiwari", username: "kamal", password: "kamal123", role: "Faculty", memberId: 5 },
  { id: 7, name: "Ankul Rajbhar", username: "ankul", password: "ankul123", role: "Student", memberId: 6 },
  { id: 8, name: "Ankit Yadav", username: "ankit", password: "ankit123", role: "Student", memberId: 7 },
];

// Live transactions from the demo (12 rows, ids kept).
export const TRANSACTIONS = [
  { id: 1, bookId: 3, memberId: 1, issueDate: "2026-11-30", dueDate: "2026-12-14", returnDate: "2026-11-30", fineAmount: 0, finePaid: false, finePaidDate: null as string | null, renewals: 1, status: "returned" },
  { id: 2, bookId: 1, memberId: 1, issueDate: "2026-11-30", dueDate: "2026-12-14", returnDate: "2026-11-30", fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 0, status: "returned" },
  { id: 3, bookId: 3, memberId: 2, issueDate: "2026-11-30", dueDate: "2026-12-14", returnDate: "2026-11-30", fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 0, status: "returned" },
  { id: 4, bookId: 2, memberId: 1, issueDate: "2026-11-10", dueDate: "2026-11-24", returnDate: "2026-11-30", fineAmount: 6, finePaid: true, finePaidDate: "2026-11-30", renewals: 0, status: "returned" },
  { id: 5, bookId: 6, memberId: 1, issueDate: "2026-11-30", dueDate: "2026-12-14", returnDate: "2026-11-30", fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 2, status: "returned" },
  { id: 6, bookId: 5, memberId: 1, issueDate: "2026-11-30", dueDate: "2026-12-14", returnDate: "2026-11-30", fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 0, status: "returned" },
  { id: 7, bookId: 4, memberId: 1, issueDate: "2026-11-30", dueDate: "2026-12-14", returnDate: "2026-11-30", fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 0, status: "returned" },
  { id: 8, bookId: 1, memberId: 4, issueDate: "2026-11-30", dueDate: "2026-12-14", returnDate: "2026-11-30", fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 0, status: "returned" },
  { id: 9, bookId: 8, memberId: 6, issueDate: "2026-11-05", dueDate: "2026-11-19", returnDate: "2026-11-30", fineAmount: 11, finePaid: false, finePaidDate: null, renewals: 0, status: "returned" },
  { id: 10, bookId: 1, memberId: 4, issueDate: "2026-11-30", dueDate: "2026-12-14", returnDate: null, fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 0, status: "issued" },
  { id: 11, bookId: 10, memberId: 7, issueDate: "2026-11-01", dueDate: "2026-11-15", returnDate: null, fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 0, status: "issued" },
  { id: 12, bookId: 12, memberId: 1, issueDate: "2026-11-01", dueDate: "2026-11-15", returnDate: null, fineAmount: 0, finePaid: false, finePaidDate: null, renewals: 0, status: "issued" },
];

export async function seedDatabase(pool: Pool): Promise<{ books: number; members: number; users: number; transactions: number }> {
  await pool.query(MIGRATION_SQL);

  await pool.query(
    `INSERT INTO settings (id, institution_name, fine_per_day, loan_days, max_books, max_renewals)
     VALUES (1, $1, 1, 14, 3, 2)
     ON CONFLICT (id) DO UPDATE SET institution_name = EXCLUDED.institution_name`,
    ["Goel Institute of Technology and Management"],
  );

  for (const b of SEED_BOOKS) {
    await pool.query(
      `INSERT INTO books (id, title, author, isbn, category, publisher, edition_year, total_copies, shelf, semester, cover_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO UPDATE SET title=EXCLUDED.title, author=EXCLUDED.author, isbn=EXCLUDED.isbn,
         category=EXCLUDED.category, publisher=EXCLUDED.publisher, edition_year=EXCLUDED.edition_year,
         total_copies=EXCLUDED.total_copies, shelf=EXCLUDED.shelf, semester=EXCLUDED.semester, cover_url=EXCLUDED.cover_url`,
      [b.id, b.title, b.author, b.isbn ?? "", b.category ?? "General", b.publisher ?? "", b.editionYear ?? null, b.totalCopies ?? 1, b.shelf ?? "", b.semester ?? "", b.coverUrl ?? null],
    );
  }

  for (const m of MEMBERS) {
    // Resolve id collisions first: a row holding this roll_no under a
    // different id (e.g. leftover test data) would break the unique
    // constraint — the seed snapshot wins.
    await pool.query(`DELETE FROM members WHERE roll_no = $1 AND id <> $2`, [m.rollNo, m.id]);
    await pool.query(
      `INSERT INTO members (id, name, roll_no, branch, member_type, phone, class_section, semester)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, roll_no=EXCLUDED.roll_no, branch=EXCLUDED.branch,
         member_type=EXCLUDED.member_type, phone=EXCLUDED.phone, class_section=EXCLUDED.class_section, semester=EXCLUDED.semester`,
      [m.id, m.name, m.rollNo, m.branch, m.memberType, m.phone, m.classSection, m.semester],
    );
  }

  for (const u of USERS) {
    await pool.query(`DELETE FROM users WHERE username = $1 AND id <> $2`, [u.username, u.id]);
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role, member_id)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, username=EXCLUDED.username,
         password_hash=EXCLUDED.password_hash, role=EXCLUDED.role, member_id=EXCLUDED.member_id`,
      [u.id, u.name, u.username, hashPassword(u.password), u.role, u.memberId],
    );
  }

  for (const t of TRANSACTIONS) {
    await pool.query(
      `INSERT INTO transactions (id, book_id, member_id, issue_date, due_date, return_date, fine_amount, fine_paid, fine_paid_date, renewals, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (id) DO UPDATE SET book_id=EXCLUDED.book_id, member_id=EXCLUDED.member_id,
         issue_date=EXCLUDED.issue_date, due_date=EXCLUDED.due_date, return_date=EXCLUDED.return_date,
         fine_amount=EXCLUDED.fine_amount, fine_paid=EXCLUDED.fine_paid, fine_paid_date=EXCLUDED.fine_paid_date,
         renewals=EXCLUDED.renewals, status=EXCLUDED.status`,
      [t.id, t.bookId, t.memberId, t.issueDate, t.dueDate, t.returnDate, t.fineAmount, t.finePaid, t.finePaidDate, t.renewals, t.status],
    );
  }

  await pool.query(`SELECT setval(pg_get_serial_sequence('books','id'), (SELECT MAX(id) FROM books))`);
  await pool.query(`SELECT setval(pg_get_serial_sequence('members','id'), (SELECT MAX(id) FROM members))`);
  await pool.query(`SELECT setval(pg_get_serial_sequence('transactions','id'), (SELECT MAX(id) FROM transactions))`);
  await pool.query(`SELECT setval(pg_get_serial_sequence('users','id'), (SELECT MAX(id) FROM users))`);
  await pool.query(`SELECT setval(pg_get_serial_sequence('holds','id'), 1, false)`);

  return { books: SEED_BOOKS.length, members: MEMBERS.length, users: USERS.length, transactions: TRANSACTIONS.length };
}
