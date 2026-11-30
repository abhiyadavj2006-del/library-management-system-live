-- Postgres schema for the Library Management System (port of the SQLite
-- schema from the Muse space demo). Run once per database; the seed script
-- runs this file before inserting data.
CREATE TABLE IF NOT EXISTS books (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  isbn TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  publisher TEXT NOT NULL DEFAULT '',
  edition_year INTEGER,
  total_copies INTEGER NOT NULL DEFAULT 1,
  shelf TEXT NOT NULL DEFAULT '',
  semester TEXT NOT NULL DEFAULT '',
  cover_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS members (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  roll_no TEXT NOT NULL UNIQUE,
  branch TEXT NOT NULL DEFAULT 'CSE',
  member_type TEXT NOT NULL DEFAULT 'Student',
  phone TEXT NOT NULL DEFAULT '',
  class_section TEXT NOT NULL DEFAULT '',
  semester TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS transactions (
  id SERIAL PRIMARY KEY,
  book_id INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  return_date TEXT,
  fine_amount INTEGER NOT NULL DEFAULT 0,
  fine_paid BOOLEAN NOT NULL DEFAULT FALSE,
  fine_paid_date TEXT,
  renewals INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'issued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'Student',
  member_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS holds (
  id SERIAL PRIMARY KEY,
  book_id INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY,
  institution_name TEXT NOT NULL DEFAULT 'Goel Institute of Technology and Management',
  fine_per_day INTEGER NOT NULL DEFAULT 1,
  loan_days INTEGER NOT NULL DEFAULT 14,
  max_books INTEGER NOT NULL DEFAULT 3,
  max_renewals INTEGER NOT NULL DEFAULT 2
);
