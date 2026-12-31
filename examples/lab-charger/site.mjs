// The charger site of examples/mandates as a public test site: https://xac-lab.vercel.app. Nothing real is behind it.
// The actions are those of that example, word for word. What is different is what a public site needs: a visitor gets a
// random account instead of a name, everything is kept in a store that lasts, and there are limits on what anybody can write.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ActionRefused, createSiteKit, inert, rulesFile } from "../../site-kit/src/index.mjs";
import { ACTIONS } from "../mandates/charger.mjs";
import { complete, createDeliveries, deliveryPage, formPage, ENDED_KEPT, fromForm, hourlyErase, PATHS, privacyPage, REQUEST } from "./delivery.mjs";

const DAY = 86400_000, HOUR = 3600_000, MINUTE = 60_000;
/** Of the whole site in a day; of one address in a day; of one account; and of one address in a minute or a day, kept in memory only, in each instance. budget.mjs limits all of it together. */
export const LIMITS = { connectionsADay: 200, callsADay: 1000, eventsADay: 500, connectionsOfOne: 10, connections: 400, reservations: 20, actionsADay: 50, pagesAMinute: 60, connectsAMinute: 6, serverCallsAMinute: 300, pagesOfOne: 600, serverCallsOfOne: 3000, formsADay: 300, formsOfOne: 20 };
const RULES_FROM = "2026-12-30T00:00:00.000Z", KEPT = 30 * DAY, ACCOUNT = 100 * DAY;
const sha = v => createHash("sha256").update(v).digest("base64url");
/** An IPv4 address, or the /64 of an IPv6 one: whoever has one address of it has all. */
const networkOf = ip => { if (!ip.includes(":") || ip.includes(".")) return ip; const [a, b] = ip.split("::").map(x => x.split(":").filter(Boolean)); return [...a, ...Array(Math.max(0, 8 - a.length - (b?.length ?? 0))).fill("0"), ...(b ?? [])].slice(0, 4).join(":"); };
const STYLE = `:root{color-scheme:light}body{margin:0 auto;max-width:44rem;padding:1.5rem 1.25rem 4rem;background:#fbf7ec;color:#1f1a10;font:1.05rem/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}h1{line-height:1.15;letter-spacing:-.02em}h2{margin-top:2.2rem}a{color:#6b3f00}code{background:#f0e8d2;padding:.1em .3em;border-radius:4px;overflow-wrap:anywhere}.note{border:2px solid #8a5300;border-radius:12px;padding:.8rem 1rem;background:#fdf0cf}li,b{overflow-wrap:anywhere}section{border:1px solid #cdbd93;border-radius:12px;padding:.2rem 1rem 1rem;margin:1rem 0}button{min-height:44px;padding:0 1.1rem;border:1.5px solid #1f1a10;border-radius:10px;background:#fffdf6;color:#1f1a10;font:inherit;font-weight:600;cursor:pointer}input,select{min-height:44px;box-sizing:border-box;max-width:100%;padding:0 .7rem;border:1.5px solid #8a7440;border-radius:10px;background:#fffdf6;color:#1f1a10;font:inherit}form{margin:.6rem 0}`;
const STYLED = `style-src 'sha256-${createHash("sha256").update(STYLE).digest("base64")}'`;

/** What is on, from the environment. What this site had before is on if nothing is set, what is newer is off. Spaces, line ends and capitals do not count. A word that is not a clear yes turns off, so that no switch stays on because of how "off" was written. */
export function modulesOf(env) {
  const word = k => String(env[k] ?? "").trim().toLowerCase(), before = k => ["", "on", "true", "1", "yes"].includes(word(k)), newer = k => word(k) === "on";
  return { mandates: before("LAB_MANDATES"), delegates: before("LAB_DELEGATES"), data: newer("LAB_DATA"), providerChange: newer("LAB_PROVIDER_CHANGE") };
}

