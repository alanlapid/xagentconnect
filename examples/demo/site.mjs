// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. A pretend shop that connects to an owner's agent.
// It uses only what the specification says about the provider: everything is found from the handle.
// All state is in memory and the site's key is generated at start. Orders are invented.
import http from "node:http";
import { generateKeyPairSync, createHash, randomUUID } from "node:crypto";
import { signJwt, verifyEs256, signingKeys, thumbprint, decodeJwt, sha256 } from "../../conformance/lib/jwt.mjs";
import { normalizeHandle } from "../../conformance/lib/handle.mjs";
import { rand, esc, visible, page, readBody, cookies, setCookie, send, json, redirect } from "./web.mjs";

export const SITE = "https://shop.test";
const CLIENT_ID = `${SITE}/.well-known/agent-client/client.json`;
const REDIRECT_URI = `${SITE}/agent/callback`;
const MCP_URL = `${SITE}/mcp`;
const HOUR = 3600_000, POLL_MS = 30_000;
const fail = (status, message) => Object.assign(new Error(message), { status });

export const TOOLS = [
  { name: "hold_order", description: "Puts an order on hold so it does not ship yet. You can release it again on the shop's page.",
    inputSchema: { type: "object", properties: { order_id: { type: "string", pattern: "^[A-Za-z]-[0-9]{1,6}$" } }, required: ["order_id"], additionalProperties: false } },
  { name: "cancel_order", description: "Asks to cancel an order. Nothing is cancelled until you also confirm on the shop's own page. Once confirmed it cannot be undone.",
    inputSchema: { type: "object", properties: { order_id: { type: "string", pattern: "^[A-Za-z]-[0-9]{1,6}$" },
      reason: { type: "string", enum: ["no_longer_needed", "ordered_by_mistake"] } }, required: ["order_id", "reason"], additionalProperties: false } },
];

/** Handle normalization, spec 3.2. */
export function normalize(input) {
  try { return normalizeHandle(input); } catch { throw fail(400, "That is not a handle. It looks like name@provider.example."); }
}

/** Versions of the profile this site speaks, and the highest one the provider speaks too (2.1). */
const VERSIONS = ["0.1"];
export const pickVersion = (theirs, ours = VERSIONS) => ours.filter(v => Array.isArray(theirs) && theirs.includes(v))
  .sort((a, b) => { const [x, y] = [a, b].map(v => v.split(".").map(Number)); return y[0] - x[0] || y[1] - x[1]; })[0];

const stable = v => Array.isArray(v) ? `[${v.map(stable)}]` : v && typeof v === "object"
  ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`)}}` : JSON.stringify(v);
const MCP_VERSION = "2026-07-28", META = "io.modelcontextprotocol/";
/** Keys by RFC 7638 thumbprint, only those that can sign for the profile (8.3). An RSA key is not one of them. */
const byThumbprint = keys => new Map(signingKeys(keys).map(k => [thumbprint(k), k]));

