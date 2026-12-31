// xAgentConnect v0.1, the provider side, to put in front of an agent product you already have. No dependencies.
// Start with README.md. Sections in brackets are those of the specification.
import { hkdfSync } from "node:crypto";
import { random, sha256 } from "./jose.mjs";
import { isHandle, normalizeHandle } from "./handle.mjs";
import { safeFetch } from "./safe-fetch.mjs";
import { ACCOUNT_KEYS, PAGE_SCRIPT, readAccountKey, readCreated, statementChallenge, verifyAssertion } from "./passkey.mjs";
import { createPages, STYLE } from "./pages.mjs";
import { createSites, refuse } from "./sites.mjs";
import { createConnections } from "./connections.mjs";
import { createOAuth } from "./oauth.mjs";
import { signUpProblems } from "./sign-up.mjs";
import { createSubjects } from "./subjects.mjs";
import { versionsFor } from "./versions.mjs";
import { createInbox } from "./inbox.mjs";
import { createActions } from "./actions.mjs";
import { createEvents } from "./events.mjs";
import { createMoves, SINGLE } from "./moves.mjs";
import { CHANGE, createChange, SUPPORTED as CHANGE_SUPPORTED } from "./change.mjs";
import { createBell } from "./bell.mjs";
import { createAsks } from "./asks.mjs";
import { createField } from "./field.mjs";
import { MAX_NOTICE } from "./hold-notice.mjs";
import { MESSAGE_1 } from "./i-json.mjs";
import { VERSION as PLAYBOOK } from "./playbook.mjs";
import { createRevocations } from "./revocation.mjs";
import { createStanding, standingProblems } from "./standing.mjs";
import { createStandingPages } from "./standing-pages.mjs";
import { createStarts, startsProblems } from "./starts.mjs";
import { createStartsPages } from "./starts-pages.mjs";
import { createAddresses } from "./addresses.mjs";
import { createClosing } from "./closing.mjs";
import { createMandates, mandateRecords } from "./mandates.mjs";
import { createHolders } from "./holders.mjs";
import { createSigning, eligibleBy, mandateProblems } from "./mandate-signing.mjs";
import { createMandatePages } from "./mandate-pages.mjs";
import { MANDATE_1 } from "./mandate-rules.mjs";
import { createDelegations, delegateProblems, delegationRecords } from "./delegations.mjs";
import { createDelegationPages } from "./delegation-pages.mjs";
import { DELEGATION_1 } from "./delegation-rules.mjs";
import { createData } from "./data.mjs";
import { createDataPages } from "./data-pages.mjs";
import { DATA } from "./data-rules.mjs";
import { createOwnKeys } from "./own-keys.mjs";
import { recoveringOf } from "./recovery.mjs";
import { challengeFor } from "./signed.mjs";
import { network } from "./network.mjs";
import { storable } from "./store.mjs";
import { createPeople, peopleProblems, peopleRecords } from "./people.mjs";

export { createKeyRing } from "./keys.mjs";
export { createMemoryStore, createPostgresStore, checkStore, POSTGRES_SCHEMA } from "./store.mjs";
export { safeFetch, isPublicAddress } from "./safe-fetch.mjs";
export { normalizeHandle } from "./handle.mjs";
export { toolHash } from "./catalogue.mjs";
export { definitionHash } from "./mandate-signing.mjs";
export { createPeople } from "./people.mjs";

