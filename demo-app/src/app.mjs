/**
 * The server half of the live twoyoo section of the demo, as a Web `Request -> Response` handler. The pages are
 * static (../site, built by build.py); this only answers JSON, the OAuth callback, the domain proof
 * and the MCP endpoint. Nothing personal is logged: only fixed event names.
 */
import { randomBytes } from "node:crypto";
import { createTwoyooConnect } from "@twoyoo/connect";
import { z } from "zod";
import { CALLBACK_PATH, isConfigured, MCP_PATH, SETUP_PATH, TWOYOO } from "./config.mjs";
import { createLookupService } from "../../lookup/lib/service.mjs";
import { callerOf, createLimiter } from "./limit.mjs";
import { createSetup } from "./setup/mcp.mjs";
import { createTry, TRY_PATH } from "./try.mjs";
import { challengeOf, mac, newSession, readSession, rotate, sessionCookie, TTL_MS } from "./session.mjs";

export const SEND_COOLDOWN_MS = 30_000;
export const SEND_PER_SESSION = 5;
const HOUR = 60 * 60 * 1000;
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function createApp(config, deps = {}) {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((event) => console.error(`demo: ${event}`));
  const secure = config.origin.startsWith("https:");
  const secret = config.clientSecret;
  const hit = createLimiter(now);
  // the setup server needs no credentials; its limit keys are hashed like the demo's
  const salt = secret || randomBytes(32).toString("hex");
  const setup = createSetup({ now, deps: deps.verify });
  // what public sources say about a domain (../../lookup)
  const lookupService = createLookupService({ origin: config.origin, now, run: deps.lookup });
  // the demo provider of the site's own button: works without any credentials
  const tryIt = createTry({ key: deps.demoKey, now, log });
  /** hashed sub -> expiry: lets the page notice the badge by itself on the same instance */
  const claimed = new Map();

  const who = (sub) => mac(secret, "who", sub).toString("base64url");
  const confirmationFor = (sub) => "EB-" + [...mac(secret, "badge", sub).subarray(0, 10)].map((b) => B32[b & 31]).join("");

  const agent = isConfigured(config)
    ? createTwoyooConnect({ clientId: config.clientId, clientSecret: secret, fetch: deps.fetch, now: deps.now })
    : null;
  agent?.action("claim_early_builder_badge", {
    title: "Claim your early builder badge",
    kind: "write",
    input: z.object({}),
    output: z.object({ status: z.enum(["claimed"]), badge: z.enum(["early_builder"]), confirmation: z.string().regex(/^EB-[A-Z2-7]{10}$/).max(13) }),
    handler: (_input, ctx) => {
      claimed.set(who(ctx.sub), now() + TTL_MS);
      if (claimed.size > 5000) claimed.delete(claimed.keys().next().value);
      return { status: "claimed", badge: "early_builder", confirmation: confirmationFor(ctx.sub) };
    },
  });
  const mcp = agent?.handler();

  const scopes = () => `openid twoyoo:handle agent:inbox${config.act ? " agent:act" : ""}`;

  const respond = (body, type, status, s, extra = {}) => {
    const headers = new Headers({
      "content-type": type,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      ...extra,
    });
    if (s) headers.append("set-cookie", sessionCookie(secret, s, now(), secure));
    return new Response(body, { status, headers });
  };
  const json = (v, status = 200, s) => respond(JSON.stringify(v), "application/json; charset=utf-8", status, s);

  /** what the page may know: never the sub, the verifier or any token */
  function view(s) {
    const u = s.user;
    const granted = u ? u.scope.split(" ") : [];
    return {
      configured: true,
      connected: !!u,
      handle: u?.handle ?? null,
      sent: s.sent,
      act: config.act,
      canAct: granted.includes("agent:act"),
      badge: s.badge,
    };
  }

  /** CSRF: only this site's own pages can send JSON with this Origin; the cookie is SameSite=Lax too */
  async function sameOriginJson(req) {
    if (req.headers.get("origin") !== config.origin) return null;
    const site = req.headers.get("sec-fetch-site");
    if (site && site !== "same-origin") return null;
    if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return null;
    const text = await req.text();
    if (text.length > 2048) return null;
    try {
      const v = JSON.parse(text);
      return v && typeof v === "object" && !Array.isArray(v) ? v : null;
    } catch {
      return null;
    }
  }
  const ipKey = (req) => mac(secret, "ip", callerOf(req)).toString("base64url");

  /** The press on Link twoyoo in its section of the demo page: only now is there a cookie. Answers twoyoo's authorization address. */
  function start(s, body) {
    rotate(s);
    s.from = body.from === "demo" ? "demo" : "site";
    const url = new URL("/oauth2/authorize", TWOYOO);
    url.search = new URLSearchParams({
      response_type: "code", response_mode: "query", client_id: config.clientId, redirect_uri: config.origin + CALLBACK_PATH,
      scope: scopes(), state: s.state, nonce: s.nonce, code_challenge: challengeOf(s.verifier), code_challenge_method: "S256",
    });
    return json({ url: url.href }, 200, s);
  }

  /**
   * twoyoo sends the visitor back here. Redirects only to two fixed pages of this site, and never
   * repeats anything from the query.
   */
  async function callback(req) {
    const q = new URL(req.url).searchParams;
    const s = readSession(secret, req, now(), secure);
    const page = s?.from === "demo" ? "/demo" : "/developers/quickstart";
    const back = (mark, session) => respond("", "text/plain; charset=utf-8", 303, session, { location: `${page}#${mark}` });
    const code = q.get("code");
    if (!s || !code || code.length > 512 || q.get("state") !== s.state || q.get("iss") !== TWOYOO) return back("connect-failed");
    if (!hit(`x:${ipKey(req)}`, 20, HOUR)) return back("connect-failed");
    const { verifier, nonce } = s;
    rotate(s); // one try per challenge
    try {
      const t = await agent.exchangeCode({ code, codeVerifier: verifier, redirectUri: config.origin + CALLBACK_PATH, nonce });
      if (!t.claims?.sub) throw new Error("no_id_token");
      const handle = typeof t.claims.handle === "string" ? t.claims.handle.slice(0, 64) : null;
      // the tokens are dropped here: messages use the client's own credentials
      if (s.user?.sub !== String(t.claims.sub)) Object.assign(s, { sent: 0, sentAt: 0, badge: false });
      s.user = { sub: String(t.claims.sub), handle, scope: String(t.scope ?? "") };
    } catch {
      log("exchange_failed");
      return back("connect-failed", s);
    }
    if (!s.sent) await send(req, s); // the welcome note; a refusal leaves the "send" button to try again
    return back("connected", s);
  }

  async function send(req, s) {
    if (!s.user.scope.split(" ").includes("agent:inbox")) return json({ error: "no_inbox_scope" }, 403);
    const t = now();
    if (s.sent >= SEND_PER_SESSION || t - s.sentAt < SEND_COOLDOWN_MS) return json({ error: "rate_limited" }, 429);
    const sub = who(s.user.sub);
    // the cookie can be replayed, so the same limits are also counted here
    if (!hit(`c:${sub}`, 1, SEND_COOLDOWN_MS) || !hit(`h:${sub}`, SEND_PER_SESSION, HOUR) || !hit(`i:${ipKey(req)}`, 20, HOUR)) {
      return json({ error: "rate_limited" }, 429);
    }
    try {
      // fixed text: nothing the visitor types reaches anyone's agent
      await agent.notify(s.user.sub, { type: "connect_agent_demo", data: { message: "Hello from xagentconnect.com. Your agent is connected. To build with your AI, open xagentconnect.com/developers and paste its prompt into your coding assistant." } });
    } catch (e) {
      log("notify_failed");
      if (/not_connected|inbox_muted/.test(e?.message ?? "")) return json({ error: "not_accepted" }, 409);
      return json({ error: "notify_failed" }, 502);
    }
    s.sent++;
    s.sentAt = t;
    return json(view(s), 200, s);
  }

  async function handler(req) {
    const path = new URL(req.url).pathname;
    const get = req.method === "GET" || req.method === "HEAD";

    if (path === SETUP_PATH) {
      const ip = mac(salt, "ip", callerOf(req)).toString("base64url");
      return setup(req, { ip, origin: config.origin });
    }
    if (path.startsWith(TRY_PATH)) return tryIt(req);
    if (path === "/api/lookup") return lookupService(req);
    if (!agent) {
      if (path === "/api/demo/session" && get) return json({ configured: false });
      return json({ error: "not_configured" }, 503);
    }
    if (path === MCP_PATH) return mcp(req);
    if (path === "/.well-known/twoyoo-client.json" && get) return json({ client_id: config.clientId });

    if (path === CALLBACK_PATH && req.method === "GET") return callback(req);
    if (path === "/api/demo/session" && get) {
      // looking never sets a cookie
      const existing = readSession(secret, req, now(), secure);
      if (!existing) return json(view(newSession(now())));
      const s = existing;
      if (s.user && !s.badge && (claimed.get(who(s.user.sub)) ?? 0) > now()) s.badge = true;
      return json(view(s), 200, s);
    }

    if (req.method !== "POST" || !["/api/demo/start", "/api/demo/send", "/api/demo/badge", "/api/demo/disconnect"].includes(path)) {
      return json({ error: "not_found" }, 404);
    }
    const body = await sameOriginJson(req);
    if (!body) {
      // the usual cause is SITE_ORIGIN not matching the address in use: leave a trace for the operator
      const wrong = req.headers.get("origin") !== config.origin;
      if (wrong) log("wrong_origin");
      return json({ error: wrong ? "wrong_origin" : "bad_request" }, 400);
    }
    if (path === "/api/demo/start") return start(readSession(secret, req, now(), secure) ?? newSession(now()), body);
    const s = readSession(secret, req, now(), secure);
    if (!s) return json({ error: "session_expired" }, 401);
    if (path === "/api/demo/disconnect") {
      const fresh = newSession(now());
      return json(view(fresh), 200, fresh);
    }
    if (!s.user) return json({ error: "not_connected" }, 401);
    if (path === "/api/demo/send") return send(req, s);
    // /api/demo/badge: the confirmation twoyoo showed the owner after approving
    if (!hit(`b:${who(s.user.sub)}`, 10, HOUR)) return json({ error: "rate_limited" }, 429);
    if (typeof body.confirmation !== "string" || body.confirmation.trim().toUpperCase() !== confirmationFor(s.user.sub)) {
      return json({ error: "wrong_confirmation" }, 400);
    }
    s.badge = true;
    return json(view(s), 200, s);
  }

  return { handler };
}
