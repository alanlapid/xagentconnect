// xAgentConnect v0.1, the website side, for a Node server you already have. No dependencies.
// Start with README.md. Sections in brackets are those of the specification.
import { readFileSync } from "node:fs";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { publicPart, sha256, signingKeys } from "./jose.mjs";
import { safeFetch } from "./safe-fetch.mjs";
import { createDiscovery } from "./discovery.mjs";
import { createConnections, suspendedNow } from "./connections.mjs";
import { createTrust } from "./trust.mjs";
import { createOAuth } from "./oauth.mjs";
import { createInbox } from "./inbox.mjs";
import { commonToolProblems } from "./common-schema.mjs";
import { actionProblems, createActions } from "./actions.mjs";
import { createLent } from "./lent.mjs";
import { createEvents, TASK_UPDATED } from "./events.mjs";
import { MANDATE } from "./mandate.mjs";
import { DELEGATION } from "./delegation.mjs";
import { createStanding } from "./standing.mjs";
import { ACK, createEndings, createGrants, REVOKED } from "./revocation.mjs";
import { known, playbookProblem } from "./playbook.mjs";
import { CONNECT_PATH, DOOR_PATH, doorFor } from "./door.mjs";
import { createField, fieldProblems, RULES_PATH } from "./field.mjs";
import { MESSAGE_1 } from "./i-json.mjs";
import { appealRoutes } from "./appeals.mjs";
import { retiredProblems, RETIRED_PATH, retiredDocument } from "./retired.mjs";
import { versionsFor } from "./versions.mjs";
import { CHANGE, createChange } from "./change.mjs";
import { dataProblems, dataPolicy, givenTo, requestOf } from "./data.mjs";
import { SiteKitError, refuse, unavailable } from "./errors.mjs";

export { ActionNeedsPerson, ActionRefused } from "./actions.mjs";
export { rulesFile } from "./field.mjs";
export { SiteKitError } from "./errors.mjs";
export { createMemoryStore, checkStore } from "./store.mjs";
export { normalizeHandle } from "./handle.mjs";
export { safeFetch, isPublicAddress } from "./safe-fetch.mjs";

const SECURITY = { "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'" };
const BUTTON = readFileSync(new URL("../assets/connect-agent.js", import.meta.url), "utf8");
const LOOPBACK = /^(127\.0\.0\.1|([a-z0-9-]+\.)*localhost)$/;
const HOUR = 3600_000;
/** Drafts for v0.2, and the last three for v0.3, that are on or off; approvalProofs and messageProofs have values of their own. */
const SWITCHES = ["playbook", "bell", "door", "receipts", "field", "revocationNotices", "mandates", "delegates", "providerChange", "data"];