const SECURITY = { "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "same-origin" };
/** Modules of v0.2, all off unless you ask for them: proposals 0001, 0004 and 0003, the check time of 0006, 0007 (playbook), 0009 (bell), 0010 (field) and 0011 (messageProofs), and the drafts for v0.3: 0017 (providerChange), 0015 (people) and 0008 (data). */
const EXPERIMENTS = ["approvalProofs", "receipts", "revocationNotices", "checkTime", "playbook", "bell", "field", "messageProofs", "providerChange", "people", "data"];
/** Where a provider with experimental.field lists the keys that it signed with before. */
const RETIRED_PATH = "/.well-known/agent-retired-keys.json";
const isFunction = v => typeof v === "function";

// The body of a node:http request, touched only when somebody reads it. Given req itself, Node 26 starts reading it as
// soon as the Request exists, and then whoever comes after next() cannot read it.
function unreadBody(req) {
  let chunks;
  return new ReadableStream({
    async pull(to) { const { done, value } = await (chunks ??= req.iterator({ destroyOnReturn: false })).next(); if (done) to.close(); else to.enqueue(value); },
    async cancel() { await chunks?.return(); },
  }, { highWaterMark: 0 });
}

/** Every problem with the configuration at once, in words. */
function problems(o) {
  const list = [], need = (ok, what) => { if (!ok) list.push(what); };
  let issuer; try { issuer = new URL(o.issuer); } catch { /* reported below */ }
  need(issuer?.protocol === "https:" && issuer.origin === o.issuer, "issuer: an https origin without a path or a final slash, for example https://agents.example");
  need(typeof o.name === "string" && o.name.trim(), "name: what people call your service");
  need(["get", "create", "replace", "take", "list", "due", "count"].every(k => isFunction(o.store?.[k])), "store: the seven functions of src/store.mjs");
  need(["current", "jwks", "endorsements"].every(k => isFunction(o.keys?.[k])), "keys: createKeyRing(...) or an object like it");
  need(typeof o.pairwiseSecret === "string" && Buffer.byteLength(o.pairwiseSecret) >= 32, "pairwiseSecret: at least 32 random characters, which must never change");
  need(isFunction(o.registrableDomain), "registrableDomain: a function from a host to its registrable domain by the Public Suffix List, for example getDomain of the package tldts");
  need(["byHandle", "byId", "ofOwner"].every(k => isFunction(o.agents?.[k])), "agents: byHandle, byId and ofOwner");
  need(["owner", "signInUrl", "passkeys"].every(k => isFunction(o.auth?.[k])), "auth: owner, signInUrl and passkeys");
  need(o.experimental === undefined || (o.experimental !== null && typeof o.experimental === "object" && Object.entries(o.experimental).every(([k, v]) => EXPERIMENTS.includes(k) && typeof v === "boolean")), `experimental: true or false for ${EXPERIMENTS.join(", ")}`);
  need(o.contact === undefined || (Array.isArray(o.contact) && o.contact.length >= 1 && o.contact.length <= 3 && o.contact.every(v => /^mailto:[^\s@?]+@[^\s@?]+$/.test(v) || (/^https:\/\//.test(v) && URL.canParse(v)))), "contact: 1 to 3 addresses, each mailto: or https:, that a person of yours reads");
  need(o.handleDomains === undefined || Array.isArray(o.handleDomains), "handleDomains: a list of domains");
  // Safe unless you say otherwise: a server that forgot to set NODE_ENV is still a real one.
  const trying = o.development === true && process.env.NODE_ENV !== "production", only = "only with development: true, and never in production";
  need(!o.local || trying, `local: ${only}`);
  need(o.store?.durable !== false || trying, `store: the memory store loses everything on a restart, so ${only}`);
  need(!o.reuseAddresses || trying, `reuseAddresses: ${only}. An address is given out once (proposal 0013, section 6)`);
  if (o.local?.browserOrigin !== undefined) need(/^http:\/\/(127\.0\.0\.1|([a-z0-9-]+\.)*localhost)(:\d+)?$/.test(o.local.browserOrigin), "local.browserOrigin: an http origin of this machine");
  for (const [from, to] of Object.entries(o.local?.origins ?? {})) {
    let a, b; try { a = new URL(from); b = new URL(to); } catch { /* reported */ }
    need(a?.protocol === "https:" && b?.protocol === "http:" && /^(127\.0\.0\.1|([a-z0-9-]+\.)*localhost)$/.test(b.hostname), `local.origins: ${from} must be an https origin that points to this machine`);
  }
  if (o.standing) list.push(...standingProblems(o.standing));
  if (o.starts !== undefined) { list.push(...startsProblems(o.starts)); need(!o.inboxOnly, "starts: an inbox-only provider has no actions to ask for"); }
  // Version 0.3. Each module asks for the older ones that it stands on (0016, section 4; 0014, section 4).
  const on = (what, names) => { const off = names.filter(k => o.experimental?.[k] !== true); need(!off.length, `${what}: turn on experimental ${off.join(", ")} too`); need(!o.inboxOnly, `${what}: an inbox-only provider has no actions`); };
  if (o.mandates !== undefined) { list.push(...mandateProblems(o.mandates)); on("mandates", ["approvalProofs", "receipts", "revocationNotices", "bell", "field"]); }
  if (o.delegates !== undefined) { list.push(...delegateProblems(o.delegates)); on("delegates", ["approvalProofs", "receipts", "revocationNotices", "bell"]); }
  need(o.auth?.recovering === undefined || isFunction(o.auth.recovering), "auth.recovering: a function that says whether an account is being recovered");
  if (o.signUp !== undefined) { list.push(...signUpProblems(o.signUp, issuer && (Array.isArray(o.handleDomains) ? o.handleDomains : [issuer.hostname]))); need(!o.reuseAddresses, "signUp: not together with reuseAddresses, because an address that had a holder is never given to somebody else"); }
  if (o.experimental?.people) list.push(...peopleProblems(o.people)); else need(o.people === undefined, "people: only with experimental.people");
  need(o.timestamp === undefined || isFunction(o.timestamp) || (typeof o.timestamp === "string" && /^https?:\/\//.test(o.timestamp) && URL.canParse(o.timestamp)), "timestamp: the URL of a time-stamp authority (RFC 3161), or a function that sends it a request");
  need(o.recordDays === undefined || (Number.isInteger(o.recordDays) && o.recordDays >= 30 && o.recordDays <= 3650), "recordDays: 30 to 3650 days");
  return list;
}

/**
 * options: see "The interfaces" in README.md. Answers:
 *   fetch(request, { ip })  a web Request to a Response, or null if the address is not one of the protocol's
 *   node(req, res, next)    the same for node:http and Express
 *   tick(), start()         the work that outlives a request
 *   connections, messages, actions, eraseOwner   what your product calls
 */
export function createProvider(options) {
  const wrong = problems(options);
  if (wrong.length) throw new Error(`The provider is not configured:\n${wrong.map(w => `  - ${w}`).join("\n")}`);
  const { issuer, name, keys, registrableDomain, auth, inboxOnly = false, now = Date.now, local, onEvent, onError = (e, where) => console.error(`[xagentconnect] ${where}: ${e.message}`), draft } = options;
  // Whatever a site writes can be kept, also in a store that refuses some characters.
  const s = options.store, readable = id => !id.includes("\0");
  const store = { get: async (kind, id) => readable(id) ? s.get(kind, id) : null, take: async (kind, id) => readable(id) ? s.take(kind, id) : null, create: (kind, id, value, o) => s.create(kind, id, storable(value), o), replace: (kind, id, version, value, o) => s.replace(kind, id, version, storable(value), o),
    list: (...a) => s.list(...a), due: (...a) => s.due(...a), count: (...a) => s.count(...a) };
  const experimental = { ...options.experimental, ...(options.inboxOnly ? { approvalProofs: false, receipts: false, playbook: false, field: false } : {}) };
  const path = "/connections", host = new URL(issuer).hostname;
  const limits = { perConnection: 20, perDomain: 1200, perOwner: 100, polls: 120, signUpNames: 10, signUps: 10, ...options.limits };
  const derive = use => Buffer.from(hkdfSync("sha256", options.pairwiseSecret, "", `xagentconnect ${use}`, 32));
  const formKey = derive("forms").toString("base64url");
  const domains = new Set((options.handleDomains ?? [host]).map(d => d.toLowerCase()));

  // Handles outside your own domains are served only while your code says that the proof of control still holds (3.3).
  const mayServe = async agent => {
    if (!agent) return null;
    if (!isHandle(agent.handle)) throw new Error(`agents: "${agent.handle}" is not a normalized handle`);
    const h = normalizeHandle(agent.handle).host, parent = h.slice(h.indexOf(".") + 1);
    if (!domains.has(h) && (agent.handle.includes("@") || !domains.has(parent)) && !(options.domainProven && await options.domainProven(agent) === true)) return null;
    return await addresses.serves(agent) ? agent : null; // an address is given out once (0013, section 6)
  };
  const agents = { byHandle: async h => { const a = await mayServe(await options.agents.byHandle(h)); return a?.handle === h ? a : null; }, byId: async id => mayServe(await options.agents.byId(id)), ofOwner: id => options.agents.ofOwner(id) };

  const limit = async (key, max, windowMs = 60_000) => await store.count(key, windowMs) <= max;
  /** By address: each network, and ten times as much for the /48 that somebody with many of them may hold. */
  const limitVisitor = async (name, ip, max, windowMs) => { const near = network(ip), wide = near.includes(":") && network(ip, 48); return await limit(`${name}:${near}`, max, windowMs) && (!wide || await limit(`${name}:${wide}`, max * 10, windowMs)); };
  const events = createEvents({ store, now, issuer, path, limit, onEvent, onError }), { emit } = events;

  // Only for tests on one machine: some https origins live at a port of this one.
  const map = local && { of: u => local.origins?.[new URL(u).origin], browser: u => { const t = map.of(u), x = new URL(u); return t ? new URL(t).origin + x.pathname + x.search : u; } };
  const fetcher = async (url, init = {}) => {
    if (!map?.of(url)) return (options.fetch ?? safeFetch)(url, init);
    const { timeout = 10_000, limit: max = 256 * 1024, onText, ...rest } = init, res = await fetch(map.browser(url), { redirect: "manual", signal: AbortSignal.timeout(timeout), ...rest });
    const pieces = []; let size = 0; const decoder = new TextDecoder();
    for await (const c of res.body ?? []) { if ((size += c.length) > max) throw Object.assign(new Error("too large"), { code: "too_large" }); const piece = decoder.decode(c, { stream: true }); pieces.push(piece); if (onText?.(piece, res.headers)) break; }
    const text = pieces.join(""); let json; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, text, json, size };
  };

  const pageOrigin = local?.browserOrigin ?? issuer, rpId = auth.rpId ?? new URL(pageOrigin).hostname;
  const respond = {
    json: (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { ...SECURITY, "content-type": "application/json", ...headers } }),
    empty: (status, headers = {}) => new Response(null, { status, headers: { ...SECURITY, ...headers } }),
    redirect: location => new Response(null, { status: 303, headers: { ...SECURITY, location } }),
    page: (html, status = 200, formTo = []) => new Response(html, { status, headers: { ...SECURITY, "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'none'; style-src 'self'; script-src 'self'; form-action ${["'self'", ...formTo].join(" ")}; frame-ancestors 'none'; base-uri 'none'` } }),
    file: (text, type) => new Response(text, { headers: { ...SECURITY, "content-type": type, "cache-control": "public, max-age=3600" } }),
    async body(request, max) {
      const chunks = []; let size = 0;
      for await (const c of request.body ?? []) { if ((size += c.length) > max) throw refuse(413, "The request is too large."); chunks.push(c); }
      return Buffer.concat(chunks).toString("utf8");
    },
    async form(request) {
      if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get("content-type") ?? "")) throw refuse(415, "A form is expected.");
      return respond.body(request, 128 * 1024);
    },
  };

  // --- the passkey for one decision, with a challenge that works once (6.3, 7.2, 8.2 rule 5) ----------
  const content = (owner, purpose, binding) => sha256(JSON.stringify([owner.id, sha256(owner.session), purpose, binding]));
  const ask = (challenge, credentials) => ({ challenge, rpId, userVerification: "required", timeout: 5 * 60_000, allowCredentials: credentials.map(c => ({ type: "public-key", id: c.id, ...(c.transports ? { transports: c.transports } : {}) })) });
  /** Uses the challenge up. It must have been made for this person, session, purpose and content. */
  async function spend(owner, purpose, binding, raw) {
    let challenge; try { challenge = JSON.parse(Buffer.from(JSON.parse(raw).clientDataJSON, "base64url")).challenge; } catch { throw refuse(403, "Your passkey is needed for this."); }
    const held = await store.take("challenge", sha256(String(challenge)));
    if (held?.content !== content(owner, purpose, binding)) throw refuse(403, "That confirmation is too old, or it was for something else. Nothing was done.");
    return { held, challenge };
  }
  const verify = {
    /** more: kept with the challenge, for check() to answer. */
    async options(owner, purpose, binding, more) {
      const credentials = await auth.passkeys(owner.id), challenge = random();
      if (!credentials.length) throw refuse(403, "Your account has no passkey yet. Add one, then try again.");
      await store.create("challenge", sha256(challenge), { ...more, content: content(owner, purpose, binding) }, { expiresAt: now() + 5 * 60_000 });
      return ask(challenge, credentials);
    },
    /** The passkey of one site signs the statement itself (proposal 0001, 6.2). What it stands for is kept with the challenge. */
    async statement(owner, purpose, binding, key, bytes, more, kind = "approval") {
      const challenge = kind === "approval" ? statementChallenge(bytes) : challengeFor(kind, bytes);
      await store.create("challenge", sha256(challenge), { ...more, content: content(owner, purpose, binding), statement: bytes.toString("base64url") }, { expiresAt: now() + 5 * 60_000 });
      return ask(challenge, [{ id: key.credential_id }]);
    },
    async createOptions(owner, binding, user) {
      const challenge = random();
      await store.create("challenge", sha256(challenge), { content: content(owner, "site passkey", binding) }, { expiresAt: now() + 5 * 60_000 });
      // A user handle for each connection: an authenticator keeps one passkey for each pair of RP ID and user handle.
      return { challenge, rp: { id: rpId, name }, user: { id: sha256(`${formKey}\nsite passkey\n${user.of}`), name: user.name, displayName: user.name }, pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { userVerification: "required", residentKey: "discouraged" }, attestation: "none", timeout: 5 * 60_000 };
    },
    async created(owner, binding, raw) {
      const { challenge } = await spend(owner, "site passkey", binding, raw);
      try { return { rp_id: rpId, origin: pageOrigin, ...readCreated(raw, { challenge, origin: pageOrigin, rpId }) }; } catch (e) { throw refuse(403, `Nothing was done: ${e.message}.`); }
    },
    /** The first passkey of an account that does not exist yet (6.6). The person is only known by this browser. */
    async accountOptions(browser, binding, handle) {
      const challenge = random(), userHandle = random();
      await store.create("challenge", sha256(challenge), { content: content({ id: "", session: browser }, "sign up", binding), userHandle }, { expiresAt: now() + 5 * 60_000 });
      return { challenge, rp: { id: rpId, name }, user: { id: userHandle, name: handle, displayName: handle }, pubKeyCredParams: Object.keys(ACCOUNT_KEYS).map(Number).sort((a, b) => b - a).map(alg => ({ type: "public-key", alg })),
        authenticatorSelection: { userVerification: "required", residentKey: "required" }, attestation: "none", timeout: 5 * 60_000 };
    },
    async account(browser, binding, raw) {
      const { held, challenge } = await spend({ id: "", session: browser }, "sign up", binding, raw);
      try { return { ...readAccountKey(raw, { challenge, origin: pageOrigin, rpId }), userHandle: held.userHandle }; } catch (e) { throw refuse(403, `Nothing was done: ${e.message}.`); }
    },
    /** A site's passkey made for this address of the provider, still usable. */
    siteKeyFits: key => !!key && key.rp_id === rpId && key.origin === pageOrigin,
    /** siteKey: the decision needs the passkey of that site, and no other one of the account will do. Answers what was kept with the challenge. */
    async check(owner, purpose, binding, assertion, siteKey) {
      const { held, challenge } = await spend(owner, purpose, binding, assertion);
      const credentials = siteKey ? [{ id: siteKey.credential_id, publicKey: siteKey.jwk }] : await auth.passkeys(owner.id);
      try { verifyAssertion(assertion, { challenge, origin: pageOrigin, rpId, credentials, now: now() }); }
      catch (e) { throw refuse(403, `Nothing was done: ${e.message}.`); }
      return held;
    },
  };
  const csrf = owner => sha256(`${formKey}\n${owner.id}\n${owner.session}`);

  const inboxUrl = handle => `${issuer}/agents/${handle}/a2a`;
  const resourceMetadata = handle => `${issuer}/.well-known/oauth-protected-resource/agents/${handle}/a2a`;
  const pages = createPages({ name, stylesheet: options.stylesheet, path, registrableDomain });
  const connections = createConnections({ store, now, agents, emit, ending: { prepare: (...a) => revocations.prepare(...a) }, mark: (...a) => subjects.keep(...a), ended: async (id, c) => { for (const m of made) await m.connectionEnded(id, c).catch(e => onError(e, "connection")); } });
  const sites = createSites({ store, fetch: fetcher, now, limit, onError, issuer, registrableDomain, blocked: options.blocked ?? (() => false) });
  const versions = versionsFor({ ...experimental, standing: !!options.standing, starts: !!options.starts, mandates: !!options.mandates, delegates: !!options.delegates }), subjects = createSubjects({ store, subjectKey: derive("sub"), connections });
  const addresses = createAddresses({ store, now, key: derive("addresses"), domains, agents: options.agents, proven: options.domainProven, enforced: (versions.includes("0.2") || !!options.signUp || !!experimental.people) && !options.reuseAddresses, onError });
  // The data for one task (proposal 0008). What it hands out goes through the consent screen: nothing of it is among the calls below.
  const details = createData({ store, now, path, key: derive("data"), respond, recordDays: options.recordDays, pages: createDataPages({ path, pages }) }), data = experimental.data ? details : undefined;
  const peopleKept = peopleRecords(store);
  const signUp = options.signUp && { ...options.signUp, hosts: [host, ...domains], secure: pageOrigin.startsWith("https:") };
  const base = { path, data, signUp, addresses, store, issuer, name, now, keys, sites, connections, agents, auth, pages, respond, limit, limitVisitor, limits, inboxUrl, resourceMetadata, inboxOnly, local: map, verify, emit, csrf, onError, draft,
    subjects, versions, fetch: fetcher, experimental, replyDays: 14, keepDays: options.keepDays ?? 30, allowTool: options.allowTool ?? (() => true) };
  // Standing permissions (proposal 0002) exist only when they are asked for. Without them nothing below changes.
  const bell = experimental.bell ? createBell(base) : undefined;
  Object.assign(base, { bell });
  const standing = options.standing && createStanding({ ...base, deliveryKey: derive("standing replies"), rpId, origin: pageOrigin }, options.standing);
  const standingPages = standing && createStandingPages({ path, now, pages, respond, standing, connections, csrf, topics: options.standing.topics });
  Object.assign(base, { standing });
  const moves = experimental.playbook ? createMoves(base) : undefined, asks = moves && createAsks({ ...base, moves });
  const field = experimental.field ? createField(base) : undefined;
  const starts = options.starts && createStarts({ ...base, field, key: derive("starts"), actions: new Proxy({}, { get: (_, k) => actions[k] }) }, options.starts), startsPages = starts && createStartsPages({ ...base, starts });
  const actions = createActions({ ...base, moves, asks, field, starts, recordDays: options.recordDays, timestamp: options.timestamp, listRead: options.mandates || options.delegates ? async (id, c, read) => { for (const m of [mandates, delegations]) await m?.compare(id, c, read); } : undefined });
  // Version 0.3, only when it is asked for: mandates (proposal 0016) and delegated approvers (0014).
  const recovering = recoveringOf(base), later = { ...base, field, engine: actions.engine, recovering, ownKeys: createOwnKeys(base), localOrigin: pageOrigin === issuer ? undefined : pageOrigin };
  const mandates = options.mandates && createMandates({ ...later, eligible: eligibleBy(options.mandates.tools) }, options.mandates);
  const holders = mandates && createHolders({ ...later, mandates }, options.mandates), signing = mandates && createSigning({ ...later, mandates, holders }, options.mandates), mandatePages = mandates && createMandatePages({ ...later, mandates, holders, signing });
  const delegations = options.delegates && createDelegations(later, options.delegates), delegationPages = delegations && createDelegationPages({ ...later, delegations });
  // One that is off has no screens, no address and no use. What it made may still be on at a site, so its ends go on: told, repeated and written down.
  const made = [mandates || createMandates({ ...later, eligible: () => false }, { off: true }), delegations || createDelegations(later, { off: true })];
  // What the modules for 0.3 keep about a person can be taken along and deleted also after one of them was turned off.
  const kept = { mandates: mandateRecords(base), delegations: delegationRecords(base), details, people: peopleKept, peopleOn: !!experimental.people };
  const closing = createClosing({ ...base, actions, asks, field, starts, inbox: { answered: (...a) => inbox.answered(...a) }, revocations: { list: (...a) => revocations.list(...a) }, later: () => ({ mandates, delegations }), kept }); Object.assign(base, { closing });
  /** What a notice of 0003 asks about: the calls that the owner approved, and those of the modules of 0.3. */
  async function approvalsOf(...of) {
    const own = await actions.approvalsOf(...of), more = (await Promise.all(made.map(m => m.sentOf(...of)))).flat(); if (!more.length) return own;
    const all = [...own.asked, ...more].sort((a, b) => b.at - a.at); return { cut: own.cut || all.length > 50, asked: all.slice(0, 50) };
  }
  // Changing provider (proposal 0017, a draft for a later version). Without it nothing here changes.
  const change = experimental.providerChange ? createChange(base) : undefined; Object.assign(base, { change });
  const oauth = createOAuth(base), inbox = createInbox({ ...base, ...(moves ? { siteMoves: actions.siteMoves, siteAsked: actions.siteAsked, lentOf: asks.lentOf } : {}) }), revocations = createRevocations({ ...base, approvalsOf, shownUntil: async (...of) => Math.max(0, ...await Promise.all(made.map(m => m.shownUntil(...of)))) });

  // People who write to each other (proposal 0015) exist only when they are asked for. Without them nothing below changes.
  const people = experimental.people ? createPeople({ ...options.people, issuer, name, store, keys, agents: { byHandle: agents.byHandle, byId: agents.byId }, registrableDomain, domains: [...domains], fetch: fetcher, now, onError }) : undefined;

  const metadata = () => ({ issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, revocation_endpoint: `${issuer}/revoke`, jwks_uri: `${issuer}/jwks.json`,
    ...(signUp ? { prompt_values_supported: ["create", "consent"] } : {}), response_types_supported: ["code"], response_modes_supported: ["query"], grant_types_supported: ["authorization_code", "refresh_token"], subject_types_supported: ["pairwise"],
    scopes_supported: ["openid", "agent:inbox", ...(inboxOnly ? [] : ["agent:act"])], claims_supported: ["iss", "sub", "aud", "exp", "iat", "nonce", "agent_handle", ...(versions.includes("0.2") ? ["agent_profile_version"] : [])], code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true, request_uri_parameter_supported: false,
    token_endpoint_auth_methods_supported: ["private_key_jwt", "none"], token_endpoint_auth_signing_alg_values_supported: ["ES256"],
    revocation_endpoint_auth_methods_supported: ["private_key_jwt", "none"], revocation_endpoint_auth_signing_alg_values_supported: ["ES256"],
    // OpenID Connect Discovery asks for RS256 in this list. Sites must register ES256 (section 5), so it is never used.
    id_token_signing_alg_values_supported: ["ES256", "RS256"], agent_profile_versions_supported: versions, ...(standing ? { agent_standing_replies_supported: true } : {}),
    ...(keys.endorsements().length ? { agent_key_endorsements: keys.endorsements() } : {}),
    // Modules of v0.2: optional members, which a v0.1 site ignores (2.1).
    ...(experimental.approvalProofs ? { agent_approval_proofs_supported: ["webauthn-1"] } : {}), ...(experimental.receipts ? { agent_execution_receipts_supported: ["execution-1"] } : {}), ...(experimental.revocationNotices ? { agent_revocation_notices_supported: true } : {}), ...(delegations ? { agent_delegates_supported: [DELEGATION_1] } : {}), ...(mandates ? { agent_mandates_supported: [MANDATE_1], agent_mandate_endpoint: `${issuer}/mandates` } : {}), ...(moves ? { agent_playbook_versions_supported: [PLAYBOOK], [SINGLE]: true } : {}), ...(data ? { authorization_details_types_supported: [DATA], pushed_authorization_request_endpoint: `${issuer}/par` } : {}), ...(bell ? { agent_bell_supported: true } : {}), ...(change ? { [CHANGE_SUPPORTED]: [CHANGE] } : {}),
    ...(experimental.messageProofs ? { agent_message_proofs_supported: [MESSAGE_1] } : {}), ...(field && options.contact ? { agent_contact: options.contact } : {}), ...(field ? { agent_decisions_url: `${issuer}/decisions` } : {}), ...(field && retired().length ? { agent_retired_keys_url: `${issuer}${RETIRED_PATH}` } : {}), ...(people?.metadata ?? {}) });
  /** The keys that this provider signed with before (0004, section 6.1, for the provider's side). A key ring of your own may leave it out. */
  const retired = () => keys.retired?.() ?? [];

  const card = handle => ({ name: handle, description: "Agent inbox", version: "1", supportedInterfaces: [{ url: inboxUrl(handle), protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { streaming: false, pushNotifications: false }, securitySchemes: { oauth: { httpAuthSecurityScheme: { scheme: "Bearer" } } }, securityRequirements: [{ schemes: { oauth: { list: [] } } }],
    defaultInputModes: ["text/plain"], defaultOutputModes: ["text/plain"], skills: [{ id: "inbox", name: "Inbox", description: "Accepts messages for the owner", tags: ["inbox"] }] });

  const CORS = { "access-control-allow-origin": "*" };
  /** An agent that can be found now, or null. Unknown, switched off and unproven all look the same (4.4). */
  const found = async handle => { if (!isHandle(handle)) return null; const a = await agents.byHandle(handle); return a && a.discoverable !== false ? a : null; };

  async function webfinger(url, ip) {
    if (!await limitVisitor("webfinger", ip, 60)) return respond.empty(429, { ...CORS, "retry-after": "60" });
    const resource = url.searchParams.getAll("resource");
    if (resource.length !== 1) return respond.empty(400, CORS);
    const handle = /^acct:(.+)$/.exec(resource[0])?.[1] ?? /^https:\/\/([^/]+)$/.exec(resource[0])?.[1];
    let wanted; try { wanted = normalizeHandle(handle).resource === resource[0]; } catch { wanted = false; }
    const agent = wanted && await found(handle);
    if (!agent) return respond.empty(404, CORS);
    return respond.json({ subject: resource[0], links: [{ rel: options.issuerRelation ?? "http://openid.net/specs/connect/1.0/issuer", href: issuer },
      { rel: "urn:agent-handle:rel:agent-card", href: `${issuer}/agents/${agent.handle}/agent-card.json` }] }, 200, { ...CORS, "content-type": "application/jrd+json" });
  }

  async function route(request, ip) {
    const url = new URL(request.url), p = url.pathname, get = request.method === "GET" || request.method === "HEAD", post = request.method === "POST";
    const wrongMethod = allow => respond.empty(405, { allow });
    if (p === "/.well-known/webfinger") return get ? webfinger(url, ip) : wrongMethod("GET");
    if (p === "/.well-known/openid-configuration") return get ? respond.json(metadata(), 200, { ...CORS, "cache-control": "public, max-age=300" }) : wrongMethod("GET");
    if (p === "/jwks.json") return get ? respond.json({ keys: keys.jwks() }, 200, { ...CORS, "cache-control": "public, max-age=300" }) : wrongMethod("GET");
    const forPeople = await people?.fetch(request); if (forPeople) return forPeople;
    const agentPath = /^(\/\.well-known\/oauth-protected-resource)?\/agents\/([^/]+)\/(a2a|agent-card\.json)$/.exec(p);
    if (agentPath) {
      let handle; try { handle = decodeURIComponent(agentPath[2]); } catch { return respond.empty(404); }
      if (agentPath[3] === "a2a" && !agentPath[1]) return post ? inbox.rpc(request, handle) : wrongMethod("POST");
      if (!get || (agentPath[1] && agentPath[3] !== "a2a")) return respond.empty(404);
      if (!await limitVisitor("card", ip, 120)) return respond.empty(429, { "retry-after": "60" }); // these addresses tell whether a handle exists, as WebFinger does
      const agent = await found(handle);
      return !agent ? respond.empty(404) : respond.json(agentPath[1] ? { resource: inboxUrl(handle), authorization_servers: [issuer], scopes_supported: ["agent:inbox"], bearer_methods_supported: ["header"] } : card(handle));
    }
    if (p === RETIRED_PATH && field) return !get ? wrongMethod("GET") : retired().length ? respond.json({ issuer, retired_keys: retired() }, 200, { ...CORS, "cache-control": "public, max-age=300" }) : respond.empty(404);
    // Where an arbiter brings its decision (0010, section 7.2). One answer for all that does not count.
    if (p === "/decisions" && field) {
      if (!post) return wrongMethod("POST"); if (!await limitVisitor("decision", ip, 60)) return respond.empty(429, { "retry-after": "60" });
      if (!/^application\/jwt\b/i.test(request.headers.get("content-type") ?? "")) return respond.empty(415);
      return await field.deliver((await respond.body(request, MAX_NOTICE)).trim()) ? respond.empty(202) : respond.json({ error: "invalid_request" }, 400);
    }
    const holder = mandates && /^\/mandates\/(holders|status|uses)$/.exec(p); if (holder) return holders.route(request, holder[1], ip);
    if (p === "/par" && data) return post ? oauth.push(request, ip) : wrongMethod("POST");
    if (p === "/token") return post ? oauth.token(request, ip) : wrongMethod("POST");
    if (p === "/revoke") return post ? oauth.revoke(request, ip) : wrongMethod("POST");
    if (p === "/authorize") return get || post ? oauth.authorize(request, url) : wrongMethod("GET, POST");
    if (p !== path && !p.startsWith(`${path}/`)) return null;

    // --- the owner's pages ---
    if (get && p === `${path}/style.css`) return respond.file(STYLE, "text/css; charset=utf-8");
    if (get && p === `${path}/passkey.js`) return respond.file(PAGE_SCRIPT, "text/javascript; charset=utf-8");
    if (post && request.headers.get("origin") !== pageOrigin) throw refuse(403, "That form came from another site. Nothing was done.");
    // Somebody without an account (6.6): no session, but the same rule about where the form comes from.
    if (post && signUp && p === `${path}/sign-up`) return oauth.signUp.start(request, new URLSearchParams(await respond.form(request)), ip);
    if (post && signUp && p === `${path}/sign-up/create`) return oauth.signUp.create(request, new URLSearchParams(await respond.form(request)), ip);
    if (post && signUp && data && p === `${path}/sign-up/data`) return oauth.signUp.dataStep(request, new URLSearchParams(await respond.form(request)));
    const owner = await auth.owner(request);
    if (!owner) return get ? respond.redirect(await auth.signInUrl(p + url.search)) : respond.empty(401);
    if (typeof owner.id !== "string" || typeof owner.session !== "string") throw new Error("auth.owner must answer { id, session }");
    const [, kind, id, what] = p.slice(path.length).split("/"), form = post ? new URLSearchParams(await respond.form(request)) : null;
    const own = () => { if (form.get("csrf") !== csrf(owner)) throw refuse(403, "That page was too old. Open it again."); };
    if (get && !kind) return respond.page(pages.home({ agents: await agents.ofOwner(owner.id), connections: await connections.list(owner.id), messages: await inbox.list(owner.id), proposals: inboxOnly ? [] : await actions.list(owner.id), ended: experimental.revocationNotices ? await revocations.list(owner.id) : undefined, csrf: csrf(owner), standing: !!standing, asks: moves ? await asks.list(owner.id) : undefined, holds: !!field, starts: !!starts, mandates: !!mandates, delegates: !!delegations, details: !!data, needs: [...await mandatePages?.needs(owner.id) ?? [], ...await delegationPages?.needs(owner.id) ?? []], closes: await closing.at() }));
    if (kind === "data" && data) {
      if (get && !id) return data.page(owner, csrf(owner));
      if (post && id && what === "delete") { own(); await data.forget(owner.id, id); return respond.redirect(`${path}/data`); }
    }
    if (kind === "consent" && id === "data" && !what && post && data) return oauth.dataStep(owner, form);
    if (kind === "export" && !id) return get ? closing.page(owner) : closing.download(owner, form, respond.redirect(`${path}/`));
    if (post && kind === "consent" && !id) return oauth.consent(owner, form);
    if (post && kind === "consent" && id === "passkey" && !what) return oauth.sitePasskey(owner, form);
    if (get && kind === "proposals" && id && what === "record" && !inboxOnly) return respond.json(await actions.record(owner.id, id), 200, { "content-disposition": 'attachment; filename="action-record.json"' });
    if ((kind === "leave" || kind === "arrive") && change) return change.route(owner, kind, id, what, form);
    if (kind === "starts" && starts) return startsPages(owner, id, what, form);
    if (kind === "mandates" && mandates) return mandatePages.route(owner, id, what, form);
    if (["delegations", "delegated"].includes(kind) && delegations) return delegationPages.route(owner, kind, id, what, form);
    if (kind === "standing" && standing) return standingPages(owner, id, what, form);
    if (kind === "playbook" && id && moves) {
      if (get && !what) return moves.page(owner, id);
      if (post && !what) return moves.allow(owner, id, form);
      if (post && what === "review") { own(); return moves.review(owner, id, form); }
      if (post && what === "stop") { own(); await actions.stopSite(owner.id, id, form.get("m") ?? undefined); return respond.redirect(`${path}/playbook/${id}`); }
    }
    if (kind === "asks" && id && asks) {
      if (get && !what) return asks.page(owner, id);
      if (post && !what) return asks.give(owner, id, form);
      if (post && what === "review") { own(); return asks.review(owner, id, form); }
      if (post && what === "decline") { own(); return asks.decline(owner, id); }
    }
    if (get && kind === "holds" && !id && field) return field.page(owner);
    if (kind === "holds" && id && what === "file" && field) return get ? field.filePage(owner, id) : field.file(owner, id, form);
    if (kind === "messages" && id) {
      if (get && what === "proof" && experimental.messageProofs) return respond.json(await inbox.proof(owner.id, id), 200, { "content-disposition": 'attachment; filename="signed-message.json"' });
      if (get && !what) return inbox.page(owner, id);
      if (post && what === "review") { own(); return inbox.review(owner, id, form); }
      if (post && what === "draft") { own(); return inbox.suggest(owner, id); }
      if (post && what === "send") return inbox.sendReply(owner, id, form);
    }
    if (kind === "proposals" && id && !what && !inboxOnly) return get ? actions.page(owner, id) : actions.decide(owner, id, form);
    if (post && kind === "connections" && what === "end") { own(); await endMine(owner.id, id); return respond.redirect(`${path}/`); }
    throw refuse(404, "There is nothing at this address.");
  }
  const endMine = async (ownerId, id) => { const c = (await connections.get(id))?.value; return c?.ownerId === ownerId ? connections.end(id, "owner") : false; };

  async function handle(request, { ip = "unknown" } = {}) {
    try { return await route(request, ip); }
    catch (e) {
      if (!e.expected) onError(e, new URL(request.url).pathname);
      const person = new URL(request.url).pathname === "/authorize" || new URL(request.url).pathname.startsWith(path);
      const status = e.expected ? e.status : 500, text = e.expected ? e.message : "Something failed on our side. Try again in a moment.";
      return person ? respond.page(pages.problem(e.expected ? "That did not work" : "Something failed", text, e.again), status) : respond.json({ error: e.expected ? "invalid_request" : "server_error" }, status);
    }
  }

  /** For node:http and Express. Mount it before any body parser. ip: options.clientIp(req), or the address of the connection. */
  async function node(req, res, next) {
    let answer;
    try {
      const init = { method: req.method, headers: Object.entries(req.headers).flatMap(([k, v]) => k.startsWith(":") ? [] : [].concat(v).map(x => [k, x])) };
      if (!["GET", "HEAD"].includes(req.method)) Object.assign(init, { body: unreadBody(req), duplex: "half" });
      answer = await handle(new Request(issuer + (req.originalUrl ?? req.url), init), { ip: options.clientIp?.(req) ?? req.socket.remoteAddress });
    } catch { answer = respond.empty(400); }
    if (!answer) { if (next) return next(); answer = respond.empty(404); }
    const cookies = answer.headers.getSetCookie(); // each one is a header of its own
    res.writeHead(answer.status, { ...Object.fromEntries(answer.headers), ...(cookies.length ? { "set-cookie": cookies } : {}) });
    res.end(req.method === "HEAD" ? undefined : Buffer.from(await answer.arrayBuffer()));
    if (!req.complete) req.resume(); // what is left of a body nobody read
  }

  return {
    /** The kit's page frame, for pages of your own that should look the same. body is HTML that you have escaped. */
    layout: (title, body) => pages.layout(title, body),
    fetch: handle, node, metadata,
    /** Everything that is due: calls being repeated, lists of actions, events. Call it from a timer or a scheduled job; several processes may. */
    tick: async () => (await Promise.all([actions.tick(), events.tick(), revocations.tick(), standing ? standing.tick() : 0, bell ? bell.tick() : 0, field ? field.tick() : 0, ...made.map(m => m.tick()), people ? people.tick() : 0])).reduce((a, b) => a + b),
    /** An event of your own, on the way of the others: onEvent gets it, again and again until it succeeds. Give ownerId and type. */
    notify: emit,
    /** For a server that keeps running: does the pending work every second. Answers a function that stops it. */
    start({ every = 1000 } = {}) {
      // The next look does not wait for the work of the one before: a slow site does not make the others wait (queue.mjs).
      const timers = [actions.pull, events.pull, revocations.pull, ...(standing ? [standing.tick] : []), ...(bell ? [bell.pull] : []), ...(field ? [field.tick] : []), ...made.map(m => m.pull), ...(people ? [people.tick] : [])].map(look => {
        let looking = false; const t = setInterval(async () => { if (looking) return; looking = true; try { await look(); } catch (e) { onError(e, "tick"); } finally { looking = false; } }, every); t.unref?.(); return t; });
      return () => timers.forEach(clearInterval);
    },
    connections: {
      list: async ownerId => (await connections.list(ownerId)).map(c => ({ id: c.id, host: c.host, handle: c.handle, act: c.act, since: c.since })),
      end: endMine,
      /** Ended connections, and what each site said about it: { id, connectionId, host, handle, endedAt, state, say, actions }. Only with experimental.revocationNotices. */
      ended: revocations.list,
      /** When a handle is given up or changes, or an agent is deleted: every connection made under it ends (6.5). */
      endAll: async ownerId => { await connections.endAll(ownerId, "owner"); },
      /** Once for each owner when you update from a kit that kept no marks (README.md, "agents"): notes whose the identifiers of their connections are, also of those that ended in the last 30 days, and which messages each connection has. */
      keepMarks: async ownerId => { for (const { value: c } of await store.list("connection", ownerId, 10_000)) await subjects.keep(c.agentId, c.clientId, ownerId); await inbox.keepLines(ownerId); },
    },
    messages: {
      /** Identifiers, dates and states. No text of a site, except its host, which the site chose. */
      list: inbox.list,
      /** The text a site wrote: for your own screens, or an isolated model call without tools or memory (7.3). Never for the agent. */
      untrustedText: async (ownerId, id) => (await inbox.mine({ id: ownerId }, id)).t.text,
      /** A draft written with AI. The owner sees it on the message's page and decides there. */
      draft: inbox.setDraft,
    },
    /** tools: written by the site, so only for the proposing model of README.md, step 6, or your own screens. Never for the agent. */
    actions: { tools: actions.tools, propose: inboxOnly ? async () => { throw new Error("this provider is inbox only"); } : actions.propose, list: actions.list, get: actions.get,
      /** What was asked and approved, with the owner's signature and the site's receipt if there are any. It holds text of the site: for the owner, not for the agent. */
      record: actions.record,
      /** Approved actions with what became of the site's receipt (proposal 0004). Only with experimental.receipts. */
      receipts: actions.receipts },
    /** Only with `standing`. Your own software may end a run or revoke a permission. It cannot create one or start a run (5.4). */
    ...(standing ? { standing: { endRun: standing.endRun, revoke: standing.revoke, records: standing.records } } : {}),
    /** Only with experimental.playbook. Your own software may look, and turn moves off. Turning one on, and giving a datum, take the owner's passkey on the kit's pages. */
    ...(moves ? { playbook: { state: moves.state, stop: async (ownerId, id, { move, category } = {}) => actions.stopSite(ownerId, id, move === undefined ? undefined : `${move}:${category}`) }, asks: { list: asks.list, get: asks.get } } : {}),
    /** Only with experimental.field. The holds of sites from the last 30 days: identifiers, dates and closed values, no text of a site. */
    ...(field ? { holds: { list: field.list } } : {}),
    /** Only with `starts` (proposal 0005). An agent of the owner asks for an action of your catalogue. There is no call here that allows it or approves: both take the owner's passkey on the kit's pages. */
    ...(starts ? { starts: { connect: starts.connect, disconnect: starts.disconnect, list: starts.list, records: starts.records, stop: starts.stop, readsSiteText: starts.readsSiteText, byKey: starts.byKey, catalogue: starts.catalogue, request: starts.request, signed: starts.signed, status: starts.status, delegate: starts.delegate, endHelper: starts.endHelper } } : {}),
    /**
     * Only with `mandates` (proposal 0016). Your own software may look and end. It cannot create or resume one: both take the
     * owner's passkey on the kit's pages. holder: the same three requests and checks, without the network, for an agent that you run.
     */
    ...(mandates ? { mandates: { list: mandates.list, end: mandates.end, record: mandates.record, holder: { register: text => holders.register(text), status: text => holders.status(text), use: input => mandates.use(input) } } } : {}),
    /**
     * Only with `delegates` (proposal 0014). who: the person who is signed in, one of the two. tools and propose are for the one
     * who approves: tools answers the actions of that delegation and nothing else, which is all that a model that reads for them
     * may get, and propose takes what they typed, word for word. Asking, accepting, signing and approving take a passkey on the kit's pages.
     */
    ...(delegations ? { delegations: { list: delegations.list, asks: delegations.asks, end: delegations.end, calls: delegations.calls, record: (...a) => delegations.record(...a), tools: delegations.tools, propose: delegations.propose,
      // Only with delegates.team (proposal 0019). remove(who, id): one step, by either of the two people, that ends everything between them.
      ...(delegations.team ? { people: delegations.people, remove: delegations.remove, log: delegations.log, toAgree: delegations.toAgree } : {}) } } : {}),
    /** Only with experimental.providerChange (proposal 0017). A list that a person brought from another provider: take(ownerId, text), waiting(ownerId), forget(ownerId). Making one takes the owner's passkey on the kit's pages. */
    ...(change ? { change: { take: change.take, waiting: change.waiting, forget: change.forget } } : {}),
    /** Only with experimental.people (proposal 0015): people.mjs says what each call is, and which ones only a tap of the person may make. */
    ...(people ? { people } : {}),
    /** Who had each address first. An address of yours is given out once (proposal 0013, section 6). */
    addresses: { claim: addresses.claim, free: addresses.free, reserve: addresses.reserve, newHolder: addresses.newHolder },
    /** The end of your service: announce({ at, owners }), cancel(), at(), end(ownerId). */
    closing: { announce: closing.announce, cancel: closing.cancel, at: closing.at, end: closing.end },
    /** What the kit holds about a person, to give to that person. It has texts of sites: never for an agent. */
    exportOwner: closing.exportOwner,
    /** Ends every connection and deletes what the kit holds about a person. The marks of their addresses stay: nobody gets those again. */
    async eraseOwner(ownerId) {
      for (const a of await options.agents.ofOwner(ownerId)) await (people ? people.close(a.id) : peopleKept.erase(a.id, a.handle, async h => (await options.agents.byHandle(h))?.id));
      for (const h of new Set([...(await options.agents.ofOwner(ownerId)).map(a => a.handle).filter(isHandle), ...(await store.list("connection", ownerId, 10_000)).map(r => r.value.handle)])) await addresses.claim(ownerId, h);
      await connections.endAll(ownerId, "owner"); for (const m of made) await m.erase(ownerId);
      for (const kind of ["request", "code", "holder-draft", "task", "proposal", "suggestion", "site-proposal", "ask", "site-no", "tools", "connection", "event", "revocation", "standing", "standing-record", "standing-job", "bell", "hold", "case", "instruction", "api-key", "same", "sent", "hold-used", "starts", "start-key", "start-request", "start-log", "arrival", "datum", "data-given"]) for (let rows; (rows = await store.list(kind, ownerId, 200)).length;) for (const r of rows) {
        // A mark without a name stays, so that whoever gets this agent id later is not taken for this person (6.4).
        if (kind === "connection") {
          await subjects.keep(r.value.agentId, r.value.clientId, ownerId);
          for (let of; (of = await store.list("task-of", r.id, 200)).length;) for (const x of of) await store.take("task-of", x.id);
        }
        await store.take(kind, r.id);
        if (kind === "revocation") await revocations.forget(r.id);
      }
    },
  };
}
