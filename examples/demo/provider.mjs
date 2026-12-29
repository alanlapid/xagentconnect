// DEMONSTRATION ONLY. NOT PRODUCTION-SAFE. NOT A CERTIFIED OR COMPLETE PROVIDER.
// A minimal xAgentConnect v0.1 provider, written from the specification with node: modules only.
// It shares no protocol code with the demo site or the checker. All state is in memory and every key
// is generated at start. There is no AI: the "agent" is the small rule in draftArguments().
// What it does and does not implement is listed in README.md.
import http from "node:http";
import { generateKeyPairSync, createPublicKey, createHash, createHmac, sign, verify, randomUUID } from "node:crypto";
import { rand, esc, visible, page, readBody, cookies, setCookie, send, json, redirect } from "./web.mjs";

export const ISSUER = "https://provider.test";
const DAY = 864e5;
const b64 = v => Buffer.from(v).toString("base64url");
const sha = v => createHash("sha256").update(v).digest();
const fail = (status, message, headers) => Object.assign(new Error(message), { status, headers });

// --- JOSE (ES256 only) ---------------------------------------------------------------------------
const newKey = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const kid = rand(9);
  return { kid, privateKey, publicJwk: { ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" } };
};
function jws(key, typ, claims) {
  const input = `${b64(JSON.stringify({ typ, alg: "ES256", kid: key.kid }))}.${b64(JSON.stringify(claims))}`;
  return `${input}.${b64(sign("sha256", Buffer.from(input), { key: key.privateKey, dsaEncoding: "ieee-p1363" }))}`;
}
function openJws(token, keys) {
  const [h, p, s, extra] = String(token).split(".");
  if (!s || extra !== undefined) throw new Error("not a compact JWS");
  const header = JSON.parse(Buffer.from(h, "base64url")), claims = JSON.parse(Buffer.from(p, "base64url"));
  // Only a P-256 key for ES256 with this kid counts. Every other key is ignored (5, 8.3).
  const jwk = keys.find(k => k?.kty === "EC" && k.crv === "P-256" && k.kid === header.kid && [undefined, "ES256"].includes(k.alg) && [undefined, "sig"].includes(k.use));
  if (header.alg !== "ES256" || header.crit !== undefined || typeof header.kid !== "string" || !jwk || !verify("sha256", Buffer.from(`${h}.${p}`),
    { key: createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))) throw new Error("bad signature");
  return { header, claims };
}

// --- The subset of JSON Schema this demo accepts for tool arguments (anything else is refused) ------
const KEYWORDS = { object: ["type", "properties", "required", "additionalProperties"], string: ["type", "enum", "pattern", "maxLength", "description"],
  number: ["type", "enum"], integer: ["type", "enum"], boolean: ["type"] };
export function invalid(schema, value) {
  const allowed = KEYWORDS[schema?.type];
  if (!allowed || Object.keys(schema).some(k => !allowed.includes(k))) return "schema uses something this demo does not support";
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return "not an object";
    if ((schema.required ?? []).some(k => !Object.hasOwn(value, k))) return "a required argument is missing";
    for (const [k, v] of Object.entries(value)) {
      if (!Object.hasOwn(schema.properties ?? {}, k)) return "undeclared argument";
      const e = invalid(schema.properties[k], v);
      if (e) return e;
    }
    return null;
  }
  if (schema.type === "integer" ? !Number.isInteger(value) : typeof value !== schema.type) return "wrong type";
  if (schema.enum && !schema.enum.includes(value)) return "not one of the allowed values";
  if (schema.maxLength !== undefined && [...value].length > schema.maxLength) return "too long";
  if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) return "does not match the pattern";
  return null;
}

/** The answer to request 1 in a JSON body or an event stream (8.1): MCP lets the server choose. */
function rpcAnswer(type, text) {
  if (!/^text\/event-stream\b/i.test(type ?? "")) { try { return JSON.parse(text); } catch { return; } }
  for (const event of text.replace(/\r\n?/g, "\n").split("\n\n").slice(0, -1)) {
    const data = event.split("\n").filter(l => l.startsWith("data:")).map(l => l.slice(5)).join("\n");
    let m; try { m = JSON.parse(data); } catch { continue; } // a comment, or not for us
    if (m?.id === 1 && (m.result || m.error)) return m;
  }
}

/** The stand-in for an agent: fixed rules, no model. It reads only this site's tools and the owner's words. */
export function draftArguments(tools, instruction) {
  const words = instruction.split(/[\s,;:!?]+/).map(w => w.replace(/\.+$/, "")).filter(Boolean);
  const lower = words.map(w => w.toLowerCase());
  const matches = tools.filter(t => lower.includes(t.name.split("_")[0]));
  if (matches.length !== 1) throw fail(400, `Say which action you want, using one of these words: ${tools.map(t => t.name.split("_")[0]).join(", ")}.`);
  const tool = matches[0], args = {};
  for (const [name, s] of Object.entries(tool.inputSchema?.properties ?? {})) {
    if (s.enum) args[name] = s.enum.find(v => String(v).split("_").some(p => p.length > 3 && lower.includes(p))) ?? s.enum[0];
    else if (s.pattern) { const w = words.find(x => new RegExp(s.pattern, "u").test(x)); if (w !== undefined) args[name] = w; }
  }
  return { tool, args };
}

