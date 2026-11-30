// Server actions for the Library Management System (Postgres port).
// Plain async functions — no @hatch/space-sdk. Each action declares a zod
// request schema; `dispatch()` validates and calls the handler.
// Behaviour matches the live Muse space demo (verified 30 Nov 2026):
// fine ₹1/day after the loan period, max 3 books per member, max 2
// renewals, hold/reserve queue, salted-hash login with session tokens.
import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "./db.js";
import * as schema from "./schema.js";
import {
  createSession,
  deleteSession,
  getSessionUser,
  hashPassword,
  requireAdmin,
  requireLogin,
  verifyPassword,
  type SessionUser,
} from "./auth.js";
import seedBooks from "./seed-books.json" with { type: "json" };

// ---------------------------------------------------------------- helpers
export type Ctx = { db: Db; user: SessionUser | null };

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function diffDays(fromStr: string, toStr: string): number {
  return Math.round((new Date(`${toStr}T00:00:00`).getTime() - new Date(`${fromStr}T00:00:00`).getTime()) / 86400000);
}
function fineFor(dueDate: string, endDate: string, perDay: number): number {
  const overdue = diffDays(dueDate, endDate);
  return overdue > 0 ? overdue * perDay : 0;
}

export type Settings = {
  institutionName: string;
  finePerDay: number;
  loanDays: number;
  maxBooks: number;
  maxRenewals: number;
};

const DEFAULT_SETTINGS: Settings = {
  institutionName: "Goel Institute of Technology and Management",
  finePerDay: 1,
  loanDays: 14,
  maxBooks: 3,
  maxRenewals: 2,
};

async function getSettingsRow(db: Db): Promise<Settings> {
  const rows = await db.select().from(schema.settings).where(eq(schema.settings.id, 1));
  const s = rows[0];
  if (!s) return DEFAULT_SETTINGS;
  return {
    institutionName: s.institutionName,
    finePerDay: s.finePerDay,
    loanDays: s.loanDays,
    maxBooks: s.maxBooks,
    maxRenewals: s.maxRenewals,
  };
}

async function ensureSettings(db: Db): Promise<void> {
  await db
    .insert(schema.settings)
    .values({ id: 1, ...DEFAULT_SETTINGS })
    .onConflictDoNothing();
}

// ---------------------------------------------------------------- output shapes
export type BookOut = {
  id: number; title: string; author: string; isbn: string; category: string;
  publisher: string; editionYear: number | null; totalCopies: number;
  availableCopies: number; shelf: string; semester: string; coverUrl: string | null;
};
export type MemberOut = {
  id: number; name: string; rollNo: string; branch: string; memberType: string;
  phone: string; activeIssues: number; classSection: string; semester: string;
};
export type TxnOut = {
  id: number; bookId: number; bookTitle: string; memberId: number; memberName: string;
  memberRoll: string; issueDate: string; dueDate: string; returnDate: string | null;
  fineAmount: number; finePaid: boolean; finePaidDate: string | null; liveFine: number;
  overdueDays: number; renewals: number; status: string;
};
export type UserOut = {
  id: number; name: string; username: string; role: string;
  memberId: number | null; memberName: string | null; memberRoll: string | null;
};
export type HoldOut = {
  id: number; bookId: number; bookTitle: string; memberId: number; memberName: string;
  memberRoll: string; status: string; position: number; createdAt: string;
};

type MemberRow = typeof schema.members.$inferSelect;
type TxnRow = typeof schema.transactions.$inferSelect;

async function enrichTxns(db: Db, txns: TxnRow[], settings: Settings): Promise<TxnOut[]> {
  const [books, members] = await Promise.all([
    db.select().from(schema.books),
    db.select().from(schema.members),
  ]);
  const bookMap = new Map(books.map((b) => [b.id, b]));
  const memberMap = new Map(members.map((m) => [m.id, m]));
  const today = todayStr();
  return txns.map((t) => {
    const isIssued = t.status === "issued";
    const end = isIssued ? today : (t.returnDate ?? today);
    const overdueDays = Math.max(0, diffDays(t.dueDate, end));
    return {
      id: t.id, bookId: t.bookId, bookTitle: bookMap.get(t.bookId)?.title ?? "Deleted book",
      memberId: t.memberId, memberName: memberMap.get(t.memberId)?.name ?? "Deleted member",
      memberRoll: memberMap.get(t.memberId)?.rollNo ?? "",
      issueDate: t.issueDate, dueDate: t.dueDate, returnDate: t.returnDate,
      fineAmount: t.fineAmount, finePaid: t.finePaid, finePaidDate: t.finePaidDate,
      liveFine: isIssued ? fineFor(t.dueDate, today, settings.finePerDay) : t.fineAmount,
      overdueDays, renewals: t.renewals, status: t.status,
    };
  });
}

async function bookList(db: Db, query: string): Promise<BookOut[]> {
  const [rows, issued] = await Promise.all([
    db.select().from(schema.books).orderBy(asc(schema.books.title)),
    db.select().from(schema.transactions).where(eq(schema.transactions.status, "issued")),
  ]);
  const issuedCount = new Map<number, number>();
  for (const t of issued) issuedCount.set(t.bookId, (issuedCount.get(t.bookId) ?? 0) + 1);
  const q = query.trim().toLowerCase();
  return rows
    .filter((b) => !q || b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
      || b.isbn.toLowerCase().includes(q) || b.category.toLowerCase().includes(q)
      || (b.semester && `sem ${b.semester}`.includes(q)))
    .map((b) => ({
      id: b.id, title: b.title, author: b.author, isbn: b.isbn, category: b.category,
      publisher: b.publisher, editionYear: b.editionYear, totalCopies: b.totalCopies,
      availableCopies: Math.max(0, b.totalCopies - (issuedCount.get(b.id) ?? 0)),
      shelf: b.shelf, semester: b.semester, coverUrl: b.coverUrl,
    }));
}

