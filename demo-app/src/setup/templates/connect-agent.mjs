// Link twoyoo, core. Everything it may send or offer comes from connect-rules.json: edit that file,
// not this one. Handlers are plain Web Request -> Response, so any server can mount them.
import { createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createTwoyooConnect } from "@twoyoo/connect";
import { z } from "zod";
import rules from "./connect-rules.json" with { type: "json" };
import { handlers, onConnected } from "./connect-actions.mjs";

const origin = rules.site.origin;
const local = origin.startsWith("http://localhost");
const redirectUri = `${origin}/api/connect/callback`;
// agent:act needs a public, proven address
const canAct = rules.actions.length > 0 && !local;
const scopes = `openid twoyoo:handle agent:inbox${canAct ? " agent:act" : ""}`;

let client;
function agent() {
  if (client) return client;
  const { TWOYOO_CLIENT_ID: clientId, TWOYOO_CLIENT_SECRET: clientSecret } = process.env;
  if (!clientId || !clientSecret) throw new Error("Set TWOYOO_CLIENT_ID and TWOYOO_CLIENT_SECRET");
  const made = createTwoyooConnect({ clientId, clientSecret });
  for (const a of rules.actions) {
    made.action(a.name, {
      title: a.title,
      kind: a.kind,
      input: shape(a.input),
      output: a.confirm_on_site
        ? z.object({ status: z.enum(["needs_confirmation"]), reference: z.string().regex(/^[A-Za-z0-9_-]+$/).max(64) })
        : shape(a.output),
      handler: (input, ctx) => handlers[a.name](input, ctx),
    });
  }
  return (client = made);
}

function typed(f) {
  if (f.type === "choice") return z.enum(f.values);
  if (f.type === "integer") return z.number().int().min(f.min).max(f.max);
  if (f.type === "boolean") return z.boolean();
  if (f.type === "date") return z.iso.date();
  return z.string().regex(/^[A-Za-z0-9_-]+$/).max(f.max);
}
function shape(fields) {
  return z.strictObject(Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, typed(f)])));
}

// per person, in memory: move to a shared store if you run more than one instance
const sent = new Map();
function withinLimits(sub) {
  const now = Date.now();
  const times = (sent.get(sub) ?? []).filter((t) => now - t < 86_400_000);
  if (times.length >= rules.limits.per_person_per_day || times.filter((t) => now - t < 3_600_000).length >= rules.limits.per_person_per_hour) return false;
  sent.set(sub, [...times, now]);
  return true;
}

/** Send one of the listed messages: notify(sub, "order_shipped", { order: "A-100" }) */
export async function notify(sub, type, values = {}) {
  const message = rules.messages.find((m) => m.type === type);
  if (!message) throw new Error(`No message "${type}" in connect-rules.json`);
  const data = shape(message.fields).parse(values);
  if (!withinLimits(sub)) throw new Error("rate_limited");
  const text = message.text.replace(/\{([a-z0-9_]+)\}/g, (_, k) => String(data[k]));
  await agent().notify(sub, { type, data: { message: text, ...data } });
}

const random = () => randomBytes(32).toString("base64url");
const sign = (v) => createHmac("sha256", process.env.TWOYOO_CLIENT_SECRET ?? "").update(v).digest("base64url");
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const cookie = (value, age) => `connect=${value}; HttpOnly; SameSite=Lax; Path=/api/connect; Max-Age=${age}${local ? "" : "; Secure"}`;
const reply = (body, status = 200, headers = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json", "cache-control": "no-store", ...headers },
  });

function readCookie(req) {
  const [, value, mac] = /(?:^|; )connect=([\w-]+)\.([\w-]+)/.exec(req.headers.get("cookie") ?? "") ?? [];
  if (!value || !same(mac, sign(value))) return null;
  const s = JSON.parse(Buffer.from(value, "base64url"));
  return s.until > Date.now() ? s : null;
}

function session() {
  agent(); // fails here, with a clear message, when the two variables are missing
  const s = { verifier: random(), state: random(), nonce: random(), until: Date.now() + 600_000 };
  const value = Buffer.from(JSON.stringify(s)).toString("base64url");
  const button = {
    clientId: process.env.TWOYOO_CLIENT_ID,
    redirectUri,
    scopes,
    codeChallenge: createHash("sha256").update(s.verifier).digest("base64url"),
    state: s.state,
    nonce: s.nonce,
  };
  return reply({ button }, 200, { "set-cookie": cookie(`${value}.${sign(value)}`, 600) });
}

async function exchange(req) {
  const s = readCookie(req);
  if (req.headers.get("origin") !== origin || !(req.headers.get("content-type") ?? "").startsWith("application/json") || !s) return reply({ error: "reload" }, 403);
  const text = await req.text();
  if (text.length > 4096) return reply({ error: "too_large" }, 413);
  const { code, state } = JSON.parse(text);
  if (typeof code !== "string" || state !== s.state) return reply({ error: "state_mismatch" }, 400);
  const tokens = await agent().exchangeCode({ code, codeVerifier: s.verifier, nonce: s.nonce, redirectUri });
  // The connection already exists: a failing welcome message must not report it as failed.
  try {
    await onConnected({ sub: tokens.claims.sub, handle: tokens.claims.handle, notify });
  } catch (e) {
    console.error("connect: onConnected failed:", e.message);
  }
  return reply({ connected: true, handle: tokens.claims.handle }, 200, { "set-cookie": cookie("", 0) });
}

/** /api/connect/session, /api/connect/exchange, /api/connect/callback, /.well-known/twoyoo-client.json, /api/twoyoo */
export async function handle(req) {
  const { pathname } = new URL(req.url);
  try {
    if (req.method === "GET" && pathname === "/api/connect/session") return session();
    if (req.method === "POST" && pathname === "/api/connect/exchange") return await exchange(req);
    if (req.method === "GET" && pathname === "/api/connect/callback") return reply("You can close this window.");
    if (req.method === "GET" && pathname === "/.well-known/twoyoo-client.json") return reply({ client_id: process.env.TWOYOO_CLIENT_ID });
    if (req.method === "POST" && pathname === "/api/twoyoo") return await agent().handler()(req);
    return reply({ error: "not_found" }, 404);
  } catch (e) {
    console.error("connect:", e.message);
    return reply({ error: "failed" }, 500);
  }
}
