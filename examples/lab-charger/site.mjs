// The charger site of examples/mandates as a public test site: https://xac-lab.vercel.app. Nothing real is behind it.
// The actions are those of that example, word for word. What is different is what a public site needs: a visitor gets a
// random account instead of a name, everything is kept in a store that lasts, and there are limits on what anybody can write.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import { ActionRefused, createSiteKit, inert, rulesFile } from "../../site-kit/src/index.mjs";
import { ACTIONS } from "../mandates/charger.mjs";

const DAY = 86400_000, HOUR = 3600_000, MINUTE = 60_000;
/** Of the whole site in a day; of one account; of one address on the network, kept in memory only, in each instance. */
export const LIMITS = { connectionsADay: 200, callsADay: 3000, connections: 400, reservations: 20, actionsADay: 50, pagesAMinute: 60, connectsAMinute: 6, serverCallsAMinute: 300 };
const RULES_FROM = "2026-12-30T00:00:00.000Z", KEPT = 30 * DAY, ACCOUNT = 100 * DAY;
const sha = v => createHash("sha256").update(v).digest("base64url");
const STYLE = `:root{color-scheme:light}body{margin:0 auto;max-width:44rem;padding:1.5rem 1.25rem 4rem;background:#fbf7ec;color:#1f1a10;font:1.05rem/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}h1{line-height:1.15;letter-spacing:-.02em}h2{margin-top:2.2rem}a{color:#6b3f00}code{background:#f0e8d2;padding:.1em .3em;border-radius:4px;overflow-wrap:anywhere}.note{border:2px solid #8a5300;border-radius:12px;padding:.8rem 1rem;background:#fdf0cf}section{border:1px solid #cdbd93;border-radius:12px;padding:.2rem 1rem 1rem;margin:1rem 0}button{min-height:44px;padding:0 1.1rem;border:1.5px solid #1f1a10;border-radius:10px;background:#fffdf6;color:#1f1a10;font:inherit;font-weight:600;cursor:pointer}input{min-height:44px;box-sizing:border-box;max-width:100%;padding:0 .7rem;border:1.5px solid #8a7440;border-radius:10px;background:#fffdf6;color:#1f1a10;font:inherit}form{margin:.6rem 0}`;
const STYLED = `style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'`;

/**
 * origin: the https origin where it is served. keys: the site's signing keys. store: see blob-store.mjs. background: gets
 * the promise of work that goes on after an answer, and keeps the instance alive for it. Everything else is for the tests: local
 * as in the kit, and limits.
 */
