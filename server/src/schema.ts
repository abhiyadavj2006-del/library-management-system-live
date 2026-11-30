// Postgres schema for the Library Management System (ported from the
// SQLite schema of the Muse space demo). Table/column names match the demo
// so the seed data and behaviour carry over unchanged.
import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const books = pgTable("books", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  author: text("author").notNull(),
  isbn: text("isbn").notNull().default(""),
  category: text("category").notNull().default("General"),
  publisher: text("publisher").notNull().default(""),
  editionYear: integer("edition_year"),
  totalCopies: integer("total_copies").notNull().default(1),
  shelf: text("shelf").notNull().default(""),
  // Branch/semester of the AKTU seed catalogue (e.g. "CSE", "3").
  semester: text("semester").notNull().default(""),
  coverUrl: text("cover_url"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const members = pgTable("members", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  rollNo: text("roll_no").notNull().unique(),
  branch: text("branch").notNull().default("CSE"),
  memberType: text("member_type").notNull().default("Student"), // Student | Faculty
  phone: text("phone").notNull().default(""),
  // School-style class/section (e.g. "CSE-3A") and college semester.
  classSection: text("class_section").notNull().default(""),
  semester: text("semester").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const transactions = pgTable("transactions", {
  id: serial("id").primaryKey(),
  bookId: integer("book_id").notNull(),
  memberId: integer("member_id").notNull(),
  issueDate: text("issue_date").notNull(), // YYYY-MM-DD
  dueDate: text("due_date").notNull(), // YYYY-MM-DD
  returnDate: text("return_date"), // YYYY-MM-DD or null
  fineAmount: integer("fine_amount").notNull().default(0),
  finePaid: boolean("fine_paid").notNull().default(false),
  finePaidDate: text("fine_paid_date"), // YYYY-MM-DD or null
  renewals: integer("renewals").notNull().default(0),
  status: text("status").notNull().default("issued"), // issued | returned
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  username: text("username").notNull().unique(),
  // PBKDF2-SHA256 salted hash, format: pbkdf2$<iterations>$<saltHex>$<hashHex>
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("Student"), // Admin | Faculty | Student
  memberId: integer("member_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  token: text("token").primaryKey(),
  userId: integer("user_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const holds = pgTable("holds", {
  id: serial("id").primaryKey(),
  bookId: integer("book_id").notNull(),
  memberId: integer("member_id").notNull(),
  status: text("status").notNull().default("waiting"), // waiting | ready | cancelled
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Single-row table (id = 1 always).
export const settings = pgTable("settings", {
  id: integer("id").primaryKey(),
  institutionName: text("institution_name").notNull().default("Goel Institute of Technology and Management"),
  finePerDay: integer("fine_per_day").notNull().default(1),
  loanDays: integer("loan_days").notNull().default(14),
  maxBooks: integer("max_books").notNull().default(3),
  maxRenewals: integer("max_renewals").notNull().default(2),
});