/**
 * origin: the https origin where it is served. keys: the site's signing keys. store: see blob-store.mjs. background: gets
 * the promise of work that goes on after an answer, and keeps the instance alive for it. modules: see modulesOf. Everything else is for the tests: local
 * as in the kit, and limits.
 */
export function createLab({ origin, keys, store, background, modules = modulesOf({}), now = Date.now, local, limits = LIMITS, onError = (e, where) => console.error(`[lab] ${where}: ${e.message}`) }) {
  const L = { ...LIMITS, ...limits }, cookieName = local ? "lab-visitor" : "__Host-lab-visitor", inCall = new AsyncLocalStorage(), pageOrigin = local?.browserOrigin ?? origin;
  if (!local && typeof background !== "function") throw new Error("background: a function that keeps the instance alive for a promise");

  // --- records of this site, changed one at a time -------------------------------------------------------------
  /** fn changes a copy and answers what change() answers. If it throws or changes nothing, nothing is written. */
  async function change(kind, id, empty, expiresAt, fn) {
    for (let n = 0; n < 25; n++) {
      const held = await store.get(kind, id), v = structuredClone(held?.value ?? empty), out = fn(v);
      if (JSON.stringify(v) === JSON.stringify(held?.value ?? empty)) return out;
      if (held ? await store.replace(kind, id, held.version, v, { expiresAt }) : await store.create(kind, id, v, { expiresAt })) return out;
      await new Promise(done => setTimeout(done, Math.random() * 40 * (n + 1)));
    }
    throw new Error("a record is changing too often");
  }
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const secret = createHmac("sha256", String(keys[0]?.d)).update("lab-charger").digest(), mac = v => createHmac("sha256", secret).update(v).digest("base64url");
  // The limits of today that this instance knows to be reached: what they refuse costs nothing in the store.
  let over = { day: "", of: new Set() };
  const isOver = what => { if (over.day !== today()) over = { day: today(), of: new Set() }; return over.of.has(what); };
  /** One more of these today, for the whole site, and of one address if there is one. false: that was the limit. */
  async function oneMore(what, most, one, mostOfOne) {
    const own = `${what} ${one}`; if (isOver(what) || (one && isOver(own))) return false;
    const reached = await change("lab-day", `${today()} ${what}`, { n: 0 }, now() + 2 * DAY, v => { if (v.n >= most) return what; if (one) { v.of ??= {}; if ((v.of[one] ?? 0) >= mostOfOne) return own; v.of[one] = (v.of[one] ?? 0) + 1; } v.n++; return null; });
    if (reached) { isOver(reached); over.of.add(reached); } return !reached;
  }
  const deliveries = createDeliveries({ store, now, onError });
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
    close_account: async (_, account) => { await store.take("lab-account", account); await deliveries.remove(account); return "Closed."; } };

  // --- who it is: a random text in a cookie, with the mark of this site, so that a made-up one costs no look in the store ---
  const secretOf = req => { const [, v, m] = new RegExp(`(?:^|; )${cookieName}=([\\w-]{32})\\.([\\w-]{43})(?:;|$)`).exec(req.headers.cookie ?? "") ?? []; return v && timingSafeEqual(Buffer.from(m), Buffer.from(mac(v))) ? v : null; };
  const newVisitor = () => { const v = randomBytes(24).toString("base64url"); return `${v}.${mac(v)}`; };
  /** The id is made from the cookie, so that no record holds what would open the account. */
  const accountOf = req => { const s = secretOf(req); return s ? `visitor-${sha(s).slice(0, 22)}` : null; };
  const setCookie = (value, seconds) => `${cookieName}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${seconds}${local ? "" : "; Secure"}`;

  // The kit writes one of these for each signed call or event of a provider, before anything else happens: here those of a day end.
  const counted = { ...store, create: async (kind, ...rest) => { const what = inCall.getStore(); if (kind === "jti" && what && !await oneMore(what, L[`${what}ADay`])) throw new Error(`the ${what} of today are used up`); return store.create(kind, ...rest); } };
  const kitWith = modules => createSiteKit({ origin, name: "xAC Lab Charge", keys: { keys }, store: counted, now, account: accountOf, signIn: "/", after: "/", onError, ...(modules.delegates ? { maxDelegates: 12 } : {}), ...(local ? { development: true, local } : {}),
    experimental: { ...modules, approvalProofs: "required", receipts: true, revocationNotices: true, field: true }, onEnded() {},
    // It keeps nothing of an answer that lacks something: the person lands on the form, and the form is what counts then.
    ...(modules.data ? { policyUri: origin + PATHS.privacy, dataRequests: { delivery: REQUEST }, onData: async ({ account, data }) => { const all = complete(data); if (all) await deliveries.keep(account, "agent", all); } } : {}),
    field: { rules: [rulesFile({ origin, draft: { exit_tools: ["cancel_charger"], exit_url: `${origin}/`, rules: [], valid_from: RULES_FROM } })], staff: () => null },
    page: (req, res, { status, message }) => say(res, status, "That did not work", `<p>${inert(message)}</p><p><a href="/">Back</a></p>`),
    actions: ACTIONS.map(a => ({ ...a, run: async (args, context) => { if (!await context.stillConnected()) return ""; const text = await code[a.name](args, context.account); context.ran({ arguments: args, recipients: [] }); return text; } })) });

  const agents = kitWith(modules);
  // A switch that is off stops mandates or other approvers, and hides none of those signed before: the person sees them, ends them and deletes them, with the code that wrote them. It serves nothing else.
  const signed = modules.mandates && modules.delegates ? agents : kitWith({ ...modules, mandates: true, delegates: true });

  // --- pages --------------------------------------------------------------------------------------------------------
  const HEAD = { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin", "x-robots-tag": "noindex",
    // form-action: the button's form is answered with a redirect to the person's own provider, whichever it is.
    "content-security-policy": `default-src 'none'; script-src 'self'; ${STYLED}; form-action 'self' https:${local ? " http://localhost:*" : ""}; frame-ancestors 'none'; base-uri 'none'` };
  const say = (res, status, title, body, headers = {}) => res.writeHead(status, { ...HEAD, ...headers }).end(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${STYLE}</style><h1>${title}</h1>${body}</html>`);
  const button = (path, text, fields = "") => `<form method="post" action="${path}">${fields}<button>${text}</button></form>`;
  /** Each one that this site recorded, also if it was never used, with one control to end it (0016, 9.2; 0014, 8). Somebody else wrote it, so it is escaped. */
  const listed = (path, x) => `<section><h3>${x.short}</h3><p>${path === "mandates" ? `${x.holder === "machine" ? "A machine" : "An agent"}, by way of ${inert(x.provider)}, may do this without asking you` : `Another person, by way of ${inert(x.provider)}, may approve this for you`}, until ${new Date(x.until).toISOString()}.${modules[path] || x.ended ? "" : " <b>This site has turned this off, so it does not work now.</b>"}</p>
<ul>${x.actions.map(a => `<li>${inert(a.tool)}${a.words?.length ? `: ${a.words.map(inert).join("; ")}` : ""}${a.undo ? `. Undone with ${inert(a.undo)}` : ""}</li>`).join("")}</ul>${x.limits ? `<p>At most ${x.limits.maxUses} in ${x.limits.windowSeconds / 3600} hours, ${x.limits.total} in all.</p>` : ""}<p>${x.calls.length} arrived.</p>${x.ended ? `<p>It ended (${inert(x.ended.by)}).</p>` : `${button(`/agent/${path}`, "End it", `<input type="hidden" name="id" value="${inert(x.id)}">`)}<p>This undoes nothing that was done.</p>`}</section>`;
  const visitor = who => who ? {} : { "set-cookie": setCookie(newVisitor(), 100 * 86400) };
  /** inside: hidden fields that go with the button, also without scripts. */
  const connect = (inside = "") => `<p><connect-agent action="/agent/connect" color="amber">${inside}</connect-agent></p><noscript><form method="post" action="/agent/connect">${inside}${FIELD} <button translate="no">Connect Agent</button></form></noscript>`;
  const FIELD = '<input name="handle" aria-label="Your agent’s address" required maxlength="320" placeholder="@name.provider.example" autocomplete="off">', BUTTON = '<script src="/agent/connect-agent.js" defer></script>';
  const listOf = (kind, who) => signed[kind].list(who, { most: 50 });
  async function home(req, res) {
    const who = accountOf(req);
    const [c, held, mandates, delegates] = who ? await Promise.all([agents.connection(who), mine(who), listOf("mandates", who), listOf("delegates", who)]) : [null, [], [], []];
    say(res, 200, "xAC Lab Charge", `<p class="note"><b>This is a test site. Nothing real is reserved.</b> There are no chargers, no prices and no payments. Do not write anything personal here.</p>
<p>It pretends to lend chargers, so that agents and their providers can try <a href="https://xagentconnect.com">xAgentConnect</a> 0.3, a draft: mandates for machines and agents, and other people who approve for you.</p>
<h2>Your agent</h2>${c ? `<p>Connected: <b translate="no">${inert(c.handle)}</b>, under version ${inert(c.version)}.${c.approvalProof ? "" : " Your provider gave no passkey for signed approvals, so this site offers it no actions."}</p>${c.changedFrom ? `<p>Your agent moved here from <b translate="no">${inert(new URL(c.changedFrom).host)}</b>. What you allowed under that provider does not come along: give it again if you want it.</p>` : ""}${button("/agent/disconnect", "Disconnect")}`
    : `${connect()}<p>You need an agent at a provider that speaks xAgentConnect with signed approvals. Mandates and other approvers need one that speaks version 0.3.</p>`}
<h2>Reservations</h2>${held.map(([id, r]) => `<p>${id}: ${inert(r.station)}, ${inert(r.start)}, ${r.minutes} minutes</p>`).join("") || "<p>None. Ask your agent to reserve a charger: MAD-014, MAD-022 or BCN-001, for 5 to 120 minutes.</p>"}
${modules.data ? `<h2>A pretend delivery</h2><p>See how a site asks an agent for the few things that one task needs, once, and only those: <a href="${PATHS.page}">send a pretend parcel</a>.</p>` : ""}
<h2>Machines and agents</h2>${mandates.map(x => listed("mandates", x)).join("") || "<p>None.</p>"}<h2>Other people</h2>${delegates.map(x => listed("delegates", x)).join("") || "<p>None.</p>"}
<h2>What this site keeps</h2><p>A random account for this browser, in a cookie${who ? `: <code>${who}</code>` : ""}. If you connect an agent: its address, the keys and tokens of the connection, and what was signed and reserved. No name and no e-mail. To count the connections of a day, a code made from your network address, which is another one every day. Reservations go after 30 days. ${modules.data ? `What you give for a pretend delivery goes after 1 hour (<a href="${PATHS.privacy}">more</a>). ` : ""}Anything here can be deleted at any time, because it is a test.</p>${button("/lab/forget", "Delete my test account")}
<p>Limits for each account: ${L.reservations} reservations at a time and ${L.actionsADay} actions a day. The code is <a href="https://github.com/alanlapid/xagentconnect/tree/main/examples/lab-charger">open</a>.</p>${BUTTON}`, visitor(who));
  }
  /** Was this form sent from a page of this site? If not, it is answered here. */
  const own = (req, res) => req.headers.origin === pageOrigin || (say(res, 403, "That did not work", "<p>This can only be done from a page of this site.</p>"), false);
  async function read(req, most = 4096) { const chunks = []; let n = 0; for await (const c of req) { n += c.length; if (n > most) return null; chunks.push(c); } return new URLSearchParams(Buffer.concat(chunks).toString()); }
  /** The pages of the pretend delivery. false: that is not one of them. */
  async function delivery(req, res, path, get) {
    const who = accountOf(req), post = req.method === "POST", to = where => res.writeHead(303, { location: where, "cache-control": "no-store" }).end();
    if (path === PATHS.privacy && get) say(res, 200, "What this site keeps", privacyPage());
    else if (path === PATHS.page && get) {
      const [what, c, ...lists] = who ? await Promise.all([deliveries.of(who), agents.connection(who), listOf("mandates", who), listOf("delegates", who)]) : [null, null];
      say(res, 200, "A pretend delivery", `${deliveryPage({ what, c, standing: lists.flat().some(x => !x.ended), connect })}<p><a href="/">The first page</a></p>${BUTTON}`, visitor(who));
    } else if (path === PATHS.form && get) say(res, 200, "The form", formPage(), visitor(who));
    else if (path === PATHS.form && post) {
      if (!own(req, res)) return true; if (!who) return to(PATHS.form), true;
      const fields = await read(req), all = fields && fromForm(fields); if (!all) return say(res, 400, "The form", formPage(true), { connection: "close" }), true;
      if (!await oneMore("forms", L.formsADay, addressOf(req), L.formsOfOne)) return later(res, 86400, "It took as many forms as it takes in a day, from one place or in all. Try again tomorrow."), true;
      await deliveries.keep(who, "form", all); to(PATHS.page);
    } else if (path === PATHS.remove && post) { if (!own(req, res)) return true; if (who) await deliveries.remove(who); to(PATHS.page); }
    else return false;
    return true;
  }
  async function forget(req, res) {
    if (!own(req, res)) return;
    const who = accountOf(req);
    if (who) { await signed.disconnect(who); for (const k of ["mandates", "delegates", "field"]) await signed[k].erase(who); await store.take("lab-account", who); await deliveries.remove(who); }
    say(res, 200, "Deleted", `<p>Your test account is gone. If you had connected an agent, look at your provider too: it should not list this site any more. Then ${ENDED_KEPT}</p><p><a href="/">Start again</a></p>`, { "set-cookie": setCookie("", 0) });
  }

  // --- limits ---------------------------------------------------------------------------------------------------------
  const seen = new Map();
  /** Made with the key of this site, and another one every day, so that it leads back to no address. */
  const addressOf = req => mac(`${today()} ${networkOf(String(req.headers["x-vercel-forwarded-for"] ?? req.socket?.remoteAddress ?? ""))}`).slice(0, 16);
  function tooMany(req, group, most, time = MINUTE) {
    const t = now(), k = `${group} ${time} ${addressOf(req)}`;
    // Full: it starts again. These limits only keep one address from using up what budget.mjs gives to all.
    if (seen.size > 20_000) { for (const [x, v] of seen) if (v.until <= t) seen.delete(x); if (seen.size > 10_000) seen.clear(); }
    const v = seen.get(k); if (!v || v.until <= t) { seen.set(k, { n: 1, until: t + time }); return false; } return ++v.n > most;
  }
  const later = (res, seconds, message) => say(res, 429, "Too many for this test site", `<p>${message}</p><p><a href="/">Back</a></p>`, { "retry-after": String(seconds) });

  // --- what a timer would do: the kit's own work, and deleting what is old ------------------------------------------------
  let nextLook = 0, fullUntil = 0;
  /** With the requests, once an hour for all instances together: whoever moves the time in the store does it. Nobody can ask for it. */
  async function work() {
    if (now() < nextLook) return; nextLook = now() + MINUTE; // if the store fails, not again with every request
    const { mine, at } = await change("lab-work", "next", { at: 0 }, now() + 2 * DAY, v => { const mine = v.at <= now(); if (mine) v.at = now() + HOUR; return { mine, at: v.at }; });
    nextLook = at; if (!mine) return;
    // What was promised to people goes first. The kit's work goes last: a provider that does not answer can hold it for longer than the function lives.
    const t = now(), step = async (name, fn) => { try { await fn(); } catch (e) { onError(e, `work, ${name}`); } };
    await step("deliveries", () => deliveries.sweep({ until: t + 25_000 }));
    await step("full", async () => { const connections = await store.count?.("connection") ?? 0; await change("lab-day", "full", {}, now() + 2 * DAY, v => { v.full = connections >= L.connections; v.at = now(); }); }); // the date, so that it is written again before it expires
    await step("old records", () => store.sweep?.({ until: t + 30_000, most: 100 }));
    await step("tick", () => agents.tick(50));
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
    if (["/mcp", "/agent/events", "/agent/jwks.json"].includes(path) || path.startsWith("/.well-known/")) { if (tooMany(req, "server", L.serverCallsAMinute) || tooMany(req, "server", L.serverCallsOfOne, DAY)) return res.writeHead(429, { "retry-after": "30" }).end();
      const what = { "/mcp": "calls", "/agent/events": "events" }[path];
      // The kit answers only the addresses it has, and says so. Nobody else would answer the rest.
      const serve = async () => { if (!await agents.node(req, res)) res.writeHead(404, { "cache-control": "no-store" }).end(); };
      if (!what) return serve();
      if (isOver(what)) return res.writeHead(503, { "retry-after": String(Math.ceil((DAY - now() % DAY) / 1000)) }).end(); return inCall.run(what, serve); }
    if (tooMany(req, "page", L.pagesOfOne, DAY)) return later(res, 86400, "That was a lot for one day. Try again tomorrow.");
    if (tooMany(req, "page", L.pagesAMinute)) return later(res, 60, "Wait a minute and try again.");
    if (path === "/" && get) return home(req, res);
    if (path === "/account" && get) return res.writeHead(303, { location: "/" }).end();
    if (path === "/robots.txt" && get) return res.writeHead(200, { "content-type": "text/plain" }).end("User-agent: *\nAllow: /\n");
    if (path === "/lab/forget" && req.method === "POST") return forget(req, res);
    if (modules.data && await delivery(req, res, path, get)) return;
    // To end one from before, or its connection, and all of them with it.
    if (req.method === "POST" && (path === "/agent/disconnect" || (path === "/agent/mandates" && !modules.mandates) || (path === "/agent/delegates" && !modules.delegates))) { dress(res); if (await signed.node(req, res)) return; }
    if (path === "/agent/connect") {
      if (get) return res.writeHead(303, { location: "/" }).end(); // the button and its panel are there
      if (req.method === "POST" && accountOf(req) && req.headers.origin === pageOrigin) {
        if (tooMany(req, "connect", L.connectsAMinute)) return later(res, 60, "Wait a minute and try again.");
        const enough = () => later(res, 86400, "It took as many connections as it takes in a day, from one place or in all. Try again tomorrow."), one = addressOf(req);
        if (isOver("connections") || isOver(`connections ${one}`)) return enough();
        if (now() >= fullUntil && (await store.get("lab-day", "full"))?.value.full) fullUntil = now() + 10 * MINUTE;
        if (now() < fullUntil) return later(res, 86400, "It has as many connections as it takes. Try again another day.");
        if (!await oneMore("connections", L.connectionsADay, one, L.connectionsOfOne)) return enough();
      }
    }
    dress(res); if (!await agents.node(req, res)) say(res, 404, "Not found", '<p><a href="/">Back</a></p>');
  }
  const answer = async (req, res) => { try { await handle(req, res); } catch (e) { onError(e, `${req.method} ${String(req.url).split("?")[0].slice(0, 100)}`); if (!res.headersSent) res.writeHead(503, { "content-type": "text/plain", "retry-after": "10", "cache-control": "no-store" }); res.end("Something went wrong. Try again in a moment."); } };
  const listener = (req, res) => { const answered = answer(req, res); background?.(answered.then(work).catch(e => onError(e, "work"))); return answered; };
  if (modules.data) listener.erase = hourlyErase({ deliveries, background, now, onError });
  return { listener, agents, store };
}
