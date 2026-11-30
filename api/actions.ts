// Vercel serverless API route (Node runtime).
// Single endpoint mirroring the old space-sdk RPC: POST /api/actions with
// JSON body { action, args }. Returns { ok: true, data } or { ok: false, error }.
import { getDb } from "../server/src/db.js";
import { dispatchAction } from "../server/src/actions.js";

type Req = { method?: string; body?: unknown };
type Res = {
  status: (code: number) => Res;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

function readBody(req: Req): { action?: unknown; args?: unknown } {
  const body = req.body;
  if (typeof body === "string") {
    try {
      return JSON.parse(body) as { action?: unknown; args?: unknown };
    } catch {
      return {};
    }
  }
  if (body && typeof body === "object") return body as { action?: unknown; args?: unknown };
  return {};
}

export default async function handler(req: Req, res: Res): Promise<void> {
  res.setHeader("Content-Type", "application/json");
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed. Use POST." });
    return;
  }
  try {
    const { action, args } = readBody(req);
    if (typeof action !== "string" || !action) {
      res.status(400).json({ ok: false, error: "Missing action name." });
      return;
    }
    const db = getDb();
    const data = await dispatchAction(db, action, args ?? {});
    res.status(200).json({ ok: true, data });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Request fail hua.";
    // Don't leak stack traces or DB internals to the client.
    const safe = /DATABASE_URL|password|secret|token/i.test(message)
      ? "Server error. Dobara try karo."
      : message;
    res.status(200).json({ ok: false, error: safe });
  }
}