function userOut(u: typeof schema.users.$inferSelect, member?: MemberRow | null): UserOut {
  return {
    id: u.id, name: u.name, username: u.username, role: u.role, memberId: u.memberId,
    memberName: member?.name ?? null, memberRoll: member?.rollNo ?? null,
  };
}

// ---------------------------------------------------------------- ISBN lookup
type IsbnResult = {
  found: boolean; title: string; author: string; publisher: string;
  editionYear: number | null; coverUrl: string | null;
};

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { "User-Agent": "LibraryManagementSystem/1.0 (BCC351 mini project)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<unknown>;
}

async function fetchWithRetry(url: string): Promise<unknown> {
  try {
    return await fetchJson(url);
  } catch {
    return await fetchJson(url); // one retry — a single dropped request never reports a valid ISBN as missing
  }
}

function cleanIsbn(isbn: string): string {
  return isbn.replace(/[^0-9Xx]/g, "");
}

async function lookupIsbnImpl(rawIsbn: string): Promise<IsbnResult> {
  const isbn = cleanIsbn(rawIsbn);
  const notFound: IsbnResult = { found: false, title: "", author: "", publisher: "", editionYear: null, coverUrl: null };
  if (!isbn) return notFound;

  // 1) Open Library edition record
  try {
    const ed = (await fetchWithRetry(`https://openlibrary.org/isbn/${isbn}.json`)) as Record<string, unknown>;
    if (ed && typeof ed.title === "string") {
      const authorKeys = Array.isArray(ed.authors)
        ? (ed.authors as Array<Record<string, unknown>>).map((a) => String((a as { key?: string }).key ?? "")).filter(Boolean)
        : [];
      const names: string[] = [];
      for (const key of authorKeys.slice(0, 4)) {
        try {
          const au = (await fetchWithRetry(`https://openlibrary.org${key}.json`)) as Record<string, unknown>;
          if (typeof au.name === "string") names.push(au.name);
        } catch { /* ignore a single author fetch failing */ }
      }
      const year = typeof ed.publish_date === "string" ? Number(ed.publish_date.slice(-4)) : NaN;
      const covers = Array.isArray(ed.covers) ? (ed.covers as number[]) : [];
      return {
        found: true,
        title: ed.title,
        author: names.join(", "),
        publisher: Array.isArray(ed.publishers) ? String(ed.publishers[0] ?? "") : "",
        editionYear: Number.isFinite(year) ? year : null,
        coverUrl: covers[0] ? `https://covers.openlibrary.org/b/id/${covers[0]}-L.jpg` : `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`,
      };
    }
  } catch { /* fall through to the search index */ }

  // 2) Open Library search index
  try {
    const s = (await fetchWithRetry(`https://openlibrary.org/search.json?isbn=${isbn}`)) as Record<string, unknown>;
    const docs = Array.isArray(s.docs) ? (s.docs as Array<Record<string, unknown>>) : [];
    const doc = docs[0];
    if (doc && typeof doc.title === "string") {
      return {
        found: true,
        title: doc.title,
        author: Array.isArray(doc.author_name) ? (doc.author_name as string[]).join(", ") : "",
        publisher: Array.isArray(doc.publisher) ? String(doc.publisher[0] ?? "") : "",
        editionYear: typeof doc.first_publish_year === "number" ? doc.first_publish_year : null,
        coverUrl: typeof doc.cover_i === "number" ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg`,
      };
    }
  } catch { /* fall through to Google Books */ }

  // 3) Google Books
  try {
    const g = (await fetchWithRetry(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`)) as Record<string, unknown>;
    const items = Array.isArray(g.items) ? (g.items as Array<Record<string, unknown>>) : [];
    const info = (items[0]?.volumeInfo ?? {}) as Record<string, unknown>;
    if (typeof info.title === "string") {
      const year = typeof info.publishedDate === "string" ? Number(info.publishedDate.slice(0, 4)) : NaN;
      const links = (info.imageLinks ?? {}) as Record<string, unknown>;
      return {
        found: true,
        title: info.title,
        author: Array.isArray(info.authors) ? (info.authors as string[]).join(", ") : "",
        publisher: typeof info.publisher === "string" ? info.publisher : "",
        editionYear: Number.isFinite(year) ? year : null,
        coverUrl: typeof links.thumbnail === "string" ? links.thumbnail : null,
      };
    }
  } catch { /* no more sources */ }

  return notFound;
}

// ---------------------------------------------------------------- CSV helpers
function csvEscape(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { cur.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      cur.push(field); field = "";
      if (cur.length > 1 || cur[0] !== "") rows.push(cur);
      cur = [];
    } else field += ch;
  }
  if (field !== "" || cur.length > 0) { cur.push(field); rows.push(cur); }
  if (rows.length === 0) return [];
  const header = rows[0]!.map((h) => h.trim());
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    header.forEach((h, i) => { obj[h] = (r[i] ?? "").trim(); });
    return obj;
  });
}

// ---------------------------------------------------------------- actions
const tokenSchema = z.object({ sessionToken: z.string().min(1) });

type Handler = (ctx: Ctx, args: never) => Promise<unknown>;
type ActionDef = { request: z.ZodTypeAny; handler: Handler };

function def<R extends z.ZodTypeAny>(request: R, handler: (ctx: Ctx, args: z.infer<R>) => Promise<unknown>): ActionDef {
  return { request, handler: handler as Handler };
}