export function createSite({ transport, now = () => Date.now(), onConnection } = {}) {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const privateJwk = { ...pair.privateKey.export({ format: "jwk" }), kid: rand(9) };
  const publicJwk = { ...pair.publicKey.export({ format: "jwk" }), kid: privateJwk.kid, alg: "ES256", use: "sig" };
  const sessions = new Map(), accounts = new Map(), jtis = new Map(), approvals = new Map(), keyCache = new Map();
  const flags = { sse: false }; // tests: answer MCP requests as an event stream
  let base = "";

  async function document(url, type = /json/) {
    const r = await transport.fetch(url);
    if (r.status !== 200 || !r.json || !type.test(r.headers.get("content-type") ?? "")) throw fail(502, "The provider could not be reached or answered badly.");
    return r.json;
  }

  // --- Discovery (4) -------------------------------------------------------------------------------
  async function discover(typed) {
    const { handle, host, resource } = normalize(typed);
    let wf;
    try { wf = await transport.fetch(`https://${host}/.well-known/webfinger?resource=${encodeURIComponent(resource)}`); }
    catch { throw fail(400, "No agent found for that handle. (This demo only knows provider.test.)"); }
    const link = rel => { const found = wf.json?.links?.filter(l => l.rel === rel) ?? []; return found.length === 1 ? found[0].href : null; };
    // The profile's own issuer relation, if the domain publishes it, replaces the OpenID one (4.1).
    const own = "urn:agent-handle:rel:issuer";
    const issuer = link(wf.json?.links?.some?.(l => l.rel === own) ? own : "http://openid.net/specs/connect/1.0/issuer"), cardUrl = link("urn:agent-handle:rel:agent-card");
    if (wf.status !== 200 || wf.json?.subject !== resource || !issuer || !cardUrl) throw fail(400, "No agent found for that handle.");
    const meta = await document(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
    const https = k => typeof meta[k] === "string" && meta[k].startsWith("https://");
    if (meta.issuer !== issuer || !["authorization_endpoint", "token_endpoint", "jwks_uri", "revocation_endpoint"].every(https) ||
        !pickVersion(meta.agent_profile_versions_supported) || !meta.code_challenge_methods_supported?.includes("S256") ||
        meta.authorization_response_iss_parameter_supported !== true || meta.client_id_metadata_document_supported !== true)
      throw fail(502, "That provider does not support this profile.");
    const card = await document(cardUrl);
    const iface = card.supportedInterfaces?.find(i => i.protocolBinding === "JSONRPC" && i.protocolVersion === "1.0");
    if (!iface?.url) throw fail(502, "That agent has no usable inbox.");
    const inbox = new URL(iface.url);
    const prm = await document(`${inbox.origin}/.well-known/oauth-protected-resource${inbox.pathname}`);
    if (prm.resource !== iface.url || !prm.authorization_servers?.includes(issuer)) throw fail(502, "The inbox does not match the provider.");
    return { handle, issuer, meta, inbox: iface.url, tenant: iface.tenant, version: pickVersion(meta.agent_profile_versions_supported) };
  }

  // --- OAuth client (6) ----------------------------------------------------------------------------
  function clientAuth(issuer) {
    const t = Math.floor(now() / 1000);
    return { client_id: CLIENT_ID, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
      client_assertion: signJwt({ typ: "client-authentication+jwt", alg: "ES256", kid: privateJwk.kid },
        { iss: CLIENT_ID, sub: CLIENT_ID, aud: issuer, jti: randomUUID(), iat: t, exp: t + 60 }, privateJwk) };
  }
  const post = (url, fields) => transport.fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  const revoke = (meta, token) => post(meta.revocation_endpoint, { token, ...clientAuth(meta.issuer) }).catch(() => {});

  async function callback(session, query) {
    const tx = session.tx; session.tx = undefined;
    if (!tx || query.get("state") !== tx.state) throw fail(400, "This sign-in does not belong to this browser session. Start again.");
    if (query.get("iss") !== tx.issuer) throw fail(400, "The answer came from an unexpected provider.");
    if (query.get("error")) throw fail(400, `The connection was not allowed (${query.get("error").slice(0, 40)}).`);
    const r = await post(tx.meta.token_endpoint, { grant_type: "authorization_code", code: query.get("code") ?? "", redirect_uri: REDIRECT_URI,
      code_verifier: tx.verifier, resource: tx.inbox, ...clientAuth(tx.issuer) });
    const t = r.json;
    if (r.status !== 200 || !t?.access_token || !t.refresh_token || !t.id_token) throw fail(502, "The provider refused the code.");
    const keys = signingKeys((await document(tx.meta.jwks_uri)).keys); // every other key is ignored (8.3)
    let claims;
    try {
      const header = decodeJwt(t.id_token).header;
      const key = keys.find(k => k.kid === header.kid);
      if (!key || !verifyEs256(t.id_token, key)) throw new Error("signature");
      claims = decodeJwt(t.id_token).claims;
      const s = now() / 1000;
      if (claims.iss !== tx.issuer || claims.aud !== CLIENT_ID || claims.nonce !== tx.nonce || !(claims.exp > s - 30) || !(claims.iat <= s + 30) ||
          typeof claims.sub !== "string" || claims.agent_handle !== tx.handle) throw new Error("claims");
    } catch {
      await revoke(tx.meta, t.refresh_token);
      throw fail(502, "The provider's answer does not match the handle you typed. Nothing was connected.");
    }
    const id = JSON.stringify([claims.iss, claims.sub]);
    const old = accounts.get(id);
    const account = { id, iss: claims.iss, sub: claims.sub, handle: tx.handle, inbox: tx.inbox, tenant: tx.tenant, meta: tx.meta,
      version: tx.version, access: t.access_token, refresh: t.refresh_token, scopes: t.scope.split(" "), suspended: false, pinned: byThumbprint(keys),
      messages: old?.messages ?? [], log: old?.log ?? [],
      orders: old?.orders ?? [{ id: "A-100", item: "Desk lamp", state: "not shipped" }, { id: "A-101", item: "Notebook, 3 pack", state: "not shipped" }] };
    keyCache.set(claims.iss, { at: now(), keys, endorsements: tx.meta.agent_key_endorsements ?? [] });
    accounts.set(id, account);
    for (const s of sessions.values()) if (s.account === id) s.account = undefined; // one live link per (iss, sub)
    session.account = id;
    onConnection?.({ iss: account.iss, sub: account.sub, inbox: account.inbox, accessToken: account.access });
  }

  // One refresh at a time per connection. If the answer is lost, the same token is sent again at once: the provider
  // repeats its answer for 60 seconds (6.4).
  const refresh = a => a.refreshing ??= doRefresh(a).finally(() => { a.refreshing = undefined; });
  async function doRefresh(a) {
    let r;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { r = await post(a.meta.token_endpoint, { grant_type: "refresh_token", refresh_token: a.refresh, resource: a.inbox, ...clientAuth(a.iss) }); } catch { r = undefined; }
      if (r && r.status < 500) break;
      // Retry-After on a 5xx is honoured, but not past the provider's 60 second window (2.3, 6.4).
      const after = Number(r?.headers.get("retry-after")) || 0;
      if (after > 0 && attempt < 2) await new Promise(done => setTimeout(done, Math.min(after, 30) * 1000));
    }
    if (r?.status !== 200) { if (r?.json?.error === "invalid_grant") a.suspended = true; return false; }
    a.access = r.json.access_token; a.refresh = r.json.refresh_token ?? a.refresh; // a provider that does not rotate may leave it out (6.4)
    return true;
  }

  // --- A2A client (7) ------------------------------------------------------------------------------
  async function a2a(a, method, params) {
    const call = () => transport.fetch(a.inbox, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: a.tenant ? { tenant: a.tenant, ...params } : params }),
      headers: { "content-type": "application/json", "a2a-version": "1.0", authorization: `Bearer ${a.access}` } });
    let r = await call();
    if (r.status === 401 && await refresh(a)) r = await call();
    if (r.status === 401) { a.suspended = true; throw fail(403, "The provider no longer accepts this connection. Connect again."); }
    if (r.status === 429) throw fail(429, "The provider asks us to wait before sending more.");
    if (r.json?.error?.code === -32001) throw fail(404, "The provider no longer has that message.");
    if (!r.json?.result) throw fail(502, "The provider refused the request.");
    return r.json.result;
  }

  // --- Call token verification (8.3) ---------------------------------------------------------------
  async function providerKeys(a, kid) {
    let c = keyCache.get(a.iss);
    const age = c ? now() - c.at : Infinity;
    if (age >= HOUR || (!c.keys.some(k => k.kid === kid) && age >= 5000)) { // rate limited refetch
      const meta = await document(`${a.iss}/.well-known/openid-configuration`);
      if (meta.issuer !== a.iss) throw new Error("issuer changed");
      c = { at: now(), keys: (await document(meta.jwks_uri)).keys, endorsements: meta.agent_key_endorsements ?? [] };
      keyCache.set(a.iss, c);
    }
    return c;
  }
  /** The current keys this connection may trust: those pinned, or reached from a pinned key through the endorsements.
   *  They become the new pins, so a key the provider has retired cannot start a later chain (8.3, dropping old pins).
   *  Keys are compared by thumbprint. A kid only says which key to try. */
  function trustedKeys(a, c) {
    const known = new Map(a.pinned);
    const list = c.endorsements.map(jws => { try { return { jws, ...decodeJwt(jws) }; } catch { return null; } }).filter(Boolean);
    for (let changed = true; changed;) {
      changed = false;
      for (const e of list) {
        const [next] = signingKeys([e.claims?.jwk]);
        if (e.header.typ !== "agent-key+jwt" || e.claims.iss !== a.iss || !next || known.has(thumbprint(next))) continue;
        if ([...known.values()].some(k => k.kid === e.header.kid && verifyEs256(e.jws, k))) { known.set(thumbprint(next), next); changed = true; }
      }
    }
    const current = byThumbprint(c.keys);
    const trusted = new Map([...current].filter(([t]) => known.has(t)));
    if (trusted.size) a.pinned = trusted;
    else if (current.size) a.suspended = true; // new keys and no endorsement chain
    return [...trusted.values()];
  }

  async function authenticateCall(req, body, method) {
    try {
      for (const [id, until] of jtis) if (until < now() / 1000) jtis.delete(id);
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      const { header: h, claims: c } = decodeJwt(token);
      const a = accounts.get(JSON.stringify([c.iss, c.sub]));
      if (!a || a.suspended || !a.scopes.includes("agent:act") || h.typ !== "agent-call+jwt" || h.alg !== "ES256") return null;
      // Only keys that are both current and trusted for this connection are tried.
      if (!trustedKeys(a, await providerKeys(a, h.kid)).some(k => k.kid === h.kid && verifyEs256(token, k))) return null;
      const s = Math.floor(now() / 1000);
      if (c.aud !== CLIENT_ID || !Number.isInteger(c.iat) || !Number.isInteger(c.exp) || c.iat > s + 30 || c.exp < s - 30 || c.exp - c.iat > 60 ||
          c.htm !== req.method || c.htu !== MCP_URL || c.body_sha256 !== sha256(body) || typeof c.jti !== "string") return null;
      // approval_id is REQUIRED on tools/call and forbidden everywhere else.
      if (method === "tools/call" ? typeof c.approval_id !== "string" || !c.approval_id : c.approval_id !== undefined) return null;
      const jti = `${c.iss} ${c.jti}`;
      if (jtis.has(jti)) return null;
      jtis.set(jti, c.exp + 30);
      return { account: a, claims: c };
    } catch { return null; }
  }

  function execute(a, name, args) {
    const tool = TOOLS.find(t => t.name === name);
    const props = tool?.inputSchema.properties;
    const ok = tool && args && typeof args === "object" && Object.keys(args).every(k => Object.hasOwn(props, k)) &&
      tool.inputSchema.required.every(k => typeof args[k] === "string" && (props[k].enum ? props[k].enum.includes(args[k]) : new RegExp(props[k].pattern).test(args[k])));
    const say = (text, isError) => ({ content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) });
    if (!ok) return say("Unknown tool or arguments.", true);
    // The site's own authorization: only orders of the linked account.
    const order = a.orders.find(o => o.id === args.order_id);
    if (!order) return say("There is no such order on this account.", true);
    if (order.state === "cancelled") return say(`Order ${order.id} is already cancelled.`, true);
    if (name === "hold_order") { order.state = "on hold"; a.log.push(`Approved action received: ${order.id} put on hold.`); return say(`Order ${order.id} is now on hold.`); }
    // Irreversible, so the site asks for its own confirmation (9, 8.4).
    order.pendingCancel = args.reason;
    a.log.push(`Approved action received: cancel ${order.id}. Waiting for your confirmation here.`);
    return say(`Nothing has happened yet. Confirm the cancellation of ${order.id} at ${SITE}/ while signed in to the shop.`);
  }

  async function mcp(req, res) {
    const body = await readBody(req, 64 * 1024);
    let m; try { m = JSON.parse(body); } catch { return json(res, 400); }
    const who = await authenticateCall(req, body, m.method);
    if (!who) return json(res, 401, undefined, { "www-authenticate": req.headers.authorization ? 'Bearer error="invalid_token"' : "Bearer" });
    const send = message => flags.sse
      ? (res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }), res.write(`: a stream may stay open\n\nevent: message\ndata: ${JSON.stringify(message)}\n\n`))
      : json(res, 200, message);
    const reply = result => send({ jsonrpc: "2.0", id: m.id, result: { resultType: "complete", ...result } });
    const refuse = (status, code, message, data) => json(res, status, { jsonrpc: "2.0", id: m.id, error: { code, message, ...(data ? { data } : {}) } });
    // MCP 2026-07-28: the headers must repeat what the body says (8.1). After this only the signed body counts.
    const meta = m.params?._meta, version = meta?.[`${META}protocolVersion`];
    if (typeof version !== "string" || typeof meta[`${META}clientCapabilities`] !== "object") return refuse(400, -32602, "Missing _meta fields");
    if (req.headers["mcp-protocol-version"] !== version || req.headers["mcp-method"] !== m.method || (m.method === "tools/call" && req.headers["mcp-name"] !== m.params.name))
      return refuse(400, -32020, "Header mismatch");
    if (version !== MCP_VERSION) return refuse(400, -32022, "Unsupported protocol version", { supported: [MCP_VERSION], requested: version });
    if (m.method === "server/discover") return reply({ supportedVersions: [MCP_VERSION], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" });
    if (m.method === "tools/list") return reply({ tools: TOOLS, ttlMs: 0, cacheScope: "private" });
    if (m.method !== "tools/call") return refuse(404, -32601, "Method not found");
    // One execution per (iss, sub, approval_id). Nothing between the lookup and the write awaits,
    // so there is no "in progress" here, and a provider that disconnects cannot undo the record (8.1).
    const key = JSON.stringify([who.claims.iss, who.claims.sub, who.claims.approval_id]);
    const what = stable([m.params?.name, m.params?.arguments]);
    const before = approvals.get(key);
    if (before) return before.what === what ? reply(before.result) : refuse(409, 40901, "This approval_id was used for another call", { reason: "approval_conflict" });
    const result = execute(who.account, m.params?.name, m.params?.arguments);
    approvals.set(key, { what, result, at: now() });
    return reply(result);
  }

  // --- Pages ---------------------------------------------------------------------------------------
  const html = (res, title, body, status = 200) => send(res, status, page("Website (shop.test): a pretend shop", title, body));

  function home(res, s, a) {
    const hidden = `<input type="hidden" name="csrf" value="${s.csrf}">`;
    if (!a) return html(res, "Connect your agent", `<section><p>Type the handle of your agent.</p><form method="post" action="/connect">${hidden}
      <input type="text" name="handle" value="alan@provider.test" required><button>Connect</button></form></section>`);
    html(res, "Your account", `
      <p>Connected to <b>${esc(a.handle)}</b>${a.suspended ? " <b>(suspended: connect again)</b>" : ""}</p>
      <section><h2>Orders (invented)</h2><table><tr><th>Order</th><th>Item</th><th>State</th></tr>${a.orders.map(o => `<tr><td>${o.id}</td><td>${esc(o.item)}</td><td>${o.state}
        ${o.pendingCancel ? `<br>Your agent asked to cancel this (${esc(o.pendingCancel)}).<form method="post" action="/orders/confirm">${hidden}<input type="hidden" name="order" value="${o.id}">
        <button name="answer" value="yes">Confirm cancellation</button><button name="answer" value="no">Keep the order</button></form>` : ""}</td></tr>`).join("")}</table></section>
      <section><h2>What reached the shop</h2>${a.log.length ? `<ul>${a.log.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : "<p>No approved actions yet.</p>"}
        <p class="muted">The shop cannot verify that you approved them. That is the provider's word (spec, section 9).</p></section>
      <section><h2>Message your agent</h2><form method="post" action="/message">${hidden}<input type="text" name="text" required maxlength="4000" value="Your order A-100 is ready to ship. Is the address still right?">
        <button>Send</button></form>
        ${a.messages.map(m => `<p>Sent:</p><pre>${esc(visible(m.text))}</pre>${m.replies.map(r => `<p>Reply (untrusted text):</p><pre>${esc(visible(r))}</pre>`).join("") || "<p class='muted'>No reply yet.</p>"}`).join("")}
        ${a.messages.length ? `<form method="post" action="/poll">${hidden}<button>Check for replies</button></form><p class="muted">Each message is checked at most once every 30 seconds.</p>` : ""}</section>
      <form method="post" action="/disconnect">${hidden}<button>Disconnect</button></form>`);
  }

  async function route(req, res) {
    const url = new URL(req.url, SITE), path = url.pathname, get = req.method === "GET", isPost = req.method === "POST";
    if (get && path === new URL(CLIENT_ID).pathname) return json(res, 200, { client_id: CLIENT_ID, client_name: "Demo Shop", redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      token_endpoint_auth_methods_supported: ["private_key_jwt"], id_token_signed_response_alg: "ES256", jwks_uri: `${SITE}/agent/jwks.json`, agent_actions_mcp_url: MCP_URL });
    if (get && path === "/agent/jwks.json") return json(res, 200, { keys: [publicJwk] });
    if (isPost && path === "/mcp") return mcp(req, res);

    if (req.headers.host !== new URL(base).host) throw fail(421, `Open this page at ${base}`);
    let s = sessions.get(cookies(req).shop), form;
    const start = old => { const id = rand(); const next = { ...old, id, csrf: rand() }; sessions.delete(old?.id); sessions.set(id, next); setCookie(res, "shop", id); return next; };
    if (get && path === "/") { s ??= start(); return home(res, s, accounts.get(s.account)); }
    if (get && path === "/agent/callback") {
      if (!s) throw fail(400, "No sign-in in progress in this browser.");
      await callback(s, url.searchParams);
      start(s); // new session id once the account is linked
      return redirect(res, "/");
    }
    if (!isPost) throw fail(404, "Not found.");
    if (req.headers.origin !== base) throw fail(403, "Cross-site submission refused.");
    form = new URLSearchParams((await readBody(req, 64 * 1024)).toString());
    if (!s || form.get("csrf") !== s.csrf) throw fail(403, "Stale form. Reload the page.");

    if (path === "/connect") {
      const d = await discover(form.get("handle"));
      const verifier = rand(32);
      s.tx = { ...d, state: rand(), nonce: rand(), verifier };
      return redirect(res, transport.browserUrl(`${d.meta.authorization_endpoint}?${new URLSearchParams({ response_type: "code", client_id: CLIENT_ID,
        redirect_uri: REDIRECT_URI, scope: "openid agent:inbox agent:act", resource: d.inbox, login_hint: d.handle, agent_profile_version: d.version, state: s.tx.state, nonce: s.tx.nonce,
        code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" })}`));
    }
    const a = accounts.get(s.account);
    if (!a) throw fail(403, "Connect your agent first.");
    if (path === "/message") {
      const text = (form.get("text") ?? "").slice(0, 4000);
      const result = await a2a(a, "SendMessage", { message: { messageId: randomUUID(), role: "ROLE_USER", parts: [{ text }] }, configuration: { returnImmediately: true } });
      a.messages.push({ text, taskId: result.task.id, replies: [], polled: 0, done: false });
    } else if (path === "/poll") {
      for (const m of a.messages) {
        if (m.done || now() - m.polled < POLL_MS) continue;
        m.polled = now();
        let task;
        try { task = await a2a(a, "GetTask", { id: m.taskId }); } catch (e) { if (e.status !== 404) throw e; m.done = true; continue; }
        m.replies = (task.artifacts ?? []).map(x => x.parts.map(p => String(p.text ?? "")).join("\n"));
        m.done = task.status.state === "TASK_STATE_COMPLETED";
      }
    } else if (path === "/orders/confirm") {
      const order = a.orders.find(o => o.id === form.get("order"));
      if (!order?.pendingCancel) throw fail(400, "Nothing to confirm.");
      if (form.get("answer") === "yes") order.state = "cancelled";
      a.log.push(form.get("answer") === "yes" ? `You confirmed: ${order.id} cancelled.` : `You kept ${order.id}.`);
      delete order.pendingCancel;
    } else if (path === "/disconnect") {
      await revoke(a.meta, a.refresh);
      accounts.delete(a.id); s.account = undefined;
    } else throw fail(404, "Not found.");
    return redirect(res, "/");
  }

  const server = http.createServer((req, res) => route(req, res).catch(e => {
    if (res.headersSent) return res.end();
    html(res, "That did not work", `<p>${esc(e.status ? e.message : "Something went wrong.")}</p><p><a href="/">Back</a></p>`, e.status ?? 400);
  }));
  return { server, clientId: CLIENT_ID, setBrowserOrigin(origin) { base = origin; }, testing: { accounts, flags } };
}