export function createLab({ origin, keys, store, background, now = Date.now, local, limits = LIMITS, onError = (e, where) => console.error(`[lab] ${where}: ${e.message}`) }) {
  const L = { ...LIMITS, ...limits }, cookieName = local ? "lab-visitor" : "__Host-lab-visitor", inCall = new AsyncLocalStorage(), pageOrigin = local?.browserOrigin ?? origin;
  if (!local && typeof background !== "function") throw new Error("background: a function that keeps the instance alive for a promise");

  // --- records of this site, changed one at a time -------------------------------------------------------------
  /** fn changes a copy and answers what change() answers. If it throws, nothing is written. */
  async function change(kind, id, empty, expiresAt, fn) {
    for (let n = 0; n < 25; n++) {
      const held = await store.get(kind, id), v = structuredClone(held?.value ?? empty), out = fn(v);
      if (held ? await store.replace(kind, id, held.version, v, { expiresAt }) : await store.create(kind, id, v, { expiresAt })) return out;
      await new Promise(done => setTimeout(done, Math.random() * 40 * (n + 1)));
    }
    throw new Error("a record is changing too often");
  }
  const today = () => new Date(now()).toISOString().slice(0, 10);
  /** One more of these today, for the whole site. false: that was the limit. */
  const oneMore = (what, most) => change("lab-day", `${today()} ${what}`, { n: 0 }, now() + 2 * DAY, v => { if (v.n >= most) return false; v.n++; return true; });
  const FRESH = { n: 0, reservations: {}, day: "", actions: 0 }, tidy = v => { for (const [id, r] of Object.entries(v.reservations)) if (r.at <= now() - KEPT) delete v.reservations[id]; return v; };
  const mine = async account => Object.entries(tidy(structuredClone((await store.get("lab-account", account))?.value ?? FRESH)).reservations);
  /** Changes the reservations of an account. It counts as one of its actions of today. */
  const act = (account, fn) => change("lab-account", account, FRESH, now() + ACCOUNT, v => {
    tidy(v); if (v.day !== today()) { v.day = today(); v.actions = 0; }
    if (v.actions >= L.actionsADay) throw new ActionRefused(`This test site takes ${L.actionsADay} actions a day for each account. Try again tomorrow.`);
    v.actions++; return fn(v);
  });

  const code = {
    reserve_charger: ({ station, minutes, start }, account) => {
      // It is shown and kept, so it holds a time and no other text.
      if (!/^[0-9TZ:+. -]{4,20}$/.test(start)) throw new ActionRefused("start has to be a date and a time, for example 2027-01-15T18:00:00Z.");
      return act(account, v => { if (Object.keys(v.reservations).length >= L.reservations) throw new ActionRefused(`This test site keeps ${L.reservations} reservations for each account. Cancel one first.`); if (v.n >= 999_999) throw new ActionRefused("This account has no numbers left."); const id = `R-${++v.n}`; v.reservations[id] = { station, minutes, start, at: now() }; return `Reserved. Your reservation is ${id}.`; });
    },
    cancel_charger: ({ reservation }, account) => act(account, v => { if (!Object.hasOwn(v.reservations, reservation)) throw new ActionRefused("There is no such reservation of yours."); delete v.reservations[reservation]; return `${reservation} is cancelled.`; }),
    list_reservations: async (_, account) => (await mine(account)).map(([id, r]) => `${id}: ${r.station}, ${r.start}, ${r.minutes} minutes`).join("\n") || "None.",
    close_account: async (_, account) => { await store.take("lab-account", account); return "Closed."; } };

  // --- who it is: a random text in a cookie, and nothing else ----------------------------------------------------
  const secretOf = req => new RegExp(`(?:^|; )${cookieName}=([\\w-]{32})(?:;|$)`).exec(req.headers.cookie ?? "")?.[1] ?? null;
  /** The id is made from the cookie, so that no record holds what would open the account. */
  const accountOf = req => { const s = secretOf(req); return s ? `visitor-${sha(s).slice(0, 22)}` : null; };
  const setCookie = (value, seconds) => `${cookieName}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${seconds}${local ? "" : "; Secure"}`;

  // The kit writes one of these for each signed call of a provider, before anything else happens: here the calls of a day end.
  const counted = { ...store, create: async (kind, ...rest) => { if (kind === "jti" && inCall.getStore() && !await oneMore("calls", L.callsADay)) throw new Error("the calls of today are used up"); return store.create(kind, ...rest); } };
  const agents = createSiteKit({ origin, name: "xAC Lab Charge", keys: { keys }, store: counted, now, account: accountOf, signIn: "/", after: "/", onError, maxDelegates: 12, ...(local ? { development: true, local } : {}),
    experimental: { mandates: true, delegates: true, approvalProofs: "required", receipts: true, revocationNotices: true, field: true }, onEnded() {},
    field: { rules: [rulesFile({ origin, draft: { exit_tools: ["cancel_charger"], exit_url: `${origin}/`, rules: [], valid_from: RULES_FROM } })], staff: () => null },
    page: (req, res, { status, message }) => say(res, status, "That did not work", `<p>${inert(message)}</p><p><a href="/">Back</a></p>`),
    actions: ACTIONS.map(a => ({ ...a, run: async (args, context) => { if (!await context.stillConnected()) return ""; const text = await code[a.name](args, context.account); context.ran({ arguments: args, recipients: [] }); return text; } })) });

  // --- pages --------------------------------------------------------------------------------------------------------
  const HEAD = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin", "x-robots-tag": "noindex",
    // form-action: the button's form is answered with a redirect to the person's own provider, whichever it is.
    "content-security-policy": `default-src 'none'; script-src 'self'; ${STYLED}; form-action 'self' https:${local ? " http://localhost:*" : ""}; frame-ancestors 'none'; base-uri 'none'` };
  const say = (res, status, title, body, headers = {}) => res.writeHead(status, { ...HEAD, ...headers }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style><h1>${title}</h1>${body}</html>`);
  const button = (path, text, fields = "") => `<form method="post" action="${path}">${fields}<button>${text}</button></form>`;
  /** Each one that this site recorded, also if it was never used, with one control to end it (0016, 9.2; 0014, 8). Somebody else wrote it, so it is escaped. */
  const listed = (path, x) => `<section><h3>${x.short}</h3><p>${path === "mandates" ? `${x.holder === "machine" ? "A machine" : "An agent"}, by way of ${inert(x.provider)}, may do this without asking you` : `Another person, by way of ${inert(x.provider)}, may approve this for you`}, until ${new Date(x.until).toISOString()}.</p>
<ul>${x.actions.map(a => `<li>${inert(a.tool)}${a.words?.length ? `: ${a.words.map(inert).join("; ")}` : ""}${a.undo ? `. Undone with ${inert(a.undo)}` : ""}</li>`).join("")}</ul>${x.limits ? `<p>At most ${x.limits.maxUses} in ${x.limits.windowSeconds / 3600} hours, ${x.limits.total} in all.</p>` : ""}<p>${x.calls.length} arrived.</p>${x.ended ? `<p>It ended (${inert(x.ended.by)}).</p>` : `${button(`/agent/${path}`, "End it", `<input type="hidden" name="id" value="${inert(x.id)}">`)}<p>This undoes nothing that was done.</p>`}</section>`;
  async function home(req, res) {
    const who = accountOf(req);
    const [c, held, mandates, delegates] = who ? await Promise.all([agents.connection(who), mine(who), agents.mandates.list(who, { most: 50 }), agents.delegates.list(who, { most: 50 })]) : [null, [], [], []];
    const field = '<input name="handle" aria-label="Your agent’s address" required maxlength="320" placeholder="@name.provider.example" autocomplete="off">';
    say(res, 200, "xAC Lab Charge", `<p class="note"><b>This is a test site. Nothing real is reserved.</b> There are no chargers, no prices and no payments. Do not write anything personal here.</p>
<p>It pretends to lend chargers, so that agents and their providers can try <a href="https://xagentconnect.com">xAgentConnect</a> 0.3, a draft: mandates for machines and agents, and other people who approve for you.</p>
<h2>Your agent</h2>${c ? `<p>Connected: <b translate="no">${inert(c.handle)}</b>, under version ${inert(c.version)}.${c.approvalProof ? "" : " Your provider gave no passkey for signed approvals, so this site offers it no actions."}</p>${button("/agent/disconnect", "Disconnect")}`
    : `<p><connect-agent action="/agent/connect" color="amber"></connect-agent></p><noscript><form method="post" action="/agent/connect">${field} <button translate="no">Connect Agent</button></form></noscript><p>You need an agent at a provider that speaks xAgentConnect with signed approvals. Mandates and other approvers need one that speaks version 0.3.</p>`}
<h2>Reservations</h2>${held.map(([id, r]) => `<p>${id}: ${inert(r.station)}, ${inert(r.start)}, ${r.minutes} minutes</p>`).join("") || "<p>None. Ask your agent to reserve a charger: MAD-014, MAD-022 or BCN-001, for 5 to 120 minutes.</p>"}
<h2>Machines and agents</h2>${mandates.map(x => listed("mandates", x)).join("") || "<p>None.</p>"}<h2>Other people</h2>${delegates.map(x => listed("delegates", x)).join("") || "<p>None.</p>"}
<h2>What this site keeps</h2><p>A random account for this browser, in a cookie${who ? `: <code>${who}</code>` : ""}. If you connect an agent: its address, the keys and tokens of the connection, and what was signed and reserved. No name and no e-mail. Reservations go after 30 days. Anything here can be deleted at any time, because it is a test.</p>${button("/lab/forget", "Delete my test account")}
<p>Limits for each account: ${L.reservations} reservations at a time and ${L.actionsADay} actions a day. The code is <a href="https://github.com/alanlapid/xagentconnect/tree/main/examples/lab-charger">open</a>.</p><script src="/agent/connect-agent.js" defer></script>`,
    who ? {} : { "set-cookie": setCookie(randomBytes(24).toString("base64url"), 100 * 86400) });
  }
  async function forget(req, res) {
    if (req.headers.origin !== pageOrigin) return say(res, 403, "That did not work", "<p>This can only be done from a page of this site.</p>");
    const who = accountOf(req);
    if (who) { await agents.disconnect(who); for (const k of ["mandates", "delegates", "field"]) await agents[k].erase(who); await store.take("lab-account", who); }
    say(res, 200, "Deleted", '<p>Your test account is gone. If you had connected an agent, look at your provider too: it should not list this site any more.</p><p><a href="/">Start again</a></p>', { "set-cookie": setCookie("", 0) });
  }

  // --- limits ---------------------------------------------------------------------------------------------------------
  const seen = new Map();
  /** The address is hashed, stays in memory for a minute and is written nowhere. */
  function tooMany(req, group, most) {
    const t = now(), k = `${group} ${sha(String(req.headers["x-vercel-forwarded-for"] ?? req.socket?.remoteAddress ?? ""))}`; if (seen.size > 5000) for (const [x, v] of seen) if (v.until <= t) seen.delete(x);
    if (seen.size > 20_000) return true;
    const v = seen.get(k); if (!v || v.until <= t) { seen.set(k, { n: 1, until: t + MINUTE }); return false; } return ++v.n > most;
  }
  const later = (res, seconds, message) => say(res, 429, "Too many for this test site", `<p>${message}</p><p><a href="/">Back</a></p>`, { "retry-after": String(seconds) });

  // --- what a timer would do: the kit's own work, and deleting what is old ------------------------------------------------
  let nextLook = 0;
  /** With the requests, once an hour for all instances together: whoever moves the time in the store does it. Nobody can ask for it. */
  async function work() {
    if (now() < nextLook) return; nextLook = now() + MINUTE; // if the store fails, not again with every request
    const { mine, at } = await change("lab-work", "next", { at: 0 }, now() + 2 * DAY, v => { const mine = v.at <= now(); if (mine) v.at = now() + HOUR; return { mine, at: v.at }; });
    nextLook = at; if (!mine) return;
    const until = now() + 40_000; await agents.tick(50);
    const connections = await store.count?.("connection") ?? 0; await change("lab-day", "full", {}, now() + 2 * DAY, v => { v.full = connections >= L.connections; });
    await store.sweep?.({ until });
  }

  /** The kit's own pages are plain. Here they get the style of this site, and nothing else changes in them. */
  function dress(res) {
    const head = res.writeHead, end = res.end; let html = false;
    res.writeHead = (status, headers = {}) => { html = /^text\/html/.test(headers["content-type"] ?? "") && !headers["content-security-policy"].includes("style-src"); return head.call(res, status, html ? { ...headers, "content-security-policy": `${headers["content-security-policy"]}; ${STYLED}` } : headers); };
    res.end = (body, ...rest) => end.call(res, html && typeof body === "string" ? body.replace("<title>", `<style>${STYLE}</style><title>`) : body, ...rest);
  }

  async function handle(req, res) {
    const { pathname: path } = new URL(req.url, origin), get = req.method === "GET" || req.method === "HEAD";
    // What providers ask for, from few addresses.
    if (["/mcp", "/agent/events", "/agent/jwks.json"].includes(path) || path.startsWith("/.well-known/")) { if (tooMany(req, "server", L.serverCallsAMinute)) return res.writeHead(429, { "retry-after": "30" }).end(); return path === "/mcp" ? inCall.run(true, () => agents.node(req, res)) : agents.node(req, res); }
    if (tooMany(req, "page", L.pagesAMinute)) return later(res, 60, "Wait a minute and try again.");
    if (path === "/" && get) return home(req, res);
    if (path === "/account" && get) return res.writeHead(303, { location: "/" }).end();
    if (path === "/robots.txt" && get) return res.writeHead(200, { "content-type": "text/plain" }).end("User-agent: *\nAllow: /\n");
    if (path === "/lab/forget" && req.method === "POST") return forget(req, res);
    if (path === "/agent/connect") {
      if (get) return res.writeHead(303, { location: "/" }).end(); // the button and its panel are there
      if (req.method === "POST" && accountOf(req) && req.headers.origin === pageOrigin) {
        if (tooMany(req, "connect", L.connectsAMinute)) return later(res, 60, "Wait a minute and try again.");
        if ((await store.get("lab-day", "full"))?.value.full) return later(res, 86400, "It has as many connections as it takes. Try again another day.");
        if (!await oneMore("connections", L.connectionsADay)) return later(res, 86400, "It took as many connections as it takes in a day. Try again tomorrow.");
      }
    }
    dress(res); if (!await agents.node(req, res)) say(res, 404, "Not found", '<p><a href="/">Back</a></p>');
  }
  const answer = async (req, res) => { try { await handle(req, res); } catch (e) { onError(e, `${req.method} ${String(req.url).split("?")[0].slice(0, 100)}`); if (!res.headersSent) res.writeHead(503, { "content-type": "text/plain", "retry-after": "10", "cache-control": "no-store" }); res.end("Something went wrong. Try again in a moment."); } };
  const listener = (req, res) => { const answered = answer(req, res); background?.(answered.then(work).catch(e => onError(e, "work"))); return answered; };
  return { listener, agents, store };
}