export const Actions: Record<string, ActionDef> = {
  // ---------------------------------------------------------- auth
  login: def(
    z.object({ username: z.string().trim().min(1), password: z.string().min(1) }),
    async ({ db }, args) => {
      await ensureSettings(db);
      const allUsers = await db.select().from(schema.users);
      if (allUsers.length === 0) {
        // First use: seed the default admin (admin / admin123).
        await db.insert(schema.users).values({
          name: "Library Admin", username: "admin",
          passwordHash: hashPassword("admin123"), role: "Admin", memberId: null,
        });
      }
      const rows = await db.select().from(schema.users).where(eq(schema.users.username, args.username));
      const u = rows[0];
      if (!u || !verifyPassword(args.password, u.passwordHash)) {
        throw new Error("Galat username ya password. Dobara try karo.");
      }
      const token = await createSession(db, u.id);
      return { token, user: { id: u.id, name: u.name, username: u.username, role: u.role, memberId: u.memberId } };
    },
  ),

  logout: def(tokenSchema, async ({ db }, args) => {
    await deleteSession(db, args.sessionToken);
    return { ok: true as const };
  }),

  // ---------------------------------------------------------- settings
  getSettings: def(z.object({}), async ({ db }) => {
    await ensureSettings(db);
    return getSettingsRow(db);
  }),

  updateSettings: def(
    z.object({
      sessionToken: z.string().min(1),
      institutionName: z.string().trim().min(1).max(200),
      finePerDay: z.number().int().min(0).max(100),
      loanDays: z.number().int().min(1).max(90),
      maxBooks: z.number().int().min(1).max(10),
      maxRenewals: z.number().int().min(0).max(5),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      await ensureSettings(db);
      await db.update(schema.settings).set({
        institutionName: args.institutionName, finePerDay: args.finePerDay,
        loanDays: args.loanDays, maxBooks: args.maxBooks, maxRenewals: args.maxRenewals,
      }).where(eq(schema.settings.id, 1));
      return { ok: true as const };
    },
  ),

  // ---------------------------------------------------------- dashboard
  getDashboard: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const settings = await getSettingsRow(db);
    const [allBooks, allMembers, allTxns] = await Promise.all([
      db.select().from(schema.books),
      db.select().from(schema.members),
      db.select().from(schema.transactions).orderBy(desc(schema.transactions.id)),
    ]);
    const enriched = await enrichTxns(db, allTxns, settings);
    const issued = enriched.filter((t) => t.status === "issued");
    const overdue = issued.filter((t) => t.overdueDays > 0).sort((a, b) => b.overdueDays - a.overdueDays);
    const returned = enriched.filter((t) => t.status === "returned");
    return {
      today: todayStr(),
      stats: {
        totalBooks: allBooks.length,
        totalCopies: allBooks.reduce((s, b) => s + b.totalCopies, 0),
        totalMembers: allMembers.length,
        issuedNow: issued.length,
        overdueNow: overdue.length,
        totalFineCollected: returned.filter((t) => t.finePaid).reduce((s, t) => s + t.fineAmount, 0),
        totalFinePending: overdue.reduce((s, t) => s + t.liveFine, 0),
        returnedTotal: returned.length,
      },
      overdue,
      recent: enriched.slice(0, 8),
    };
  }),

  // ---------------------------------------------------------- books
  listBooks: def(
    z.object({ sessionToken: z.string().min(1), query: z.string().max(100).default("") }),
    async ({ db, user }, args) => {
      requireLogin(user);
      return { books: await bookList(db, args.query) };
    },
  ),

  addBook: def(
    z.object({
      sessionToken: z.string().min(1),
      title: z.string().trim().min(1).max(200), author: z.string().trim().min(1).max(150),
      isbn: z.string().trim().max(30).default(""), category: z.string().trim().max(60).default("General"),
      publisher: z.string().trim().max(120).default(""), editionYear: z.number().int().min(1900).max(2100).nullable().default(null),
      totalCopies: z.number().int().min(1).max(500).default(1), shelf: z.string().trim().max(30).default(""),
      semester: z.string().trim().max(10).default(""), coverUrl: z.string().trim().max(500).default(""),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const r = await db.insert(schema.books).values({
        title: args.title, author: args.author, isbn: args.isbn, category: args.category || "General",
        publisher: args.publisher, editionYear: args.editionYear, totalCopies: args.totalCopies,
        shelf: args.shelf, semester: args.semester, coverUrl: args.coverUrl || null,
      }).returning({ id: schema.books.id });
      return { id: r[0]!.id };
    },
  ),

  updateBook: def(
    z.object({
      sessionToken: z.string().min(1), id: z.number().int().positive(),
      title: z.string().trim().min(1).max(200), author: z.string().trim().min(1).max(150),
      isbn: z.string().trim().max(30).default(""), category: z.string().trim().max(60).default("General"),
      publisher: z.string().trim().max(120).default(""), editionYear: z.number().int().min(1900).max(2100).nullable().default(null),
      totalCopies: z.number().int().min(1).max(500).default(1), shelf: z.string().trim().max(30).default(""),
      semester: z.string().trim().max(10).default(""), coverUrl: z.string().trim().max(500).default(""),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      await db.update(schema.books).set({
        title: args.title, author: args.author, isbn: args.isbn, category: args.category || "General",
        publisher: args.publisher, editionYear: args.editionYear, totalCopies: args.totalCopies,
        shelf: args.shelf, semester: args.semester, coverUrl: args.coverUrl || null,
      }).where(eq(schema.books.id, args.id));
      return { ok: true as const };
    },
  ),

  deleteBook: def(
    z.object({ sessionToken: z.string().min(1), id: z.number().int().positive() }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const history = await db.select().from(schema.transactions).where(eq(schema.transactions.bookId, args.id));
      if (history.length > 0) throw new Error("Is book ka issue/return history hai, isliye delete nahi kar sakte.");
      await db.delete(schema.books).where(eq(schema.books.id, args.id));
      return { ok: true as const };
    },
  ),

  // ---------------------------------------------------------- members
  listMembers: def(
    z.object({ sessionToken: z.string().min(1), query: z.string().max(100).default("") }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const [rows, issued] = await Promise.all([
        db.select().from(schema.members).orderBy(asc(schema.members.name)),
        db.select().from(schema.transactions).where(eq(schema.transactions.status, "issued")),
      ]);
      const counts = new Map<number, number>();
      for (const t of issued) counts.set(t.memberId, (counts.get(t.memberId) ?? 0) + 1);
      const q = args.query.trim().toLowerCase();
      return {
        members: rows
          .filter((m) => !q || m.name.toLowerCase().includes(q) || m.rollNo.toLowerCase().includes(q))
          .map((m): MemberOut => ({
            id: m.id, name: m.name, rollNo: m.rollNo, branch: m.branch, memberType: m.memberType,
            phone: m.phone, activeIssues: counts.get(m.id) ?? 0, classSection: m.classSection, semester: m.semester,
          })),
      };
    },
  ),

  addMember: def(
    z.object({
      sessionToken: z.string().min(1),
      name: z.string().trim().min(1).max(120), rollNo: z.string().trim().min(1).max(40),
      branch: z.string().trim().max(40).default("CSE"),
      memberType: z.enum(["Student", "Faculty"]).default("Student"),
      phone: z.string().trim().max(20).default(""),
      semester: z.string().trim().max(10).default(""),
      classSection: z.string().trim().max(20).default(""),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const existing = await db.select().from(schema.members).where(eq(schema.members.rollNo, args.rollNo));
      if (existing.length > 0) throw new Error(`Roll / ID "${args.rollNo}" is already registered.`);
      const r = await db.insert(schema.members).values({
        name: args.name, rollNo: args.rollNo, branch: args.branch || "CSE",
        memberType: args.memberType, phone: args.phone, semester: args.semester, classSection: args.classSection,
      }).returning({ id: schema.members.id });
      return { id: r[0]!.id };
    },
  ),

  updateMember: def(
    z.object({
      sessionToken: z.string().min(1), id: z.number().int().positive(),
      name: z.string().trim().min(1).max(120), rollNo: z.string().trim().min(1).max(40),
      branch: z.string().trim().max(40).default("CSE"),
      memberType: z.enum(["Student", "Faculty"]).default("Student"),
      phone: z.string().trim().max(20).default(""),
      semester: z.string().trim().max(10).default(""),
      classSection: z.string().trim().max(20).default(""),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      await db.update(schema.members).set({
        name: args.name, rollNo: args.rollNo, branch: args.branch || "CSE",
        memberType: args.memberType, phone: args.phone, semester: args.semester, classSection: args.classSection,
      }).where(eq(schema.members.id, args.id));
      return { ok: true as const };
    },
  ),

  deleteMember: def(
    z.object({ sessionToken: z.string().min(1), id: z.number().int().positive() }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const history = await db.select().from(schema.transactions).where(eq(schema.transactions.memberId, args.id));
      if (history.length > 0) throw new Error("Is member ka issue/return history hai, isliye delete nahi kar sakte.");
      await db.delete(schema.members).where(eq(schema.members.id, args.id));
      return { ok: true as const };
    },
  ),

  // ---------------------------------------------------------- circulation
  listTransactions: def(
    z.object({ sessionToken: z.string().min(1), filter: z.enum(["all", "issued", "returned", "overdue"]).default("all") }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const settings = await getSettingsRow(db);
      const allTxns = await db.select().from(schema.transactions).orderBy(desc(schema.transactions.id));
      let enriched = await enrichTxns(db, allTxns, settings);
      if (args.filter === "issued") enriched = enriched.filter((t) => t.status === "issued");
      if (args.filter === "returned") enriched = enriched.filter((t) => t.status === "returned");
      if (args.filter === "overdue") enriched = enriched.filter((t) => t.status === "issued" && t.overdueDays > 0);
      return { transactions: enriched, today: todayStr() };
    },
  ),

  issueBook: def(
    z.object({
      sessionToken: z.string().min(1),
      bookId: z.number().int().positive(), memberId: z.number().int().positive(),
      issueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const settings = await getSettingsRow(db);
      const bookRows = await db.select().from(schema.books).where(eq(schema.books.id, args.bookId));
      const book = bookRows[0];
      if (!book) throw new Error("Book not found.");
      const memberRows = await db.select().from(schema.members).where(eq(schema.members.id, args.memberId));
      if (!memberRows[0]) throw new Error("Member not found.");
      const issued = await db.select().from(schema.transactions).where(eq(schema.transactions.status, "issued"));
      const bookIssued = issued.filter((t) => t.bookId === args.bookId).length;
      if (bookIssued >= book.totalCopies) throw new Error("No copy available — all copies of this book are issued.");
      const memberIssued = issued.filter((t) => t.memberId === args.memberId).length;
      if (memberIssued >= settings.maxBooks) throw new Error(`This member already has ${settings.maxBooks} books issued (maximum limit).`);
      if (issued.some((t) => t.bookId === args.bookId && t.memberId === args.memberId)) throw new Error("This member already has this book issued.");
      const dueDate = addDays(args.issueDate, settings.loanDays);
      const r = await db.insert(schema.transactions).values({
        bookId: args.bookId, memberId: args.memberId, issueDate: args.issueDate,
        dueDate, status: "issued", fineAmount: 0,
      }).returning({ id: schema.transactions.id });
      // Fulfils the member's ready hold on this book, if any.
      const readyHolds = await db.select().from(schema.holds).where(
        and(eq(schema.holds.bookId, args.bookId), eq(schema.holds.memberId, args.memberId), eq(schema.holds.status, "ready")),
      );
      for (const h of readyHolds) {
        await db.update(schema.holds).set({ status: "cancelled" }).where(eq(schema.holds.id, h.id));
      }
      return { id: r[0]!.id, dueDate };
    },
  ),

  returnBook: def(
    z.object({
      sessionToken: z.string().min(1),
      transactionId: z.number().int().positive(), returnDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const settings = await getSettingsRow(db);
      const rows = await db.select().from(schema.transactions).where(eq(schema.transactions.id, args.transactionId));
      const t = rows[0];
      if (!t) throw new Error("Transaction not found.");
      if (t.status === "returned") throw new Error("This book is already returned.");
      const fine = fineFor(t.dueDate, args.returnDate, settings.finePerDay);
      const overdueDays = Math.max(0, diffDays(t.dueDate, args.returnDate));
      await db.update(schema.transactions).set({
        status: "returned", returnDate: args.returnDate, fineAmount: fine,
      }).where(eq(schema.transactions.id, args.transactionId));
      // Promote the next waiting hold on this book to ready.
      const waiting = await db.select().from(schema.holds).where(
        and(eq(schema.holds.bookId, t.bookId), eq(schema.holds.status, "waiting")),
      ).orderBy(asc(schema.holds.createdAt));
      const next = waiting[0];
      if (next) {
        await db.update(schema.holds).set({ status: "ready" }).where(eq(schema.holds.id, next.id));
      }
      return { ok: true as const, fineAmount: fine, overdueDays, nextHold: next ? next.memberId : null };
    },
  ),

  renewBook: def(
    z.object({ sessionToken: z.string().min(1), transactionId: z.number().int().positive() }),
    async ({ db, user }, args) => {
      const u = requireLogin(user);
      const settings = await getSettingsRow(db);
      const rows = await db.select().from(schema.transactions).where(eq(schema.transactions.id, args.transactionId));
      const t = rows[0];
      if (!t) throw new Error("Transaction not found.");
      if (t.status !== "issued") throw new Error("Sirf issued book renew ho sakti hai.");
      if (u.role !== "Admin" && t.memberId !== u.memberId) {
        throw new Error("Tum sirf apni khud ki book renew kar sakte ho.");
      }
      if (t.renewals >= settings.maxRenewals) {
        throw new Error(`Renewal limit poori ho gayi (max ${settings.maxRenewals} renewals).`);
      }
      const blockingHold = await db.select().from(schema.holds).where(
        and(eq(schema.holds.bookId, t.bookId), eq(schema.holds.status, "waiting")),
      );
      const readyHold = await db.select().from(schema.holds).where(
        and(eq(schema.holds.bookId, t.bookId), eq(schema.holds.status, "ready")),
      );
      if ([...blockingHold, ...readyHold].some((h) => h.memberId !== t.memberId)) {
        throw new Error("Is book par kisi aur member ka hold hai — renew nahi kar sakte.");
      }
      const newDue = addDays(todayStr(), settings.loanDays);
      await db.update(schema.transactions).set({ dueDate: newDue, renewals: t.renewals + 1 }).where(eq(schema.transactions.id, args.transactionId));
      return { ok: true as const, dueDate: newDue, renewals: t.renewals + 1 };
    },
  ),

  markFinePaid: def(
    z.object({
      sessionToken: z.string().min(1),
      transactionId: z.number().int().positive(),
      paidDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(""),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const rows = await db.select().from(schema.transactions).where(eq(schema.transactions.id, args.transactionId));
      const t = rows[0];
      if (!t) throw new Error("Transaction not found.");
      if (t.status !== "returned") throw new Error("Fine sirf returned book par pay mark kar sakte ho.");
      if (t.fineAmount <= 0) throw new Error("Is par koi fine nahi hai.");
      if (t.finePaid) throw new Error("Ye fine pehle se paid hai.");
      await db.update(schema.transactions).set({
        finePaid: true, finePaidDate: args.paidDate || todayStr(),
      }).where(eq(schema.transactions.id, args.transactionId));
      return { ok: true as const };
    },
  ),

  // ---------------------------------------------------------- holds
  placeHold: def(
    z.object({
      sessionToken: z.string().min(1),
      bookId: z.number().int().positive(), memberId: z.number().int().positive().optional(),
    }),
    async ({ db, user }, args) => {
      const u = requireLogin(user);
      const targetMemberId = u.role === "Admin" && args.memberId ? args.memberId : u.memberId;
      if (!targetMemberId) throw new Error("Is login se koi member linked nahi hai.");
      const bookRows = await db.select().from(schema.books).where(eq(schema.books.id, args.bookId));
      const book = bookRows[0];
      if (!book) throw new Error("Book not found.");
      const issued = await db.select().from(schema.transactions).where(eq(schema.transactions.status, "issued"));
      const available = book.totalCopies - issued.filter((t) => t.bookId === args.bookId).length;
      if (available > 0) throw new Error("Is book ki copy available hai — seedha issue karo, hold ki zaroorat nahi.");
      if (issued.some((t) => t.bookId === args.bookId && t.memberId === targetMemberId)) {
        throw new Error("Ye book tumhare paas pehle se issued hai.");
      }
      const existing = await db.select().from(schema.holds).where(
        and(eq(schema.holds.bookId, args.bookId), eq(schema.holds.memberId, targetMemberId)),
      );
      if (existing.some((h) => h.status === "waiting" || h.status === "ready")) {
        throw new Error("Tumhara hold is book par pehle se hai.");
      }
      const r = await db.insert(schema.holds).values({
        bookId: args.bookId, memberId: targetMemberId, status: "waiting",
      }).returning({ id: schema.holds.id });
      const queue = await db.select().from(schema.holds).where(
        and(eq(schema.holds.bookId, args.bookId), eq(schema.holds.status, "waiting")),
      ).orderBy(asc(schema.holds.createdAt));
      const position = queue.findIndex((h) => h.id === r[0]!.id) + 1;
      return { id: r[0]!.id, position };
    },
  ),

  cancelHold: def(
    z.object({ sessionToken: z.string().min(1), holdId: z.number().int().positive() }),
    async ({ db, user }, args) => {
      const u = requireLogin(user);
      const rows = await db.select().from(schema.holds).where(eq(schema.holds.id, args.holdId));
      const h = rows[0];
      if (!h) throw new Error("Hold not found.");
      if (u.role !== "Admin" && h.memberId !== u.memberId) {
        throw new Error("Tum sirf apna khud ka hold cancel kar sakte ho.");
      }
      await db.update(schema.holds).set({ status: "cancelled" }).where(eq(schema.holds.id, args.holdId));
      return { ok: true as const };
    },
  ),

  listHolds: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const [holds, books, members] = await Promise.all([
      db.select().from(schema.holds).orderBy(asc(schema.holds.createdAt)),
      db.select().from(schema.books),
      db.select().from(schema.members),
    ]);
    const bookMap = new Map(books.map((b) => [b.id, b]));
    const memberMap = new Map(members.map((m) => [m.id, m]));
    const active = holds.filter((h) => h.status === "waiting" || h.status === "ready");
    const positionByBook = new Map<number, number>();
    const out: HoldOut[] = active.map((h) => {
      const key = h.bookId;
      const pos = (positionByBook.get(key) ?? 0) + 1;
      positionByBook.set(key, pos);
      return {
        id: h.id, bookId: h.bookId, bookTitle: bookMap.get(h.bookId)?.title ?? "Deleted book",
        memberId: h.memberId, memberName: memberMap.get(h.memberId)?.name ?? "Deleted member",
        memberRoll: memberMap.get(h.memberId)?.rollNo ?? "", status: h.status,
        position: h.status === "waiting" ? pos : 0,
        createdAt: h.createdAt instanceof Date ? h.createdAt.toISOString() : String(h.createdAt),
      };
    });
    return { holds: out, pullList: out.filter((h) => h.status === "ready") };
  }),

  // ---------------------------------------------------------- my data
  getMyData: def(tokenSchema, async ({ db, user }) => {
    const u = requireLogin(user);
    const settings = await getSettingsRow(db);
    if (!u.memberId) {
      return {
        member: null, transactions: [], holds: [], activeCount: 0,
        totalFinePaid: 0, totalFinePending: 0, totalFineUnpaid: 0, today: todayStr(),
      };
    }
    const memberRows = await db.select().from(schema.members).where(eq(schema.members.id, u.memberId));
    const member = memberRows[0];
    if (!member) {
      return {
        member: null, transactions: [], holds: [], activeCount: 0,
        totalFinePaid: 0, totalFinePending: 0, totalFineUnpaid: 0, today: todayStr(),
      };
    }
    const txns = await db.select().from(schema.transactions)
      .where(eq(schema.transactions.memberId, member.id))
      .orderBy(desc(schema.transactions.id));
    const enriched = await enrichTxns(db, txns, settings);
    const myHolds = await db.select().from(schema.holds).where(eq(schema.holds.memberId, member.id));
    const books = await db.select().from(schema.books);
    const bookMap = new Map(books.map((b) => [b.id, b]));
    const activeHolds = myHolds.filter((h) => h.status === "waiting" || h.status === "ready");
    const issued = enriched.filter((t) => t.status === "issued");
    const returned = enriched.filter((t) => t.status === "returned");
    return {
      member: {
        id: member.id, name: member.name, rollNo: member.rollNo, branch: member.branch,
        memberType: member.memberType, phone: member.phone,
        classSection: member.classSection, semester: member.semester,
        activeIssues: issued.length,
      },
      transactions: enriched,
      holds: activeHolds.map((h) => ({
        id: h.id, bookId: h.bookId, bookTitle: bookMap.get(h.bookId)?.title ?? "Deleted book",
        memberId: h.memberId, memberName: member.name, memberRoll: member.rollNo,
        status: h.status, position: 0, createdAt: h.createdAt instanceof Date ? h.createdAt.toISOString() : String(h.createdAt),
      })),
      activeCount: issued.length,
      totalFinePaid: returned.filter((t) => t.finePaid).reduce((s, t) => s + t.fineAmount, 0),
      totalFinePending: issued.reduce((s, t) => s + t.liveFine, 0),
      totalFineUnpaid: returned.filter((t) => !t.finePaid).reduce((s, t) => s + t.fineAmount, 0),
      today: todayStr(),
    };
  }),

  // ---------------------------------------------------------- reminders / report
  getReminders: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const settings = await getSettingsRow(db);
    const [members, txns] = await Promise.all([
      db.select().from(schema.members),
      db.select().from(schema.transactions).where(eq(schema.transactions.status, "issued")),
    ]);
    const books = await db.select().from(schema.books);
    const bookMap = new Map(books.map((b) => [b.id, b]));
    const today = todayStr();
    const byMember = new Map<number, TxnOut[]>();
    const enriched = await enrichTxns(db, txns, settings);
    for (const t of enriched) {
      if (t.overdueDays <= 0) continue;
      const list = byMember.get(t.memberId) ?? [];
      list.push(t);
      byMember.set(t.memberId, list);
    }
    const reminders = [...byMember.entries()].map(([memberId, list]) => {
      const member = members.find((m) => m.id === memberId)!;
      const totalFine = list.reduce((s, t) => s + t.liveFine, 0);
      const lines = list.map((t) => `• "${t.bookTitle}" — due ${t.dueDate}, ${t.overdueDays} din late, fine ₹${t.liveFine}`);
      const text = `Namaste ${member.name} ji, ${settings.institutionName} Library se reminder:\nAapki ${list.length} book(s) overdue hain:\n${lines.join("\n")}\nKul fine: ₹${totalFine}. Kripya jald se jald book(s) return kar dein. Dhanyavaad!`;
      return {
        bookCount: list.length, memberId, memberName: member.name, memberRoll: member.rollNo,
        phone: member.phone, text, totalFine,
        waLink: member.phone ? `https://wa.me/91${member.phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}` : null,
      };
    });
    void bookMap;
    return { reminders, today };
  }),

  getReport: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const settings = await getSettingsRow(db);
    const allTxns = await db.select().from(schema.transactions).orderBy(desc(schema.transactions.id));
    const enriched = await enrichTxns(db, allTxns, settings);
    const overdue = enriched.filter((t) => t.status === "issued" && t.overdueDays > 0);
    const withFine = enriched.filter((t) => t.status === "returned" && t.fineAmount > 0);
    const paid = withFine.filter((t) => t.finePaid);
    const daily = new Map<string, { amount: number; count: number }>();
    for (const t of paid) {
      const d = t.finePaidDate ?? todayStr();
      const cur = daily.get(d) ?? { amount: 0, count: 0 };
      cur.amount += t.fineAmount;
      cur.count += 1;
      daily.set(d, cur);
    }
    return {
      overdue,
      overdueCount: overdue.length,
      fineCollected: withFine,
      totalFineCollected: paid.reduce((s, t) => s + t.fineAmount, 0),
      totalFinePending: overdue.reduce((s, t) => s + t.liveFine, 0),
      totalFineUnpaid: withFine.filter((t) => !t.finePaid).reduce((s, t) => s + t.fineAmount, 0),
      dailyCollections: [...daily.entries()].map(([date, v]) => ({ date, amount: v.amount, count: v.count })).sort((a, b) => b.date.localeCompare(a.date)),
      today: todayStr(),
    };
  }),

  // ---------------------------------------------------------- users
  listUsers: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const [users, members] = await Promise.all([
      db.select().from(schema.users).orderBy(asc(schema.users.id)),
      db.select().from(schema.members),
    ]);
    const memberMap = new Map(members.map((m) => [m.id, m]));
    return { users: users.map((u) => userOut(u, u.memberId ? memberMap.get(u.memberId) ?? null : null)) };
  }),

  createUser: def(
    z.object({
      sessionToken: z.string().min(1),
      name: z.string().trim().min(1).max(120), username: z.string().trim().min(3).max(40),
      password: z.string().min(4).max(100), role: z.enum(["Admin", "Faculty", "Student"]),
      memberId: z.number().int().positive().nullable().default(null),
    }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const existing = await db.select().from(schema.users).where(eq(schema.users.username, args.username));
      if (existing.length > 0) throw new Error(`Username "${args.username}" pehle se hai.`);
      if (args.memberId) {
        const m = await db.select().from(schema.members).where(eq(schema.members.id, args.memberId));
        if (!m[0]) throw new Error("Member not found.");
      }
      const r = await db.insert(schema.users).values({
        name: args.name, username: args.username, passwordHash: hashPassword(args.password),
        role: args.role, memberId: args.memberId,
      }).returning({ id: schema.users.id });
      return { id: r[0]!.id };
    },
  ),

  deleteUser: def(
    z.object({ sessionToken: z.string().min(1), id: z.number().int().positive() }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      if (args.id === 1) throw new Error("Default admin account delete nahi kar sakte.");
      const rows = await db.select().from(schema.users).where(eq(schema.users.id, args.id));
      if (!rows[0]) throw new Error("User not found.");
      const admins = await db.select().from(schema.users).where(eq(schema.users.role, "Admin"));
      if (rows[0].role === "Admin" && admins.length <= 1) {
        throw new Error("Last remaining admin ko delete nahi kar sakte.");
      }
      await db.delete(schema.sessions).where(eq(schema.sessions.userId, args.id));
      await db.delete(schema.users).where(eq(schema.users.id, args.id));
      return { ok: true as const };
    },
  ),

  // ---------------------------------------------------------- ISBN
  lookupIsbn: def(
    z.object({ sessionToken: z.string().min(1), isbn: z.string().trim().min(1).max(30) }),
    async ({ user }, args) => {
      requireAdmin(user);
      return lookupIsbnImpl(args.isbn);
    },
  ),

  enrichSeedBibliographicData: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const missing = await db.select().from(schema.books).where(eq(schema.books.isbn, ""));
    let checked = 0;
    let filled = 0;
    for (const book of missing.slice(0, 10)) {
      checked++;
      try {
        const s = (await fetchWithRetry(
          `https://openlibrary.org/search.json?title=${encodeURIComponent(book.title)}&author=${encodeURIComponent(book.author)}&limit=5`,
        )) as Record<string, unknown>;
        const docs = Array.isArray(s.docs) ? (s.docs as Array<Record<string, unknown>>) : [];
        const surname = book.author.split(/[\s,]+/).filter(Boolean).pop()?.toLowerCase() ?? "";
        const titleNorm = book.title.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
        for (const doc of docs) {
          const docTitle = String(doc.title ?? "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
          const docAuthors = Array.isArray(doc.author_name) ? (doc.author_name as string[]).join(" ").toLowerCase() : "";
          if (!docTitle || docTitle !== titleNorm) continue;
          if (surname && !docAuthors.includes(surname)) continue;
          const isbns = Array.isArray(doc.isbn) ? (doc.isbn as string[]) : [];
          let confirmed: { isbn: string; publisher: string; year: number | null } | null = null;
          for (const cand of isbns.slice(0, 3)) {
            try {
              const ed = (await fetchWithRetry(`https://openlibrary.org/isbn/${cand}.json`)) as Record<string, unknown>;
              const edTitle = String(ed.title ?? "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
              if (edTitle === titleNorm) {
                const year = typeof ed.publish_date === "string" ? Number(ed.publish_date.slice(-4)) : NaN;
                confirmed = {
                  isbn: cand,
                  publisher: Array.isArray(ed.publishers) ? String(ed.publishers[0] ?? "") : "",
                  year: Number.isFinite(year) ? year : null,
                };
                break;
              }
            } catch { /* try next candidate */ }
          }
          if (confirmed) {
            await db.update(schema.books).set({
              isbn: confirmed.isbn, publisher: confirmed.publisher, editionYear: confirmed.year,
            }).where(eq(schema.books.id, book.id));
            filled++;
          }
          break; // one matching doc per book is enough
        }
      } catch { /* leave this book empty, never guess */ }
    }
    const remaining = missing.length - checked;
    return { checked, filled, remaining: Math.max(0, remaining) };
  }),

  // ---------------------------------------------------------- seed catalogue
  seedCatalogue: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    let seeded = 0;
    for (const b of seedBooks as Array<Record<string, unknown>>) {
      const existing = await db.select().from(schema.books).where(
        and(
          eq(schema.books.title, String(b.title)),
          eq(schema.books.author, String(b.author)),
          eq(schema.books.category, String(b.category)),
          eq(schema.books.semester, String(b.semester ?? "")),
        ),
      );
      if (existing.length > 0) continue;
      await db.insert(schema.books).values({
        title: String(b.title), author: String(b.author), isbn: String(b.isbn ?? ""),
        category: String(b.category ?? "General"), publisher: String(b.publisher ?? ""),
        editionYear: typeof b.editionYear === "number" ? b.editionYear : null,
        totalCopies: typeof b.totalCopies === "number" ? b.totalCopies : 1,
        shelf: String(b.shelf ?? ""), semester: String(b.semester ?? ""),
        coverUrl: typeof b.coverUrl === "string" ? b.coverUrl : null,
      });
      seeded++;
    }
    return { seeded, alreadyPresent: seeded === 0 };
  }),

  // ---------------------------------------------------------- CSV / backup
  exportBooksCsv: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const books = await bookList(db, "");
    const header = "title,author,isbn,category,publisher,editionYear,totalCopies,shelf,semester";
    const lines = books.map((b) => [b.title, b.author, b.isbn, b.category, b.publisher, b.editionYear ?? "", b.totalCopies, b.shelf, b.semester].map(csvEscape).join(","));
    return { csv: [header, ...lines].join("\n"), filename: "books.csv" };
  }),

  exportMembersCsv: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const rows = await db.select().from(schema.members).orderBy(asc(schema.members.name));
    const header = "name,rollNo,branch,semester,classSection,memberType,phone";
    const lines = rows.map((m) => [m.name, m.rollNo, m.branch, m.semester, m.classSection, m.memberType, m.phone].map(csvEscape).join(","));
    return { csv: [header, ...lines].join("\n"), filename: "members.csv" };
  }),

  importBooksCsv: def(
    z.object({ sessionToken: z.string().min(1), csv: z.string().min(1).max(500000) }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const rows = parseCsv(args.csv);
      let imported = 0;
      let skipped = 0;
      for (const r of rows) {
        if (!r.title || !r.author) { skipped++; continue; }
        const dup = await db.select().from(schema.books).where(
          and(eq(schema.books.title, r.title), eq(schema.books.author, r.author)),
        );
        if (dup.length > 0) { skipped++; continue; }
        await db.insert(schema.books).values({
          title: r.title, author: r.author, isbn: r.isbn ?? "", category: r.category || "General",
          publisher: r.publisher ?? "", editionYear: r.editionYear ? Number(r.editionYear) || null : null,
          totalCopies: Math.max(1, Number(r.totalCopies) || 1), shelf: r.shelf ?? "", semester: r.semester ?? "",
        });
        imported++;
      }
      return { imported, skipped };
    },
  ),

  importMembersCsv: def(
    z.object({ sessionToken: z.string().min(1), csv: z.string().min(1).max(500000) }),
    async ({ db, user }, args) => {
      requireAdmin(user);
      const rows = parseCsv(args.csv);
      let imported = 0;
      let skipped = 0;
      for (const r of rows) {
        if (!r.name || !r.rollNo) { skipped++; continue; }
        const dup = await db.select().from(schema.members).where(eq(schema.members.rollNo, r.rollNo));
        if (dup.length > 0) { skipped++; continue; }
        await db.insert(schema.members).values({
          name: r.name, rollNo: r.rollNo, branch: r.branch || "CSE",
          semester: r.semester ?? "", classSection: r.classSection ?? "",
          memberType: r.memberType === "Faculty" ? "Faculty" : "Student", phone: r.phone ?? "",
        });
        imported++;
      }
      return { imported, skipped };
    },
  ),

  exportBackup: def(tokenSchema, async ({ db, user }) => {
    requireAdmin(user);
    const [books, members, txns, holds, users, settingsRow] = await Promise.all([
      db.select().from(schema.books).orderBy(asc(schema.books.id)),
      db.select().from(schema.members).orderBy(asc(schema.members.id)),
      db.select().from(schema.transactions).orderBy(asc(schema.transactions.id)),
      db.select().from(schema.holds).orderBy(asc(schema.holds.id)),
      db.select().from(schema.users).orderBy(asc(schema.users.id)),
      getSettingsRow(db),
    ]);
    const memberMap = new Map(members.map((m) => [m.id, m]));
    return {
      backup: {
        exportedAt: new Date().toISOString(),
        settings: settingsRow,
        books,
        members,
        transactions: txns,
        holds,
        users: users.map((u) => userOut(u, u.memberId ? memberMap.get(u.memberId) ?? null : null)),
      },
    };
  }),
};

// ---------------------------------------------------------------- dispatch
export async function dispatchAction(db: Db, action: string, rawArgs: unknown): Promise<unknown> {
  const defn = Actions[action];
  if (!defn) throw new Error(`Unknown action: ${action}`);
  const parsed = defn.request.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new Error(first ? `${first.path.join(".")}: ${first.message}` : "Invalid request.");
  }
  const token = (parsed.data as { sessionToken?: string }).sessionToken;
  const user = token ? await getSessionUser(db, token) : null;
  return defn.handler({ db, user }, parsed.data as never);
}
