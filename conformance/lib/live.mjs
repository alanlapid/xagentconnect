// A real connection to a provider: this file is a small website that a person connects to their agent, step by step, while
// it checks what the provider sends and answers. It needs a person, because consent and approval need a passkey.
// It keeps its keys and tokens in memory, ends the connections it made, and shows nothing but its own words.
import http from "node:http";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { signJwt, verifyEs256, signingKeys, decodeJwt, sha256, randomUUID, randomName } from "./jwt.mjs";
import { mandateSite } from "./v03-provider.mjs";
import { changes, checkList, CLAIM, inventedList } from "./v03-change.mjs";
import { hasPeople, peopleProvider } from "./v03-people.mjs";
import { checkAnswer, checkRequests, leaks, offersData, wanted } from "./v03-data.mjs";

const rand = (n = 32) => randomBytes(n).toString("base64url");
const esc = v => String(v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const META = "io.modelcontextprotocol/", MCP = "2026-07-28";
const sleep = ms => new Promise(done => setTimeout(done, ms));
class Skipped extends Error {}
class Unusable extends Skipped {}

export const TOOL = { name: "save_note", title: "Save a note", description: "Saves one short note in this test. It changes nothing else.",
  inputSchema: { type: "object", properties: { text: { type: "string", maxLength: 200 } }, required: ["text"], additionalProperties: false } };
/** The same on a connection of 0.2 or of 0.3, with more of the common set that every provider takes there (proposal 0013, section 9). */
const COMMON = { ...TOOL, inputSchema: { ...TOOL.inputSchema, properties: { text: { $ref: "#/$defs/line" } }, $defs: { line: { type: "string", minLength: 1, maxLength: 200, pattern: "^\\S" } } } };
const OTHER = { name: "clear_note", title: "Clear the note", description: "Clears the note of this test.", inputSchema: { type: "object", properties: {}, additionalProperties: false } };

/**
 * c: the checker's context. found: what discovery found. site: this website's origin on the wire; browser: where the person's
 * browser finds it. browserOf(url): where the browser finds an address of the provider. say(line): progress for the terminal.
 */
export async function runConnection({ c, found, checkMessaging, site, browser, browserOf, port, say, pollEvery = 30_000, patience = 15 * 60_000, repeatWait = 90_000, onReady, profileVersion = "0.1", mandates = false, data = false, change = false, people = false }) {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" }), kid = rand(9);
  const privateJwk = { ...pair.privateKey.export({ format: "jwk" }), kid }, publicJwk = { ...pair.publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" };
  const { handle, issuer, meta, inbox, rpc, once } = found, REDIRECT = `${site}/agent/callback`, MCP_URL = `${site}/mcp`;
  const CLIENT = `${site}/.well-known/agent-client/client.json`, PUBLIC = `${site}/.well-known/agent-client/public.json`, DATA = `${site}/.well-known/agent-client/data.json`, MOVE = `${site}/.well-known/agent-client/move.json`;
  const actions = meta.scopes_supported?.includes?.("agent:act") === true;
  // Addresses of the drafts, only for a provider that says that it uses them: another one never sees them.
  const bell = meta.agent_bell_supported === true, notices = meta.agent_revocation_notices_supported === true, EVENTS = `${site}/agent/events`, RING = "urn:agent-handle:event:task-updated";
  // Sites for one draft each, without actions: one that asks for data (0008) and has a privacy notice, and one that takes the statement of a change of provider (0017).
  const only = { ...(offersData(meta) ? { [DATA]: { policy_uri: `${site}/privacy` } } : {}), ...(change && changes(meta) ? { [MOVE]: { [CLAIM]: ["change-1"] } } : {}) }, arrivals = { opened: [], trapped: 0 }, TRAP = `/old-provider-says/${rand(12)}`; // a stranger who tries addresses does not find it
  const extra = { ...(bell ? { agent_events_url: EVENTS, agent_events_accepted: [RING] } : {}), ...(notices ? { agent_revocation_url: `${site}/agent/ended` } : {}) };
  const documentOf = id => ({ client_id: id, client_name: "xAgentConnect conformance check", redirect_uris: [REDIRECT], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], id_token_signed_response_alg: "ES256",
    ...(only[id] ? { token_endpoint_auth_methods_supported: ["private_key_jwt"], jwks_uri: `${site}/agent/jwks.json`, ...only[id] } : id === CLIENT ? { token_endpoint_auth_methods_supported: ["private_key_jwt"], jwks_uri: `${site}/agent/jwks.json`, agent_actions_mcp_url: MCP_URL, ...extra } : { token_endpoint_auth_methods_supported: ["none"] }) });

  // A site of its own for mandates, with --mandates only: it asks for more than the other one (proposal 0016, 4).
  const other = mandates ? mandateSite({ c, meta, issuer, site, signer: { privateJwk, kid }, signerOf: (jws, k) => signerOf(jws, k) }) : undefined;

  // A second provider, for one that says that people write to people there (proposal 0015). An address has no port.
  const second = found.people && !new URL(site).port ? peopleProvider({ c, site, signer: { privateJwk, kid }, issuer, handle, inbox: found.people, signerOf: (jws, k) => signerOf(jws, k) }) : undefined;

  // --- the page: one thing to do at a time -----------------------------------------------------------
  const key = rand(18); let view = { title: "One moment", text: "The check is starting." }, pressed, skipped, arrived, turn = 1;
  const show = v => { view = v; turn++; };
  const page = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(view.title)}</title>${view.button || view.input ? "" : '<meta http-equiv="refresh" content="3">'}
<style>body{font:17px/1.55 system-ui,sans-serif;max-width:34rem;margin:0 auto;padding:3rem 1.25rem;color-scheme:light dark}h1{font-size:1.7rem;line-height:1.2}button{font:inherit;font-weight:600;min-height:44px;padding:.5rem 1.2rem;border-radius:10px;margin:.5rem .5rem 0 0}pre{white-space:pre-wrap;border:1px solid;border-radius:8px;padding:.7rem}small{opacity:.75}</style></head><body>
<p><small>xAgentConnect conformance check${view.step ? `, step ${view.step} of ${actions ? 6 : 5}` : ""}</small></p><h1>${esc(view.title)}</h1><p>${esc(view.text)}</p>${view.copy ? `<pre>${esc(view.copy)}</pre>` : ""}
${view.button ? `<form method="post" action="/go"><input type="hidden" name="turn" value="${turn}">${view.input ? `<p><label>${esc(view.input)}<br>${view.long ? '<textarea name="typed" rows="8" cols="40" autocomplete="off" spellcheck="false" required style="font:inherit;max-width:100%"></textarea>' : '<input name="typed" maxlength="40" autocomplete="off" required style="font:inherit;min-height:44px">'}</label></p>` : ""}<button>${esc(view.button)}</button></form>` : ""}${view.skip ? `<form method="post" action="/skip"><input type="hidden" name="turn" value="${turn}"><button>${esc(view.skip)}</button></form>` : ""}</body></html>`;

  // --- the website's side -----------------------------------------------------------------------------
  const calls = [], jtis = new Set(); let strangers = 0, onCall = () => {}, sub, plan = [];
  let keys = signingKeys(found.keys), keysAt = Date.now();
  async function signerOf(token, k) {
    if (!keys.some(x => x.kid === k) && Date.now() - keysAt > 2000) { keysAt = Date.now(); keys = signingKeys((await c.request(meta.jwks_uri)).json?.keys); }
    return keys.find(x => x.kid === k && verifyEs256(token, x));
  }
  /** What is wrong with a call of the provider, by 8.1 and 8.3. */
  async function faults(req, raw, m) {
    const bad = [], need = (ok, why) => { if (!ok) bad.push(why); }, token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]; let t;
    try { t = decodeJwt(token); } catch { return { bad: ["no call token"], claims: {} }; }
    const { header: h, claims: x } = t, now = Date.now() / 1000;
    if (!await signerOf(token, h.kid)) return { bad: ["the signature does not verify with a key of jwks_uri"], claims: {} };
    need(h.typ === "agent-call+jwt" && h.alg === "ES256", "typ or alg");
    need(x.iss === issuer, "iss"); need(x.aud === CLIENT, "aud"); need(sub === undefined || x.sub === sub, "sub");
    need(Number.isInteger(x.iat) && Number.isInteger(x.exp) && x.exp - x.iat <= 60 && x.iat <= now + 30 && x.exp >= now - 30, "iat or exp"); need(x.htm === "POST" && x.htu === MCP_URL, "htm or htu");
    need(x.body_sha256 === sha256(raw), "body_sha256"); need(typeof x.jti === "string" && x.jti && !jtis.has(x.jti), "jti"); jtis.add(x.jti);
    need(m.method === "tools/call" ? typeof x.approval_id === "string" && x.approval_id : x.approval_id === undefined, "approval_id");
    const meta = m.params?._meta ?? {}, abilities = meta[`${META}clientCapabilities`];
    need(meta[`${META}protocolVersion`] === MCP && typeof abilities === "object" && abilities !== null, "_meta"); need(!["sampling", "elicitation", "roots"].some(k => abilities && k in abilities), "a client capability that 8.1 forbids");
    need(req.headers["mcp-protocol-version"] === MCP && req.headers["mcp-method"] === m.method && (m.method !== "tools/call" || req.headers["mcp-name"] === m.params?.name), "the MCP headers and the body differ");
    need(/application\/json/.test(req.headers.accept ?? "") && /text\/event-stream/.test(req.headers.accept ?? ""), "Accept lacks JSON or event streams");
    return { bad, claims: x, signed: true };
  }
  async function mcp(req, res, raw) {
    let m; try { m = JSON.parse(raw); } catch { return res.writeHead(400).end(); }
    const { bad, claims, signed } = await faults(req, raw, m), call = { method: m.method, name: m.params?.name, args: m.params?.arguments, cursor: m.params?.cursor, claims, bad, at: Date.now(), origin: req.headers.origin };
    // This address is public. What the provider did not sign says nothing about the provider: refused, counted, and no more.
    if (!signed) { strangers++; return res.writeHead(401, { "www-authenticate": 'Bearer error="invalid_token"' }).end(); }
    calls.push(call);
    const reply = (status, value, headers = {}) => res.writeHead(status, { "content-type": "application/json", ...headers }).end(value && JSON.stringify({ jsonrpc: "2.0", id: m.id, ...value }));
    const stream = result => { res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }); res.write(`: a stream may stay open\n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result })}\n\n`); };
    if (bad.length) reply(401, undefined, { "www-authenticate": 'Bearer error="invalid_token"' });
    else if (m.method === "server/discover") reply(200, { result: { resultType: "complete", supportedVersions: [MCP], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" } });
    // Two pages, the second behind an empty cursor and in a stream that stays open (8.1).
    else if (m.method === "tools/list" && m.params?.cursor === undefined) reply(200, { result: { resultType: "complete", tools: [profileVersion === "0.1" ? TOOL : COMMON], nextCursor: "", ttlMs: 0, cacheScope: "private" } });
    else if (m.method === "tools/list") stream({ resultType: "complete", tools: [OTHER], ttlMs: 0, cacheScope: "private" });
    else if (m.method === "tools/call") (plan.shift() ?? (() => reply(409, { error: { code: 40901, message: "This approval_id was used for another call", data: { reason: "approval_conflict" } } })))({ req, res, reply, stream });
    else reply(404, { error: { code: -32601, message: "Method not found" } });
    onCall(call);
  }

  /** An event: a ring (0009, section 4), or that the provider ended a connection (0003, section 5). One that the provider did not sign says nothing about it, and is not counted. */
  const rings = [], ended = [], grants = new Set();
  async function event(kind, req, res, raw) {
    const refuse = () => res.writeHead(400, { "content-type": "application/json" }).end('{"err":"invalid_request"}'), token = raw.toString("utf8"); let t;
    try { t = decodeJwt(token); } catch { return refuse(); }
    if (!await signerOf(token, t.header.kid)) return refuse();
    const { header: h, claims: x } = t, now = Date.now() / 1000, bad = [], need = (ok, why) => { if (!ok) bad.push(why); }, kinds = Object.keys(x.events ?? {}), e = x.events?.[kind];
    need(h.typ === "secevent+jwt" && h.alg === "ES256" && h.crit === undefined, "typ, alg or crit"); need(/^application\/secevent\+jwt\b/i.test(req.headers["content-type"] ?? ""), "Content-Type");
    need(x.iss === issuer && x.aud === CLIENT && x.sub === sub, "iss, aud or sub"); need(Number.isInteger(x.iat) && x.iat <= now + 30 && x.iat >= now - 90, "iat");
    need(typeof x.jti === "string" && x.jti && !jtis.has(x.jti), "jti"); jtis.add(x.jti); need(kinds.length === 1 && kinds[0] === kind && e !== null && typeof e === "object", "not one event of the kind that this address takes");
    if (kind === RING) { need(typeof e?.task === "string" && e.task, "task"); rings.push({ bad, task: e?.task }); if (bad.length) return refuse(); return res.writeHead(202).end(); }
    const list = Array.isArray(e?.approvals) ? e.approvals : undefined, ran = new Set(calls.filter(y => y.method === "tools/call" && !y.bad.length).map(y => y.claims.approval_id));
    need(grants.has(e?.connection), "connection is of no grant of this site"); need(typeof e?.revocation_id === "string" && e.revocation_id, "revocation_id"); need(Number.isInteger(e?.revoked_at) && e.revoked_at <= now + 30, "revoked_at");
    need(list && list.length <= 50 && new Set(list).size === list.length && list.every(y => typeof y === "string" && y), "approvals is not a list of at most 50 different texts"); need(e?.reason === undefined, "it says why");
    ended.push({ bad }); if (bad.length) return refuse();
    // The action of this check, which only sends a text back, ended as soon as it was called.
    res.writeHead(200, { "content-type": "application/agent-revocation-ack+jwt" }).end(signJwt({ typ: "agent-revocation-ack+jwt", alg: "ES256", kid }, { iss: CLIENT, aud: issuer, sub, iat: Math.floor(now), jti: randomUUID(), connection: e.connection, revocation_id: e.revocation_id, notice: x.jti, status: list.some(y => ran.has(y)) ? "already_executed" : "stopped", actions: list.map(approval_id => ({ approval_id, status: ran.has(approval_id) ? "already_executed" : "stopped" })) }, privateJwk));
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, site), p = url.pathname, chunks = []; let size = 0;
      for await (const x of req) { if ((size += x.length) > (change && p === "/go" ? 512 : other || second ? 128 : 64) * 1024) return res.writeHead(413).end(); chunks.push(x); }
      const raw = Buffer.concat(chunks), json = v => res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(v));
      if (p === new URL(CLIENT).pathname) return json(documentOf(CLIENT));
      if (p === new URL(PUBLIC).pathname) return json(documentOf(PUBLIC));
      const alone = Object.keys(only).find(id => p === new URL(id).pathname); if (alone) return json(documentOf(alone));
      if (only[MOVE] && p === "/.well-known/agent-client/door.json") return json({ version: "1", domain: new URL(site).host, client_id: MOVE, profile_versions: [profileVersion] });
      if (only[MOVE] && p === TRAP) { arrivals.trapped++; return res.writeHead(404).end(); }
      if (p === "/privacy") return res.writeHead(200, { "content-type": "text/plain; charset=utf-8" }).end("This is a test site. It keeps what you give in memory until the check ends.");
      if (other && await other.serve(req, res, p, raw, documentOf(CLIENT))) return;
      if (p === "/agent/jwks.json") return json({ keys: [publicJwk] });
      if (second && await second.serve(req, res, p, raw)) return;
      if (p === "/mcp" && req.method === "POST") return await mcp(req, res, raw);
      if (p === "/agent/events" && bell && req.method === "POST") return await event(RING, req, res, raw);
      if (p === "/agent/ended" && notices && req.method === "POST") return await event("urn:agent-handle:event:connection-revoked", req, res, raw);
      // The rest is for the person who holds the link from the terminal.
      const go = to => res.writeHead(303, { location: to, "cache-control": "no-store", "referrer-policy": "no-referrer" }).end();
      if (p === "/start" && url.searchParams.get("k") === key) { res.setHeader("set-cookie", `xac-check=${key}; HttpOnly; SameSite=Lax; Path=/${browser.startsWith("https:") ? "; Secure" : ""}`); return go("/"); }
      if (!(req.headers.cookie ?? "").split("; ").includes(`xac-check=${key}`)) return res.writeHead(404).end();
      if (only[MOVE] && p === "/.well-known/agent-client/connect") { arrivals.opened.push(url.search); return go("/"); }
      if (p === "/agent/callback" && arrived) {
        const answer = arrived; arrived = undefined; const before = turn; answer(url.searchParams);
        for (let i = 0; i < 1200 && turn === before; i++) await sleep(25); // the checks run; then the next step is known
        return go(view.onward ?? "/");
      }
      if (req.method === "POST") {
        if (req.headers.origin !== browser) return res.writeHead(403).end();
        const f = new URLSearchParams(raw.toString()); if (f.get("turn") === String(turn)) { if (p === "/go" && pressed) return go(pressed(f.get("typed") ?? "") ?? "/"); if (p === "/skip" && skipped) skipped(); }
        return go("/");
      }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'", "referrer-policy": "same-origin" }).end(page());
    } catch { if (!res.headersSent) res.writeHead(500); res.end(); }
  });
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  const link = `${browser}/start?k=${key}`;

  /** Waits for something the person does, with a way out. */
  const wait = (v, start) => new Promise((done, failed) => {
    let over = false; // a step ends once, however it ends: a late timer of it must not touch the next step
    const end = f => x => { if (over) return; over = true; clearTimeout(timer); pressed = skipped = undefined; onCall = () => {}; f(x); };
    const timer = setTimeout(() => end(failed)(new Skipped("nobody did this step in time")), patience);
    skipped = () => end(failed)(new Skipped("the person skipped this step"));
    start(end(done)); show({ skip: "Skip this step", ...v }); say(`${v.step ? `Step ${v.step}: ` : ""}${v.title}`);
  });

  // --- the OAuth client -------------------------------------------------------------------------------
  const assertion = (claims = {}, header = {}, k = privateJwk) => { const t = Math.floor(Date.now() / 1000); return signJwt({ typ: "client-authentication+jwt", alg: "ES256", kid, ...header }, { iss: CLIENT, sub: CLIENT, aud: issuer, jti: randomUUID(), iat: t, exp: t + 60, ...claims }, k); };
  const auth = (id, a = id === PUBLIC ? undefined : assertion({ iss: id, sub: id })) => ({ client_id: id, ...(a ? { client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: a } : {}) });
  const post = (url, fields) => c.request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(Object.entries(fields).filter(([, v]) => v !== undefined)).toString() });
  const exchange = (tx, id, more = {}) => post(meta.token_endpoint, { grant_type: "authorization_code", code: tx.code, redirect_uri: REDIRECT, code_verifier: tx.verifier, resource: inbox, ...auth(id), ...more });
  const refresh = (token, id = CLIENT, a = auth(id)) => post(meta.token_endpoint, { grant_type: "refresh_token", refresh_token: token, resource: inbox, ...a });
  const refusedWith = (r, ...errors) => [400, 401].includes(r.status) && (!errors.length || errors.includes(r.json?.error));
  const told = r => `status ${r.status}, error ${r.json?.error}`;
  /** Client assertions that 6.1 refuses, each wrong in one way and made anew, so that none is refused as a repeat. */
  const faulty = (id = CLIENT) => { const made = (claims, ...more) => assertion({ iss: id, sub: id, ...claims }, ...more); const now = Math.floor(Date.now() / 1000), stranger = { ...generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }), kid };
    return [["signed by another key", made({}, {}, stranger)], ["for another audience", made({ aud: meta.token_endpoint })], ["that lives more than 60 seconds", made({ exp: now + 600 })], ["that expired", made({ iat: now - 300, exp: now - 240 })],
      ["issued in the future", made({ iat: now + 300, exp: now + 360 })], ["without jti", made({ jti: undefined })], ["for another client", made({ sub: PUBLIC })], ["with an unknown kid", made({}, { kid: rand(9) })]]; };
  /** Agent text outside the Artifacts: a reply is an Artifact and nothing else (7.2). The site's own messages may be in history. */
  const words = m => Array.isArray(m?.parts) && m.parts.length > 0;
  const inHistory = task => Array.isArray(task?.history) && task.history.some(m => m?.role !== "ROLE_USER" && words(m));
  /** What status.message holds, as one text to compare; undefined if it holds nothing. 7.2 says where replies go, and
   *  nothing against this optional member of A2A: a notice of the provider that is there before the owner replies and
   *  stays as it was is no reply. This run cannot tell such a notice from an automatic reply, so it warns. */
  const noticeOf = task => words(task?.status?.message) ? JSON.stringify(task.status.message.parts) : undefined;
  /** status.message is clearly a reply: it carries the text asked for or the text of a reply, or it came or changed with the reply. */
  const replyIn = (task, word, before) => { const n = noticeOf(task); if (n === undefined) return false;
    const replies = (task.artifacts ?? []).flatMap(a => a?.parts ?? []).map(p => typeof p?.text === "string" ? p.text.trim() : "").filter(Boolean);
    return n.includes(word) || replies.some(t => n.includes(JSON.stringify(t).slice(1, -1))) || (before !== null && n !== before); };
  const elsewhere = (task, word, before = null) => [...(replyIn(task, word, before) ? ["status.message"] : []), ...(inHistory(task) ? ["history"] : [])];

  const request = (id, change = {}) => { const { q, ...tx } = params(id, change);
    const u = new URL(browserOf(meta.authorization_endpoint)); for (const [k, v] of Object.entries(q)) if (v !== undefined) u.searchParams.set(k, v);
    return { ...tx, url: u.href };
  };
  /** What a request of this site has, right in everything but the change. */
  const params = (id, change) => {
    const tx = { verifier: rand(), state: rand(), nonce: rand() };
    const q = { response_type: "code", client_id: id, redirect_uri: REDIRECT, scope: `openid agent:inbox${actions ? " agent:act" : ""}`, resource: inbox, login_hint: handle, agent_profile_version: profileVersion, state: tx.state, nonce: tx.nonce,
      code_challenge: createHash("sha256").update(tx.verifier).digest("base64url"), code_challenge_method: "S256", ...change };
    return { ...tx, q };
  };
  /** The same, sent to the provider by the site itself (RFC 9126). Then the browser carries a name for it and nothing else. */
  const push = async (id, change, a = auth(id)) => { const { q, ...tx } = params(id, change), r = await post(meta.pushed_authorization_request_endpoint, { ...q, ...a, client_id: id }); return { tx, r }; };
  const pushedAt = (id, uri) => { const u = new URL(browserOf(meta.authorization_endpoint)); u.searchParams.set("client_id", id); u.searchParams.set("request_uri", uri); return u.href; };
  /** A site stops at an answer with the wrong iss or state, and never uses its code (6.1). So does this one. */
  const back = (tx, q) => {
    const iss = c.ok("6.1", "an authorization response carries iss, equal to the issuer", q.get("iss") === issuer, `got ${q.get("iss")}`), state = c.ok("6.1", "an authorization response repeats state", q.get("state") === tx.state, "missing or different");
    if (!iss || !state) throw new Unusable("the answer had the wrong iss or state, so a site must not use it");
    return q;
  };
  async function connect(step, title, text, id, { tx = request(id), copy } = {}) {
    const q = back(tx, await wait({ step, title, text, copy, button: "Continue to your provider" }, done => { pressed = () => { arrived = done; return tx.url; }; }));
    if (!c.ok("6.3", "a connection the person approves returns a code", !!q.get("code"), `error ${q.get("error")}`)) throw new Skipped("the connection was not approved");
    return { ...tx, code: q.get("code"), answer: q.toString() };
  }
  /** A request that must come back with an error, without a new click where the browser allows it. */
  async function mustReturn(name, change, wanted, { id = CLIENT, section = "6.1", view: more = {} } = {}) {
    const tx = request(id, change);
    try {
      const q = back(tx, await wait({ title: "A question for your provider", text: "Your provider should send you back. If it shows a page that says so, follow its link to this site. If it shows an error without one, return to this page and press the button.", skip: "It did not send me back", onward: tx.url, button: "Try again", ...more }, done => { arrived = done; pressed = () => { arrived = done; return tx.url; }; }));
      c.ok(section, name, wanted.includes(q.get("error")) && !q.get("code"), `error ${q.get("error")}; expected ${wanted.join(" or ")}`);
    } catch (e) { if (!(e instanceof Skipped) || e instanceof Unusable) throw e; arrived = undefined; c.ok(section, name, false, "the provider did not return to the site"); }
  }
  /** Checks a token response and its ID token. */
  async function accept(r, tx, id, first) {
    if (!c.ok("6.4", "a code is exchanged for tokens", r.status === 200 && !!r.json?.access_token, told(r))) throw new Skipped("there are no tokens");
    c.shape("6.4", "the token response has the required members", "token-response", r.json);
    c.ok("6.4", "a code exchange gives a refresh token", typeof r.json.refresh_token === "string" && r.json.refresh_token !== "", "refresh_token is missing");
    c.ok("6.4", "the token response is not stored by caches", /no-store/i.test(r.headers.get("cache-control") ?? ""), "no Cache-Control: no-store", "WARN");
    c.ok("6.4", "access tokens live at most 1 hour (SHOULD)", !(r.json.expires_in > 3600), `expires_in ${r.json.expires_in}`, "WARN");
    let t; try { t = decodeJwt(r.json.id_token); } catch { c.ok("6.4", "the ID token is a JWT", false, "missing or unreadable"); throw new Skipped("there is no ID token"); }
    c.ok("6.4", "the ID token is signed with an ES256 key of jwks_uri", !!await signerOf(r.json.id_token, t.header.kid), "it does not verify");
    c.shape("6.4", "the ID token has the required claims", "id-token", { header: t.header, claims: t.claims });
    const now = Date.now() / 1000, x = t.claims;
    c.ok("6.4", "the ID token names this issuer, site and request", x.iss === issuer && [].concat(x.aud).join() === id && x.nonce === tx.nonce && x.exp > now - 30 && x.iat <= now + 30, "iss, aud, nonce, exp or iat");
    c.ok("6.4", "agent_handle is the normalized handle", x.agent_handle === handle, `got ${x.agent_handle}`);
    if (profileVersion !== "0.1") c.ok("0013", "the ID token names the version of the connection", x.agent_profile_version === profileVersion, `got ${x.agent_profile_version}`);
    else if (x.agent_profile_version !== undefined) c.ok("0013", "the ID token of a connection of 0.1 names no other version", x.agent_profile_version === "0.1", `got ${x.agent_profile_version}`);
    if (notices && id === CLIENT) {
      const ref = x.agent_connection; c.ok("0003", "the ID token of each code exchange has an agent_connection of its own", typeof ref === "string" && ref !== "" && ref !== x.sub && !grants.has(ref), ref === undefined ? "it is missing" : "it is not a text, or it was there before"); grants.add(ref);
    }
    if (first) sub = x.sub; else if (id !== other?.id && !only[id]) c.ok("6.4", "sub is the same for the same site and owner", x.sub === sub, "it changed");
    return { access: r.json.access_token, refresh: r.json.refresh_token, scope: String(r.json.scope ?? "").split(" "), claims: x };
  }
  /**
   * A connection whose code is redeemed, after the requests that must not redeem it (6.1, 6.4).
   * A refusal says something only about a code that was still good. The first request uses a new code, so its refusal
   * counts. The others count if the code is redeemed afterwards: it was good all along. A provider may instead spend a code
   * at the first refused request. Then the person connects again: once for each refusal that is still to be shown, and once
   * for the tokens. If the person stops before the last, what is left is SKIP and this step is named as missing: no pass.
   */
  async function redeemed(step, title, text) {
    let tx = await connect(step, title, text, CLIENT);
    const attempt = async (tx, a) => { const r = await post(meta.token_endpoint, { grant_type: "authorization_code", code: tx.code, redirect_uri: REDIRECT, code_verifier: tx.verifier, resource: inbox, ...auth(CLIENT, a) });
      if (r.json?.refresh_token) await post(meta.revocation_endpoint, { token: r.json.refresh_token, client_id: CLIENT }).catch(() => {}); return r; }; // leave nothing behind
    // 6.4: this site lists private_key_jwt, so "none" is not accepted from it. Everything else in each request is right.
    const tries = [["6.4", "a code is not exchanged for a client with private_key_jwt without an assertion", null], ...faulty().map(([name, a]) => ["6.1", `a code is not exchanged with a client assertion ${name}`, a])];
    const answers = []; for (const [, , a] of tries) answers.push(await attempt(tx, a));
    const say = i => c.ok(tries[i][0], tries[i][1], refusedWith(answers[i]), told(answers[i]));
    let r = await exchange(tx, CLIENT); say(0);
    if (r.status === 200 && r.json?.access_token) { for (let i = 1; i < tries.length; i++) say(i); return { tx, r }; }
    // The code did not survive. A request that got tokens has failed whatever came before it; a refusal after the first proves nothing.
    for (let i = 1; i < tries.length; i++) if (!refusedWith(answers[i])) say(i);
    const again = "Your provider used up the last answer when it refused a request of this check, which it may. Allow the connection again.";
    let left = tries.map((_, i) => i).slice(1).filter(i => refusedWith(answers[i]));
    // Each time a new code, and the first assertion on it is the one that counts. The first of these codes gets them all: if
    // it is redeemed afterwards, it was good at each, and the person is asked no more.
    const total = left.length;
    for (let first = true; left.length; first = false) {
      try {
        tx = first ? await connect(undefined, "Connect once more", again, CLIENT)
          : await connect(undefined, `Connect for test ${total - left.length + 1} of ${total}`, `${again} It takes one connection for each faulty request that your provider has to refuse. If you skip this, the result is incomplete.`, CLIENT);
      } catch (e) {
        if (!(e instanceof Skipped) || e instanceof Unusable) throw e;
        for (const i of left) c.skip(tries[i][0], tries[i][1], `this provider spends a code at a refused request, so this needs a connection of its own: ${e.message}. It was tried on refresh requests only`);
        c.lacks("connection.codes"); break;
      }
      const made = faulty(), now = []; for (const i of first ? left : left.slice(0, 1)) { answers[i] = await attempt(tx, made[i - 1][1]); now.push(i); }
      r = await exchange(tx, CLIENT); const good = r.status === 200 && !!r.json?.access_token;
      const shown = now.filter((i, n) => n === 0 || good || !refusedWith(answers[i])); for (const i of shown) say(i);
      left = left.filter(i => !shown.includes(i));
      if (good && !left.length) return { tx, r }; // it does not spend a code for that after all
      if (good && r.json.refresh_token) await post(meta.revocation_endpoint, { token: r.json.refresh_token, ...auth(CLIENT) }).catch(() => {}); // leave nothing behind
    }
    tx = await connect(undefined, "Connect again, for the tokens", again, CLIENT);
    return { tx, r: await exchange(tx, CLIENT) };
  }
  /** One token, or several that have to be dead together. */
  // Asked once, with no wait: a 401 that comes after a pause would not say "at once". A 429 says nothing, and a token that
  // still works is a fault whatever the others answered.
  const dead = async (tokens, name, section = "6.5") => {
    const got = []; for (const t of [tokens].flat()) got.push((await once("GetTask", { id: randomUUID() }, t)).status);
    if (got.includes(429) && got.every(s => s === 401 || s === 429)) return c.broke(section, name, Object.assign(new Error("rate limited: the provider answered 429, so it was not seen whether the token still works. Repeat the check later"), { code: "rate_limited" }));
    c.ok(section, name, got.every(s => s === 401), `status ${got.join(" and ")}; expected 401`);
  };
  /**
   * The version belongs to the grant (2.1). A site that starts something, proposal 0007, is a thing of 0.2: in v0.1 a site
   * message never originates a proposal (8.2, rule 7), and the member that carries it is one more unknown member. So under
   * 0.1, or without that proposal, a good and a bad one get what an ordinary message got. Only the answer is seen here.
   */
  async function moves(live, plain, ordinary) {
    const send = move => { const p = plain("Version test. No answer needed."); p.message.metadata = { agent_move: move }; return rpc("SendMessage", p, live.access); };
    // A proof of another content and for another person, signed with this site's own key (0011): refused, whatever the owner allows.
    if (profileVersion !== "0.1" && [].concat(meta.agent_message_proofs_supported ?? []).includes("message-1")) {
      const p = plain("Version test. No answer needed."), iat = Math.floor(Date.now() / 1000), sign = claims => signJwt({ typ: "agent-message+jwt", alg: "ES256", kid }, { iss: CLIENT, aud: issuer, sub, iat, message_id: p.message.messageId, content_sha256: sha256(JSON.stringify({ parts: p.message.parts })), ...claims }, privateJwk), codes = [];
      for (const proof of [sign({ content_sha256: sha256("other") }), sign({ sub: rand(9) }), sign({ iat: iat - 600 }), 7]) codes.push((await rpc("SendMessage", { ...p, message: { ...p.message, metadata: { agent_message_proof: proof } } }, live.access)).json?.error?.code);
      c.ok("0011", "a message with a wrong agent_message_proof gets -32602", codes.every(x => x === -32602), `codes ${codes.join(" ")}`);
    }
    const good = await send({ move: "inform", category: "check", subject: "check" }), bad = await send({ move: "none-of-these" });
    const known = profileVersion !== "0.1" && [].concat(meta.agent_playbook_versions_supported ?? []).includes("1") && live.scope.includes("agent:act");
    const got = r => `status ${r.status}, code ${r.json?.error?.code}, metadata ${Object.keys(r.json?.result?.task?.metadata ?? {}).join(" ")}`;
    if (known) {
      c.ok("0007", "a message with a well-formed agent_move is answered with agent_move_state received", good.json?.result?.task?.metadata?.agent_move_state === "received", got(good));
      // One option: taken by whoever says so in the metadata, and refused by whoever does not. The category is in no playbook, so nothing is prepared.
      const says = meta.agent_playbook_single_option_supported === true, one = await send({ move: "propose", category: "check", subject: "check", operation_id: rand(9), revision: 1, summary: "Version test.", expires_at: new Date(Date.now() + 3600_000).toISOString(), if_ignored: "nothing_changes", options: [{ option_id: "one", tool: TOOL.name, arguments: { text: "Version test" } }] });
      c.ok("0007", "a proposal with one option is taken only if the metadata says so", says ? !!one.json?.result?.task : one.json?.error?.code === -32602, `agent_playbook_single_option_supported ${JSON.stringify(meta.agent_playbook_single_option_supported)}, ${got(one)}`);
      return c.ok("0007", "a message with a malformed agent_move gets -32602", bad.json?.error?.code === -32602, got(bad));
    }
    const shown = t => JSON.stringify([t?.status?.state, Object.keys(t?.metadata ?? {}).sort(), t?.artifacts?.length ?? 0]), same = r => !!r.json?.result?.task && shown(r.json.result.task) === shown(ordinary);
    c.ok("2.1", "on this connection a message with an agent_move is answered like any other", same(good), got(good));
    c.ok("2.1", "on this connection a message with a malformed agent_move is answered like any other", same(bad), got(bad));
  }
  /** Asks for something that the person types, and waits for something that they do elsewhere. */
  const ask = v => wait({ button: "Go on", ...v }, ok => { pressed = typed => { ok(typed); show({ title: "One moment", text: v.next ?? "The code is on its way." }); }; });
  const until = (ok, v) => wait(v, go => { const look = () => { if (ok()) return go(); if (view.title === v.title) setTimeout(look, 100).unref(); }; setTimeout(look, 100).unref(); });
  /** Runs a part. One that is skipped or breaks is reported, named as missing, and does not stop the rest. */
  async function part(name, title, fn) {
    try { return await fn(); }
    catch (e) { c.lacks(name); if (e instanceof Skipped) c.skip("12", `${title}, not finished`, e.message); else c.broke("12", `${title}, finished`, e); }
  }

  try {
    onReady?.(link); say(`Open this link in the browser where you use your agent:\n\n  ${link}\n`);
    let live, sent; const leave = async () => { if (live) await post(meta.revocation_endpoint, { token: live.refresh, ...auth(CLIENT) }).catch(() => {}); }; // leave nothing behind
    await part("connection.codes", "authorization codes", async () => {
      const first = await connect(1, "Connect your agent", `Press the button, sign in to your provider as the owner of ${handle}, and allow the connection. This first answer is used up on purpose.`, CLIENT);
      // The wrong verifier is the first use of this code, so a refusal can only be about PKCE: a provider that spends a code
      // at any refused request would answer invalid_grant to everything that came after another refusal.
      const wrong = await exchange(first, CLIENT, { code_verifier: rand() });
      c.ok("6.1", "a code is refused with the wrong PKCE verifier", refusedWith(wrong, "invalid_grant"), told(wrong));
      // PKCE is for every client type (6.1), so a request that leaves code_verifier out is refused too: a provider that
      // compares the verifier only when one is sent gives tokens to whoever holds a stolen code. Tokens for it fail
      // whatever came before. A refusal counts if the code was still good, which the exchange after it shows. If that
      // exchange is refused, the provider spent the code at the wrong verifier, which it may: the person connects once
      // more, and the request without a verifier is the first use of the new code.
      const bare = async tx => { const r = await exchange(tx, CLIENT, { code_verifier: undefined });
        if (r.json?.refresh_token) await post(meta.revocation_endpoint, { token: r.json.refresh_token, ...auth(CLIENT) }).catch(() => {}); return r; }; // leave nothing behind
      const unverified = "a code is refused without a PKCE verifier"; let tx = first, none = await bare(tx);
      const good = await exchange(tx, CLIENT); // some providers spend the code at the first try, others here: both are fine
      if (refusedWith(none) && !(good.status === 200 && good.json?.access_token)) {
        tx = await connect(undefined, "Connect again, for one more question", "Your provider used up the last answer when it refused a request of this check, which it may. Allow the connection again. This answer is used up on purpose too.", CLIENT);
        none = await bare(tx); await exchange(tx, CLIENT);
      }
      c.ok("6.1", unverified, refusedWith(none), `${told(none)}: the request had no code_verifier`);
      const again = await exchange(tx, CLIENT);
      c.ok("6.4", "a used code is refused", refusedWith(again, "invalid_grant"), told(again));
      await mustReturn("a request without agent_profile_version is refused with invalid_request", { agent_profile_version: undefined }, ["invalid_request"]);
      await mustReturn("a request for a version the provider does not list is refused with invalid_request", { agent_profile_version: "0.0" }, ["invalid_request"]);
      const name = randomName(), at = handle.indexOf("@");
      await mustReturn("a login_hint that is not the owner's is refused with access_denied", { login_hint: at > 0 ? name + handle.slice(at) : `${name}.${handle.split(".").slice(1).join(".")}` }, ["access_denied"]);
      await mustReturn("a resource that is not the owner's inbox is refused with access_denied", { resource: `${inbox}-${randomName(8)}` }, ["access_denied"]);
    });

    await part("connection.tokens", "tokens", async () => {
      const { tx, r } = await redeemed(2, "Connect again, to stay", "Allow the connection once more. The rest of the check uses this one.");
      live = await accept(r, tx, CLIENT, true);
      const once = assertion();
      // The refresh token is good in all of these, so only the assertion can be the reason. The last request proves it.
      for (const [name, a] of faulty()) {
        const r = await refresh(live.refresh, CLIENT, auth(CLIENT, a)); c.ok("6.1", `a client assertion ${name} is refused`, refusedWith(r), told(r));
      }
      const none = await refresh(live.refresh, CLIENT, { client_id: CLIENT }); c.ok("6.4", "a client with private_key_jwt is refused without an assertion", refusedWith(none), told(none));
      const good = await refresh(live.refresh, CLIENT, auth(CLIENT, once));
      if (!c.ok("6.4", "a refresh token gives new tokens", good.status === 200 && !!good.json?.access_token, `${told(good)}; the refusals above prove nothing`)) throw new Skipped("the connection cannot be refreshed");
      c.shape("6.4", "the answer to a refresh has the required members", "token-response", good.json);
      const replay = await refresh(good.json.refresh_token ?? live.refresh, CLIENT, auth(CLIENT, once)); c.ok("6.1", "a client assertion used twice is refused", refusedWith(replay), told(replay));
      const next = good.json.refresh_token ?? live.refresh;
      if (next === live.refresh) live = { ...live, access: good.json.access_token }; // not rotated: allowed for a confidential client
      else {
        const lost = await refresh(live.refresh); // as if the answer had been lost
        c.ok("6.4", "a refresh whose answer was lost can be repeated within 60 seconds", lost.status === 200 && !!lost.json?.access_token, told(lost));
        live = lost.status === 200 ? { ...live, access: lost.json.access_token, refresh: lost.json.refresh_token ?? next } : { ...live, access: good.json.access_token, refresh: next };
      }
      show({ title: "One moment", text: "Checking the inbox." });
      const word = `check-${rand(6).replace(/[^A-Za-z0-9]/g, "x")}`;
      // The long one goes first, so that the message to answer is the newest in the person's inbox.
      const plain = text => ({ message: { messageId: randomUUID(), role: "ROLE_USER", parts: [{ text }] }, configuration: { returnImmediately: true } });
      const long = await rpc("SendMessage", plain(`Length test. No answer needed. ${"ñ".repeat(4000)}`.slice(0, 4000)), live.access);
      c.ok("7.1", "a message of 4,000 characters is accepted", !!long.json?.result?.task, `status ${long.status}, code ${long.json?.error?.code}`);
      // 7.1 counts the text and the body apart: 64 KB of data is accepted too. A little under 64,000 bytes, so that no way of counting makes it more.
      const large = plain("Size test. No answer needed."), rows = []; for (let n = 0, size = 0; size < 63_300; n++) { const row = { item: `item-${n}`, count: n % 10 }; size += JSON.stringify(row).length + 1; rows.push(row); }
      large.message.parts.push({ data: { rows } });
      const heavy = await rpc("SendMessage", large, live.access);
      c.ok("7.1", "a message whose body is almost 64 KB, most of it a data part, is accepted", !!heavy.json?.result?.task, `status ${heavy.status}, code ${heavy.json?.error?.code}`);
      await moves(live, plain, long.json?.result?.task);
      sent = await checkMessaging(c, found, live.access, `Please reply with this text: ${word}. It is a step of the xAgentConnect conformance check.`);
      if (!sent) throw new Skipped("the inbox did not take a message");
      sent.word = word;
      const other = await rpc("SendMessage", { ...sent.message, message: { ...sent.message.message, messageId: randomUUID(), taskId: randomUUID() } }, live.access);
      c.ok("7.4", "a message that sets taskId gets -32602", other.json?.error?.code === -32602, `status ${other.status}, code ${other.json?.error?.code}`, "WARN");
      const odd = await rpc(`Get${randomName(8)}`, {}, live.access); c.ok("7.4", "an unknown method gets -32601", odd.json?.error?.code === -32601, `status ${odd.status}, code ${odd.json?.error?.code}`, "WARN");
      const elsewhere = await rpc("GetTask", { id: sent.task.id, tenant: randomName() }, live.access); c.ok("6.4", "a tenant that is not the owner's is refused", elsewhere.status === 403 || !!elsewhere.json?.error, `status ${elsewhere.status}`);
    });

    if (!live || !sent) { c.lacks("connection"); await leave(); return; }
    await part("connection.reply", "a reply", async () => {
      const stop = new AbortController(), read = async () => (await rpc("GetTask", { id: sent.task.id }, live.access, stop.signal)).json?.result; let timer, task = await read();
      const before = noticeOf(task);
      c.ok("7.2", "no reply arrives before the owner sends one", !task?.artifacts?.length && !elsewhere(task, sent.word).length, task?.artifacts?.length ? "there is an artifact already" : `the agent's words are in ${elsewhere(task, sent.word).join(" and ")}`);
      // A text that is there before any reply and is not the text asked for: a notice of the provider, or an automatic reply (7.2 allows none).
      if (!c.ok("7.2", "status.message holds no words of the provider", before === undefined, "the Task has a text in status.message before the owner replied. A fixed notice of the provider is not ruled out by 7.2, and an automatic reply is. This run cannot tell which, so the reply step counts as not done: read that text by hand", "WARN")) c.lacks("connection.notice");
      try {
        task = await wait({ step: 3, title: "Reply to the newest message", text: "In your agent’s own screens, open the newest message from this site. It begins “Please reply with this text”; the ones that begin “Length test”, “Size test” or “Version test” need no answer. Reply with exactly the text below, and approve it. This page looks for it every 30 seconds.", copy: sent.word },
          done => { const look = async () => { try { const t = await read(); if (stop.signal.aborted) return; if (t?.artifacts?.length) return done(t); } catch { /* the next look */ } if (!stop.signal.aborted) timer = setTimeout(look, pollEvery); }; timer = setTimeout(look, pollEvery); });
      } finally { stop.abort(); clearTimeout(timer); }
      c.shape("7.2", "the Task with a reply is well formed", "get-task-response", { jsonrpc: "2.0", id: 1, result: task });
      const parts = task.artifacts.flatMap(a => a.parts ?? []);
      // A part is a text, or a file or data: one that has text and also names a file is not a text part.
      c.ok("7.2", "a reply holds text parts only", parts.length > 0 && parts.every(p => typeof p?.text === "string" && !["url", "raw", "data", "file"].some(k => p[k] !== undefined)), "another kind of part, or a text part that also carries url, raw, data or file");
      c.ok("7.2", "a reply is an Artifact, and the agent's words are nowhere else in the Task", !elsewhere(task, sent.word, before ?? "").length, `agent text in ${elsewhere(task, sent.word, before ?? "").join(" and ")}, which the owner did not approve as a reply${noticeOf(task) !== undefined && noticeOf(task) !== before ? ": status.message came or changed with the reply" : ""}`);
      c.ok("7.2", "each reply has its own artifactId", new Set(task.artifacts.map(a => a.artifactId)).size === task.artifacts.length, "an artifactId is used twice");
      // The run cannot tell a person who typed another text from a provider that changed the approved one (7.2). So it is
      // a warning, and the reply step is named as missing: no pass says that the approved text arrived when it did not.
      const same = parts.map(p => p.text).join("\n").trim() === sent.word;
      c.ok("7.2", "the reply is the text the owner sent", same, "another text arrived. If the owner sent exactly the text of the page, the provider changed it (7.2). This run cannot tell which, so the reply step counts as not done: repeat it", "WARN");
      if (!same) c.lacks("connection.reply");
      c.ok("7.2", "the Task stays TASK_STATE_WORKING until agent_reply_until", task.status?.state === "TASK_STATE_WORKING", `got ${task.status?.state}`);
    });

    if (!actions) c.skip("8", "actions", "the provider does not list agent:act (inbox only)");
    else await part("actions", "an action", async () => { try {
      if (!live.scope.includes("agent:act")) throw new Skipped("the provider lists agent:act and did not grant it");
      const word = `blue-${rand(4).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
      await wait({ step: 4, title: "Approve one action", text: `Ask your agent, at ${new URL(site).host}, to do this. Check what your provider shows, and approve it.${profileVersion === "0.1" ? "" : ` If your provider does not have ${TOOL.name}, it left out an action whose schema it has to take on 0.2 (proposal 0013, section 9).`}`, copy: `Use ${TOOL.name} with the text ${word}` }, done => {
        plan = [({ req }) => req.socket.destroy(), // the answer is lost
          ({ reply }) => reply(409, { error: { code: 40902, message: "The first request is still running", data: { reason: "approval_in_progress" } } }),
          ({ stream }) => { stream({ resultType: "complete", content: [{ type: "text", text: "The note was saved." }] }); done(); }];
        onCall = x => { if (x.method === "tools/call") { show({ title: "The action arrived", text: "This site now pretends that its answer was lost, to see your provider repeat the call. It takes a few seconds." }); setTimeout(done, Math.min(patience, repeatWait)).unref(); } };
      });
      const runs = calls.filter(x => x.method === "tools/call"), first = runs[0], list = calls.slice(0, calls.indexOf(first)).filter(x => x.method === "tools/list");
      c.ok("8.3", "every call token of the provider is valid, and its headers match the body", calls.every(x => !x.bad.length), [...new Set(calls.flatMap(x => x.bad))].join("; "));
      c.ok("8.1", "calls carry no Origin header (SHOULD)", calls.every(x => x.origin === undefined), "Origin present", "WARN");
      c.ok("8.1", "the tool list is read to its last page, also behind an empty cursor", calls.some(x => x.method === "tools/list" && x.cursor === ""), "the second page was never asked for");
      c.ok("8.1", "the tool list is fetched after the grant, before any action is approved", list.filter(x => x.cursor === undefined).length >= 2, "only one tools/list before the call", "WARN");
      c.ok("8.1", "the tool list is fetched again right before the call", first && list.length > 0 && first.at - list.at(-1).at < 60_000, "no tools/list in the minute before");
      c.ok("8.2", "the call names the tool and the arguments that were approved", first?.name === TOOL.name && first.args?.text === word && Object.keys(first.args).length === 1, `got ${JSON.stringify(first?.args)}`);
      c.ok("8.5", "a call whose answer was lost is repeated (SHOULD)", runs.length >= 2, "it was not repeated", "WARN");
      c.ok("8.5", "a call still in progress is repeated (SHOULD)", runs.length >= 3, "it was not repeated", "WARN");
      if (runs.length >= 2) {
        c.ok("8.3", "a repeated call keeps its approval_id, tool and arguments", runs.every(x => x.claims.approval_id === first.claims.approval_id && x.name === first.name && JSON.stringify(x.args) === JSON.stringify(first.args)), "one of them changed");
        c.ok("8.5", "the first repeat waits at least 1 second", runs[1].at - first.at >= 950, `${runs[1].at - first.at} ms`);
      }
      await sleep(1500);
      c.ok("8.5", "a final answer is not followed by another call", calls.filter(x => x.method === "tools/call").length <= 3, "the call was sent again");
    } catch (e) { if (e instanceof Skipped && strangers) e.message += `. ${strangers} requests without a valid signature of the provider reached the action address, and were not counted`; throw e; } });

    if (bell) await part("bell", "rings", async () => {
      if (rings.length === 0 && profileVersion !== "0.1") await sleep(Math.min(3000, pollEvery)); // it may come after the reply was read
      if (profileVersion === "0.1") return void c.ok("0009", "a connection of 0.1 gets no ring", rings.length === 0, `${rings.length} came`);
      if (!c.ok("0009", "the reply rings at agent_events_url", rings.length > 0, "none came. A ring may be lost, and a site polls all the same", "WARN")) return;
      c.ok("0009", "every ring is one signed event for this site, new and in form", rings.every(x => !x.bad.length), [...new Set(rings.flatMap(x => x.bad))].join("; "));
      const silent = []; for (const id of new Set(rings.filter(x => !x.bad.length).map(x => x.task))) { const t = await rpc("GetTask", { id }, live.access); if (!t.json?.result?.task?.artifacts?.length && !t.json?.result?.artifacts?.length) silent.push(id); }
      c.ok("0009", "a ring is about a Task with something new to read", !silent.length, `${silent.length} Tasks have no Artifact`);
    });

    await part("connection.reconnect", "reconnecting", async () => {
      const old = live.access, tx = await connect(actions ? 5 : 4, "Connect a third time", "Allow the connection again, as when somebody comes back. It should replace the one you have.", CLIENT);
      live = await accept(await exchange(tx, CLIENT), tx, CLIENT);
      await dead(old, "a new connection ends the earlier one");
      const kept = await rpc("GetTask", { id: sent.task.id }, live.access); c.ok("6.5", "the new connection reads the messages of the earlier one", kept.json?.result?.id === sent.task.id, `code ${kept.json?.error?.code}`);
      const same = await rpc("SendMessage", sent.message, live.access); c.ok("6.5", "a messageId keeps identifying the same message", same.json?.result?.task?.id === sent.task.id, "a different Task");
      const a = await refresh(live.refresh), one = a.json?.refresh_token;
      if (!c.ok("6.4", "the new connection can be refreshed", a.status === 200, told(a))) return;
      if (one && one !== live.refresh) {
        const two = await refresh(one), last = two.json;
        const thief = await refresh(live.refresh); c.ok("6.4", "a refresh token that comes back later is refused", refusedWith(thief, "invalid_grant"), told(thief));
        await dead(last?.access_token ?? a.json.access_token, "that reuse ends the whole connection", "6.4");
      } else c.skip("6.4", "reuse of a rotated refresh token", "this provider does not rotate them for confidential clients");
    });

    await part("connection.public", "a site without a key", async () => {
      const tx = await connect(actions ? 6 : 5, "The last connection", "This time the site has no key of its own, so it may only send messages. Allow it. The check ends it at once.", PUBLIC);
      const r = await exchange(tx, PUBLIC), open = await accept(r, tx, PUBLIC);
      c.ok("5", "agent:act is not granted to a site without private_key_jwt", !open.scope.includes("agent:act"), "it was granted");
      const end = t => post(meta.revocation_endpoint, { token: t, ...auth(PUBLIC) }), next = await refresh(open.refresh, PUBLIC); c.ok("6.4", "refresh tokens of a public client are rotated", next.status === 200 && next.json?.refresh_token && next.json.refresh_token !== open.refresh, `${told(next)}, or the same token`);
      let token = next.json?.refresh_token ?? open.refresh, issued = [open.access, next.json?.access_token].filter(Boolean);
      // A site sends resource in every token request (6.1). The text does not say what a provider does without it, so tokens for
      // this inbox and an OAuth error are both right, and the report says which it was. Here, where the connection ends anyway.
      const bare = await post(meta.token_endpoint, { grant_type: "refresh_token", refresh_token: token, ...auth(PUBLIC) }), given = bare.status === 200 && !!bare.json?.access_token;
      // The new access token is one more, and takes the place of none: one that never worked would be refused after the
      // revocation too, and would hide that the earlier one still works. The same for the refresh token.
      const usable = given && await rpc("GetTask", { id: randomUUID() }, bare.json.access_token).then(r => r.status === 200, async e => { await end(bare.json.refresh_token ?? token); throw e; }), earlier = token;
      if (given) { issued.push(bare.json.access_token); token = bare.json.refresh_token ?? token; }
      if (c.ok("6.1", "a refresh without resource gets tokens for this inbox, or an OAuth error", usable || (!given && refusedWith(bare) && typeof bare.json?.error === "string"), given ? "the token does not work at the inbox" : told(bare), "WARN"))
        c.note(given ? "it gave tokens. Another provider may refuse this, so sites must always send resource" : `it was refused: ${told(bare)}`);
      if (!usable && token !== earlier) await end(earlier); // which of the two is good, nobody knows
      const gone = await end(token);
      c.ok("6.5", "the revocation endpoint accepts the site's refresh token", gone.status === 200, told(gone));
      await dead(issued, "revoking the refresh token stops the access token at once");
      const after = await refresh(token, PUBLIC); c.ok("6.5", "a revoked refresh token is refused with invalid_grant", refusedWith(after, "invalid_grant"), told(after));
    });
    // Whoever asks for a part that the provider does not say it has gets no pass for it.
    for (const [on, has, name, member] of [[data, offersData(meta), "data", "agent_data_request in authorization_details_types_supported"], [change, changes(meta), "change", "change-1 in agent_provider_change_supported"], [people, hasPeople(meta), "people", "agent_people_card_url"]]) if (on && !has) { c.lacks(name); c.skip("12", `the part ${name}`, `the provider does not publish ${member}`); }
    if (offersData(meta)) await part("data", "the data for one task", async () => {
      const ready = await checkRequests(c, { ids: { good: DATA, bare: CLIENT, open: PUBLIC }, push: async (details, { id, auth: a }) => (await push(id, { authorization_details: details, scope: "openid agent:inbox" }, a)).r,
        faultyAuth: () => faulty(DATA).slice(0, 4).map(([what, a]) => [what, auth(DATA, a)]) });
      if (!data) return; if (!ready) throw new Skipped("no request was taken");
      const want = wanted(), scope = "openid agent:inbox";
      await mustReturn("a request for data that the browser brings, and not the site itself, is refused with invalid_authorization_details", { authorization_details: want.details, scope }, ["invalid_authorization_details"], { id: DATA, section: "0008", view: { title: "Ask your provider one thing", text: "Press the button. Your provider should send you back at once, without asking you anything. If it shows a page that says so, follow its link to this site.", button: "Go to your provider" } });
      const { tx: made, r } = await push(DATA, { authorization_details: want.details, scope }); if (r.status !== 201) throw new Skipped(`the request was not taken: ${told(r)}`);
      const tx = await connect(undefined, "Connect a site that needs a few things", "This is another test site. Your provider asks what you want to give it: type exactly what is below, look at it once more, and approve. Nothing of it is about you.", DATA, { tx: { ...made, url: pushedAt(DATA, r.json.request_uri) }, copy: want.text });
      c.ok("0008", "the address that brings the person back has no value in it", !leaks(want.secrets, tx.answer), "a value is in it");
      const got = await exchange(tx, DATA), mine = await accept(got, tx, DATA);
      try {
        checkAnswer(c, got.json, want);
        c.ok("0008", "no value is in the ID token or the access token", !leaks(want.secrets, got.json.id_token, got.json.access_token), "a value is in one of them");
        const next = await refresh(mine.refresh, DATA); mine.refresh = next.json?.refresh_token ?? mine.refresh;
        c.ok("0008", "a refresh brings no data", next.status === 200 && !leaks(want.secrets, next.text) && !next.json.authorization_details?.some?.(d => d?.data !== undefined), next.status === 200 ? "data, or a value, is in it" : told(next));
        const again = await exchange(tx, DATA); c.ok("0008", "a used code is refused, and gives no value a second time", refusedWith(again, "invalid_grant") && !leaks(want.secrets, again.text), told(again));
      } finally { await post(meta.revocation_endpoint, { token: mine.refresh, ...auth(DATA) }).catch(() => {}); }
    });
    if (only[MOVE]) await part("change", "a change of provider", async () => {
      const list = inventedList({ handle, sites: [MOVE, CLIENT], trap: `${site}${TRAP}?to=${encodeURIComponent(handle)}` }), host = new URL(site).host;
      await until(() => arrivals.opened.length > 0, { title: "Bring the list of an old provider", text: `At your provider, open the page for somebody who comes from another provider, and paste the text below as the file of the old one. It is invented. Then open the first line of ${host} from that page: your provider should bring you back here.`, copy: list.text });
      c.ok("0017", "a line of the list opens the site's own door, with nothing about the person in the address", arrivals.opened.every(x => x === ""), `the address had the query ${arrivals.opened.find(x => x !== "")?.slice(0, 200)}`);
      const connectTo = async (title, text, id) => { const tx = await connect(undefined, title, text, id); return accept(await exchange(tx, id), tx, id); };
      const mine = await connectTo("Connect that site again", "This is the site of the first line. Allow the connection.", MOVE);
      try {
        c.ok("0017", "the ID token hands on the old provider's statement for that site, unchanged", mine.claims[CLAIM] === list.made[MOVE], mine.claims[CLAIM] === undefined ? "there is none" : "it is another text");
        live = await connectTo("Connect the other site again", "This is the site of the second line, the one of the rest of this check. It does not take statements. Allow the connection.", CLIENT);
        c.ok("0017", "a site that does not take statements gets none", live.claims[CLAIM] === undefined, "the ID token has one");
        c.ok("0017", "no address that the list gives is opened", !arrivals.trapped, `${arrivals.trapped} requests came to it`);
        const to = `${randomName(8)}@${new URL(site).hostname}`, text = await ask({ title: "Take the list to another provider", text: "At your provider, open the page for somebody who leaves, and make the file for the address below, with your passkey. Nobody has that address. Use a test account: the file lists the sites that it is connected to. Then open the file and paste all of it here. It goes only to this program.", copy: to, input: "The whole file", long: true, next: "Reading the file." });
        const read = await checkList(c, text, { issuer, handle, to, verified: signerOf, sites: { [MOVE]: { sub: mine.claims.sub, takes: true }, [CLIENT]: { sub: live.claims.sub, takes: false } }, secrets: [mine.access, mine.refresh, live.access, live.refresh] });
        const next = await refresh(mine.refresh, MOVE); mine.refresh = next.json?.refresh_token ?? mine.refresh; c.ok("0017", "making the list ends no connection", next.status === 200, told(next));
        if (!read) c.lacks("change");
      } finally { await post(meta.revocation_endpoint, { token: mine.refresh, ...auth(MOVE) }).catch(() => {}); }
    });
    if (hasPeople(meta)) await part("people", "people", async () => {
      if (!second) throw new Skipped(found.people ? "this website has a port in its origin, and the host of an address has none" : "what the provider publishes about people is not usable");
      const good = await second.rules(why => { throw new Skipped(why); });
      if (good && people) { await second.contact(until); await sleep(1000); second.settled(); } else if (people) c.lacks("people");
    });
    if (other) await part("mandates", "a mandate", async () => {
      if (!actions || !Array.isArray(meta.agent_mandates_supported)) throw new Skipped("the provider does not publish agent_mandates_supported and agent:act");
      const tx = await connect(undefined, "Connect a site that takes mandates", "This is another test site. It asks for a passkey of its own, because it checks what you sign. Allow the connection.", other.id), mine = await accept(await exchange(tx, other.id), tx, other.id);
      try {
        const done = await other.run({ claims: mine.claims, host: new URL(site).host, ask, until });
        if (done === "no") c.lacks("mandates");
      } finally { await post(meta.revocation_endpoint, { token: mine.refresh, ...auth(other.id) }).catch(() => {}); }
    });
    await leave();
    // The reuse of a refresh token ends a connection, and the owner may end one: only then there is a notice.
    if (ended.length) c.ok("0003", "every notice that a connection ended is one signed event, new and in form", ended.every(x => !x.bad.length), [...new Set(ended.flatMap(x => x.bad))].join("; "));
  } finally {
    show({ title: "The check is finished", text: "The result is in the terminal. You can close this page." }); say("Finished.");
    await sleep(300); server.closeAllConnections(); await new Promise(done => server.close(done));
  }
}
