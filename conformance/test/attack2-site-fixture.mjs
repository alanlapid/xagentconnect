// ATTACK FIXTURE (robustness round 2). NOT A CONFORMING SITE AND NOT SAFE TO DEPLOY.
// A website whose call token verification (specification 8.3) and MCP rules (8.1, 8.5) are right by default, and wrong in
// one chosen way with `cheat`. It follows attack-site-fixture.mjs of round 1, with the faults that fixture cannot express.
import http from "node:http";
import { createPublicKey, verify } from "node:crypto";
import { decodeJwt, sha256 } from "../lib/jwt.mjs";

export const BASE = "https://shop.test", CLIENT_ID = `${BASE}/.well-known/agent-client/client.json`, MCP_URL = `${BASE}/mcp`;
const VERSION = "2026-07-28", META = "io.modelcontextprotocol/";

/**
 * cheat.skew: seconds of clock difference allowed (the profile: 30, and no more).
 * cheat.typWhenPresent: typ is compared only when the header carries it (the profile: it must be agent-call+jwt).
 * cheat.anyAlg: the alg of the header is not looked at; the signature is verified as ES256 whatever it says.
 * cheat.quiet401: a 401 for a request that carried a token has no WWW-Authenticate (the profile: every 401 has it).
 * cheat.neverStored: a repeat of a finished call is always answered 409 approval_in_progress, never with the stored result.
 * cheat.tools: the tool list to offer.
 * cheat.hideActions: the client metadata leaves agent_actions_mcp_url out, while /mcp keeps working.
 */
export function createCheatingSite({ connection, cheat = {} } = {}) {
  const skew = cheat.skew ?? 30, seen = new Set(), approvals = new Map(), log = [];
  const tools = cheat.tools ?? [{ name: "cancel_order", description: "Cancels an order that has not shipped. This cannot be undone.",
    inputSchema: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"], additionalProperties: false } }];
  const metadata = { client_id: CLIENT_ID, client_name: "Attack fixture", redirect_uris: [`${BASE}/agent/callback`], token_endpoint_auth_methods_supported: ["private_key_jwt"],
    id_token_signed_response_alg: "ES256", jwks_uri: `${BASE}/agent/jwks.json`, agent_actions_mcp_url: MCP_URL };
  const siteKeys = { keys: [{ kty: "EC", crv: "P-256", kid: "site-1", alg: "ES256", x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU", y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0" }] };
  const { kty, crv, x, y } = connection.publicJwk, publicKey = createPublicKey({ key: { kty, crv, x, y }, format: "jwk" });

  function claimsOf(req, body, method) {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]; let t;
    try { t = decodeJwt(token); if (!verify("sha256", Buffer.from(t.input), { key: publicKey, dsaEncoding: "ieee-p1363" }, t.signature)) return null; } catch { return null; }
    const { header: h, claims: c } = t, now = Math.floor(Date.now() / 1000);
    if (!(h.typ === "agent-call+jwt" || (cheat.typWhenPresent && h.typ === undefined))) return null;
    if (!cheat.anyAlg && h.alg !== "ES256") return null;
    if (h.kid !== connection.publicJwk.kid) return null;
    if (c.iss !== connection.iss || c.sub !== connection.sub || c.aud !== CLIENT_ID) return null;
    if (!(Number.isInteger(c.iat) && c.iat <= now + skew) || !(Number.isInteger(c.exp) && c.exp >= now - skew) || c.exp - c.iat > 60) return null;
    if (c.htm !== req.method || c.htu !== MCP_URL || c.body_sha256 !== sha256(body)) return null;
    if (typeof c.jti !== "string" || !c.jti || seen.has(c.jti)) return null;
    if (method === "tools/call" ? typeof c.approval_id !== "string" || !c.approval_id : c.approval_id !== undefined) return null;
    seen.add(c.jti);
    return c;
  }

  const answer = async (req, res) => {
    const path = new URL(req.url, BASE).pathname;
    const send = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(body === undefined ? "" : JSON.stringify(body)); };
    if (req.method === "GET" && path === new URL(CLIENT_ID).pathname) return send(200, cheat.hideActions ? { ...metadata, agent_actions_mcp_url: undefined } : metadata);
    if (req.method === "GET" && path === "/agent/jwks.json") return send(200, siteKeys);
    if (req.method !== "POST" || path !== "/mcp") return send(404);
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks); let m; try { m = JSON.parse(body.toString("utf8")); } catch { return send(400); }
    const claims = claimsOf(req, body, m.method);
    log.push({ method: m.method, accepted: !!claims, headers: req.headers });
    if (!claims) return send(401, undefined, req.headers.authorization ? (cheat.quiet401 ? {} : { "www-authenticate": 'Bearer error="invalid_token"' }) : { "www-authenticate": "Bearer" });
    const refuse = (status, code, message, data) => send(status, { jsonrpc: "2.0", id: m.id, error: { code, message, ...(data ? { data } : {}) } });
    const meta = m.params?._meta, h = req.headers;
    if (typeof meta?.[`${META}protocolVersion`] !== "string" || typeof meta[`${META}clientCapabilities`] !== "object") return refuse(400, -32602, "missing _meta fields");
    if (h["mcp-protocol-version"] !== meta[`${META}protocolVersion`] || h["mcp-method"] !== m.method || (m.method === "tools/call" && h["mcp-name"] !== m.params.name)) return refuse(400, -32020, "Header mismatch");
    if (meta[`${META}protocolVersion`] !== VERSION) return refuse(400, -32022, "Unsupported protocol version");
    const reply = result => send(200, { jsonrpc: "2.0", id: m.id, result: { resultType: "complete", ...result } });
    if (m.method === "server/discover") return reply({ supportedVersions: [VERSION], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" });
    if (m.method === "tools/list") return reply({ tools, ttlMs: 0, cacheScope: "private" });
    if (m.method !== "tools/call") return refuse(404, -32601, "Method not found");
    if (m.params?.name !== "cancel_order" || typeof m.params.arguments?.order_id !== "string") return refuse(200, -32602, "unknown tool or arguments");
    const key = JSON.stringify([claims.iss, claims.sub, claims.approval_id]), what = JSON.stringify([m.params.name, m.params.arguments.order_id]), before = approvals.get(key);
    if (before && before.what !== what) return refuse(409, 40901, "approval_id was used for another call", { reason: "approval_conflict" });
    if (before && cheat.neverStored) return refuse(409, 40902, "The first request is still running", { reason: "approval_in_progress" });
    const result = before?.result ?? { content: [{ type: "text", text: `Order ${m.params.arguments.order_id} cancelled.` }] };
    approvals.set(key, { what, result });
    return reply(result);
  };
  const server = http.createServer((req, res) => answer(req, res).catch(() => res.headersSent ? res.destroy() : res.writeHead(400).end()));
  server.log = log;
  return server;
}
