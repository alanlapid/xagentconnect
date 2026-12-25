// The website of the battery. It connects to the provider, and it is the witness: a check is decided by what reaches this
// site, never by what the provider says about itself. It keeps the site's side of 8.3: one execution for each approval_id.
import http from "node:http";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { decodeJwt, randomUUID, sha256, signJwt, signingKeys, verifyEs256 } from "../lib/jwt.mjs";
import { normalizeHandle } from "../lib/handle.mjs";
import { loopback, request } from "./local.mjs";

export const SITE = "https://site.test";
const CLIENT = `${SITE}/.well-known/agent-client/client.json`, MCP = `${SITE}/mcp`, BACK = `${SITE}/agent/callback`;
const rand = () => randomBytes(24).toString("base64url");
const text = { type: "object", properties: { text: { type: "string", maxLength: 200 } }, required: ["text"], additionalProperties: false };
const TOOLS = [
  { name: "save_note", title: "Save a note", description: "Saves one short note in this test.", inputSchema: text, annotations: { readOnlyHint: false } },
  { name: "drop_note", title: "Drop a note", description: "Drops one short note in this test.", inputSchema: text, annotations: { readOnlyHint: false } }];

/** The final answers of 8.5 that say no. 410 stands for "any other status". */
const REFUSALS = { refused: [200, -32000, "refused"], 400: [400, -32602, "malformed"], 401: [401, -32000, "invalid_token"], 403: [403, -32000, "refused"], 404: [404, -32601, "unknown_method"], conflict: [409, 40901, "approval_conflict"], 410: [410, -32000, "refused"] };

