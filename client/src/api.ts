// Typed fetch client for the Vercel API route. Replaces the space-sdk
// createActionClient: every call POSTs { action, args } to /api/actions.
// The session token is kept in localStorage and attached automatically.
import type {
  BookOut,
  HoldOut,
  MemberOut,
  Settings,
  TxnOut,
  UserOut,
} from "../../server/src/actions.js";

export type { BookOut, HoldOut, MemberOut, Settings, TxnOut, UserOut };

export type SessionUser = {
  id: number;
  name: string;
  username: string;
  role: string;
  memberId: number | null;
};

const TOKEN_KEY = "lms-token";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}
export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* private mode */ }
}

async function call<T>(action: string, args: Record<string, unknown> = {}): Promise<T> {
  const token = getToken();
  const res = await fetch("/api/actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, args: token ? { ...args, sessionToken: token } : args }),
  });
  const json = (await res.json()) as { ok: boolean; data?: T; error?: string };
  if (!json.ok) throw new Error(json.error || "Request fail hua.");
  return json.data as T;
}

export const api = {
  login: (username: string, password: string) =>
    call<{ token: string; user: SessionUser }>("login", { username, password }),
  logout: () => call<{ ok: true }>("logout", {}),
  getSettings: () => call<Settings>("getSettings", {}),
  updateSettings: (s: Settings) => call<{ ok: true }>("updateSettings", s),
  getDashboard: () =>
    call<{
      today: string;
      stats: {
        totalBooks: number; totalCopies: number; totalMembers: number; issuedNow: number;
        overdueNow: number; totalFineCollected: number; totalFinePending: number; returnedTotal: number;
      };
      overdue: TxnOut[];
      recent: TxnOut[];
    }>("getDashboard", {}),
  listBooks: (query = "") => call<{ books: BookOut[] }>("listBooks", { query }),
  addBook: (b: Omit<BookOut, "id" | "availableCopies">) => call<{ id: number }>("addBook", b),
  updateBook: (b: Omit<BookOut, "availableCopies">) => call<{ ok: true }>("updateBook", b),
  deleteBook: (id: number) => call<{ ok: true }>("deleteBook", { id }),
  listMembers: (query = "") => call<{ members: MemberOut[] }>("listMembers", { query }),
  addMember: (m: { name: string; rollNo: string; branch: string; memberType: "Student" | "Faculty"; phone: string; semester: string; classSection: string }) =>
    call<{ id: number }>("addMember", m),
  updateMember: (m: { id: number; name: string; rollNo: string; branch: string; memberType: "Student" | "Faculty"; phone: string; semester: string; classSection: string }) =>
    call<{ ok: true }>("updateMember", m),
  deleteMember: (id: number) => call<{ ok: true }>("deleteMember", { id }),
  listTransactions: (filter: "all" | "issued" | "returned" | "overdue" = "all") =>
    call<{ transactions: TxnOut[]; today: string }>("listTransactions", { filter }),
  issueBook: (bookId: number, memberId: number, issueDate: string) =>
    call<{ id: number; dueDate: string }>("issueBook", { bookId, memberId, issueDate }),
  returnBook: (transactionId: number, returnDate: string) =>
    call<{ ok: true; fineAmount: number; overdueDays: number; nextHold: number | null }>("returnBook", { transactionId, returnDate }),
  renewBook: (transactionId: number) =>
    call<{ ok: true; dueDate: string; renewals: number }>("renewBook", { transactionId }),
  markFinePaid: (transactionId: number, paidDate = "") =>
    call<{ ok: true }>("markFinePaid", { transactionId, paidDate }),
  placeHold: (bookId: number, memberId?: number) =>
    call<{ id: number; position: number }>("placeHold", memberId ? { bookId, memberId } : { bookId }),
  cancelHold: (holdId: number) => call<{ ok: true }>("cancelHold", { holdId }),
  listHolds: () => call<{ holds: HoldOut[]; pullList: HoldOut[] }>("listHolds", {}),
  getMyData: () =>
    call<{
      member: (MemberOut & { activeIssues: number }) | null;
      transactions: TxnOut[];
      holds: HoldOut[];
      activeCount: number;
      totalFinePaid: number;
      totalFinePending: number;
      totalFineUnpaid: number;
      today: string;
    }>("getMyData", {}),
  getReminders: () =>
    call<{
      reminders: Array<{
        bookCount: number; memberId: number; memberName: string; memberRoll: string;
        phone: string; text: string; totalFine: number; waLink: string | null;
      }>;
      today: string;
    }>("getReminders", {}),
  getReport: () =>
    call<{
      overdue: TxnOut[]; overdueCount: number; fineCollected: TxnOut[];
      totalFineCollected: number; totalFinePending: number; totalFineUnpaid: number;
      dailyCollections: Array<{ date: string; amount: number; count: number }>;
      today: string;
    }>("getReport", {}),
  listUsers: () => call<{ users: UserOut[] }>("listUsers", {}),
  createUser: (u: { name: string; username: string; password: string; role: "Admin" | "Faculty" | "Student"; memberId: number | null }) =>
    call<{ id: number }>("createUser", u),
  deleteUser: (id: number) => call<{ ok: true }>("deleteUser", { id }),
  lookupIsbn: (isbn: string) =>
    call<{ found: boolean; title: string; author: string; publisher: string; editionYear: number | null; coverUrl: string | null }>("lookupIsbn", { isbn }),
  enrichSeed: () => call<{ checked: number; filled: number; remaining: number }>("enrichSeedBibliographicData", {}),
  seedCatalogue: () => call<{ seeded: number; alreadyPresent: boolean }>("seedCatalogue", {}),
  exportBooksCsv: () => call<{ csv: string; filename: string }>("exportBooksCsv", {}),
  exportMembersCsv: () => call<{ csv: string; filename: string }>("exportMembersCsv", {}),
  importBooksCsv: (csv: string) => call<{ imported: number; skipped: number }>("importBooksCsv", { csv }),
  importMembersCsv: (csv: string) => call<{ imported: number; skipped: number }>("importMembersCsv", { csv }),
  exportBackup: () => call<{ backup: unknown }>("exportBackup", {}),
};
