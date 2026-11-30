// Local dev server (NOT used on Vercel): serves public/ and routes
// /api/actions + /api/seed to the same handlers Vercel runs, so the API
// can be smoke-tested end to end over HTTP.
//
// Usage:  DATABASE_URL=postgres://... bun ./scripts/dev-server.ts
//         (defaults to the local test DB if DATABASE_URL is unset)
import { join } from "node:path";
import actionsHandler from "../api/actions.js";
import seedHandler from "../api/seed.js";

const PORT = Number(process.env.PORT ?? 3100);
const PUBLIC_DIR = join(import.meta.dir, "..", "public");

type Shim = {
  status: (code: number) => Shim;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
};

function makeShim() {
  let code = 200;
  let payload: unknown = null;
  const headers: Record<string, string> = {};
  const shim: Shim = {
    status(c: number) { code = c; return shim; },
    json(b: unknown) { payload = b; },
    setHeader(name: string, value: string) { headers[name] = value; },
  };
  return { shim, result: () => new Response(JSON.stringify(payload), { status: code, headers: { "Content-Type": "application/json", ...headers } }) };
}

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/api/actions" || url.pathname === "/api/seed") {
      const handler = url.pathname === "/api/actions" ? actionsHandler : seedHandler;
      let body: unknown = {};
      try { body = await req.json(); } catch { body = {}; }
      const { shim, result } = makeShim();
      await handler({ method: req.method, body }, shim);
      return result();
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = Bun.file(join(PUBLIC_DIR, path));
    if (await file.exists()) return new Response(file);
    return new Response("Not found", { status: 404 });
  },
});

console.log(`Dev server running at http://localhost:${server.port}/`);