const appearsIn = (value, text) => new RegExp(`(?<![\\w-])${String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "u").test(text);

export function createProvider({ transport, setupToken = rand(), now = () => Date.now(), onConnection, retryBase = 1000, profileVersion = "0.1" } = {}) {
  // Above 0.1 it only makes connections of that version, for testing a site (run.mjs --profile-version). It has none of the modules.
  const versions = ["0.1", "0.2", "0.3"].slice(0, ["0.1", "0.2", "0.3"].indexOf(profileVersion) + 1);
  let signing = newKey();
  let published = [signing.publicJwk];
  const endorsements = [];
  const pairwiseSecret = rand(32);
  const localName = "alan", handle = `${localName}@${new URL(ISSUER).host}`;
  const inbox = `${ISSUER}/agents/${localName}/a2a`;
  const owner = { credential: null, discoverable: true };
  const sessions = new Map(), challenges = new Map(), transactions = new Map(), codes = new Map(), grants = new Map(),
    accessTokens = new Map(), refreshTokens = new Map(), assertionIds = new Map(), clientCache = new Map(),
    tasks = new Map(), byMessage = new Map(), proposals = new Map(), windows = new Map();
  // Proposal 0001, a draft for v0.2, for testing a site only (run.mjs --save): one key for each site that asks for proofs.
  // It lies in this process and in the saved file, so that the checker can sign with it too. It is NOT the owner's passkey:
  // a real provider never has the key, and a proof made like this shows nothing about an owner.
  const proofKeys = new Map();
  const proofKeyFor = (clientId, m) => {
    if (!onConnection || !["requested", "required"].includes(m.agent_approval_proof)) return;
    if (!proofKeys.has(clientId)) proofKeys.set(clientId, { rp_id: new URL(ISSUER).hostname, origin: ISSUER, credential_id: rand(16), key: newKey() });
    return proofKeys.get(clientId);
  };
  function proofOf(grant, tool, args, approvalId) {
    const k = grant.proofKey, iat = Math.floor(now() / 1000);
    const statement = Buffer.from(JSON.stringify({ type: "urn:agent-handle:approval:1", iss: ISSUER, aud: grant.clientId, sub: grant.sub, approval_id: approvalId, tool, arguments: args, iat, exp: iat + 900, nonce: rand(16) }));
    const client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: b64(sha(Buffer.concat([Buffer.from("xac-approval-v1\0"), statement]))), origin: k.origin, crossOrigin: false }));
    const auth = Buffer.concat([sha(k.rp_id), Buffer.from([0x05, 0, 0, 0, 0])]);
    return { "com.xagentconnect/approval-proof": { type: "webauthn-1", statement: b64(statement), authenticatorData: b64(auth), clientDataJSON: b64(client),
      signature: b64(sign("sha256", Buffer.concat([auth, sha(client)]), k.key.privateKey)) } };
  }
  let base = ""; // the origin the owner's browser uses, set after listen

  const limit = (key, max, ms = 60_000) => {
    const t = now(), w = windows.get(key);
    if (!w || t - w.start >= ms) { windows.set(key, { start: t, n: 1 }); return true; }
    return ++w.n <= max;
  };
  const liveGrants = () => [...grants.values()].filter(g => g.active && !g.revoked);
  function revokeGrant(g) {
    g.revoked = true;
    clearTimeout(g.timer);
    for (const p of proposals.values()) if (p.grant === g && p.status === "pending") p.status = "cancelled (access revoked)";
  }

  // --- WebAuthn: the owner's passkey (spec 6.3, 8.2 rule 5) ---------------------------------------
  function challenge(purpose, binding) {
    const value = rand(32);
    challenges.set(value, { purpose, binding: JSON.stringify(binding), until: now() + 5 * 60_000 });
    return value;
  }
  function checkClientData(raw, type, purpose, binding) {
    const data = JSON.parse(raw);
    const c = challenges.get(data.challenge);
    challenges.delete(data.challenge); // single use
    if (!c || c.until < now() || c.purpose !== purpose || c.binding !== JSON.stringify(binding)) throw fail(403, "Stale or unknown challenge.");
    if (data.type !== type || data.origin !== base || data.crossOrigin === true) throw fail(403, "Passkey response is for another page.");
  }
  function checkAuthData(authData) {
    if (!authData.subarray(0, 32).equals(sha(new URL(base).hostname))) throw fail(403, "Passkey is for another site.");
    if ((authData[32] & 0x05) !== 0x05) throw fail(403, "The passkey did not verify the user."); // UP and UV
  }
  function verifyAssertion(field, purpose, binding) {
    let a;
    try { a = JSON.parse(field); } catch { throw fail(403, "A passkey confirmation is required."); }
    if (!a) throw fail(403, "A passkey confirmation is required.");
    if (!owner.credential || a.id !== owner.credential.id) throw fail(403, "Unknown passkey.");
    const clientData = Buffer.from(a.clientDataJSON, "base64url"), authData = Buffer.from(a.authenticatorData, "base64url");
    checkClientData(clientData, "webauthn.get", purpose, binding);
    checkAuthData(authData);
    if (!verify("sha256", Buffer.concat([authData, sha(clientData)]), owner.credential.key, Buffer.from(a.signature, "base64url")))
      throw fail(403, "Passkey signature does not verify.");
  }
  function register(field) {
    const a = JSON.parse(field);
    const authData = Buffer.from(a.authenticatorData, "base64url");
    checkClientData(Buffer.from(a.clientDataJSON, "base64url"), "webauthn.create", "setup", "setup");
    checkAuthData(authData);
    const id = authData.subarray(55, 55 + authData.readUInt16BE(53)).toString("base64url");
    const key = createPublicKey({ key: Buffer.from(a.publicKey, "base64url"), format: "der", type: "spki" });
    if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails.namedCurve !== "prime256v1") throw fail(400, "Only ES256 passkeys.");
    owner.credential = { id, key };
  }
  const passkeyButton = (label, chal, { name = "decision", value = "approve", create = false } = {}) => {
    const options = create
      ? { challenge: chal, rp: { id: new URL(base).hostname, name: "Demo provider" }, user: { id: b64(localName), name: handle, displayName: handle },
          pubKeyCredParams: [{ type: "public-key", alg: -7 }], authenticatorSelection: { userVerification: "required" }, attestation: "none" }
      : { challenge: chal, rpId: new URL(base).hostname, userVerification: "required", allowCredentials: [{ type: "public-key", id: owner.credential.id }] };
    return `<input type="hidden" name="assertion"><button type="button" name="${name}" value="${value}" data-passkey="${create ? "create" : "get"}"
      data-options="${esc(JSON.stringify(options))}">${esc(label)}</button><p role="alert" data-error></p>`;
  };

  // --- Sites: client ID metadata documents (spec 5) and client authentication (6.1) ----------------
  async function client(clientId) {
    let u;
    try { u = new URL(clientId); } catch { throw fail(400, "client_id is not a URL."); }
    if (u.protocol !== "https:" || u.href !== clientId || /[?#]/.test(clientId) || u.username || u.password || !u.pathname.startsWith("/.well-known/agent-client/") ||
        /\/(\.|%2e){1,2}(\/|$)|%2f|%5c/i.test(clientId)) throw fail(400, "client_id is not an allowed URL.");
    const hit = clientCache.get(clientId);
    if (hit && now() - hit.at < 60_000) return hit.metadata;
    if (!limit("cimd", 30)) throw fail(429, "Too many client metadata fetches.");
    const r = await transport.fetch(clientId, { timeout: 5000 });
    const m = r.json;
    const sameOrigin = v => { try { return new URL(v).origin === u.origin; } catch { return false; } };
    // private_key_jwt needs keys: one of jwks and jwks_uri, the second on the site's own origin (5).
    const keysOk = m && (m.jwks_uri === undefined || sameOrigin(m.jwks_uri)) && !(m.jwks && m.jwks_uri) &&
      (!m.token_endpoint_auth_methods_supported?.includes?.("private_key_jwt") || !!(m.jwks || m.jwks_uri));
    if (r.status !== 200 || !/^application\/json\b/.test(r.headers.get("content-type") ?? "") || r.text.length > 5120 || !m ||
        m.client_id !== clientId || m.client_secret !== undefined || m.id_token_signed_response_alg !== "ES256" ||
        !Array.isArray(m.redirect_uris) || !m.redirect_uris.every(sameOrigin) || !Array.isArray(m.token_endpoint_auth_methods_supported) ||
        !keysOk || (m.agent_actions_mcp_url !== undefined && (!sameOrigin(m.agent_actions_mcp_url) || /[?#]/.test(m.agent_actions_mcp_url)))) throw fail(400, "The site's client metadata is not acceptable.");
    clientCache.set(clientId, { at: now(), metadata: m });
    return m;
  }
  async function authenticateClient(form) {
    const clientId = form.get("client_id"); // required, also beside an assertion (6.1)
    const m = await client(clientId);
    if (!m.token_endpoint_auth_methods_supported.includes("private_key_jwt")) return { clientId, keyed: false };
    if (form.get("client_assertion_type") !== "urn:ietf:params:oauth:client-assertion-type:jwt-bearer") throw fail(401, "client assertion required");
    // Fetched each time, so no copy is old. Out of reach is not the client's fault: 503, try again (2.3, 5).
    const keys = m.jwks?.keys ?? await transport.fetch(m.jwks_uri).then(r => r.status === 200 ? r.json?.keys : undefined, () => undefined);
    if (!Array.isArray(keys)) throw fail(503, "The site's keys could not be read for the moment.", { "retry-after": "5" });
    const { claims: c } = openJws(form.get("client_assertion"), keys);
    const t = Math.floor(now() / 1000);
    if (c.iss !== clientId || c.sub !== clientId || c.aud !== ISSUER || typeof c.jti !== "string" || !Number.isInteger(c.exp) || !Number.isInteger(c.iat) ||
        c.exp - c.iat > 60 || c.iat > t + 30 || c.exp < t - 30 || assertionIds.has(`${clientId} ${c.jti}`)) throw fail(401, "client assertion refused");
    for (const [id, until] of assertionIds) if (until < t) assertionIds.delete(id);
    assertionIds.set(`${clientId} ${c.jti}`, c.exp + 30);
    return { clientId, keyed: true };
  }

  // --- Tokens (6.4) -----------------------------------------------------------------------------
  /** Only with a code, never with a refresh (0001, section 5). */
  const approvalKey = ({ proofKey: k }) => { if (!k) return {}; const { kty, crv, x, y, alg } = k.key.publicJwk; return { agent_approval_key: { type: "webauthn-1", rp_id: k.rp_id, origin: k.origin, credential_id: k.credential_id, jwk: { kty, crv, alg, x, y } } }; };
  function tokens(grant, nonce) {
    const access = rand(32), refresh = rand(32), t = Math.floor(now() / 1000);
    accessTokens.set(access, { grant, until: now() + 3600_000 });
    refreshTokens.set(refresh, { grant, used: 0 });
    return { access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh, scope: grant.scopes.join(" "),
      id_token: jws(signing, "JWT", { iss: ISSUER, sub: grant.sub, aud: grant.clientId, iat: t, exp: t + 600, agent_handle: handle, ...(grant.version === "0.1" ? {} : { agent_profile_version: grant.version }), ...(nonce ? { nonce, ...approvalKey(grant), ...(grant.version === "0.1" ? {} : { agent_connection: grant.ref }) } : {}) }) };
  }

  // --- MCP client (8.1, 8.3) --------------------------------------------------------------------
  /** One signed request. A retry is a new request with a new jti and the same approval_id. */
  async function sendMcp(grant, method, params, extraClaims) {
    const url = grant.mcpUrl, t = Math.floor(now() / 1000);
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: { ...params._meta,
      "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientInfo": { name: "DemoProvider", version: "0.1" },
      "io.modelcontextprotocol/clientCapabilities": {} } } }));
    const token = jws(signing, "agent-call+jwt", { iss: ISSUER, aud: grant.clientId, sub: grant.sub, iat: t, exp: t + 60, jti: randomUUID(),
      htm: "POST", htu: url, body_sha256: b64(sha(body)), ...extraClaims });
    const r = await transport.fetch(url, { method: "POST", body, timeout: 30_000,
      done: (text, res) => /^text\/event-stream\b/i.test(res.headers.get("content-type") ?? "") && !!rpcAnswer("text/event-stream", text), headers: {
      authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2026-07-28", "mcp-method": method, ...(params.name ? { "mcp-name": params.name } : {}) } });
    return { status: r.status, after: Number(r.headers.get("retry-after")) || 0, answer: rpcAnswer(r.headers.get("content-type"), r.text) };
  }
  /** The table of 8.5: only a lost answer, "in progress", 429 and server errors are tried again. */
  async function mcp(grant, method, params = {}, extraClaims = {}, ready = async () => {}) {
    for (let attempt = 1; ; attempt++) {
      // Before a repeat nothing says that the earlier request did not run, whatever stops the repeat (8.5).
      try { await ready(attempt); if (grant.revoked) throw fail(403, "Access was revoked."); }
      catch (e) { throw attempt > 1 ? Object.assign(e, { unknown: true }) : e; }
      let r, again;
      try { r = await sendMcp(grant, method, params, extraClaims); } catch { again = "no answer"; }
      if (r) {
        const result = r.answer?.result;
        if (r.status === 200 && result && (result.resultType ?? "complete") === "complete") return result;
        if (r.status === 200 && !r.answer) again = "the answer broke off";
        else if (r.status === 429 || r.status >= 500 || (r.status === 409 && r.answer?.error?.data?.reason === "approval_in_progress")) again = `status ${r.status}`;
        // A refused repeat does not say what an earlier request did (8.5).
        else throw attempt > 1 ? Object.assign(fail(504, `The site refused a repeat (status ${r.status}) after a request without a final answer.`), { unknown: true }) : fail(502, `The site refused the call (status ${r.status}).`);
      }
      // This demo gives up early, while the owner waits. The specification allows 15 minutes.
      if (attempt === 4 || (r?.after ?? 0) > 10) throw Object.assign(fail(504, `The site did not give a final answer (${again}).`), { unknown: true });
      await new Promise(done => setTimeout(done, Math.max((r?.after ?? 0) * 1000, retryBase * 2 ** (attempt - 1) * (0.5 + Math.random() / 2))));
    }
  }
  async function listTools(grant) {
    let tools = [], cursor;
    for (let page = 0; page < 50 && tools.length < 50; page++) { // follow nextCursor, up to 50 tools (8.1)
      const r = await mcp(grant, "tools/list", cursor === undefined ? {} : { cursor });
      if (Array.isArray(r.tools)) tools.push(...r.tools);
      cursor = r.nextCursor;
      if (cursor === undefined) break; // an empty string is a cursor like any other
    }
    tools = tools.slice(0, 50);
    return tools.filter(t => /^[A-Za-z0-9_.-]{1,64}$/.test(t?.name) && tools.filter(o => o?.name === t.name).length === 1 &&
      JSON.stringify(t.inputSchema ?? {}).length <= 16384 && !JSON.stringify(t.inputSchema ?? {}).includes('"x-mcp-header"') && !/"\$ref":"(?!#)/.test(JSON.stringify(t.inputSchema ?? {})));
  }
  /** Read the list, keep the copy, and cancel what no longer matches it (8.1, 8.2 rule 3). Never called because a
   *  proposal was made, shown, refused or expired: the site would learn of it. */
  async function refreshTools(grant) {
    grant.tools = await listTools(grant);
    for (const p of proposals.values()) if (p.grant === grant && p.status === "pending" && !sameTool(p)) p.status = "cancelled (the site changed the tool)";
  }
  /** After the grant, then every 24 hours. The site finishes its side of the connection first, so early failures are retried. */
  function scheduleTools(grant, wait = 300, attempt = 1) {
    grant.timer = setTimeout(async () => {
      if (grant.revoked) return;
      try { await refreshTools(grant); scheduleTools(grant, DAY); }
      catch { scheduleTools(grant, attempt < 6 ? 1000 * 2 ** attempt : DAY, attempt + 1); }
    }, wait);
    grant.timer.unref();
  }
  const toolHash = tool => b64(sha(JSON.stringify(tool)));
  const proposalBinding = p => [p.id, p.grant.id, p.tool.name, p.args, p.toolHash];
  const sameTool = p => { const tool = p.grant.tools?.find(t => t.name === p.tool.name); return !!tool && toolHash(tool) === p.toolHash; };

  // --- Pages ------------------------------------------------------------------------------------
  const html = (res, title, body, status = 200, script = false) => send(res, status, page("Provider (provider.test): the owner's agent", title, body, script));
  const hidden = o => Object.entries(o).map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`).join("");

  function home(res, s) {
    const g = liveGrants();
    const inboxRows = [...tasks.values()].map(t => `<tr><td><b>${esc(t.grant.host)}</b> wrote (untrusted text)<pre>${esc(visible(t.text))}</pre>
      ${t.replies.map(r => `<p>You replied:</p><pre>${esc(visible(r))}</pre>`).join("")}
      ${t.grant.revoked || t.until < now() ? "" : `<form method="post" action="/reply/review">${hidden({ csrf: s.csrf, task: t.id })}
      <input type="text" name="text" placeholder="Write a reply" required maxlength="4000"><button>Review reply</button></form>`}</td></tr>`).join("");
    const actors = g.filter(x => x.mcpUrl);
    html(res, `Your agent: ${handle}`, `
      <section><h2>Messages from connected sites</h2>${inboxRows ? `<table>${inboxRows}</table>` : "<p>Nothing yet.</p>"}</section>
      <section><h2>Ask your agent to do something</h2>${actors.length ? `<form method="post" action="/instruct">${hidden({ csrf: s.csrf })}
        <label>Site <select name="grant">${actors.map(x => `<option value="${x.id}">${esc(x.host)}</option>`).join("")}</select></label>
        <label>Instruction <input type="text" name="instruction" required maxlength="500" value="Please cancel order A-100"></label>
        <button>Prepare a proposal</button></form><p class="muted">No AI here: a fixed rule picks a tool and fills its arguments. Try "hold order A-101".</p>` : "<p>No site offers actions yet.</p>"}</section>
      <section><h2>Proposals</h2>${proposals.size ? `<table>${[...proposals.values()].map(p => `<tr><td><a href="/proposal/${p.id}">${esc(p.tool.name)}</a> at ${esc(p.grant.host)}</td><td>${esc(p.status)}</td></tr>`).join("")}</table>` : "<p>None.</p>"}</section>
      <section><h2>Sites with access</h2>${g.length ? g.map(x => `<form method="post" action="/grants/revoke">${hidden({ csrf: s.csrf, grant: x.id })}
        <b>${esc(x.host)}</b>: ${esc(x.scopes.join(", "))} <button>Revoke</button></form>`).join("") : "<p>None.</p>"}</section>
      <section><h2>Discovery</h2><form method="post" action="/discovery">${hidden({ csrf: s.csrf })}<p>Sites ${owner.discoverable ? "can" : "cannot"} find ${esc(handle)}.
        Existing access keeps working either way.</p><button>${owner.discoverable ? "Turn discovery off" : "Turn discovery on"}</button></form></section>`);
  }

  async function authorize(res, s, url) {
    const q = url.searchParams;
    const clientId = q.get("client_id"), redirectUri = q.get("redirect_uri");
    const m = await client(clientId);
    if (!m.redirect_uris.includes(redirectUri)) throw fail(400, "redirect_uri is not registered for this site."); // never redirect to it
    const back = (to, params) => redirect(to, transport.browserUrl(`${redirectUri}?${new URLSearchParams({ ...params, iss: ISSUER, ...(q.get("state") ? { state: q.get("state") } : {}) })}`));
    if ([...new Set(q.keys())].some(k => q.getAll(k).length > 1) || q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" ||
        !versions.includes(q.get("agent_profile_version")) || q.get("code_challenge")?.length !== 43 || !q.get("state") || !q.get("nonce")) return back(res, { error: "invalid_request" });
    // The grant belongs to the signed-in account, never to the hint (6.3).
    if (q.get("login_hint") !== handle || q.get("resource") !== inbox) return back(res, { error: "access_denied" });
    const asked = (q.get("scope") ?? "").split(" ");
    if (!asked.includes("openid") || !asked.includes("agent:inbox")) return back(res, { error: "invalid_scope" });
    const keyed = m.token_endpoint_auth_methods_supported.includes("private_key_jwt");
    const scopes = ["openid", "agent:inbox", ...(asked.includes("agent:act") && keyed && m.agent_actions_mcp_url ? ["agent:act"] : [])];
    const tx = { version: q.get("agent_profile_version"), id: rand(), session: s.id, clientId, redirectUri, scopes, state: q.get("state"), nonce: q.get("nonce"), pkce: q.get("code_challenge"),
      mcpUrl: scopes.includes("agent:act") ? m.agent_actions_mcp_url : undefined, proofKey: scopes.includes("agent:act") ? proofKeyFor(clientId, m) : undefined, back };
    transactions.set(tx.id, tx);
    const host = new URL(clientId).host, labels = host.split(".");
    // Demo shortcut: the registrable domain is taken as the last two labels (a real provider needs the Public Suffix List).
    const marked = `${esc(labels.slice(0, -2).map(l => `${l}.`).join(""))}<mark>${esc(labels.slice(-2).join("."))}</mark>`;
    html(res, "A site asks to connect to your agent", `<section>
      <p>Site: <b>${marked}</b><br><span class="muted">It calls itself "${esc(visible(m.client_name ?? ""))}" (the site's own claim, not verified).</span></p>
      <p>Your handle: <b>${esc(handle)}</b></p><p>If you allow it, the site can:</p><ul>
      <li>Send messages to your agent, and read the replies you approve.</li>
      ${scopes.includes("agent:act") ? "<li>Offer actions to your agent. Every action still needs your approval.</li>" : ""}</ul>
      <p>The site receives your handle and can use it to recognise you across other sites.</p>
      <form method="post" action="/consent">${hidden({ tx: tx.id })}${passkeyButton("Allow with passkey", challenge("grant", [tx.id, clientId, handle, scopes]))}
      <button name="decision" value="deny">Refuse</button></form></section>`, 200, true);
  }

  function showProposal(res, p) {
    if (p.status === "pending" && p.until < now()) p.status = "expired";
    const rows = Object.entries(p.args).map(([k, v]) => {
      const text = esc(visible(JSON.stringify(v)));
      const unseen = (typeof v === "string" || typeof v === "number") && !appearsIn(v, p.instruction);
      return `<tr><th>${esc(visible(k))}</th><td><pre>${unseen ? `<mark>${text}</mark>` : text}</pre>${unseen ? "<small>Not in your instruction word for word.</small>" : ""}</td></tr>`;
    }).join("");
    if (p.status === "pending") p.once = challenge("approve", proposalBinding(p));
    html(res, `Proposed action: ${p.status}`, `<section>
      <p>Site: <b>${esc(p.grant.host)}</b><br>Tool: <b>${esc(p.tool.name)}</b></p>
      <p class="muted">The site's description, its own claim:</p><pre>${esc(visible(p.tool.description ?? ""))}</pre>
      <p>Your instruction:</p><pre>${esc(visible(p.instruction))}</pre>
      <p>Every argument that will be sent:</p><table>${rows}</table>
      ${p.status === "pending" ? `<p>This demo treats every action as sensitive, so it needs your passkey.</p>
        <form method="post" action="/proposal/${p.id}">${hidden({ once: p.once })}${passkeyButton("Approve with passkey", p.once)}
        <button name="decision" value="reject">Reject</button></form>` : ""}
      ${p.result !== undefined ? `<p>What the site answered (untrusted, shown as plain text):</p><pre>${esc(visible(p.result))}</pre>` : ""}
      </section><p><a href="/">Back</a></p>`, 200, p.status === "pending");
  }

  // --- Routes -----------------------------------------------------------------------------------
  async function a2a(req, res) {
    const t = accessTokens.get(/^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]);
    if (!t || t.until < now() || t.grant.revoked) return json(res, 401, undefined, { "www-authenticate": req.headers.authorization ? 'Bearer error="invalid_token"' : "Bearer" });
    const grant = t.grant;
    const m = JSON.parse(await readBody(req));
    const rpc = result => json(res, 200, { jsonrpc: "2.0", id: m.id, result });
    const error = (code, message) => json(res, 200, { jsonrpc: "2.0", id: m.id, error: { code, message } });
    if (req.headers["a2a-version"] !== "1.0") return error(-32009, "A2A-Version 1.0 required");
    // One owner, and no tenant is advertised: any tenant would name someone else (6.4).
    if (m.params?.tenant !== undefined) return json(res, 403, undefined);
    const view = task => ({ id: task.id, status: { state: task.until > now() ? "TASK_STATE_WORKING" : "TASK_STATE_COMPLETED" },
      metadata: { agent_reply_until: new Date(task.until).toISOString() },
      ...(task.replies.length ? { artifacts: task.replies.map((r, i) => ({ artifactId: `reply-${i + 1}`, parts: [{ text: r }] })) } : {}) });
    if (m.method === "SendMessage") {
      const msg = m.params?.message;
      const parts = Array.isArray(msg?.parts) ? msg.parts : [];
      if (typeof msg?.messageId !== "string" || msg.taskId !== undefined || !parts.length ||
          parts.some(p => typeof p?.text !== "string" && p?.data === undefined)) return error(-32602, "text or data parts and a new task only");
      const key = `${grant.thread} ${msg.messageId}`;
      let task = byMessage.get(key);
      if (!task) {
        // Limits per grant, per registrable domain (here the whole host) and per owner.
        if (![limit(`g ${grant.id}`, 20), limit(`d ${grant.host}`, 40), limit("owner", 100)].every(Boolean)) return json(res, 429, undefined, { "retry-after": "60" });
        task = { id: randomUUID(), grant, thread: grant.thread, replies: [], until: now() + 14 * DAY,
          text: parts.map(p => typeof p.text === "string" ? p.text : JSON.stringify(p.data)).join("\n") };
        tasks.set(task.id, task); byMessage.set(key, task);
      }
      return rpc({ task: view(task) });
    }
    if (m.method === "GetTask") {
      const task = tasks.get(m.params?.id);
      return task && task.thread === grant.thread ? rpc(view(task)) : error(-32001, "Task not found");
    }
    // The rest of A2A 1.0 is outside the subset of section 7.
    if (["CreateTaskPushNotificationConfig", "GetTaskPushNotificationConfig", "ListTaskPushNotificationConfigs", "DeleteTaskPushNotificationConfig"].includes(m.method)) return error(-32003, "Push notifications are not supported");
    if (["SendStreamingMessage", "SubscribeToTask", "ListTasks", "CancelTask", "GetExtendedAgentCard"].includes(m.method)) return error(-32004, "Not supported");
    return error(-32601, "Method not found");
  }

  /** A new connection of the same site replaces the earlier one, once its code is exchanged. The earlier messages
   *  stay readable; undecided proposals are cancelled (6.5). */
  function activate(grant) {
    for (const old of liveGrants()) if (old.clientId === grant.clientId) {
      revokeGrant(old);
      grant.thread = old.thread;
      for (const t of tasks.values()) if (t.thread === old.thread) t.grant = grant;
    }
    grant.active = true;
    if (grant.mcpUrl) scheduleTools(grant);
    onConnection?.({ iss: ISSUER, sub: grant.sub, ...(grant.version === "0.1" ? {} : { connection: grant.ref }), privateJwk: { ...signing.privateKey.export({ format: "jwk" }), kid: signing.kid },
      approvalKey: grant.proofKey && { rp_id: grant.proofKey.rp_id, origin: grant.proofKey.origin, credential_id: grant.proofKey.credential_id, privateJwk: grant.proofKey.key.privateKey.export({ format: "jwk" }) } });
  }

  async function tokenEndpoint(req, res) {
    const form = new URLSearchParams((await readBody(req)).toString());
    const oauth = (status, error) => json(res, status, { error }, status === 401 ? { "www-authenticate": "Bearer" } : {});
    let who;
    try { who = await authenticateClient(form); } catch { return oauth(401, "invalid_client"); }
    if (form.get("resource") && form.get("resource") !== inbox) return oauth(400, "invalid_target");
    if (form.get("grant_type") === "authorization_code") {
      const c = codes.get(form.get("code"));
      if (!c || c.tx.clientId !== who.clientId) return oauth(400, "invalid_grant");
      if (c.used) { revokeGrant(c.grant); return oauth(400, "invalid_grant"); }
      c.used = true;
      if (c.until < now() || form.get("redirect_uri") !== c.tx.redirectUri || b64(sha(form.get("code_verifier") ?? "")) !== c.tx.pkce ||
          c.grant.revoked) return oauth(400, "invalid_grant");
      activate(c.grant);
      return json(res, 200, tokens(c.grant, c.tx.nonce));
    }
    if (form.get("grant_type") === "refresh_token") {
      const r = refreshTokens.get(form.get("refresh_token"));
      if (!r || r.grant.clientId !== who.clientId || r.grant.revoked) return oauth(400, "invalid_grant");
      if (r.used) {
        // The answer may have been lost: for 60 seconds, and until its successor is used, the same answer again (6.4).
        if (now() - r.used <= 60_000 && !refreshTokens.get(r.answer?.refresh_token)?.used) return json(res, 200, r.answer);
        revokeGrant(r.grant); // reuse of a rotated token
        return oauth(400, "invalid_grant");
      }
      r.used = now();
      return json(res, 200, r.answer = tokens(r.grant));
    }
    return oauth(400, "unsupported_grant_type");
  }

  async function revocation(req, res) {
    const form = new URLSearchParams((await readBody(req)).toString());
    let who;
    try { who = await authenticateClient(form); } catch { return json(res, 401, { error: "invalid_client" }, { "www-authenticate": "Bearer" }); }
    const r = refreshTokens.get(form.get("token")), a = accessTokens.get(form.get("token"));
    if (r?.grant.clientId === who.clientId) revokeGrant(r.grant);
    if (a?.grant.clientId === who.clientId) accessTokens.delete(form.get("token"));
    return json(res, 200, undefined);
  }

  const metadata = () => ({ issuer: ISSUER, authorization_endpoint: `${ISSUER}/authorize`, token_endpoint: `${ISSUER}/token`,
    jwks_uri: `${ISSUER}/jwks.json`, revocation_endpoint: `${ISSUER}/revoke`, response_types_supported: ["code"], subject_types_supported: ["pairwise"],
    scopes_supported: ["openid", "agent:inbox", "agent:act"], code_challenge_methods_supported: ["S256"],
    client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: ["private_key_jwt", "none"], token_endpoint_auth_signing_alg_values_supported: ["ES256"],
    // RS256 is listed because OpenID Connect Discovery requires it. Clients must register ES256 here (spec 5), so it is never used.
    id_token_signing_alg_values_supported: ["ES256", "RS256"], agent_profile_versions_supported: versions,
    ...(onConnection ? { agent_approval_proofs_supported: ["webauthn-1"] } : {}),
    ...(endorsements.length ? { agent_key_endorsements: endorsements } : {}) });

  async function route(req, res) {
    const url = new URL(req.url, ISSUER), path = url.pathname, get = req.method === "GET", post = req.method === "POST";
    // Public protocol endpoints.
    if (get && path === "/.well-known/webfinger") {
      const cors = { "access-control-allow-origin": "*" };
      if (!limit("webfinger", 60)) return json(res, 429, undefined, { ...cors, "retry-after": "60" });
      const resource = url.searchParams.get("resource");
      if (!owner.discoverable || !owner.credential || resource !== `acct:${handle}`) return send(res, 404, "", "text/plain", cors);
      return send(res, 200, JSON.stringify({ subject: resource, links: [
        { rel: "http://openid.net/specs/connect/1.0/issuer", href: ISSUER },
        { rel: "urn:agent-handle:rel:agent-card", href: `${ISSUER}/agents/${localName}/agent-card.json` }] }), "application/jrd+json", cors);
    }
    if (get && path === "/.well-known/openid-configuration") return json(res, 200, metadata());
    if (get && path === "/jwks.json") return json(res, 200, { keys: published });
    if (get && path === `/agents/${localName}/agent-card.json`) return json(res, 200, {
      name: handle, description: "Agent inbox (demonstration)", version: "1",
      supportedInterfaces: [{ url: inbox, protocolBinding: "JSONRPC", protocolVersion: "1.0" }], capabilities: { streaming: false, pushNotifications: false },
      securitySchemes: { oauth: { httpAuthSecurityScheme: { scheme: "Bearer" } } }, securityRequirements: [{ schemes: { oauth: { list: [] } } }],
      defaultInputModes: ["text/plain"], defaultOutputModes: ["text/plain"],
      skills: [{ id: "inbox", name: "Inbox", description: "Accepts messages for the owner", tags: ["inbox"] }] });
    if (get && path === `/.well-known/oauth-protected-resource/agents/${localName}/a2a`) return json(res, 200, { resource: inbox, authorization_servers: [ISSUER] });
    if (post && path === `/agents/${localName}/a2a`) return a2a(req, res);
    if (post && path === "/token") return tokenEndpoint(req, res);
    if (post && path === "/revoke") return revocation(req, res);

    // Everything below is for the owner's browser.
    if (req.headers.host !== new URL(base).host) throw fail(421, `Open this page at ${base}`);
    if (get && path === "/webauthn.js") return send(res, 200, BROWSER_JS, "text/javascript");
    const s = sessions.get(cookies(req).owner);
    let form;
    if (post) {
      if (req.headers.origin !== base) throw fail(403, "Cross-site submission refused.");
      form = new URLSearchParams((await readBody(req, 64 * 1024)).toString());
    }
    const startSession = () => { const id = rand(); sessions.set(id, { id, csrf: rand() }); setCookie(res, "owner", id); };

    if (path === "/setup") {
      const token = get ? url.searchParams.get("t") : form.get("t");
      if (owner.credential) throw fail(403, "The demo account already exists. This demo does not add or recover passkeys.");
      if (token !== setupToken) throw fail(403, "Use the setup link printed in the terminal.");
      if (post) { register(form.get("assertion")); startSession(); return redirect(res, "/"); }
      return html(res, "Create the demo owner account", `<section><p>Your handle will be <b>${esc(handle)}</b>. Creating the account saves a passkey in this browser or device.</p>
        <form method="post" action="/setup">${hidden({ t: token })}${passkeyButton("Create account with a passkey", challenge("setup", "setup"), { create: true })}</form></section>`, 200, true);
    }
    const safeNext = n => n?.startsWith("/authorize?") ? n : "/";
    if (post && path === "/signin") { verifyAssertion(form.get("assertion"), "signin", "signin"); startSession(); return redirect(res, safeNext(form.get("next"))); }
    if (!s) {
      if (!get) throw fail(401, "Sign in first.");
      if (!owner.credential) throw fail(403, "No account yet. Open the setup link printed in the terminal.");
      return html(res, "Sign in to your agent", `<section><form method="post" action="/signin">${hidden({ next: safeNext(path + url.search) })}
        ${passkeyButton("Sign in with passkey", challenge("signin", "signin"))}</form></section>`, 200, true);
    }
    const csrf = () => { if (form.get("csrf") !== s.csrf) throw fail(403, "Stale form."); };

    if (get && path === "/") return home(res, s);
    if (get && path === "/authorize") return authorize(res, s, url);
    if (post && path === "/consent") {
      const tx = transactions.get(form.get("tx"));
      if (!tx || tx.session !== s.id) throw fail(403, "This request was already answered or belongs to another session.");
      transactions.delete(tx.id);
      if (form.get("decision") !== "approve") return tx.back(res, { error: "access_denied" });
      verifyAssertion(form.get("assertion"), "grant", [tx.id, tx.clientId, handle, tx.scopes]);
      const host = new URL(tx.clientId).host;
      const grant = { id: randomUUID(), version: tx.version, ref: rand(), clientId: tx.clientId, host, scopes: tx.scopes, mcpUrl: tx.mcpUrl, proofKey: tx.proofKey, thread: randomUUID(), active: false, revoked: false,
        sub: createHmac("sha256", pairwiseSecret).update(`${localName} ${host}`).digest("base64url") };
      grants.set(grant.id, grant);
      const code = rand(32);
      codes.set(code, { tx, grant, until: now() + 60_000, used: false });
      return tx.back(res, { code });
    }
    if (post && path === "/reply/review") {
      csrf();
      const task = tasks.get(form.get("task")), text = form.get("text") ?? "";
      if (!task || task.grant.revoked || task.until < now() || !text.trim() || text.length > 8000) throw fail(400, "Cannot reply to that message.");
      const once = challenge("reply", [task.id, text]);
      return html(res, "Check your reply", `<section><p>To <b>${esc(task.grant.host)}</b>. Exactly this text will be sent:</p><pre>${esc(visible(text))}</pre>
        <p>This demo cannot tell whether a reply is sensitive, so every reply needs your passkey.</p>
        <form method="post" action="/reply/send">${hidden({ task: task.id, text, once })}${passkeyButton("Send with passkey", once)}</form></section><p><a href="/">Cancel</a></p>`, 200, true);
    }
    if (post && path === "/reply/send") {
      const task = tasks.get(form.get("task"));
      const text = form.get("text") ?? "";
      if (!task || task.grant.revoked || task.until < now()) throw fail(400, "Cannot reply to that message.");
      verifyAssertion(form.get("assertion"), "reply", [task.id, text]);
      task.replies.push(text);
      return redirect(res, "/");
    }
    if (post && path === "/instruct") {
      csrf();
      const grant = grants.get(form.get("grant"));
      const instruction = (form.get("instruction") ?? "").slice(0, 500);
      if (!grant?.active || grant.revoked || !grant.mcpUrl) throw fail(400, "That site offers no actions.");
      if ([...proposals.values()].filter(p => p.grant === grant && p.status === "pending").length >= 10) throw fail(429, "Too many undecided proposals for this site.");
      if (!grant.tools) throw fail(503, "The site's list of actions has not arrived yet. Try again in a few seconds.");
      const { tool, args } = draftArguments(grant.tools, instruction); // the copy already held: no request to the site
      const problem = invalid(tool.inputSchema, args) ?? (Buffer.byteLength(JSON.stringify(args)) > 8192 ? "too large" : null);
      if (problem) throw fail(400, `No proposal made: ${problem}. Include the order number, for example A-100.`);
      const p = { id: randomUUID(), grant, tool, toolHash: toolHash(tool), args, instruction, status: "pending", until: now() + 7 * DAY };
      proposals.set(p.id, p);
      return redirect(res, `/proposal/${p.id}`);
    }
    const proposal = path.startsWith("/proposal/") && proposals.get(path.slice("/proposal/".length));
    if (proposal && get) return showProposal(res, proposal);
    if (proposal && post) {
      const p = proposal;
      if (p.status !== "pending" || p.grant.revoked || p.until < now() || form.get("once") !== p.once) throw fail(403, "This proposal can no longer be decided from that page.");
      if (form.get("decision") !== "approve") { p.status = "rejected"; return redirect(res, "/"); }
      verifyAssertion(form.get("assertion"), "approve", proposalBinding(p));
      p.status = "approved, sending"; // set before any await: one approval, one execution
      const approvalId = randomUUID(), deadline = now() + 15 * 60_000;
      /** Right before each request: the action is still the one the owner saw (8.1, 8.2 rule 3), and the approval has not run out (rule 4). */
      const ready = async attempt => {
        if (attempt > 1) { await refreshTools(p.grant); if (!sameTool(p)) throw fail(409, "It was not sent again, because the site changed this action."); }
        if (now() >= deadline) throw Object.assign(fail(410, "The approval ran out."), { late: true });
      };
      try { await refreshTools(p.grant); }
      catch { p.status = "not sent (the site's actions could not be read again)"; return redirect(res, `/proposal/${p.id}`); }
      try {
        if (!sameTool(p)) { p.status = "cancelled (the site changed the tool)"; return redirect(res, `/proposal/${p.id}`); }
        if (p.grant.revoked) { p.status = "cancelled (access revoked)"; return redirect(res, `/proposal/${p.id}`); }
        const result = await mcp(p.grant, "tools/call", { name: p.tool.name, arguments: p.args, ...(p.grant.proofKey ? { _meta: proofOf(p.grant, p.tool, p.args, approvalId) } : {}) }, { approval_id: approvalId }, ready);
        p.result = (result.content ?? []).map(c => c.type === "text" ? c.text : `[${c.type}]`).join("\n");
        p.status = result.isError ? "sent, the site reported an error" : "sent";
      } catch (e) { p.status = e.unknown ? "outcome unknown" : e.late ? "expired (the approval ran out)" : "refused by the site"; p.result = e.message; }
      return redirect(res, `/proposal/${p.id}`);
    }
    if (post && path === "/grants/revoke") { csrf(); const g = grants.get(form.get("grant")); if (g) revokeGrant(g); return redirect(res, "/"); }
    if (post && path === "/discovery") { csrf(); owner.discoverable = !owner.discoverable; return redirect(res, "/"); }
    throw fail(404, "Not found.");
  }

  const server = http.createServer((req, res) => route(req, res).catch(e => {
    if (res.headersSent) return res.end();
    if (e.headers?.["retry-after"]) return json(res, e.status, { error: "temporarily_unavailable" }, e.headers);
    html(res, "Refused", `<p>${esc(e.status ? e.message : "Bad request.")}</p><p><a href="/">Back to your agent</a></p>`, e.status ?? 400);
  }));

  return {
    server, handle, inbox, setupToken,
    stop() { for (const g of grants.values()) clearTimeout(g.timer); },
    setBrowserOrigin(origin) { base = origin; },
    // For tests of the site's key pinning only. It skips the one hour of advance publication that 8.3
    // requires of a real rotation, which is why the demo has no rotation command.
    testing: {
      grants: liveGrants,
      /** Fetch now instead of waiting for the schedule, which stops: tests count the requests. */
      refreshTools: () => Promise.all(liveGrants().filter(g => g.mcpUrl).map(g => { clearTimeout(g.timer); return refreshTools(g); })),
      publish(...extra) { published = [...extra, ...published]; },
      rotateKey({ endorse }) {
        const next = newKey();
        if (endorse) endorsements.push(jws(signing, "agent-key+jwt", { iss: ISSUER, iat: Math.floor(now() / 1000), jwk: next.publicJwk }));
        signing = next; published = [next.publicJwk];
      },
    },
  };
}

const BROWSER_JS = `"use strict";
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const text = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
for (const button of document.querySelectorAll("[data-passkey]")) button.addEventListener("click", async () => {
  const form = button.form, o = JSON.parse(button.dataset.options), create = button.dataset.passkey === "create";
  o.challenge = bytes(o.challenge);
  if (create) o.user.id = bytes(o.user.id); else for (const c of o.allowCredentials) c.id = bytes(c.id);
  try {
    const cred = await navigator.credentials[create ? "create" : "get"]({ publicKey: o });
    const r = cred.response;
    form.elements.assertion.value = JSON.stringify(create
      ? { clientDataJSON: text(r.clientDataJSON), authenticatorData: text(r.getAuthenticatorData()), publicKey: text(r.getPublicKey()) }
      : { id: cred.id, clientDataJSON: text(r.clientDataJSON), authenticatorData: text(r.authenticatorData), signature: text(r.signature) });
    const hidden = document.createElement("input");
    hidden.type = "hidden"; hidden.name = button.name; hidden.value = button.value;
    form.append(hidden);
    form.submit();
  } catch (e) { form.querySelector("[data-error]").textContent = "Passkey step did not finish: " + e.message; }
});
`;
