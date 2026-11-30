// Password hashing + session handling.
// Passwords are stored ONLY as salted PBKDF2-SHA256 hashes (60,000
// iterations, 16-byte random salt) — never plain text, and no hash is ever
// returned to the client. Same scheme as the Muse space demo.
import { pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "./db.js";
import * as schema from "./schema.js";

const ITERATIONS = 60000;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, "sha256").toString("hex");
  return `pbkdf2$${ITERATIONS}$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const iterations = Number(parts[1]);
  const salt = parts[2]!;
  const expected = Buffer.from(parts[3]!, "hex");
  const actual = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

export type SessionUser = {
  id: number;
  name: string;
  username: string;
  role: string;
  memberId: number | null;
};

export async function createSession(db: Db, userId: number): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await db.insert(schema.sessions).values({ token, userId });
  return token;
}

export async function getSessionUser(db: Db, token: string | undefined | null): Promise<SessionUser | null> {
  if (!token) return null;
  const rows = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.token, token));
  const session = rows[0];
  if (!session) return null;
  const users = await db.select().from(schema.users).where(eq(schema.users.id, session.userId));
  const u = users[0];
  if (!u) return null;
  return { id: u.id, name: u.name, username: u.username, role: u.role, memberId: u.memberId };
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.delete(schema.sessions).where(eq(schema.sessions.token, token));
}

export function requireLogin(user: SessionUser | null): SessionUser {
  if (!user) throw new Error("Pehle login karo — bina login ke ye page nahi khulta.");
  return user;
}

export function requireAdmin(user: SessionUser | null): SessionUser {
  const u = requireLogin(user);
  if (u.role !== "Admin") {
    throw new Error("Sirf Admin ko ye karne ki permission hai. Admin account se login karo.");
  }
  return u;
}
