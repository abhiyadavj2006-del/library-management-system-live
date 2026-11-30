import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, getToken, setToken, type BookOut, type HoldOut, type MemberOut, type SessionUser, type Settings, type TxnOut, type UserOut } from "./api";
import { Barcode39, CodeBlock, QrCode } from "./QrCode";

export function bookCode(id: number) {
  return `LIB-${String(id).padStart(4, "0")}`;
}
export function memberCode(id: number) {
  return `MEM-${String(id).padStart(4, "0")}`;
}
function fmtDate(s: string | null) {
  if (!s) return "—";
  const d = new Date(`${s}T00:00:00`);
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
function todayInput() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request fail hua.";
}
function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const inputCls =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:ring-2 focus:ring-[#d97706]/40";
const labelCls = "block text-xs font-semibold uppercase tracking-wide text-[var(--dim)] mb-1";
const btnPrimary =
  "rounded-xl bg-[#1b2a4a] text-white px-4 py-2.5 text-sm font-semibold disabled:opacity-50 dark:bg-[#d97706] dark:text-black";
const btnGhost =
  "rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-medium";
const btnGreen =
  "rounded-xl bg-[var(--green)] text-white px-4 py-2.5 text-sm font-semibold disabled:opacity-50";
const btnDanger = "text-xs text-[var(--red)] font-semibold px-2 py-1";
const cardCls = "bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4";
const tabBtn = (active: boolean) =>
  `whitespace-nowrap rounded-full px-4 py-2 text-sm font-semibold min-h-[40px] ${active ? "bg-[#1b2a4a] text-white dark:bg-[#d97706] dark:text-black" : "bg-[var(--surface)] border border-[var(--border)]"}`;

export type Receipt = {
  kind: string;
  title: string;
  lines: Array<[string, string]>;
  date: string;
};

type Tab =
  | "dashboard"
  | "books"
  | "members"
  | "circulation"
  | "holds"
  | "reminders"
  | "reports"
  | "users"
  | "settings"
  | "myaccount";

const ADMIN_TABS: Array<[Tab, string]> = [
  ["dashboard", "Dashboard"],
  ["books", "Books"],
  ["members", "Members"],
  ["circulation", "Issue / Return"],
  ["holds", "Holds"],
  ["reminders", "Reminders"],
  ["reports", "Reports"],
  ["users", "Users"],
  ["settings", "Settings"],
];
const MEMBER_TABS: Array<[Tab, string]> = [
  ["myaccount", "My Account"],
  ["books", "Books"],
  ["circulation", "Scan / My Books"],
  ["holds", "Holds"],
];

export function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries();
  };

  // Public settings — institution name for the header / login screen.
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings() });
  const institution = settingsQ.data?.institutionName ?? "Goel Institute of Technology and Management";
  const finePerDay = settingsQ.data?.finePerDay ?? 1;
  const loanDays = settingsQ.data?.loanDays ?? 14;

  // Restore a saved session: token exists but the user object lives only in
  // React state, so probe the server once to learn the role again.
  const tokenPresent = getToken() !== null;
  useEffect(() => {
    if (!tokenPresent || user) return;
    let alive = true;
    (async () => {
      try {
        await api.getDashboard();
        if (alive) setUser({ id: 0, name: "Library Admin", username: "admin", role: "Admin", memberId: null });
      } catch {
        try {
          const mine = await api.getMyData();
          if (alive) {
            setUser({
              id: 0,
              name: mine.member?.name ?? "Member",
              username: "",
              role: mine.member?.memberType ?? "Student",
              memberId: mine.member?.id ?? null,
            });
          }
        } catch {
          setToken(null);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [tokenPresent, user]);

  const isAdmin = user?.role === "Admin";
  const tabs = isAdmin ? ADMIN_TABS : MEMBER_TABS;
  const activeTab: Tab = isAdmin ? tab : tabs.some(([k]) => k === tab) ? tab : "myaccount";

  function doLogout() {
    void api.logout().catch(() => undefined);
    setToken(null);
    setUser(null);
    setTab("dashboard");
  }

  if (!user) {
    return (
      <LoginScreen
        institution={institution}
        onLogin={(u) => {
          setUser(u);
          setTab(u.role === "Admin" ? "dashboard" : "myaccount");
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] pb-24">
      <header className="bg-[#1b2a4a] text-white px-4 pb-5">
        <p className="text-[11px] uppercase tracking-[0.18em] text-amber-300 font-semibold pt-4">{institution}, Lucknow</p>
        <h1 className="font-serif-d text-[26px] leading-tight font-black mt-1">Library Management System</h1>
        <p className="text-[13px] text-slate-300 mt-1">BCC351 Mini Project • B.Tech CSE (2025–29) • November 2026</p>
        <div className="flex flex-wrap gap-2 mt-3 text-[12px]">
          <span className="bg-white/10 rounded-full px-3 py-1.5">
            {isAdmin ? "Admin" : user.role}: <b>{user.name}</b>
          </span>
          <span className="bg-white/10 rounded-full px-3 py-1.5">
            Guide: <b>Kamal Nayan Tiwari</b>
          </span>
          <span className="bg-amber-400 text-black rounded-full px-3 py-1.5 font-semibold">
            Fine: ₹{finePerDay} / day after {loanDays} days
          </span>
          <button
            className="bg-white/10 rounded-full px-3 py-1.5 font-semibold"
            onClick={doLogout}
          >
            Logout
          </button>
        </div>
      </header>

      <nav
        className="sticky top-0 z-20 bg-[var(--bg)]/95 backdrop-blur px-3 py-2 flex gap-2 overflow-x-auto border-b border-[var(--border)]"
        aria-label="Sections"
      >
        {tabs.map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={activeTab === k} className={tabBtn(activeTab === k)}>
            {label}
          </button>
        ))}
      </nav>

      <main className="px-4 py-4 max-w-3xl mx-auto">
        {activeTab === "dashboard" && isAdmin && <Dashboard go={setTab} />}
        {activeTab === "books" && (
          <BooksTab isAdmin={isAdmin} invalidate={invalidate} openReceipt={setReceipt} />
        )}
        {activeTab === "members" && isAdmin && <MembersTab invalidate={invalidate} openReceipt={setReceipt} />}
        {activeTab === "circulation" &&
          (isAdmin ? (
            <CirculationTab invalidate={invalidate} openReceipt={setReceipt} institution={institution} />
          ) : (
            <MyBooksTab />
          ))}
        {activeTab === "holds" &&
          (isAdmin ? (
            <HoldsTab invalidate={invalidate} />
          ) : (
            <MyHoldsTab />
          ))}
        {activeTab === "reminders" && isAdmin && <RemindersTab />}
        {activeTab === "reports" && isAdmin && (
          <ReportsTab invalidate={invalidate} openReceipt={setReceipt} institution={institution} />
        )}
        {activeTab === "users" && isAdmin && <UsersTab invalidate={invalidate} />}
        {activeTab === "settings" && isAdmin && <SettingsTab />}
        {activeTab === "myaccount" && !isAdmin && <MyAccountTab />}
      </main>

      <footer className="px-4 max-w-3xl mx-auto text-center text-xs text-[var(--dim)] pb-4">
        Rules: {loanDays} din ki loan period • Max 3 books per member • Late return par ₹{finePerDay} per day
        fine, return ke time auto-calculate hota hai.
      </footer>

      {receipt && <ReceiptModal receipt={receipt} institution={institution} onClose={() => setReceipt(null)} />}
    </div>
  );
}

function LoginScreen({ institution, onLogin }: { institution: string; onLogin: (u: SessionUser) => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const login = useMutation({
    mutationFn: async () => api.login(username.trim(), password),
    onSuccess: (r) => {
      setToken(r.token);
      setErr("");
      onLogin(r.user);
    },
    onError: (e) => setErr(errMsg(e)),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setErr("Username aur password dono zaroori hain.");
      return;
    }
    setErr("");
    login.mutate();
  }
  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col">
      <header className="bg-[#1b2a4a] text-white px-4 pb-5">
        <p className="text-[11px] uppercase tracking-[0.18em] text-amber-300 font-semibold pt-4">{institution}, Lucknow</p>
        <h1 className="font-serif-d text-[26px] leading-tight font-black mt-1">Library Management System</h1>
        <p className="text-[13px] text-slate-300 mt-1">BCC351 Mini Project • B.Tech CSE (2025–29)</p>
      </header>
      <main className="flex-1 flex items-start justify-center px-4 py-10">
        <form onSubmit={submit} className={`${cardCls} w-full max-w-sm`}>
          <h2 className="font-serif-d text-xl font-bold">Login Karo</h2>
          <p className="text-sm text-[var(--dim)] mt-1 mb-4">
            Apna username aur password daalo. Admin, Faculty aur Student — sabka login yahin se hai.
          </p>
          <div className="grid gap-3">
            <div>
              <label className={labelCls} htmlFor="login-user">Username</label>
              <input
                id="login-user"
                className={inputCls}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. admin"
                autoComplete="username"
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="login-pass">Password</label>
              <input
                id="login-pass"
                type="password"
                className={inputCls}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                autoComplete="current-password"
              />
            </div>
          </div>
          {err && <p className="text-sm font-semibold text-[var(--red)] mt-3 bg-[var(--red-bg)] rounded-xl px-3 py-2">{err}</p>}
          <button type="submit" disabled={login.isPending} className={`${btnPrimary} w-full mt-4`}>
            {login.isPending ? "Logging in…" : "Login Karo"}
          </button>
          <p className="text-xs text-[var(--dim)] mt-3 text-center">
            Pehli baar: username <b>admin</b>, password <b>admin123</b>
          </p>
        </form>
      </main>
    </div>
  );
}

function ReceiptModal({ receipt, institution, onClose }: { receipt: Receipt; institution: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="bg-[var(--surface)] text-[var(--text)] rounded-2xl w-full max-w-md p-5 border border-[var(--border)]">
        <p className="text-[11px] uppercase tracking-[0.18em] text-[var(--dim)] font-semibold">{institution}</p>
        <h2 className="font-serif-d text-xl font-bold mt-1">{receipt.title}</h2>
        <p className="text-xs text-[var(--dim)]">{receipt.kind} • {fmtDate(receipt.date)}</p>
        <div className="mt-4 space-y-2">
          {receipt.lines.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 text-sm border-b border-[var(--border)] pb-2">
              <span className="text-[var(--dim)]">{k}</span>
              <span className="font-semibold text-right">{v}</span>
            </div>
          ))}
        </div>
        <div className="flex gap-2 mt-5">
          <button className={`${btnPrimary} flex-1`} onClick={() => window.print()}>
            Print Karo
          </button>
          <button className={`${btnGhost} flex-1`} onClick={onClose}>
            Band Karo
          </button>
        </div>
      </div>
    </div>
  );
}

function TxnCard({ t, highlight }: { t: TxnOut; highlight?: boolean }) {
  const overdue = t.status === "issued" && t.overdueDays > 0;
  return (
    <div
      className={`rounded-2xl border p-3.5 mb-2 ${highlight || overdue ? "bg-[var(--red-bg)] border-red-200 dark:border-red-900" : "bg-[var(--surface)] border-[var(--border)]"}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold text-[15px] leading-snug">{t.bookTitle}</div>
          <div className="text-[13px] text-[var(--dim)]">
            {t.memberName} • {t.memberRoll}
          </div>
        </div>
        <span
          className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-full ${t.status === "returned" ? "bg-[var(--green-bg)] text-[var(--green)]" : overdue ? "bg-[var(--red)] text-white" : "bg-[var(--gold-bg)] text-[#92400e] dark:text-amber-300"}`}
        >
          {t.status === "returned" ? "RETURNED" : overdue ? `${t.overdueDays} DIN LATE` : "ISSUED"}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-[var(--dim)] mt-1.5">
        <span>Issue: {fmtDate(t.issueDate)}</span>
        <span>Due: {fmtDate(t.dueDate)}</span>
        {t.returnDate && <span>Return: {fmtDate(t.returnDate)}</span>}
        {t.renewals > 0 && <span>Renewed: {t.renewals} baar</span>}
      </div>
      {(t.liveFine > 0 || t.fineAmount > 0) && (
        <div className="text-[13px] font-bold text-[var(--red)] mt-1">
          Fine: ₹{t.status === "issued" ? t.liveFine : t.fineAmount}{" "}
          <span className="font-normal text-xs">
            ({t.overdueDays} din late) {t.status === "returned" && (t.finePaid ? "• Paid" : "• Unpaid")}
          </span>
        </div>
      )}
    </div>
  );
}

function Notice({ msg, err }: { msg?: string; err?: string }) {
  if (err) return <p className="text-sm font-semibold text-[var(--red)] mt-3 bg-[var(--red-bg)] rounded-xl px-3 py-2">{err}</p>;
  if (msg) return <p className="text-sm font-semibold text-[var(--green)] mt-3 bg-[var(--green-bg)] rounded-xl px-3 py-2">{msg}</p>;
  return null;
}

/* ------------------------------------------------------------------ Dashboard */
function Dashboard({ go }: { go: (t: Tab) => void }) {
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => api.getDashboard() });
  if (dash.isPending) return <p className="text-sm text-[var(--dim)] py-8 text-center">Loading dashboard…</p>;
  if (dash.error) return <p className="text-sm text-[var(--red)] py-8 text-center">Dashboard load nahi hua. Dobara try karo.</p>;
  const d = dash.data;
  const s = d.stats;
  const cards = [
    { label: "Total Books (titles)", value: s.totalBooks, sub: `${s.totalCopies} copies` },
    { label: "Members", value: s.totalMembers, sub: "registered" },
    { label: "Abhi Issued", value: s.issuedNow, sub: `${s.returnedTotal} returned total` },
    { label: "Overdue", value: s.overdueNow, sub: s.overdueNow ? `₹${s.totalFinePending} fine pending` : "koi overdue nahi" },
  ];
  return (
    <div>
      <div className="grid grid-cols-2 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4">
            <div className="font-serif-d text-3xl font-black">{c.value}</div>
            <div className="text-[13px] font-semibold mt-0.5">{c.label}</div>
            <div className="text-xs text-[var(--dim)]">{c.sub}</div>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 mt-3">
        <div className="bg-[var(--green-bg)] border border-[var(--border)] rounded-2xl p-4">
          <div className="text-xl font-bold text-[var(--green)]">₹{s.totalFineCollected}</div>
          <div className="text-xs font-medium">Fine collected (returned books)</div>
        </div>
        <div className="bg-[var(--gold-bg)] border border-[var(--border)] rounded-2xl p-4">
          <div className="text-xl font-bold text-[#92400e] dark:text-amber-300">₹{s.totalFinePending}</div>
          <div className="text-xs font-medium">Fine pending (overdue books par live)</div>
        </div>
      </div>
      <div className="flex gap-2 mt-4">
        <button className={`${btnPrimary} flex-1`} onClick={() => go("circulation")}>+ Book Issue Karo</button>
        <button className={`${btnGhost} flex-1`} onClick={() => go("books")}>Book Add Karo</button>
        <button className={`${btnGhost} flex-1`} onClick={() => go("members")}>Member Add Karo</button>
      </div>
      <h2 className="font-serif-d text-xl font-bold mt-7 mb-2">⚠ Overdue Books {s.overdueNow > 0 && `(${s.overdueNow})`}</h2>
      {d.overdue.length === 0 ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 text-sm text-[var(--dim)]">
          Abhi koi book overdue nahi hai. Koi book due date ({fmtDate(d.today)} tak) se late hogi to yahan fine ke saath dikhegi.
        </div>
      ) : (
        d.overdue.map((t) => <TxnCard key={t.id} t={t} highlight />)
      )}
      <h2 className="font-serif-d text-xl font-bold mt-7 mb-2">Recent Activity</h2>
      {d.recent.length === 0 ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 text-sm text-[var(--dim)]">
          Abhi tak koi issue/return nahi hua. Pehle Books me book add karo, Members me member add karo, phir Issue / Return se book issue karke demo shuru karo.
        </div>
      ) : (
        d.recent.map((t) => <TxnCard key={t.id} t={t} />)
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Books */
type BookFormValues = {
  title: string; author: string; isbn: string; category: string; publisher: string;
  editionYear: string; totalCopies: string; shelf: string; semester: string; coverUrl: string;
};
const EMPTY_BOOK: BookFormValues = {
  title: "", author: "", isbn: "", category: "Computer Science", publisher: "",
  editionYear: "", totalCopies: "1", shelf: "", semester: "", coverUrl: "",
};

function BooksTab({ isAdmin, invalidate, openReceipt }: { isAdmin: boolean; invalidate: () => void; openReceipt: (r: Receipt) => void }) {
  const [q, setQ] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<BookOut | null>(null);
  const [showLabels, setShowLabels] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const books = useQuery({ queryKey: ["books", q], queryFn: () => api.listBooks(q) });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteBook(id),
    onSuccess: () => { setMsg("Book delete ho gayi."); setErr(""); invalidate(); },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const hold = useMutation({
    mutationFn: (bookId: number) => api.placeHold(bookId),
    onSuccess: (r) => { setMsg(`Hold lag gaya ✓ Queue me position: ${r.position}`); setErr(""); invalidate(); },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });

  function onCsvFile(file: File | undefined) {
    if (!file) return;
    void file.text().then(async (csv) => {
      try {
        const r = await api.importBooksCsv(csv);
        setMsg(`${r.imported} books import hui, ${r.skipped} skipped (duplicate ya khaali row).`);
        setErr("");
        invalidate();
      } catch (e) {
        setErr(errMsg(e));
        setMsg("");
      }
    });
  }
  async function onExport() {
    try {
      const r = await api.exportBooksCsv();
      downloadFile(r.filename, r.csv, "text/csv");
      setMsg("Books CSV download ho gayi.");
      setErr("");
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  return (
    <div>
      <div className="flex gap-2">
        <input
          aria-label="Search books"
          className={inputCls}
          placeholder="Book, author, ISBN ya category search karo…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {isAdmin && (
          <button
            className={btnPrimary}
            onClick={() => {
              setEditing(null);
              setShowForm((v) => !v);
            }}
          >
            {showForm ? "Band Karo" : "+ Add Book"}
          </button>
        )}
      </div>
      {isAdmin && (
        <div className="flex flex-wrap gap-2 mt-2">
          <label className={`${btnGhost} cursor-pointer`}>
            CSV Import
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onCsvFile(e.target.files?.[0])} />
          </label>
          <button className={btnGhost} onClick={() => void onExport()}>CSV Export</button>
          <button className={btnGhost} onClick={() => setShowLabels((v) => !v)}>
            {showLabels ? "Labels Band Karo" : "Labels Dekho"}
          </button>
        </div>
      )}
      <Notice msg={msg} err={err} />
      {isAdmin && showForm && (
        <BookForm
          initial={editing}
          done={() => {
            setShowForm(false);
            setEditing(null);
            invalidate();
          }}
        />
      )}
      {isAdmin && showLabels && books.data && <LabelsSheet books={books.data.books} />}
      <div className="mt-4">
        {books.isPending && <p className="text-sm text-[var(--dim)] text-center py-6">Loading books…</p>}
        {books.data?.books.length === 0 && (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 text-sm text-[var(--dim)] text-center">
            Catalogue khaali hai. “+ Add Book” se pehli book add karo — jaise <i>Introduction to Algorithms</i>.
          </div>
        )}
        {books.data?.books.map((b) => (
          <div key={b.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 mb-2 flex gap-3">
            <CodeBlock value={bookCode(b.id)} />
            <div className="min-w-0 flex-1">
              <div className="font-semibold leading-snug">{b.title}</div>
              <div className="text-[13px] text-[var(--dim)]">
                {b.author}
                {b.editionYear ? ` • ${b.editionYear}` : ""}
              </div>
              <div className="flex flex-wrap gap-1.5 mt-1.5 text-[11px]">
                <span className="bg-[var(--surface2)] rounded-full px-2 py-1 font-medium">{b.category}</span>
                {b.semester && <span className="bg-[var(--surface2)] rounded-full px-2 py-1">Sem {b.semester}</span>}
                {b.isbn && <span className="bg-[var(--surface2)] rounded-full px-2 py-1">ISBN {b.isbn}</span>}
                {b.shelf && <span className="bg-[var(--surface2)] rounded-full px-2 py-1">Shelf {b.shelf}</span>}
                {b.publisher && <span className="bg-[var(--surface2)] rounded-full px-2 py-1">{b.publisher}</span>}
              </div>
              <div className="flex items-center justify-between mt-2 gap-2">
                <span className={`text-[13px] font-bold ${b.availableCopies > 0 ? "text-[var(--green)]" : "text-[var(--red)]"}`}>
                  {b.availableCopies > 0 ? `${b.availableCopies} / ${b.totalCopies} copies available` : "Saari copies issued hain"}
                </span>
                <span className="flex gap-1">
                  <button
                    className="text-xs font-semibold px-2 py-1"
                    onClick={() =>
                      openReceipt({
                        kind: "Book",
                        title: "Book Details",
                        date: todayInput(),
                        lines: [
                          ["Book", b.title],
                          ["Author", b.author],
                          ["Book Code", bookCode(b.id)],
                          ["ISBN", b.isbn || "—"],
                          ["Category", b.category],
                          ["Copies", `${b.availableCopies} / ${b.totalCopies} available`],
                        ],
                      })
                    }
                  >
                    Receipt
                  </button>
                  {!isAdmin && b.availableCopies === 0 && (
                    <button className="text-xs font-semibold px-2 py-1" disabled={hold.isPending} onClick={() => hold.mutate(b.id)}>
                      Reserve Karo
                    </button>
                  )}
                  {isAdmin && (
                    <>
                      <button
                        className="text-xs font-semibold px-2 py-1"
                        onClick={() => {
                          setEditing(b);
                          setShowForm(true);
                        }}
                      >
                        Edit
                      </button>
                      <button
                        aria-label={`Delete ${b.title}`}
                        className={btnDanger}
                        onClick={() => {
                          if (window.confirm(`"${b.title}" delete karni hai?`)) del.mutate(b.id);
                        }}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LabelsSheet({ books }: { books: BookOut[] }) {
  return (
    <div className={`${cardCls} mt-3`}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-serif-d text-lg font-bold">Book Labels</h3>
        <button className={btnPrimary} onClick={() => window.print()}>
          Print Karo
        </button>
      </div>
      <p className="text-xs text-[var(--dim)] mb-3">Har book ka QR + barcode — shelf par chipkane ke liye.</p>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        {books.map((b) => (
          <div key={b.id} className="border border-[var(--border)] rounded-xl p-3 text-center">
            <div className="font-semibold text-sm leading-snug">{b.title}</div>
            <div className="text-xs text-[var(--dim)]">{b.author}</div>
            <div className="flex justify-center mt-2">
              <QrCode value={bookCode(b.id)} size={64} />
            </div>
            <div className="flex justify-center mt-1 overflow-hidden">
              <Barcode39 value={bookCode(b.id)} height={28} />
            </div>
            <div className="text-[11px] font-mono font-bold mt-1">{bookCode(b.id)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function BookForm({ initial, done }: { initial: BookOut | null; done: () => void }) {
  const [v, setV] = useState<BookFormValues>(
    initial
      ? {
          title: initial.title, author: initial.author, isbn: initial.isbn, category: initial.category,
          publisher: initial.publisher, editionYear: initial.editionYear ? String(initial.editionYear) : "",
          totalCopies: String(initial.totalCopies), shelf: initial.shelf, semester: initial.semester,
          coverUrl: initial.coverUrl ?? "",
        }
      : EMPTY_BOOK,
  );
  const [err, setErr] = useState("");
  const [isbnMsg, setIsbnMsg] = useState("");
  const set = (k: keyof BookFormValues) => (e: { target: { value: string } }) =>
    setV((s) => ({ ...s, [k]: e.target.value }));
  const payload = () => ({
    title: v.title.trim(), author: v.author.trim(), isbn: v.isbn.trim(),
    category: v.category.trim() || "General", publisher: v.publisher.trim(),
    editionYear: v.editionYear ? Number(v.editionYear) : null,
    totalCopies: Math.max(1, Number(v.totalCopies) || 1), shelf: v.shelf.trim(),
    semester: v.semester.trim(), coverUrl: v.coverUrl.trim(),
  });
  const save = useMutation({
    mutationFn: async () => {
      if (initial) return api.updateBook({ id: initial.id, ...payload() });
      return api.addBook(payload());
    },
    onSuccess: done,
    onError: (e) => setErr(errMsg(e)),
  });
  const lookup = useMutation({
    mutationFn: async () => api.lookupIsbn(v.isbn.trim()),
    onSuccess: (r) => {
      if (!r.found) {
        setIsbnMsg("Is ISBN par koi book nahi mili.");
        return;
      }
      setV((s) => ({
        ...s,
        title: s.title || r.title,
        author: s.author || r.author,
        publisher: s.publisher || r.publisher,
        editionYear: s.editionYear || (r.editionYear ? String(r.editionYear) : ""),
        coverUrl: s.coverUrl || r.coverUrl || "",
      }));
      setIsbnMsg(`Mil gayi: ${r.title}`);
    },
    onError: (e) => setIsbnMsg(errMsg(e)),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!v.title.trim()) { setErr("Book ka title zaroori hai."); return; }
    if (!v.author.trim()) { setErr("Author ka naam zaroori hai."); return; }
    setErr("");
    save.mutate();
  }
  return (
    <form onSubmit={submit} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 mt-3 grid grid-cols-2 gap-3">
      <div className="col-span-2">
        <label className={labelCls} htmlFor="b-title">Book Title *</label>
        <input id="b-title" className={inputCls} value={v.title} onChange={set("title")} placeholder="e.g. Data Structures Through C" />
      </div>
      <div className="col-span-2">
        <label className={labelCls} htmlFor="b-author">Author *</label>
        <input id="b-author" className={inputCls} value={v.author} onChange={set("author")} placeholder="e.g. Yashavant Kanetkar" />
      </div>
      <div>
        <label className={labelCls} htmlFor="b-isbn">ISBN</label>
        <input id="b-isbn" className={inputCls} value={v.isbn} onChange={set("isbn")} placeholder="9780131103627" />
      </div>
      <div className="flex items-end">
        <button type="button" className={`${btnGhost} w-full`} disabled={!v.isbn.trim() || lookup.isPending} onClick={() => lookup.mutate()}>
          {lookup.isPending ? "Dhoondh rahe…" : "ISBN Smart Add"}
        </button>
      </div>
      {isbnMsg && <p className="col-span-2 text-xs text-[var(--dim)] -mt-1">{isbnMsg}</p>}
      <div>
        <label className={labelCls} htmlFor="b-cat">Category</label>
        <select id="b-cat" className={inputCls} value={v.category} onChange={set("category")}>
          {["Computer Science", "Mathematics", "Electronics", "Mechanical", "Civil", "Management", "General"].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="b-sem">Semester</label>
        <input id="b-sem" className={inputCls} value={v.semester} onChange={set("semester")} placeholder="e.g. 3" />
      </div>
      <div>
        <label className={labelCls} htmlFor="b-pub">Publisher</label>
        <input id="b-pub" className={inputCls} value={v.publisher} onChange={set("publisher")} />
      </div>
      <div>
        <label className={labelCls} htmlFor="b-year">Edition Year</label>
        <input id="b-year" type="number" className={inputCls} value={v.editionYear} onChange={set("editionYear")} placeholder="2023" />
      </div>
      <div>
        <label className={labelCls} htmlFor="b-copies">Total Copies</label>
        <input id="b-copies" type="number" min={1} className={inputCls} value={v.totalCopies} onChange={set("totalCopies")} />
      </div>
      <div>
        <label className={labelCls} htmlFor="b-shelf">Shelf No.</label>
        <input id="b-shelf" className={inputCls} value={v.shelf} onChange={set("shelf")} placeholder="A-3" />
      </div>
      {v.coverUrl && (
        <div className="col-span-2 flex items-center gap-3">
          <img src={v.coverUrl} alt="Book cover" className="w-12 h-16 object-cover rounded border border-[var(--border)]" />
          <span className="text-xs text-[var(--dim)] break-all">{v.coverUrl}</span>
        </div>
      )}
      {err && <p className="col-span-2 text-sm text-[var(--red)] font-medium">{err}</p>}
      <button type="submit" disabled={save.isPending} className={`${btnPrimary} col-span-2`}>
        {save.isPending ? "Saving…" : initial ? "Book Update Karo" : "Book Save Karo"}
      </button>
    </form>
  );
}

/* ------------------------------------------------------------------ Members */
type MemberFormValues = {
  name: string; rollNo: string; branch: string; memberType: "Student" | "Faculty";
  phone: string; semester: string; classSection: string;
};
const EMPTY_MEMBER: MemberFormValues = {
  name: "", rollNo: "", branch: "CSE", memberType: "Student", phone: "", semester: "", classSection: "",
};

function MembersTab({ invalidate, openReceipt }: { invalidate: () => void; openReceipt: (r: Receipt) => void }) {
  const [q, setQ] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<MemberOut | null>(null);
  const [idCard, setIdCard] = useState<MemberOut | null>(null);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const members = useQuery({ queryKey: ["members", q], queryFn: () => api.listMembers(q) });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteMember(id),
    onSuccess: () => { setMsg("Member delete ho gaya."); setErr(""); invalidate(); },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  function onCsvFile(file: File | undefined) {
    if (!file) return;
    void file.text().then(async (csv) => {
      try {
        const r = await api.importMembersCsv(csv);
        setMsg(`${r.imported} members import hue, ${r.skipped} skipped.`);
        setErr("");
        invalidate();
      } catch (e) {
        setErr(errMsg(e));
        setMsg("");
      }
    });
  }
  async function onExport() {
    try {
      const r = await api.exportMembersCsv();
      downloadFile(r.filename, r.csv, "text/csv");
      setMsg("Members CSV download ho gayi.");
      setErr("");
    } catch (e) {
      setErr(errMsg(e));
    }
  }
  return (
    <div>
      <div className="flex gap-2">
        <input
          aria-label="Search members"
          className={inputCls}
          placeholder="Naam ya roll number search karo…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          className={btnPrimary}
          onClick={() => {
            setEditing(null);
            setShowForm((v) => !v);
          }}
        >
          {showForm ? "Band Karo" : "+ Add Member"}
        </button>
      </div>
      <div className="flex flex-wrap gap-2 mt-2">
        <label className={`${btnGhost} cursor-pointer`}>
          CSV Import
          <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onCsvFile(e.target.files?.[0])} />
        </label>
        <button className={btnGhost} onClick={() => void onExport()}>CSV Export</button>
      </div>
      <Notice msg={msg} err={err} />
      {showForm && (
        <MemberForm
          initial={editing}
          done={() => {
            setShowForm(false);
            setEditing(null);
            invalidate();
          }}
        />
      )}
      {idCard && <MemberIdCard member={idCard} onClose={() => setIdCard(null)} openReceipt={openReceipt} />}
      <div className="mt-4">
        {members.isPending && <p className="text-sm text-[var(--dim)] text-center py-6">Loading members…</p>}
        {members.data?.members.length === 0 && (
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 text-sm text-[var(--dim)] text-center">
            Abhi koi member registered nahi hai. “+ Add Member” se student/faculty add karo.
          </div>
        )}
        {members.data?.members.map((m) => (
          <div key={m.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 mb-2 flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-[#1b2a4a] text-white flex items-center justify-center font-serif-d font-bold text-lg shrink-0 dark:bg-[#d97706] dark:text-black">
              {m.name.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-semibold leading-snug">
                {m.name}{" "}
                <span className="text-[11px] font-bold bg-[var(--surface2)] rounded-full px-2 py-0.5 align-middle">{m.memberType}</span>
              </div>
              <div className="text-[13px] text-[var(--dim)]">
                Roll: {m.rollNo} • {m.branch}
                {m.semester ? ` • Sem ${m.semester}` : ""}
                {m.classSection ? ` • Sec ${m.classSection}` : ""}
                {m.phone ? ` • ${m.phone}` : ""}
              </div>
              <div className="text-xs text-[var(--dim)] mt-0.5">{memberCode(m.id)}</div>
            </div>
            <div className="text-right shrink-0">
              <div className={`text-sm font-bold ${m.activeIssues ? "text-[#92400e] dark:text-amber-300" : "text-[var(--dim)]"}`}>
                {m.activeIssues} issued
              </div>
              <div className="flex gap-1 justify-end">
                <button className="text-xs font-semibold px-1 py-1" onClick={() => setIdCard(m)}>ID Card</button>
                <button
                  className="text-xs font-semibold px-1 py-1"
                  onClick={() => {
                    setEditing(m);
                    setShowForm(true);
                  }}
                >
                  Edit
                </button>
                <button
                  aria-label={`Delete ${m.name}`}
                  className={btnDanger}
                  onClick={() => {
                    if (window.confirm(`"${m.name}" delete karna hai?`)) del.mutate(m.id);
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MemberIdCard({ member, onClose, openReceipt }: { member: MemberOut; onClose: () => void; openReceipt: (r: Receipt) => void }) {
  return (
    <div className={`${cardCls} mt-3`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-serif-d text-lg font-bold">Member ID Card</h3>
          <p className="text-xs text-[var(--dim)]">Library card — scan karke issue/return karo.</p>
        </div>
        <button className={btnGhost} onClick={onClose}>Band Karo</button>
      </div>
      <div className="flex gap-4 mt-3 items-center">
        <div className="w-14 h-14 rounded-full bg-[#1b2a4a] text-white flex items-center justify-center font-serif-d font-bold text-2xl shrink-0 dark:bg-[#d97706] dark:text-black">
          {member.name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="font-bold text-lg leading-snug">{member.name}</div>
          <div className="text-sm text-[var(--dim)]">
            {member.memberType} • Roll {member.rollNo} • {member.branch}
            {member.semester ? ` • Sem ${member.semester}` : ""}
            {member.classSection ? ` • Sec ${member.classSection}` : ""}
          </div>
          {member.phone && <div className="text-sm text-[var(--dim)]">Phone: {member.phone}</div>}
        </div>
      </div>
      <div className="flex gap-4 mt-4 items-start">
        <CodeBlock value={memberCode(member.id)} />
        <div className="text-sm space-y-1">
          <div>Member Code: <b className="font-mono">{memberCode(member.id)}</b></div>
          <div>Active issues: <b>{member.activeIssues}</b></div>
          <div className="text-xs text-[var(--dim)]">Ye QR / barcode scan karke Two-Scan section me issue ya return karo.</div>
        </div>
      </div>
      <div className="flex gap-2 mt-4">
        <button className={`${btnPrimary} flex-1`} onClick={() => window.print()}>Print Karo</button>
        <button
          className={`${btnGhost} flex-1`}
          onClick={() =>
            openReceipt({
              kind: "Member",
              title: "Member Receipt",
              date: todayInput(),
              lines: [
                ["Member", member.name],
                ["Roll No", member.rollNo],
                ["Member Code", memberCode(member.id)],
                ["Type", member.memberType],
                ["Branch", member.branch],
                ["Active Issues", String(member.activeIssues)],
              ],
            })
          }
        >
          Receipt Dekho
        </button>
      </div>
    </div>
  );
}

function MemberForm({ initial, done }: { initial: MemberOut | null; done: () => void }) {
  const [v, setV] = useState<MemberFormValues>(
    initial
      ? {
          name: initial.name, rollNo: initial.rollNo, branch: initial.branch,
          memberType: initial.memberType === "Faculty" ? "Faculty" : "Student",
          phone: initial.phone, semester: initial.semester, classSection: initial.classSection,
        }
      : EMPTY_MEMBER,
  );
  const [err, setErr] = useState("");
  const set = (k: keyof MemberFormValues) => (e: { target: { value: string } }) =>
    setV((s) => ({ ...s, [k]: e.target.value }));
  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        name: v.name.trim(), rollNo: v.rollNo.trim(), branch: v.branch.trim() || "CSE",
        memberType: v.memberType, phone: v.phone.trim(),
        semester: v.semester.trim(), classSection: v.classSection.trim(),
      };
      if (initial) return api.updateMember({ id: initial.id, ...payload });
      return api.addMember(payload);
    },
    onSuccess: done,
    onError: (e) => setErr(errMsg(e)),
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!v.name.trim()) { setErr("Member ka naam zaroori hai."); return; }
    if (!v.rollNo.trim()) { setErr("Roll number / ID zaroori hai."); return; }
    setErr("");
    save.mutate();
  }
  return (
    <form onSubmit={submit} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-4 mt-3 grid grid-cols-2 gap-3">
      <div className="col-span-2">
        <label className={labelCls} htmlFor="m-name">Full Name *</label>
        <input id="m-name" className={inputCls} value={v.name} onChange={set("name")} placeholder="e.g. Abhi Yadav" />
      </div>
      <div>
        <label className={labelCls} htmlFor="m-roll">Roll No / ID *</label>
        <input id="m-roll" className={inputCls} value={v.rollNo} onChange={set("rollNo")} placeholder="2503600100006" />
      </div>
      <div>
        <label className={labelCls} htmlFor="m-type">Type</label>
        <select id="m-type" className={inputCls} value={v.memberType} onChange={(e) => setV((s) => ({ ...s, memberType: e.target.value as "Student" | "Faculty" }))}>
          <option>Student</option>
          <option>Faculty</option>
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="m-branch">Branch</label>
        <select id="m-branch" className={inputCls} value={v.branch} onChange={set("branch")}>
          {["CSE", "IT", "ECE", "EE", "ME", "CE", "MBA", "Faculty"].map((b) => (
            <option key={b}>{b}</option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls} htmlFor="m-sem">Semester</label>
        <input id="m-sem" className={inputCls} value={v.semester} onChange={set("semester")} placeholder="e.g. 3" />
      </div>
      <div>
        <label className={labelCls} htmlFor="m-sec">Class / Section</label>
        <input id="m-sec" className={inputCls} value={v.classSection} onChange={set("classSection")} placeholder="e.g. A" />
      </div>
      <div>
        <label className={labelCls} htmlFor="m-phone">Phone (optional)</label>
        <input id="m-phone" className={inputCls} value={v.phone} onChange={set("phone")} />
      </div>
      {err && <p className="col-span-2 text-sm text-[var(--red)] font-medium">{err}</p>}
      <button type="submit" disabled={save.isPending} className={`${btnPrimary} col-span-2`}>
        {save.isPending ? "Saving…" : initial ? "Member Update Karo" : "Member Register Karo"}
      </button>
    </form>
  );
}

/* ------------------------------------------------------------------ Circulation */
function parseCode(raw: string, prefix: string): number | null {
  const m = raw.trim().toUpperCase().match(new RegExp(`^${prefix}-(\\d+)$`));
  if (m?.[1]) return Number(m[1]);
  const n = Number(raw.trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function CirculationTab({ invalidate, openReceipt, institution }: { invalidate: () => void; openReceipt: (r: Receipt) => void; institution: string }) {
  const [filter, setFilter] = useState<"all" | "issued" | "returned" | "overdue">("all");
  const [bookId, setBookId] = useState("");
  const [memberId, setMemberId] = useState("");
  const [issueDate, setIssueDate] = useState(todayInput());
  const [returnDates, setReturnDates] = useState<Record<number, string>>({});
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const books = useQuery({ queryKey: ["books", ""], queryFn: () => api.listBooks("") });
  const members = useQuery({ queryKey: ["members", ""], queryFn: () => api.listMembers("") });
  const txns = useQuery({ queryKey: ["txns", filter], queryFn: () => api.listTransactions(filter) });
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings() });
  const maxRenewals = settingsQ.data?.maxRenewals ?? 2;

  const issue = useMutation({
    mutationFn: async () => api.issueBook(Number(bookId), Number(memberId), issueDate),
    onSuccess: (r) => {
      const b = books.data?.books.find((x) => x.id === Number(bookId));
      const m = members.data?.members.find((x) => x.id === Number(memberId));
      setMsg(`Book issue ho gayi ✓ Due date: ${fmtDate(r.dueDate)} (14 din)`);
      setErr("");
      openReceipt({
        kind: "Issue",
        title: "Issue Receipt",
        date: todayInput(),
        lines: [
          ["Book", b?.title ?? `LIB-${bookId}`],
          ["Member", m ? `${m.name} (${m.rollNo})` : `MEM-${memberId}`],
          ["Issue Date", fmtDate(issueDate)],
          ["Due Date", fmtDate(r.dueDate)],
          ["Institution", institution],
        ],
      });
      invalidate();
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const ret = useMutation({
    mutationFn: async (args: { id: number; date: string }) => api.returnBook(args.id, args.date),
    onSuccess: (r, args) => {
      const t = txns.data?.transactions.find((x) => x.id === args.id);
      setMsg(r.fineAmount > 0 ? `Book return ho gayi ✓ Fine: ₹${r.fineAmount} (${r.overdueDays} din late)` : "Book return ho gayi ✓ Koi fine nahi — time par return hui.");
      setErr("");
      openReceipt({
        kind: "Return",
        title: "Return Receipt",
        date: args.date,
        lines: [
          ["Book", t?.bookTitle ?? "—"],
          ["Member", t ? `${t.memberName} (${t.memberRoll})` : "—"],
          ["Return Date", fmtDate(args.date)],
          ["Overdue Days", String(r.overdueDays)],
          ["Fine", `₹${r.fineAmount}`],
          ["Institution", institution],
        ],
      });
      invalidate();
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const renew = useMutation({
    mutationFn: (id: number) => api.renewBook(id),
    onSuccess: (r) => { setMsg(`Renew ho gayi ✓ Nayi due date: ${fmtDate(r.dueDate)} (renewals: ${r.renewals})`); setErr(""); invalidate(); },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const payFine = useMutation({
    mutationFn: (id: number) => api.markFinePaid(id),
    onSuccess: (_r, id) => {
      const t = txns.data?.transactions.find((x) => x.id === id);
      setMsg("Fine paid mark ho gaya ✓");
      setErr("");
      openReceipt({
        kind: "Fine",
        title: "Fine Receipt",
        date: todayInput(),
        lines: [
          ["Book", t?.bookTitle ?? "—"],
          ["Member", t ? `${t.memberName} (${t.memberRoll})` : "—"],
          ["Fine Amount", `₹${t?.fineAmount ?? 0}`],
          ["Paid Date", fmtDate(todayInput())],
          ["Institution", institution],
        ],
      });
      invalidate();
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });

  function doIssue(e: FormEvent) {
    e.preventDefault();
    if (!bookId) { setErr("Pehle book select karo."); return; }
    if (!memberId) { setErr("Pehle member select karo."); return; }
    setErr("");
    issue.mutate();
  }

  const availBooks = books.data?.books ?? [];
  const allMembers = members.data?.members ?? [];

  return (
    <div>
      <form onSubmit={doIssue} className="bg-[var(--surface)] border-2 border-[#d97706]/50 rounded-2xl p-4">
        <h2 className="font-serif-d text-lg font-bold">Book Issue Karo</h2>
        <p className="text-xs text-[var(--dim)] mb-3">Due date auto-set hoga: issue date + 14 din. Ek member ko ek saath max 3 books.</p>
        <div className="grid gap-3">
          <div>
            <label className={labelCls} htmlFor="i-book">Book</label>
            <select id="i-book" className={inputCls} value={bookId} onChange={(e) => setBookId(e.target.value)}>
              <option value="">— Book select karo —</option>
              {availBooks.map((b) => (
                <option key={b.id} value={b.id} disabled={b.availableCopies === 0}>
                  {b.title} ({bookCode(b.id)}) — {b.availableCopies} available
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="i-member">Member</label>
            <select id="i-member" className={inputCls} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
              <option value="">— Member select karo —</option>
              {allMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {m.rollNo} ({m.activeIssues} issued)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls} htmlFor="i-date">Issue Date</label>
            <input id="i-date" type="date" className={inputCls} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
            <p className="text-[11px] text-[var(--dim)] mt-1">Demo ke liye purani date daal kar issue karo, to overdue + fine turant dikhega.</p>
          </div>
        </div>
        {availBooks.length === 0 && <p className="text-sm text-[var(--red)] mt-2">Catalogue me book nahi hai — pehle Books tab se book add karo.</p>}
        {allMembers.length === 0 && <p className="text-sm text-[var(--red)] mt-2">Koi member nahi hai — pehle Members tab se member add karo.</p>}
        <Notice msg={msg} err={err} />
        <button type="submit" disabled={issue.isPending} className={`${btnPrimary} w-full mt-3`}>
          {issue.isPending ? "Issuing…" : "Issue Karo — Due in 14 Days"}
        </button>
      </form>

      <TwoScan
        books={availBooks}
        members={allMembers}
        txns={txns.data?.transactions ?? []}
        invalidate={invalidate}
        openReceipt={openReceipt}
        institution={institution}
      />

      <div className="flex gap-2 mt-5 mb-3 overflow-x-auto" role="group" aria-label="Transaction filter">
        {([["all", "Sab"], ["issued", "Issued"], ["overdue", "Overdue"], ["returned", "Returned"]] as const).map(([k, l]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            aria-pressed={filter === k}
            className={`whitespace-nowrap rounded-full px-3.5 py-2 text-[13px] font-semibold min-h-[38px] ${filter === k ? "bg-[#1b2a4a] text-white dark:bg-[#d97706] dark:text-black" : "bg-[var(--surface)] border border-[var(--border)]"}`}
          >
            {l}
          </button>
        ))}
      </div>

      {txns.isPending && <p className="text-sm text-[var(--dim)] text-center py-6">Loading…</p>}
      {txns.data?.transactions.length === 0 && (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-5 text-sm text-[var(--dim)] text-center">
          Is filter me koi record nahi hai.
        </div>
      )}
      {txns.data?.transactions.map((t) => (
        <div key={t.id}>
          <TxnCard t={t} />
          {t.status === "issued" && (
            <div className="flex flex-wrap gap-2 items-end -mt-1 mb-3 bg-[var(--surface)] border border-[var(--border)] border-t-0 rounded-b-2xl px-3.5 pb-3 pt-1">
              <div className="flex-1 min-w-[140px]">
                <label className={labelCls} htmlFor={`ret-${t.id}`}>Return Date</label>
                <input
                  id={`ret-${t.id}`}
                  type="date"
                  className={inputCls}
                  value={returnDates[t.id] ?? todayInput()}
                  onChange={(e) => setReturnDates((s) => ({ ...s, [t.id]: e.target.value }))}
                />
              </div>
              <button
                className={btnGreen}
                disabled={ret.isPending}
                onClick={() => ret.mutate({ id: t.id, date: returnDates[t.id] ?? todayInput() })}
              >
                Return Karo{t.liveFine > 0 ? ` (Fine ₹${t.liveFine})` : ""}
              </button>
              <button
                className={btnGhost}
                disabled={renew.isPending || t.renewals >= maxRenewals}
                title={t.renewals >= maxRenewals ? `Max ${maxRenewals} renewals ho gaye` : "Renew karo"}
                onClick={() => renew.mutate(t.id)}
              >
                Renew ({t.renewals}/{maxRenewals})
              </button>
            </div>
          )}
          {t.status === "returned" && t.fineAmount > 0 && !t.finePaid && (
            <div className="flex gap-2 items-center -mt-1 mb-3 bg-[var(--surface)] border border-[var(--border)] border-t-0 rounded-b-2xl px-3.5 pb-3 pt-1">
              <span className="text-sm font-semibold text-[var(--red)] flex-1">Fine ₹{t.fineAmount} unpaid hai</span>
              <button className={btnGreen} disabled={payFine.isPending} onClick={() => payFine.mutate(t.id)}>
                Mark Fine Paid
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function TwoScan({ books, members, txns, invalidate, openReceipt, institution }: {
  books: BookOut[]; members: MemberOut[]; txns: TxnOut[];
  invalidate: () => void; openReceipt: (r: Receipt) => void; institution: string;
}) {
  const [bookScan, setBookScan] = useState("");
  const [memberScan, setMemberScan] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const scannedBook = useMemo(() => {
    const id = parseCode(bookScan, "LIB");
    return id === null ? null : (books.find((b) => b.id === id) ?? null);
  }, [bookScan, books]);
  const scannedMember = useMemo(() => {
    const id = parseCode(memberScan, "MEM");
    return id === null ? null : (members.find((m) => m.id === id) ?? null);
  }, [memberScan, members]);
  const pairTxn = scannedBook && scannedMember
    ? txns.find((t) => t.bookId === scannedBook.id && t.memberId === scannedMember.id && t.status === "issued")
    : undefined;

  const scanIssue = useMutation({
    mutationFn: async () => api.issueBook(scannedBook!.id, scannedMember!.id, todayInput()),
    onSuccess: (r) => {
      setMsg(`Issue ho gayi ✓ Due: ${fmtDate(r.dueDate)}`);
      setErr("");
      openReceipt({
        kind: "Issue",
        title: "Issue Receipt",
        date: todayInput(),
        lines: [
          ["Book", scannedBook?.title ?? "—"],
          ["Member", scannedMember ? `${scannedMember.name} (${scannedMember.rollNo})` : "—"],
          ["Issue Date", fmtDate(todayInput())],
          ["Due Date", fmtDate(r.dueDate)],
          ["Institution", institution],
        ],
      });
      invalidate();
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const scanReturn = useMutation({
    mutationFn: async () => api.returnBook(pairTxn!.id, todayInput()),
    onSuccess: (r) => {
      setMsg(r.fineAmount > 0 ? `Return ho gayi ✓ Fine: ₹${r.fineAmount}` : "Return ho gayi ✓ Koi fine nahi.");
      setErr("");
      openReceipt({
        kind: "Return",
        title: "Return Receipt",
        date: todayInput(),
        lines: [
          ["Book", scannedBook?.title ?? "—"],
          ["Member", scannedMember ? `${scannedMember.name} (${scannedMember.rollNo})` : "—"],
          ["Return Date", fmtDate(todayInput())],
          ["Fine", `₹${r.fineAmount}`],
          ["Institution", institution],
        ],
      });
      invalidate();
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });

  return (
    <div className={`${cardCls} mt-4 border-2 border-[#d97706]/50`}>
      <h2 className="font-serif-d text-lg font-bold">Two-Scan — QR / Barcode Scan</h2>
      <p className="text-xs text-[var(--dim)] mb-3">
        Book ka code (e.g. LIB-0002) aur member ka code (e.g. MEM-0001) scan karo ya type karke Enter dabao.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={labelCls} htmlFor="scan-book">Scan Book Code</label>
          <input
            id="scan-book"
            className={inputCls}
            value={bookScan}
            onChange={(e) => setBookScan(e.target.value)}
            placeholder="LIB-0002"
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
          {bookScan && !scannedBook && <p className="text-xs text-[var(--red)] mt-1">Ye book code nahi mila.</p>}
          {scannedBook && (
            <p className="text-xs text-[var(--green)] font-semibold mt-1">
              ✓ {scannedBook.title} — {scannedBook.availableCopies} available
            </p>
          )}
        </div>
        <div>
          <label className={labelCls} htmlFor="scan-member">Scan Member Code</label>
          <input
            id="scan-member"
            className={inputCls}
            value={memberScan}
            onChange={(e) => setMemberScan(e.target.value)}
            placeholder="MEM-0001"
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
          {memberScan && !scannedMember && <p className="text-xs text-[var(--red)] mt-1">Ye member code nahi mila.</p>}
          {scannedMember && (
            <p className="text-xs text-[var(--green)] font-semibold mt-1">
              ✓ {scannedMember.name} ({scannedMember.rollNo})
            </p>
          )}
        </div>
      </div>
      {scannedBook && scannedMember && (
        <div className="flex flex-wrap gap-2 mt-3">
          {pairTxn ? (
            <button className={btnGreen} disabled={scanReturn.isPending} onClick={() => scanReturn.mutate()}>
              Return Karo{pairTxn.liveFine > 0 ? ` (Fine ₹${pairTxn.liveFine})` : ""}
            </button>
          ) : (
            <button className={btnPrimary} disabled={scanIssue.isPending} onClick={() => scanIssue.mutate()}>
              Issue Karo — Due in 14 Days
            </button>
          )}
          <button
            className={btnGhost}
            onClick={() => {
              setBookScan("");
              setMemberScan("");
            }}
          >
            Clear Karo
          </button>
        </div>
      )}
      <Notice msg={msg} err={err} />
    </div>
  );
}

/* ------------------------------------------------------------------ Holds */
function HoldsTab({ invalidate }: { invalidate: () => void }) {
  const holdsQ = useQuery({ queryKey: ["holds"], queryFn: () => api.listHolds() });
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelHold(id),
    onSuccess: () => { setMsg("Hold cancel ho gaya."); setErr(""); invalidate(); },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  if (holdsQ.isPending) return <p className="text-sm text-[var(--dim)] py-8 text-center">Loading holds…</p>;
  if (holdsQ.error) return <p className="text-sm text-[var(--red)] py-8 text-center">Holds load nahi hue.</p>;
  const { holds, pullList } = holdsQ.data;
  const waiting = holds.filter((h) => h.status === "waiting");
  const byBook = new Map<string, HoldOut[]>();
  for (const h of waiting) {
    const list = byBook.get(h.bookTitle) ?? [];
    list.push(h);
    byBook.set(h.bookTitle, list);
  }
  return (
    <div>
      <Notice msg={msg} err={err} />
      <h2 className="font-serif-d text-xl font-bold mb-2">📥 Pull List — Ready Holds {pullList.length > 0 && `(${pullList.length})`}</h2>
      {pullList.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Abhi koi hold ready nahi hai. Koi issued book return hogi to uska pehla waiting hold ready ho jayega.</div>
      ) : (
        pullList.map((h) => <HoldCard key={h.id} h={h} onCancel={() => cancel.mutate(h.id)} cancelling={cancel.isPending} />)
      )}
      <h2 className="font-serif-d text-xl font-bold mt-7 mb-2">Waiting Queue</h2>
      {waiting.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Koi waiting hold nahi hai.</div>
      ) : (
        [...byBook.entries()].map(([title, list]) => (
          <div key={title} className={`${cardCls} mb-3`}>
            <div className="font-semibold">{title}</div>
            <div className="text-xs text-[var(--dim)] mb-2">{list.length} member(s) queue me</div>
            {list.map((h) => (
              <HoldCard key={h.id} h={h} onCancel={() => cancel.mutate(h.id)} cancelling={cancel.isPending} />
            ))}
          </div>
        ))
      )}
    </div>
  );
}

function HoldCard({ h, onCancel, cancelling }: { h: HoldOut; onCancel: () => void; cancelling: boolean }) {
  return (
    <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 mb-2 flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <div className="font-semibold leading-snug">{h.bookTitle}</div>
        <div className="text-[13px] text-[var(--dim)]">
          {h.memberName} • {h.memberRoll} • {fmtDate(h.createdAt.slice(0, 10))}
        </div>
      </div>
      <span
        className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-full ${h.status === "ready" ? "bg-[var(--green-bg)] text-[var(--green)]" : "bg-[var(--gold-bg)] text-[#92400e] dark:text-amber-300"}`}
      >
        {h.status === "ready" ? "READY — ISSUE KARO" : `QUEUE #${h.position}`}
      </span>
      <button className={btnDanger} disabled={cancelling} onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ Reminders */
function RemindersTab() {
  const q = useQuery({ queryKey: ["reminders"], queryFn: () => api.getReminders() });
  if (q.isPending) return <p className="text-sm text-[var(--dim)] py-8 text-center">Loading reminders…</p>;
  if (q.error) return <p className="text-sm text-[var(--red)] py-8 text-center">Reminders load nahi hue.</p>;
  const { reminders, today } = q.data;
  return (
    <div>
      <h2 className="font-serif-d text-xl font-bold mb-1">Overdue Reminders</h2>
      <p className="text-sm text-[var(--dim)] mb-3">
        Aaj: {fmtDate(today)} • {reminders.length} member(s) ko reminder bhejna hai.
      </p>
      {reminders.length === 0 && (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Koi overdue book nahi hai — koi reminder nahi banta.</div>
      )}
      {reminders.map((r) => (
        <div key={r.memberId} className={`${cardCls} mb-3`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">{r.memberName} • {r.memberRoll}</div>
              <div className="text-[13px] text-[var(--dim)]">
                {r.bookCount} book(s) overdue • Kul fine: <b className="text-[var(--red)]">₹{r.totalFine}</b>
              </div>
            </div>
            {r.waLink ? (
              <a href={r.waLink} target="_blank" rel="noreferrer" className={`${btnGreen} no-underline shrink-0`}>
                WhatsApp Bhejo
              </a>
            ) : (
              <span className="text-xs font-semibold bg-[var(--gold-bg)] text-[#92400e] dark:text-amber-300 rounded-full px-2 py-1 shrink-0">
                Phone nahi hai — WhatsApp nahi bhej sakte
              </span>
            )}
          </div>
          <pre className="whitespace-pre-wrap text-[13px] bg-[var(--surface2)] rounded-xl p-3 mt-3 font-sans">{r.text}</pre>
          {!r.waLink && (
            <p className="text-xs text-[var(--dim)] mt-2">
              Is member ka phone number nahi hai — Members tab se phone add karo, phir WhatsApp link ban jayega.
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Reports */
function ReportsTab({ invalidate, openReceipt, institution }: { invalidate: () => void; openReceipt: (r: Receipt) => void; institution: string }) {
  const q = useQuery({ queryKey: ["report"], queryFn: () => api.getReport() });
  const [err, setErr] = useState("");
  const payFine = useMutation({
    mutationFn: (id: number) => api.markFinePaid(id),
    onSuccess: (_r, id) => {
      const t = q.data?.fineCollected.find((x) => x.id === id);
      openReceipt({
        kind: "Fine",
        title: "Fine Receipt",
        date: todayInput(),
        lines: [
          ["Book", t?.bookTitle ?? "—"],
          ["Member", t ? `${t.memberName} (${t.memberRoll})` : "—"],
          ["Fine Amount", `₹${t?.fineAmount ?? 0}`],
          ["Paid Date", fmtDate(todayInput())],
          ["Institution", institution],
        ],
      });
      invalidate();
    },
    onError: (e) => setErr(errMsg(e)),
  });
  if (q.isPending) return <p className="text-sm text-[var(--dim)] py-8 text-center">Loading report…</p>;
  if (q.error) return <p className="text-sm text-[var(--red)] py-8 text-center">Report load nahi hua.</p>;
  const r = q.data;
  return (
    <div>
      {err && <p className="text-sm font-semibold text-[var(--red)] mb-3 bg-[var(--red-bg)] rounded-xl px-3 py-2">{err}</p>}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-[var(--green-bg)] border border-[var(--border)] rounded-2xl p-4">
          <div className="text-xl font-bold text-[var(--green)]">₹{r.totalFineCollected}</div>
          <div className="text-xs font-medium">Fine collected</div>
        </div>
        <div className="bg-[var(--gold-bg)] border border-[var(--border)] rounded-2xl p-4">
          <div className="text-xl font-bold text-[#92400e] dark:text-amber-300">₹{r.totalFinePending}</div>
          <div className="text-xs font-medium">Fine pending (live)</div>
        </div>
        <div className="bg-[var(--red-bg)] border border-[var(--border)] rounded-2xl p-4">
          <div className="text-xl font-bold text-[var(--red)]">₹{r.totalFineUnpaid}</div>
          <div className="text-xs font-medium">Fine unpaid</div>
        </div>
      </div>

      <h2 className="font-serif-d text-xl font-bold mt-7 mb-2">Overdue Books ({r.overdueCount})</h2>
      {r.overdue.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Koi overdue book nahi hai.</div>
      ) : (
        r.overdue.map((t) => <TxnCard key={t.id} t={t} highlight />)
      )}

      <h2 className="font-serif-d text-xl font-bold mt-7 mb-2">Returned Books — Fine Wale</h2>
      {r.fineCollected.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Abhi tak kisi returned book par fine nahi laga.</div>
      ) : (
        r.fineCollected.map((t) => (
          <div key={t.id}>
            <TxnCard t={t} />
            {!t.finePaid && (
              <div className="flex gap-2 items-center -mt-1 mb-3 bg-[var(--surface)] border border-[var(--border)] border-t-0 rounded-b-2xl px-3.5 pb-3 pt-1">
                <span className="text-sm font-semibold text-[var(--red)] flex-1">₹{t.fineAmount} unpaid</span>
                <span className="text-[11px] font-bold bg-[var(--red-bg)] text-[var(--red)] rounded-full px-2 py-1">UNPAID</span>
                <button className={btnGreen} disabled={payFine.isPending} onClick={() => payFine.mutate(t.id)}>
                  Mark Fine Paid
                </button>
              </div>
            )}
            {t.finePaid && (
              <div className="-mt-1 mb-3 bg-[var(--surface)] border border-[var(--border)] border-t-0 rounded-b-2xl px-3.5 pb-2 pt-1 text-xs">
                <span className="font-bold bg-[var(--green-bg)] text-[var(--green)] rounded-full px-2 py-1">PAID</span>
                {t.finePaidDate && <span className="text-[var(--dim)] ml-2">Paid: {fmtDate(t.finePaidDate)}</span>}
              </div>
            )}
          </div>
        ))
      )}

      <h2 className="font-serif-d text-xl font-bold mt-7 mb-2">Daily Fine Collection</h2>
      {r.dailyCollections.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Abhi tak koi fine collect nahi hua.</div>
      ) : (
        r.dailyCollections.map((d) => (
          <div key={d.date} className={`${cardCls} mb-2 flex justify-between items-center !p-3`}>
            <span className="font-semibold text-sm">{fmtDate(d.date)}</span>
            <span className="text-sm text-[var(--dim)]">
              {d.count} fine(s) • <b className="text-[var(--green)]">₹{d.amount}</b>
            </span>
          </div>
        ))
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ My Account (Student/Faculty) */
function MyAccountTab() {
  const q = useQuery({ queryKey: ["mydata"], queryFn: () => api.getMyData() });
  const qc = useQueryClient();
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const renew = useMutation({
    mutationFn: (id: number) => api.renewBook(id),
    onSuccess: (r) => {
      setMsg(`Renew ho gayi ✓ Nayi due date: ${fmtDate(r.dueDate)}`);
      setErr("");
      void qc.invalidateQueries({ queryKey: ["mydata"] });
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelHold(id),
    onSuccess: () => {
      setMsg("Hold cancel ho gaya.");
      setErr("");
      void qc.invalidateQueries({ queryKey: ["mydata"] });
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  if (q.isPending) return <p className="text-sm text-[var(--dim)] py-8 text-center">Loading My Account…</p>;
  if (q.error) return <p className="text-sm text-[var(--red)] py-8 text-center">Data load nahi hua.</p>;
  const d = q.data;
  if (!d.member) {
    return (
      <div className={`${cardCls} text-sm text-[var(--dim)]`}>
        Is login se koi member linked nahi hai. Apni books dekhne ke liye admin se apna member account link karwao.
      </div>
    );
  }
  const m = d.member;
  const active = d.transactions.filter((t) => t.status === "issued");
  const history = d.transactions.filter((t) => t.status === "returned");
  return (
    <div>
      <div className={`${cardCls} flex gap-4 items-center`}>
        <div className="w-14 h-14 rounded-full bg-[#1b2a4a] text-white flex items-center justify-center font-serif-d font-bold text-2xl shrink-0 dark:bg-[#d97706] dark:text-black">
          {m.name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-bold text-lg leading-snug">{m.name}</div>
          <div className="text-sm text-[var(--dim)]">
            {m.memberType} • Roll {m.rollNo} • {m.branch}
            {m.semester ? ` • Sem ${m.semester}` : ""}
            {m.classSection ? ` • Sec ${m.classSection}` : ""}
          </div>
          <div className="text-xs font-mono text-[var(--dim)] mt-0.5">{memberCode(m.id)}</div>
        </div>
        <CodeBlock value={memberCode(m.id)} qrSize={64} />
      </div>
      <div className="grid grid-cols-3 gap-3 mt-3">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3 text-center">
          <div className="font-serif-d text-2xl font-black">{d.activeCount}</div>
          <div className="text-xs font-medium">Abhi Issued</div>
        </div>
        <div className="bg-[var(--gold-bg)] border border-[var(--border)] rounded-2xl p-3 text-center">
          <div className="text-2xl font-bold text-[#92400e] dark:text-amber-300">₹{d.totalFinePending}</div>
          <div className="text-xs font-medium">Fine pending (live)</div>
        </div>
        <div className="bg-[var(--red-bg)] border border-[var(--border)] rounded-2xl p-3 text-center">
          <div className="text-2xl font-bold text-[var(--red)]">₹{d.totalFineUnpaid}</div>
          <div className="text-xs font-medium">Fine unpaid</div>
        </div>
      </div>
      <p className="text-xs text-[var(--dim)] mt-2">Fine paid total: ₹{d.totalFinePaid}</p>
      <Notice msg={msg} err={err} />
      <h2 className="font-serif-d text-xl font-bold mt-6 mb-2">Meri Books — Abhi Issued</h2>
      {active.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Abhi tumhare paas koi book issued nahi hai.</div>
      ) : (
        active.map((t) => (
          <div key={t.id}>
            <TxnCard t={t} />
            <div className="flex gap-2 -mt-1 mb-3 bg-[var(--surface)] border border-[var(--border)] border-t-0 rounded-b-2xl px-3.5 pb-3 pt-1">
              <span className="text-sm text-[var(--dim)] flex-1">Due: {fmtDate(t.dueDate)}</span>
              <button className={btnGhost} disabled={renew.isPending} onClick={() => renew.mutate(t.id)}>
                Renew Karo ({t.renewals} baar)
              </button>
            </div>
          </div>
        ))
      )}
      <h2 className="font-serif-d text-xl font-bold mt-6 mb-2">Mere Holds</h2>
      {d.holds.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>
          Koi hold nahi hai. Koi book saari copies issued ho to Books tab se Reserve karo.
        </div>
      ) : (
        d.holds.map((h) => (
          <div key={h.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 mb-2 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="font-semibold">{h.bookTitle}</div>
              <div className="text-[13px] text-[var(--dim)]">{h.status === "ready" ? "Ready hai — library se issue karwao" : "Queue me waiting"}</div>
            </div>
            <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${h.status === "ready" ? "bg-[var(--green-bg)] text-[var(--green)]" : "bg-[var(--gold-bg)] text-[#92400e] dark:text-amber-300"}`}>
              {h.status.toUpperCase()}
            </span>
            <button className={btnDanger} disabled={cancel.isPending} onClick={() => cancel.mutate(h.id)}>Cancel</button>
          </div>
        ))
      )}
      <h2 className="font-serif-d text-xl font-bold mt-6 mb-2">Mera History</h2>
      {history.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Abhi tak koi returned book nahi hai.</div>
      ) : (
        history.map((t) => <TxnCard key={t.id} t={t} />)
      )}
    </div>
  );
}

/** Student/Faculty "Scan / My Books": only their own data, via getMyData. */
function MyBooksTab() {
  const q = useQuery({ queryKey: ["mydata"], queryFn: () => api.getMyData() });
  if (q.isPending) return <p className="text-sm text-[var(--dim)] py-8 text-center">Loading…</p>;
  if (q.error) return <p className="text-sm text-[var(--red)] py-8 text-center">Data load nahi hua.</p>;
  const d = q.data;
  const active = d.transactions.filter((t) => t.status === "issued");
  const returned = d.transactions.filter((t) => t.status === "returned");
  return (
    <div>
      <div className={`${cardCls} mb-4`}>
        <h2 className="font-serif-d text-lg font-bold">Scan / My Books</h2>
        <p className="text-sm text-[var(--dim)]">
          Yahan sirf tumhari apni books dikhti hain — dusre members ka data nahi. Apna member code {d.member ? memberCode(d.member.id) : ""} dikha kar
          library se issue/return karwao.
        </p>
        {d.member && (
          <div className="flex gap-4 mt-3 items-center">
            <CodeBlock value={memberCode(d.member.id)} />
            <div className="text-sm">
              <div className="font-semibold">{d.member.name}</div>
              <div className="text-[var(--dim)]">{d.member.rollNo} • {d.activeCount} book(s) issued</div>
            </div>
          </div>
        )}
      </div>
      <h2 className="font-serif-d text-xl font-bold mb-2">Abhi Mere Paas ({active.length})</h2>
      {active.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Abhi koi book issued nahi hai.</div>
      ) : (
        active.map((t) => <TxnCard key={t.id} t={t} />)
      )}
      <h2 className="font-serif-d text-xl font-bold mt-6 mb-2">Returned</h2>
      {returned.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>Koi returned book nahi hai.</div>
      ) : (
        returned.map((t) => <TxnCard key={t.id} t={t} />)
      )}
    </div>
  );
}

/** Student/Faculty holds tab — own holds only, via getMyData. */
function MyHoldsTab() {
  const q = useQuery({ queryKey: ["mydata"], queryFn: () => api.getMyData() });
  const qc = useQueryClient();
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelHold(id),
    onSuccess: () => {
      setMsg("Hold cancel ho gaya.");
      setErr("");
      void qc.invalidateQueries({ queryKey: ["mydata"] });
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  if (q.isPending) return <p className="text-sm text-[var(--dim)] py-8 text-center">Loading holds…</p>;
  if (q.error) return <p className="text-sm text-[var(--red)] py-8 text-center">Holds load nahi hue.</p>;
  return (
    <div>
      <Notice msg={msg} err={err} />
      <h2 className="font-serif-d text-xl font-bold mb-2">Mere Holds</h2>
      {q.data.holds.length === 0 ? (
        <div className={`${cardCls} text-sm text-[var(--dim)]`}>
          Koi hold nahi hai. Koi book saari copies issued ho to Books tab se Reserve karo.
        </div>
      ) : (
        q.data.holds.map((h) => (
          <div key={h.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 mb-2 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="font-semibold">{h.bookTitle}</div>
              <div className="text-[13px] text-[var(--dim)]">{h.status === "ready" ? "Ready hai — library se issue karwao" : "Queue me waiting"}</div>
            </div>
            <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${h.status === "ready" ? "bg-[var(--green-bg)] text-[var(--green)]" : "bg-[var(--gold-bg)] text-[#92400e] dark:text-amber-300"}`}>
              {h.status.toUpperCase()}
            </span>
            <button className={btnDanger} disabled={cancel.isPending} onClick={() => cancel.mutate(h.id)}>Cancel</button>
          </div>
        ))
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Users */
function UsersTab({ invalidate }: { invalidate: () => void }) {
  const usersQ = useQuery({ queryKey: ["users"], queryFn: () => api.listUsers() });
  const membersQ = useQuery({ queryKey: ["members", ""], queryFn: () => api.listMembers("") });
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"Admin" | "Faculty" | "Student">("Student");
  const [memberId, setMemberId] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const create = useMutation({
    mutationFn: async () =>
      api.createUser({ name: name.trim(), username: username.trim(), password, role, memberId: memberId ? Number(memberId) : null }),
    onSuccess: () => {
      setMsg(`User "${username.trim()}" ban gaya ✓`);
      setErr("");
      setName("");
      setUsername("");
      setPassword("");
      setMemberId("");
      invalidate();
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteUser(id),
    onSuccess: () => { setMsg("User delete ho gaya."); setErr(""); invalidate(); },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !username.trim() || password.length < 4) {
      setErr("Naam, username aur kam se kam 4 character ka password zaroori hai.");
      return;
    }
    setErr("");
    create.mutate();
  }
  return (
    <div>
      <form onSubmit={submit} className={`${cardCls} grid grid-cols-2 gap-3`}>
        <h2 className="font-serif-d text-lg font-bold col-span-2">Naya User Banao</h2>
        <div className="col-span-2">
          <label className={labelCls} htmlFor="u-name">Full Name *</label>
          <input id="u-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ankul Rajbhar" />
        </div>
        <div>
          <label className={labelCls} htmlFor="u-user">Username *</label>
          <input id="u-user" className={inputCls} value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. ankul" />
        </div>
        <div>
          <label className={labelCls} htmlFor="u-pass">Password *</label>
          <input id="u-pass" type="password" className={inputCls} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Min 4 characters" />
        </div>
        <div>
          <label className={labelCls} htmlFor="u-role">Role</label>
          <select id="u-role" className={inputCls} value={role} onChange={(e) => setRole(e.target.value as "Admin" | "Faculty" | "Student")}>
            <option>Student</option>
            <option>Faculty</option>
            <option>Admin</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="u-member">Link Member (Student/Faculty ke liye)</label>
          <select id="u-member" className={inputCls} value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="">— Koi member link nahi —</option>
            {(membersQ.data?.members ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} — {m.rollNo}
              </option>
            ))}
          </select>
        </div>
        <Notice msg={msg} err={err} />
        <button type="submit" disabled={create.isPending} className={`${btnPrimary} col-span-2`}>
          {create.isPending ? "Bana rahe…" : "User Banao"}
        </button>
      </form>
      <h2 className="font-serif-d text-xl font-bold mt-6 mb-2">Sab Users</h2>
      {usersQ.isPending && <p className="text-sm text-[var(--dim)] text-center py-6">Loading users…</p>}
      {usersQ.data?.users.map((u: UserOut) => (
        <div key={u.id} className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-3.5 mb-2 flex items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="font-semibold">
              {u.name}{" "}
              <span className="text-[11px] font-bold bg-[var(--surface2)] rounded-full px-2 py-0.5 align-middle">{u.role}</span>
            </div>
            <div className="text-[13px] text-[var(--dim)]">
              @{u.username}
              {u.memberName ? ` • Member: ${u.memberName} (${u.memberRoll})` : ""}
            </div>
          </div>
          {u.id !== 1 && (
            <button
              className={btnDanger}
              disabled={del.isPending}
              onClick={() => {
                if (window.confirm(`User "${u.username}" delete karna hai?`)) del.mutate(u.id);
              }}
            >
              Delete
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Settings */
function SettingsTab() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api.getSettings() });
  const qc = useQueryClient();
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [form, setForm] = useState<Settings | null>(null);
  useEffect(() => {
    if (q.data && !form) setForm(q.data);
  }, [q.data, form]);
  const save = useMutation({
    mutationFn: async (s: Settings) => api.updateSettings(s),
    onSuccess: () => {
      setMsg("Settings save ho gayi ✓");
      setErr("");
      void qc.invalidateQueries({ queryKey: ["settings"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const seed = useMutation({
    mutationFn: () => api.seedCatalogue(),
    onSuccess: (r) => {
      setMsg(r.alreadyPresent ? "Catalogue pehle se seeded hai — koi nayi book nahi aayi." : `${r.seeded} books seed ho gayi ✓`);
      setErr("");
      void qc.invalidateQueries({ queryKey: ["books"] });
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  const enrich = useMutation({
    mutationFn: () => api.enrichSeed(),
    onSuccess: (r) => {
      setMsg(`ISBN enrich: ${r.checked} check kiye, ${r.filled} bhare, ${r.remaining} baaki.`);
      setErr("");
      void qc.invalidateQueries({ queryKey: ["books"] });
    },
    onError: (e) => { setErr(errMsg(e)); setMsg(""); },
  });
  if (q.isPending || !form) return <p className="text-sm text-[var(--dim)] py-8 text-center">Loading settings…</p>;
  if (q.error) return <p className="text-sm text-[var(--red)] py-8 text-center">Settings load nahi hui.</p>;
  const setNum = (k: "finePerDay" | "loanDays" | "maxBooks" | "maxRenewals") => (e: { target: { value: string } }) =>
    setForm((s) => (s ? { ...s, [k]: Number(e.target.value) || 0 } : s));
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    if (!form.institutionName.trim()) { setErr("Institution ka naam zaroori hai."); return; }
    setErr("");
    save.mutate(form);
  }
  async function onBackup() {
    try {
      const r = await api.exportBackup();
      downloadFile(`library-backup-${todayInput()}.json`, JSON.stringify(r.backup, null, 2), "application/json");
      setMsg("Backup download ho gaya ✓");
      setErr("");
    } catch (e) {
      setErr(errMsg(e));
      setMsg("");
    }
  }
  return (
    <div>
      <form onSubmit={submit} className={`${cardCls} grid grid-cols-2 gap-3`}>
        <h2 className="font-serif-d text-lg font-bold col-span-2">Library Settings</h2>
        <div className="col-span-2">
          <label className={labelCls} htmlFor="s-inst">Institution Name *</label>
          <input
            id="s-inst"
            className={inputCls}
            value={form.institutionName}
            onChange={(e) => setForm((s) => (s ? { ...s, institutionName: e.target.value } : s))}
          />
        </div>
        <div>
          <label className={labelCls} htmlFor="s-fine">Fine / Day (₹)</label>
          <input id="s-fine" type="number" min={0} max={100} className={inputCls} value={form.finePerDay} onChange={setNum("finePerDay")} />
        </div>
        <div>
          <label className={labelCls} htmlFor="s-loan">Loan Days</label>
          <input id="s-loan" type="number" min={1} max={90} className={inputCls} value={form.loanDays} onChange={setNum("loanDays")} />
        </div>
        <div>
          <label className={labelCls} htmlFor="s-max">Max Books / Member</label>
          <input id="s-max" type="number" min={1} max={10} className={inputCls} value={form.maxBooks} onChange={setNum("maxBooks")} />
        </div>
        <div>
          <label className={labelCls} htmlFor="s-ren">Max Renewals</label>
          <input id="s-ren" type="number" min={0} max={5} className={inputCls} value={form.maxRenewals} onChange={setNum("maxRenewals")} />
        </div>
        <Notice msg={msg} err={err} />
        <button type="submit" disabled={save.isPending} className={`${btnPrimary} col-span-2`}>
          {save.isPending ? "Saving…" : "Settings Save Karo"}
        </button>
      </form>

      <div className={`${cardCls} mt-4`}>
        <h2 className="font-serif-d text-lg font-bold">Catalogue &amp; Backup</h2>
        <p className="text-sm text-[var(--dim)] mb-3">
          Seed se 159 AKTU core books catalogue me aati hain. Enrich se khaali ISBN/publisher/year bhare jate hain (sirf confirmed data, guess nahi).
        </p>
        <div className="flex flex-wrap gap-2">
          <button className={btnPrimary} disabled={seed.isPending} onClick={() => seed.mutate()}>
            {seed.isPending ? "Seeding…" : "Seed Catalogue (159 Books)"}
          </button>
          <button className={btnGhost} disabled={enrich.isPending} onClick={() => enrich.mutate()}>
            {enrich.isPending ? "Enrich kar rahe…" : "Enrich ISBN Data"}
          </button>
          <button className={btnGhost} onClick={() => void onBackup()}>
            Backup Export (JSON)
          </button>
        </div>
      </div>
    </div>
  );
}