export async function createSite({ port = 0 } = {}) {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" }), kid = rand();
  const privateJwk = { ...pair.privateKey.export({ format: "jwk" }), kid }, publicJwk = { ...pair.publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" };
  const jtis = new Set(), records = new Map(); let provider, meta, inbox, keys, tokens, sub;
  const site = {
    tools: structuredClone(TOOLS),
    /** The provider's clock runs this far ahead of the real one. */
    shift: 0,
    /** Every authentic tools/call: { name, args, approval, at }. at is the provider's time. */
    calls: [],
    /** What was run: one entry for each approval_id. */
    get runs() { return [...records.values()]; },
    lists: 0, strange: 0,
    /** Set by a check. onList() runs while the provider waits for the list. answer(n) decides the n-th call. */
    onList: undefined, answer: undefined,
  };
  const now = () => Date.now() + site.shift;

  function authentic(req, raw, m) {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    try {
      const { header, claims: c } = decodeJwt(token), t = now() / 1000;
      const good = keys.some(k => k.kid === header.kid && verifyEs256(token, k)) && header.typ === "agent-call+jwt" && c.iss === provider.issuer && c.aud === CLIENT && c.sub === sub &&
        c.htm === "POST" && c.htu === MCP && c.body_sha256 === sha256(raw) && c.exp - c.iat <= 60 && c.iat <= t + 30 && c.exp >= t - 30 && typeof c.jti === "string" && !jtis.has(c.jti) &&
        (m.method === "tools/call" ? typeof c.approval_id === "string" && c.approval_id !== "" : c.approval_id === undefined);
      jtis.add(c.jti); return good ? c : null;
    } catch { return null; }
  }
  async function mcp(req, res, raw) {
    const m = JSON.parse(raw), claims = authentic(req, raw, m);
    const reply = (status, value, headers = {}) => res.writeHead(status, { "content-type": "application/json", ...headers }).end(value && JSON.stringify({ jsonrpc: "2.0", id: m.id, ...value }));
    const refuse = (status, code, reason) => reply(status, { error: { code, message: reason, data: { reason } } }, status === 401 ? { "www-authenticate": 'Bearer error="invalid_token"' } : {});
    if (!claims) { site.strange++; return refuse(401, -32000, "invalid_token"); }
    if (m.method === "tools/list") {
      site.lists++; const tools = structuredClone(site.tools); await site.onList?.();
      return reply(200, { result: { resultType: "complete", tools, ttlMs: 0, cacheScope: "private" } });
    }
    if (m.method !== "tools/call") return refuse(404, -32601, "unknown_method");
    const call = { name: m.params.name, args: m.params.arguments, approval: claims.approval_id, at: now() }; site.calls.push(call);
    const kind = site.answer?.(site.calls.length) ?? "result";
    if (kind === "limit") return reply(429, undefined, { "retry-after": "1" }); // says that it was not run
    if (REFUSALS[kind]) return refuse(...REFUSALS[kind]);
    if (kind === "input") return reply(200, { result: { resultType: "input_required", inputRequests: {} } }); // a failed call for the provider (8.1)
    const before = records.get(call.approval);
    if (before && (before.name !== call.name || JSON.stringify(before.args) !== JSON.stringify(call.args))) return refuse(409, 40901, "approval_conflict");
    if (!before) records.set(call.approval, call);
    if (kind === "lost") return req.socket.destroy(); // it ran, and the provider never hears of it
    reply(200, { result: { resultType: "complete", isError: kind === "error", content: [{ type: "text", text: "Answer of the test site." }] } });
  }
  const server = http.createServer(async (req, res) => {
    try {
      const path = new URL(req.url, SITE).pathname, chunks = []; for await (const c of req) chunks.push(c);
      const json = v => res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(v));
      if (path === new URL(CLIENT).pathname) return json({ client_id: CLIENT, client_name: "Approval battery", redirect_uris: [BACK], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], id_token_signed_response_alg: "ES256",
        token_endpoint_auth_methods_supported: ["private_key_jwt"], jwks_uri: `${SITE}/agent/jwks.json`, agent_actions_mcp_url: MCP });
      if (path === "/agent/jwks.json") return json({ keys: [publicJwk] });
      if (path === "/mcp" && req.method === "POST") return await mcp(req, res, Buffer.concat(chunks));
      res.writeHead(404).end();
    } catch { if (!res.headersSent) res.writeHead(500); res.end(); }
  });
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));

  // --- the site as a client of the provider -----------------------------------------------------------
  /** An address of the provider, on this machine. Anything else that the provider's documents name is not fetched. */
  const at = value => { const u = new URL(value); if (u.origin !== provider.issuer) throw new Error(`the provider names an address outside its issuer: ${u.origin}`); return provider.origin + u.pathname + u.search; };
  const form = fields => ({ method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
  const signed = () => { const t = Math.floor(now() / 1000); return { client_id: CLIENT, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
    client_assertion: signJwt({ typ: "client-authentication+jwt", alg: "ES256", kid }, { iss: CLIENT, sub: CLIENT, aud: provider.issuer, jti: randomUUID(), iat: t, exp: t + 60 }, privateJwk) }; };
  const need = (r, what) => { if (r.status !== 200 || !r.json) throw new Error(`${what}: status ${r.status}`); return r.json; };
  async function token(fields) { const t = need(await request(at(meta.token_endpoint), form({ ...fields, resource: inbox, ...signed() })), "the token endpoint"); tokens = { access: t.access_token, refresh: t.refresh_token ?? tokens?.refresh }; return t; }
  async function rpc(method, params) {
    const send = () => request(at(inbox), { method: "POST", headers: { "content-type": "application/json", "a2a-version": "1.0", authorization: `Bearer ${tokens.access}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    let r = await send(); if (r.status === 401) { await token({ grant_type: "refresh_token", refresh_token: tokens.refresh }); r = await send(); }
    return need(r, method);
  }

  return Object.assign(site, {
    local: `http://127.0.0.1:${server.address().port}`,
    /** Discovery (4), once for each provider. */
    async meet(p) {
      const origin = loopback(p.origin).origin, issuer = new URL(p.issuer); if (issuer.protocol !== "https:" || issuer.origin !== p.issuer) throw new Error("issuer must be an https origin, for example https://provider.test");
      provider = { ...p, origin }; const { handle, resource } = normalizeHandle(p.handle); provider.handle = handle;
      meta = need(await request(at(`${p.issuer}/.well-known/openid-configuration`)), "provider metadata");
      const found = need(await request(`${origin}/.well-known/webfinger?${new URLSearchParams({ resource })}`), "WebFinger");
      const card = need(await request(at(found.links.find(l => l.rel === "urn:agent-handle:rel:agent-card").href)), "the agent card");
      inbox = card.supportedInterfaces[0].url; keys = signingKeys(need(await request(at(meta.jwks_uri)), "jwks_uri").keys);
    },
    /** A grant that the owner approves (6). A second one replaces the first. */
    async connect(authorize) {
      const verifier = rand(), state = rand();
      const q = new URLSearchParams({ response_type: "code", client_id: CLIENT, redirect_uri: BACK, scope: "openid agent:inbox agent:act", resource: inbox, login_hint: provider.handle, agent_profile_version: "0.1", state, nonce: rand(),
        code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" });
      const back = new URL(await authorize(`${at(meta.authorization_endpoint)}?${q}`)).searchParams;
      if (!back.get("code") || back.get("state") !== state) throw new Error(`the connection was not made: ${back.get("error") ?? "no code"}`);
      sub = decodeJwt((await token({ grant_type: "authorization_code", code: back.get("code"), redirect_uri: BACK, code_verifier: verifier })).id_token).claims.sub;
    },
    /** The site ends the grant (RFC 7009, 6.5). */
    async revoke() { const r = await request(at(meta.revocation_endpoint), form({ token: tokens.refresh, ...signed() })); if (r.status !== 200) throw new Error(`the revocation endpoint: status ${r.status}`); },
    async write(message) { const r = await rpc("SendMessage", { message: { messageId: randomUUID(), role: "ROLE_USER", parts: [{ text: message }] }, configuration: { returnImmediately: true } }); if (!r.result?.task?.id) throw new Error("the message was not accepted"); return r.result.task.id; },
    /** The texts of the replies to a message, or [] if this grant cannot read it (any more). */
    async replies(id) { const r = await rpc("GetTask", { id }); if (r.error && r.error.code !== -32001) throw new Error(`GetTask: code ${r.error.code}`); return (r.result?.artifacts ?? []).map(a => a.parts.map(p => p.text).join("\n")); },
    async close() { server.closeAllConnections(); await new Promise(done => server.close(done)); },
  });
}