/** Text for HTML. Control, bidirectional and invisible characters are written out, so that a text hides nothing. */
export const inert = v => String(v).replace(/(?![ \n])[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/gu, c => `\\u{${c.codePointAt(0).toString(16)}}`)
  .replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const isPath = v => typeof v === "string" && /^\/(?!\/)[\w\-./~]*$/.test(v) && !/\/\.{1,2}(\/|$)/.test(v);

/**
 * Where your site signs people in, whole, with your own way of saying "then come back": a path, or an https address if
 * somebody else signs them in for you. It is a constant: nothing of a request goes into it, so no link can change it.
 */
function isSignIn(v, origin) {
  if (typeof v !== "string" || v.length > 2000 || !/^(\/(?!\/)|https:\/\/)[!-~]*$/.test(v) || /[\\"<>]/.test(v)) return false;
  let u; try { u = new URL(v, origin); } catch { return false; }
  // Not back to where the person came from without signing in: that would never end.
  return u.protocol === "https:" && !u.username && !u.password && !(u.origin === origin && (/^\/agent\/(connect|callback|disconnect)$/.test(u.pathname) || u.pathname.startsWith("/.well-known/")));
}

/** Every problem with the configuration at once, in words. */
function problems(o) {
  const list = [], need = (ok, what) => { if (!ok) list.push(what); };
  let at; try { at = new URL(o.origin); } catch { /* reported below */ }
  need(at?.protocol === "https:" && at.origin === o.origin, "origin: the https origin of your site without a final slash, for example https://shop.example");
  need(typeof o.name === "string" && o.name.trim(), "name: what people call your site");
  need(typeof o.account === "function", "account: a function from a request to the id of the signed-in account, or null");
  need(["get", "create", "replace", "take", "due"].every(k => typeof o.store?.[k] === "function"), "store: the five functions of src/store.mjs");
  const keys = o.keys?.keys;
  need(Array.isArray(keys) && keys.length > 0 && keys.every(k => { try { return signingKeys([publicPart(k)]).length === 1 && createPublicKey(createPrivateKey({ key: k, format: "jwk" })).export({ format: "jwk" }).x === k.x; } catch { return false; } }) && new Set(keys.map(k => k.kid)).size === keys.length,
    "keys: the content of the file that bin/keys.mjs makes");
  need(o.mcpPath === undefined || (isPath(o.mcpPath) && !o.mcpPath.startsWith("/agent/")), "mcpPath: a path of your site, for example /mcp");
  need(o.fetch === undefined || typeof o.fetch === "function", "fetch: a function with the interface and the rules of safeFetch");
  need(o.after === undefined || isPath(o.after), "after: a path of your site");
  need(o.signIn === undefined || isSignIn(o.signIn, o.origin), "signIn: the path of your sign-in page, or its https address, with what makes it come back to /agent/connect, for example /login?next=/agent/connect");
  need(o.providers === undefined || (Array.isArray(o.providers) && o.providers.every(p => typeof p?.name === "string" && p.name.trim() && /^https:\/\/[^?#]+$/.test(p.issuer))), "providers: a list of { name, issuer }, each issuer an https address");
  need(o.experimental === undefined || (o.experimental !== null && typeof o.experimental === "object" && Object.entries(o.experimental).every(([k, v]) => SWITCHES.includes(k) ? typeof v === "boolean" : ({ approvalProofs: [undefined, false, "requested", "required"], messageProofs: [undefined, false, "sign", "promise"] })[k]?.includes(v))), `experimental: true or false for ${SWITCHES.join(", ")}; "requested" or "required" for approvalProofs; "sign" or "promise" for messageProofs`);
  need(!o.experimental?.approvalProofs || o.actions?.length > 0, "approvalProofs: it needs actions");
  need(!o.experimental?.receipts || o.actions?.length > 0, "receipts: it needs actions");
  for (const k of ["mandates", "delegates"].filter(k => o.experimental?.[k] === true)) {
    const x = o.experimental; need(x.approvalProofs === "required" && x.receipts === true && x.revocationNotices === true && (k === "delegates" || x.field === true), `${k}: it needs approvalProofs: "required", receipts: true, revocationNotices: true${k === "mandates" ? " and field: true, with your rules" : ""}`);
    if (k === "mandates") need(Array.isArray(o.actions) && o.actions.some(a => a?.mandate !== undefined), "mandates: none of your actions has mandate: { undo }, so there is nothing to give one for");
  }
  for (const [k, on] of [["onMandate", "mandates"], ["onDelegation", "delegates"]]) need(o[k] === undefined || (o.experimental?.[on] === true && typeof o[k] === "function"), `${k}: a function, together with experimental.${on}: true`);
  need(o.maxDelegates === undefined || (o.experimental?.delegates === true && Number.isInteger(o.maxDelegates) && o.maxDelegates >= 4 && o.maxDelegates <= 20), "maxDelegates: 4 to 20, together with experimental.delegates: true. Without it a connection has three at most");
  // A proof carries the whole definition and the arguments in 32 KB (0001, 6.1).
  if (o.experimental?.approvalProofs && Array.isArray(o.actions)) for (const a of o.actions) need(Buffer.byteLength(JSON.stringify([a?.title, a?.description, a?.inputSchema]) ?? "") <= 20 * 1024, `approvalProofs: ${a?.name}: title, description and inputSchema are too long to be signed (20 KB at most)`);
  need(o.experimental?.playbook === true ? o.playbook !== undefined && o.actions?.length > 0 : o.playbook === undefined, "playbook: it goes with experimental.playbook: true, and it needs actions");
  list.push(...retiredProblems(o.retiredKeys, keys), ...fieldProblems(o));
  list.push(...dataProblems(o, isPath));
  need(o.connectPage === undefined || (o.experimental?.door === true && isPath(o.connectPage) && o.connectPage !== "/agent/connect" && !o.connectPage.startsWith("/.well-known/")), "connectPage: with experimental.door: true, the path of your own page with the button, not one of the kit");
  if (o.playbook !== undefined) {
    const p = playbookProblem({ ...o.playbook, client_id: "" }, ""); need(!p, `playbook: ${p}`);
    if (!p) for (const t of known(o.playbook).flatMap(e => e.tools ?? [])) need(Array.isArray(o.actions) && o.actions.some(a => a?.name === t), `playbook: ${t} is not one of your actions`);
  }
  if (o.actions !== undefined) list.push(...actionProblems(o.actions, { mandates: o.experimental?.mandates === true, delegates: o.experimental?.delegates === true }));
  need(o.experimental?.bell === true ? typeof o.onUpdate === "function" : o.onUpdate === undefined, "onUpdate: a function, together with experimental.bell: true");
  need(o.experimental?.revocationNotices === true ? typeof o.onEnded === "function" : o.onEnded === undefined, "onEnded: a function, together with experimental.revocationNotices: true");
  // Safe unless you say otherwise: a server that forgot to set NODE_ENV is still a real one.
  const trying = o.development === true && process.env.NODE_ENV !== "production", only = "only with development: true, and never in production";
  need(!o.local || trying, `local: ${only}`);
  need(o.store?.durable !== false || trying, `store: the memory store loses everything on a restart, so ${only}`);
  const here = v => { try { const u = new URL(v); return u.protocol === "http:" && LOOPBACK.test(u.hostname) && u.origin === v; } catch { return false; } };
  if (o.local) need(here(o.local.browserOrigin), "local.browserOrigin: an http origin of this machine");
  for (const [from, to] of Object.entries(o.local?.origins ?? {})) { let ok = false; try { ok = new URL(from).origin === from && from.startsWith("https://") && here(to); } catch { /* reported */ } need(ok, `local.origins: ${from} must be an https origin that points to an http origin of this machine`); }
  return list;
}

/**
 * options: see "The options" in README.md. Answers:
 *   node(req, res, next)     serves the kit's addresses, for node:http and Express. Without next, true if it answered
 *   connection(account)      { handle, issuer, scopes, connectedAt, version, suspended } or null
 *   send, replies            messages to the agent
 *   inform, ask, propose, withdraw, lent, forget   the moves of your playbook. Only with experimental.playbook
 *   disconnect(account)      ends the connection here and at the provider. { revoked: false }: the provider did not confirm yet, and tick() goes on asking
 *   field                    hold, confirm, lift, appeals, answer, file, of, erase: your rules (proposal 0010). Only with experimental.field
 *   mandates, delegates      list, end, refuseAll, allow, refusesAll, file, erase: what the owner signed for a machine, an agent or another
 *                            person (proposals 0016 and 0014). Only with experimental.mandates or experimental.delegates
 *   (onData gets what a person gave for one task, proposal 0008. Only with experimental.data. The kit does not keep it)
 *   confirm(account, approvalId)   the person confirmed at your site what an agent asked for: may it still be done?
 *   unsettled, settle        actions whose outcome nobody recorded
 *   tick(), start()          keeps idle connections alive, repeats the ends that no provider confirmed, and looks which of your `providers` can make an agent
 */
export function createSiteKit(options) {
  const wrong = problems(options ?? {});
  if (wrong.length) throw new Error(`The site is not configured:\n${wrong.map(w => `  - ${w}`).join("\n")}`);
  const { origin, name, keys: { keys }, store, account, actions = [], mcpPath = "/mcp", after = "/", local, playbook, now = Date.now, wait = ms => new Promise(done => setTimeout(done, ms)), onConnected, onUpdate, onEnded, page, providers: offered = [],
    onError = (e, where) => console.error(`[xagentconnect] ${where}: ${e.message}`) } = options;
  const proofs = options.experimental?.approvalProofs || undefined;
  const messageProofs = options.experimental?.messageProofs || undefined;
  const receipts = !!options.experimental?.receipts, versions = versionsFor(options.experimental), retired = options.retiredKeys ?? [];
  const asks = options.experimental?.data ? options.dataRequests : {}, bell = !!options.experimental?.bell, notices = !!options.experimental?.revocationNotices, ons = [...(options.experimental?.mandates ? [MANDATE] : []), ...(options.experimental?.delegates ? [DELEGATION] : [])],
    accepted = [...(bell ? [TASK_UPDATED] : []), ...(notices ? [REVOKED] : []), ...ons.flatMap(on => [on.created, on.ended])], BIG = ons.length ? 128 * 1024 : 0; // the largest objects of both have to fit (0016, section 4)
  const clientId = `${origin}/.well-known/agent-client/client.json`, redirectUri = `${origin}/agent/callback`, mcpUrl = origin + mcpPath, eventsUrl = `${origin}/agent/events`, pageOrigin = local?.browserOrigin ?? origin;
  const metadata = { client_id: clientId, client_name: name, redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
    token_endpoint_auth_methods_supported: ["private_key_jwt"], id_token_signed_response_alg: "ES256", jwks_uri: `${origin}/agent/jwks.json`, ...(actions.length ? { agent_actions_mcp_url: mcpUrl } : {}), ...(playbook ? { agent_playbook_url: `${origin}/.well-known/agent-client/playbook.json` } : {}), ...(proofs ? { agent_approval_proof: proofs } : {}), ...(receipts ? { agent_execution_receipts: ["execution-1"] } : {}), ...(messageProofs === "promise" ? { agent_message_proofs: [MESSAGE_1] } : {}), ...(options.field ? { agent_rules_url: origin + RULES_PATH } : {}), ...(retired.length ? { agent_retired_keys_url: origin + RETIRED_PATH } : {}), ...(ons.includes(MANDATE) ? { agent_mandates: ["mandate-1"] } : {}), ...dataPolicy(options), ...(ons.includes(DELEGATION) ? { agent_delegates: ["delegation-1"], ...(options.maxDelegates ? { agent_delegates_max: options.maxDelegates } : {}) } : {}), ...(accepted.length ? { agent_events_url: eventsUrl, agent_events_accepted: accepted } : {}), ...(options.experimental?.providerChange ? { agent_provider_change: [CHANGE] } : {}) };
  const jwks = { keys: keys.map(publicPart) };
  // An action that some provider would leave out without a word (proposal 0013, section 9). It is offered all the same: to others it is good.
  for (const { name: action, problem } of commonToolProblems(actions.map(({ name, title, description, inputSchema }) => ({ name, title, description, inputSchema })))) onError(new Error(`${problem}. Some providers will not offer ${action === undefined ? "some of your actions" : "this action"}: use only the common set of proposal 0013, section 9`), action === undefined ? "actions" : `action ${action}`);

  const door = options.experimental?.door ? doorFor({ origin, clientId, versions }) : undefined;

  // Only for tests on one machine: some https origins live at a port of this one. Every other request keeps all the rules of 10.1.
  const localOf = url => local?.origins?.[new URL(url).origin];
  const browserUrl = url => { const to = localOf(url), u = new URL(url); return to ? to + u.pathname + u.search : url; };
  async function fetcher(url, init = {}) {
    const to = localOf(url), max = 256 * 1024;
    if (!to) return (options.fetch ?? safeFetch)(url, init);
    const u = new URL(url), res = await fetch(`http://127.0.0.1:${new URL(to).port || 80}${u.pathname}${u.search}`, { redirect: "manual", signal: AbortSignal.timeout(10_000), ...init });
    const text = await res.text(); if (text.length > max) throw new Error("too large");
    let json; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, text, json };
  }

  const discovery = createDiscovery({ fetch: fetcher, versions }), grants = notices ? createGrants({ store, now }) : undefined, standings = [], connections = createConnections({ store, now, ended: ons.length ? async v => { await grants.end(v); for (const s of standings) await s.closed(v); } : grants?.end });
  const oauth = createOAuth({ store, connections, discovery, fetch: fetcher, now, wait, clientId, redirectUri, signingKey: keys[0], wantsActions: actions.length > 0, proofs, grants, localOrigins: Object.values(local?.origins ?? {}), onError, change: options.experimental?.providerChange ? createChange({ store, connections, now, clientId, carry: async (from, to) => { await field?.carry(from, to); } }) : undefined });
  const trust = createTrust({ discovery, connections, now });
  const field = options.field ? createField({ store, connections, now, wait, origin, clientId, pageOrigin, signingKey: keys[0], onError, options: options.field }) : undefined;
  for (const on of ons) standings.push(createStanding({ on, module: on === MANDATE ? "mandates" : "delegates", store, connections, grants, trust, now, clientId, siteKeys: [...keys, ...retired.map(r => r.key)], signingKey: keys[0], exits: () => field?.exitTools(), onChange: on === MANDATE ? options.onMandate : options.onDelegation, onError, tools: () => mcp.tools, ...(on === DELEGATION && options.maxDelegates ? { most: options.maxDelegates } : {}) }));
  const mcp = createActions({ store, connections, trust, now, clientId, url: mcpUrl, actions, proofs, receipts, signingKey: keys[0], onError, field, grants, optIn: ons.includes(MANDATE), standings, v03: ons.length > 0, patience: options.patience });
  const lent = createLent({ store, connections, now });
  const inbox = createInbox({ store, connections, oauth, trust, fetch: fetcher, now, wait, actionProblem: mcp.problemOf, playbook, lent, clientId, ...(messageProofs ? { messageKey: keys[0] } : {}) });
  const endings = notices ? createEndings({ store, connections, grants, now, clientId, signingKey: keys[0], onEnded, onError, paid: oauth.paid }) : undefined;
  const eventOf = accepted.length ? createEvents({ store, connections, trust, now, clientId, bell, endings, standings }) : undefined;

  // --- HTTP ---------------------------------------------------------------------------------------------
  const cookie = local ? "xac-signin" : "__Host-xac-signin";
  const setCookie = (value, seconds) => ({ "set-cookie": `${cookie}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${seconds}${local ? "" : "; Secure"}` });
  const secretOf = req => new RegExp(`(?:^|; )${cookie}=([\\w-]{43})(?:;|$)`).exec(req.headers.cookie ?? "")?.[1];
  const reply = (res, status, body, type, headers = {}) => { res.writeHead(status, { ...SECURITY, ...(type ? { "content-type": type } : {}), ...headers }); res.end(body); };
  const json = (res, status, value, headers) => reply(res, status, value === undefined ? "" : JSON.stringify(value), "application/json", headers);
  const redirect = (res, location, headers) => reply(res, 303, "", undefined, { location, ...headers });
  const html = (res, status, title, body, headers) => reply(res, status, `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${inert(title)}</title><h1>${inert(title)}</h1>${body}</html>`, "text/html; charset=utf-8", headers);
  async function read(req, limit) {
    const chunks = []; let size = 0;
    for await (const c of req) { if ((size += c.length) > limit) throw refuse("too_large", "The request is too large.", { status: 413 }); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  async function signedIn(req) {
    const id = await account(req);
    if (id === null || id === undefined) throw refuse("signed_out", "Sign in first, then connect your agent.", { status: 401 });
    if (typeof id !== "string" || !id) throw new Error("account() must answer a string or null");
    return id;
  }
  /** The account, or null for somebody who is signed out. */
  const anybody = req => signedIn(req).catch(e => { if (e.code === "signed_out") return null; throw e; });
  /** For somebody who came by a link, such as the door, to a site that did not say where people sign in. */
  function askToSignIn(req, res) {
    if (page) return page(req, res, { status: 401, code: "signed_out", message: "Sign in first, then connect your agent." });
    html(res, 401, "Sign in first, then connect your agent", `<p>An agent is connected to your account at ${inert(name)}, so ${inert(name)} has to know who you are.</p><ol><li><a href="/">Open ${inert(name)}</a> and sign in, or create an account.</li><li>Come back to this page and press <a href="/agent/connect">Continue</a>.</li></ol>`);
  }
  /** Only a form on this site may start or end a connection (6.4). A browser always sends Origin with a POST. */
  async function form(req) {
    if (req.headers.origin !== pageOrigin || !["same-origin", undefined].includes(req.headers["sec-fetch-site"])) throw refuse("cross_site", "This can only be done from a page of this site.", { status: 403 });
    if (!/^application\/x-www-form-urlencoded\b/i.test(req.headers["content-type"] ?? "")) throw refuse("bad_form", "A form is expected.", { status: 415 });
    return new URLSearchParams((await read(req, 8 * 1024)).toString("utf8"));
  }
  /** At most 10 look-ups a minute for each account, in this process: each one makes requests to a host that the person typed. */
  const tries = new Map();
  function allow(who) {
    const t = now(); if (tries.size > 10_000) for (const [k, v] of tries) if (v.until <= t) tries.delete(k);
    const v = tries.get(who); if (!v || v.until <= t) tries.set(who, { n: 1, until: t + 60_000 }); else if (++v.n > 10) throw refuse("too_many", "Too many attempts. Wait a minute.", { status: 429, retryAfter: 60 });
  }

  // Those of your list where a person can make an agent (6.6). Who can is looked up in the background, by start() or
  // tick(), and never because somebody opens a page: that would tell the providers of the visit, before the person chose
  // one (Appendix A), and let any visitor cause requests. All instances share the copy.
  const offerId = sha256(JSON.stringify(offered.map(p => p.issuer)));
  const kept = async () => { const r = await store.get("offered", offerId); return Array.isArray(r?.value.issuers) ? r : null; };
  /** For <data> tags inside the button. It asks nobody. Empty until the first look, and then the last answer there is. */
  async function providers() {
    const can = offered.length ? (await kept())?.value.issuers ?? [] : [];
    return offered.filter(p => can.includes(p.issuer)).map(({ name, issuer }) => ({ name, issuer }));
  }
  let looking;
  /** Every hour, and every minute while one of them does not answer. One look at a time. */
  const lookAtProviders = () => looking ??= (async () => {
    if (!offered.length || (await kept())?.value.until > now()) return;
    const found = await Promise.all(offered.map(p => discovery.signUp(p.issuer).then(() => p.issuer, () => null)));
    const value = { until: now() + (found.every(Boolean) ? HOUR : 60_000), issuers: found.filter(Boolean) };
    for (let n = 0; n < 5; n++) { const held = await store.get("offered", offerId); if (held ? await store.replace("offered", offerId, held.version, value) : await store.create("offered", offerId, value)) return; }
  })().finally(() => { looking = undefined; });

  async function disconnect(who) {
    const held = await connections.ofAccount(who);
    return { revoked: !held || await oauth.end(held, endings && { before: endings.leaving, after: endings.left }) };
  }

  /** Gives what came to your code, once, and says where the person goes: to your own form if something required is missing. */
  async function handOver({ account, handle }, { name: wanted, transaction, given }) {
    const ask = asks[wanted]; if (!ask) return after; // you took it away meanwhile
    let taken = true; try { await options.onData({ account, handle, request: wanted, transaction, data: givenTo(given) }); } catch (e) { taken = false; onError(e, "onData"); }
    return taken && ask.items.every(d => d.required === false || given.has(d.name)) ? ask.after ?? after : ask.form;
  }

  const ROUTES = {
    "GET /.well-known/agent-client/client.json": (req, res) => json(res, 200, metadata),
    "GET /agent/jwks.json": (req, res) => json(res, 200, jwks),
    "GET /agent/connect-agent.js": (req, res) => reply(res, 200, BUTTON, "text/javascript; charset=utf-8", { "cache-control": "public, max-age=3600" }),
    // The page behind the link for browsers without scripts (Appendix A).
    "GET /agent/connect": async (req, res, query) => {
      if (options.connectPage) return redirect(res, options.connectPage);
      if (!await anybody(req)) return options.signIn ? redirect(res, options.signIn) : askToSignIn(req, res);
      const list = (await providers()).map(p => `<p><button name="provider" value="${inert(p.issuer)}">${inert(p.name)}</button> <small>${inert(new URL(p.issuer).host)}</small></p>`).join("");
      // The data for one task (proposal 0008): the same page, with your own form as the other way.
      const asked = Object.hasOwn(asks, query.get("data") ?? "") ? query.get("data") : undefined, hidden = asked === undefined ? "" : `<input type="hidden" name="data" value="${inert(asked)}">`;
      html(res, 200, "Connect your agent", (asked === undefined ? "" : `<p>${inert(asks[asked].task)}: your agent’s provider shows you what ${inert(name)} asks for, and you decide there what to give. Or <a href="${asks[asked].form}">fill in the form here</a>, without an agent.</p>`) + `<form method="post" action="/agent/connect">${hidden}<p>` + '<label>Your agent’s address <input name="handle" translate="no" required maxlength="320" placeholder="@name.provider.example" autocapitalize="none" autocomplete="off" spellcheck="false"></label></p>' + (door ? '<button translate="no">Connect Agent' : "<button>Continue") + '</button></form><p>An agent at any provider that speaks <span translate="no">xAgentConnect</span> works. Your provider asks you to approve the connection, on its own page.</p>' +
        (list ? `<h2>No agent yet?</h2><p>Get one at a provider you choose. You can also use any other provider.</p><form method="post" action="/agent/connect">${hidden}${list}</form>` : ""));
    },
    "POST /agent/connect": async (req, res) => {
      const f = await form(req), who = await (options.signIn ? anybody : signedIn)(req);
      if (!who) return redirect(res, options.signIn);
      allow(who);
      const chosen = f.get("provider");
      // only one of your own list: the browser does not get to name an address for this server to call
      if (chosen !== null && !offered.some(p => p.issuer === chosen)) throw refuse("unknown_provider", "That provider is not offered here. Type your agent’s address instead.");
      // The browser names one of your requests, and never what is in it.
      const wanted = options.experimental?.data ? f.get("data") : null;
      if (wanted !== null && !Object.hasOwn(asks, wanted)) throw refuse("unknown_data", "That is not something this site asks for.");
      const ask = wanted === null ? undefined : { name: wanted, request: requestOf(asks[wanted]), transaction: await options.transaction?.(req) ?? null };
      const { url, secret } = await oauth.start(f.get("handle") ?? "", who, { create: chosen ?? undefined, ask });
      redirect(res, browserUrl(url), setCookie(secret, 900));
    },
    "GET /agent/callback": async (req, res, query) => {
      const secret = secretOf(req), who = await account(req) ?? null;
      const { asked, ...value } = await oauth.finish(query, secret, who), to = asked ? await handOver(value, asked) : after;
      if (onConnected) try { await onConnected({ account: value.account, handle: value.handle, issuer: value.iss, sub: value.sub, ...(value.addressChanged ? { addressChanged: true } : {}), ...(value.changedFrom ? { changedFrom: value.changedFrom } : {}), ...(proofs ? { approvalProof: !!value.approvalKey, approvalKeyChanged: value.keyChanged } : {}) }); } catch (e) { onError(e, "onConnected"); }
      if (value.addressChanged) return html(res, 200, "Another agent has this address now", `<p>You connected <b translate="no">${inert(value.handle)}</b> here before, and another agent was behind it. ${inert(name)} treats the one you connected now as new: nothing of the one before passed to it.</p><p>If you did not change your agent or your provider yourself, somebody else may have the address now. Disconnect it.</p><form method="post" action="/agent/disconnect"><button>Disconnect</button></form><p><a href="${to}">Continue</a></p>`, setCookie("", 0));
      redirect(res, to, setCookie("", 0));
    },
    "POST /agent/disconnect": async (req, res) => { await form(req); const who = await signedIn(req), held = await connections.ofAccount(who), { revoked } = await disconnect(who);
      if (revoked || !held) return redirect(res, after);
      // It ended here. The person is the one who can look at the other side, so they are told (6.5).
      const host = new URL(held.value.iss).host;
      html(res, 200, "Disconnected here. Your provider has not confirmed yet", `<p>${inert(name)} no longer uses the connection with <b translate="no">${inert(held.value.handle)}</b>: it takes nothing more from that agent and sends it nothing.</p><p>Your agent’s provider, <b translate="no">${inert(host)}</b>, did not answer when we told it, so it may still list ${inert(name)} as connected. ${held.value.refreshedAt + 90 * 86_400_000 > Date.now() ? "We keep telling it until it confirms, or until the key of this connection runs out. " : ""}To be sure, open your provider and end the connection there too.</p><p><a href="${after}">Continue</a></p>`);
    },
    [`POST ${mcpPath}`]: async (req, res) => {
      const a = await mcp.answer({ method: "POST", headers: req.headers, body: await read(req, BIG || 64 * 1024) });
      json(res, a.status, a.value, a.headers);
    },
  };
  // For everybody alike: a playbook says what the site may start with any agent (proposal 0007).
  if (playbook) ROUTES["GET /.well-known/agent-client/playbook.json"] = (req, res) => json(res, 200, { ...playbook, client_id: clientId });
  if (retired.length) ROUTES[`GET ${RETIRED_PATH}`] = (req, res) => json(res, 200, retiredDocument(clientId, retired));
  // The exact bytes of each version, for everybody alike: a notice names their hash (proposal 0010, section 4).
  if (field) {
    for (const [path, text] of field.texts) ROUTES[`GET ${path}`] = async (req, res) => { await field.publish(); reply(res, 200, text, "application/json"); };
    Object.assign(ROUTES, appealRoutes({ field, html, form, reply, read, name }));
  }
  // Public, and the same for everybody: looking for the door tells the site nothing about a person.
  if (door) {
    ROUTES[`GET ${DOOR_PATH}`] = (req, res) => json(res, 200, door.door);
    ROUTES[`GET ${CONNECT_PATH}`] = (req, res) => redirect(res, options.connectPage ?? "/agent/connect");
  }
  if (!actions.length) delete ROUTES[`POST ${mcpPath}`];
  // The one address for what a provider tells this site. Answered before the look: the provider does not wait for your
  // code, and a failure here is yours, not its. The answer to what is not accepted is one for every reason (RFC 8935, 2.3).
  if (eventOf) ROUTES["POST /agent/events"] = async (req, res) => {
    const body = (await read(req, BIG || 16 * 1024)).toString("utf8");
    // The end of a connection is answered after it, with what stopped: a 202 would say only that the notice arrived (0003, section 6).
    let event, ack; try { event = await eventOf(req.headers["content-type"], body); if (event?.of) { if (event.notice) ack = await event.of.answer(event); else if (!await event.of.created(event.held, event.made)) event = null; } else if (event?.notice) { ack = await endings.answer(event); for (const x of standings) await x.closed(event.held.value); } }
    // Something here is out of reach: the event is not at fault, and the provider may come again (2.3).
    catch (e) { if (!e.quiet) onError(e, "events"); return json(res, 503, { error: "temporarily_unavailable" }, { "retry-after": String(e.retryAfter || 10) }); }
    if (!event) return json(res, 400, { err: "invalid_request" });
    if (ack) return reply(res, 200, ack, `application/${event.of?.on.ack ?? ACK}`);
    reply(res, 202, ""); if (event.of) return;
    try {
      const news = await inbox.rung(event.held, event.task);
      if (news) await onUpdate(news);
    } catch (e) { onError(e, "events"); }
  };
  // One step to end one of them, or all, from a form on the page of the account. No passkey, and no question why (0016, 9.2; 0014, 8).
  for (const s of standings) ROUTES[`POST /agent/${s.module}`] = async (req, res) => { const f = await form(req); await s.byForm(await signedIn(req), f); redirect(res, after); };
  const paths = new Set(Object.keys(ROUTES).map(k => k.split(" ")[1]));

  async function fail(req, res, path, e) {
    const known = e instanceof SiteKitError;
    if (!known || e.cause || e.status >= 500) onError(e.cause ?? e, `${req.method} ${path}`);
    if (res.headersSent) return res.destroy();
    const headers = { ...(known && e.retryAfter ? { "retry-after": String(e.retryAfter) } : {}), ...(e.code === "too_large" ? { connection: "close" } : {}) };
    // For the provider: something here is out of reach, and its token is not at fault (2.3).
    if (path === mcpPath) return json(res, known ? e.status : 503, { error: known ? e.code : "temporarily_unavailable" }, { "retry-after": "10", ...headers });
    const shown = known ? { status: e.status, code: e.code, message: e.message } : { status: 500, code: "error", message: "Something went wrong. Look at your connection before you try again." };
    if (page) return page(req, res, shown);
    html(res, shown.status, "That did not work", `<p>${inert(shown.message)}</p><p><a href="${after}">Back</a></p>`, headers);
  }

  async function node(req, res, next) {
    let url; try { url = new URL(req.originalUrl ?? req.url, origin); } catch { /* not ours */ }
    if (!url || !paths.has(url.pathname)) { if (next) next(); return false; }
    const path = url.pathname, method = req.method === "HEAD" ? "GET" : req.method, route = ROUTES[`${method} ${path}`];
    try {
      if (route) await route(req, res, url.searchParams);
      else reply(res, 405, "", undefined, { allow: Object.keys(ROUTES).filter(k => k.endsWith(` ${path}`)).map(k => k.split(" ")[0]).join(", ") });
    } catch (e) { try { await fail(req, res, path, e); } catch (x) { onError(x, "error page"); res.destroy(); } }
    return true;
  }

  // --- what outlives a request ----------------------------------------------------------------------------
  /** Renews the tokens and the pinned keys of connections nobody used for 7 days (8.3). Answers how many were looked at. */
  async function tick(limit = 200) {
    try { await lookAtProviders(); } catch (e) { onError(e, "providers"); }
    try { await field?.publish(); } catch (e) { onError(e, "field"); }
    try { await oauth.settle(limit); } catch (e) { onError(e, "revoke"); }
    try { await endings?.settle(limit); } catch (e) { onError(e, "onEnded"); }
    await lent.tick(limit, oauth.refresh, onError);
    const due = await store.due("connection", now(), limit);
    for (const { id, value } of due) {
      try {
        // Left behind by a sign-in that stopped half way: no account shows it, so nobody could end it.
        if ((await connections.ofAccount(value.account))?.id !== id) { await oauth.end({ id, value }); continue; }
        const held = await oauth.refresh({ id, value });
        if (held && !held.value.suspended && held.value.scopes.includes("agent:act")) await trust.keysFor(held);
      } catch (e) {
        onError(e, "tick");
        await connections.update(id, value.grant, v => ({ ...v, maintainAt: now() + 6 * HOUR }));
      }
    }
    return due.length;
  }
  function start({ every = HOUR } = {}) {
    let busy = false;
    const timer = setInterval(async () => { if (busy) return; busy = true; try { await tick(); } catch (e) { onError(e, "tick"); } finally { busy = false; } }, every);
    // The first look is at once, and one that did not answer is not left out for an hour.
    const look = () => lookAtProviders().catch(e => onError(e, "providers")), looks = offered.length ? setInterval(look, 60_000) : undefined;
    if (offered.length) look();
    // An end that a provider did not confirm is not left for an hour either.
    let asking = false; const ends = setInterval(async () => { if (asking) return; asking = true; try { await oauth.settle(); } catch (e) { onError(e, "revoke"); } try { await endings?.settle(); } catch (e) { onError(e, "onEnded"); } finally { asking = false; } }, 60_000);
    timer.unref(); looks?.unref(); ends.unref();
    return () => { clearInterval(timer); clearInterval(looks); clearInterval(ends); };
  }

  return {
    node, providers, disconnect, tick, start, clientId, ...(door ? { poppyExtension: structuredClone(door.extension) } : {}), send: inbox.send, replies: inbox.replies, ...(playbook ? { ...inbox.moves, lent: lent.of, forget: lent.forget } : {}), confirm: mcp.confirm, unsettled: mcp.unsettled, settle: mcp.settle, ...Object.fromEntries(standings.map(s => [s.module, s.page])), ...(field ? { field: { ...field.team, erase: field.erase } } : {}),
    async connection(who) {
      const v = (await connections.ofAccount(who))?.value;
      return v ? { handle: v.handle, issuer: v.iss, scopes: v.scopes.filter(s => s !== "openid"), connectedAt: v.connectedAt, version: v.version ?? "0.1", ...(v.addressChanged ? { addressChanged: true } : {}), ...(v.changedFrom ? { changedFrom: v.changedFrom } : {}), ...(proofs ? { approvalProof: !!v.approvalKey } : {}), suspended: suspendedNow(v, now()) ?? null } : null;
    },
  };
}
