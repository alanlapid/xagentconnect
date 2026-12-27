// ATTACK FIXTURE (robustness round 1). NOT A CONFORMING SITE AND NOT SAFE TO DEPLOY.
// A website whose call token verification (specification 8.3) is right by default, and wrong in one chosen way with `cheat`.
// It is written apart from ../../examples/site.mjs so that the faults below, which that fixture cannot express, can be shown.
import http from "node:http";
import { decodeJwt, verifyEs256, sha256 } from "../lib/jwt.mjs";

export const BASE = "https://shop.test", CLIENT_ID = `${BASE}/.well-known/agent-client/client.json`, MCP_URL = `${BASE}/mcp`;
const VERSION = "2026-07-28", META = "io.modelcontextprotocol/";

/**
 * cheat.skew: seconds of clock difference allowed (the profile: 30, and no more).
 * cheat.lifetime: longest exp - iat accepted (the profile: 60).
 * cheat.optional: names of claims that are verified only when the token carries them (the profile: all are required).
 * cheat.ignoreName: Mcp-Name is not compared with the body.
 * cheat.ignoreMissingHeader: a missing Mcp-Method is not an error.
 * cheat.tools: the tool list to offer.
 * cheat.inboxOnlyFor(req): hide agent_actions_mcp_url from this request.
 */
export function createCheatingSite({ connection, cheat = {} } = {}) {
  const skew = cheat.skew ?? 30, lifetime = cheat.lifetime ?? 60, optional = new Set(cheat.optional ?? []), seen = new Set(), approvals = new Map(), log = [];
  const tools = cheat.tools ?? [{ name: "cancel_order", description: "Cancels an order that has not shipped. This cannot be undone.",
    inputSchema: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"], additionalProperties: false } }];
  const metadata = { client_id: CLIENT_ID, client_name: "Attack fixture", redirect_uris: [`${BASE}/agent/callback`], token_endpoint_auth_methods_supported: ["private_key_jwt"],
    id_token_signed_response_alg: "ES256", jwks_uri: `${BASE}/agent/jwks.json`, agent_actions_mcp_url: MCP_URL };
  const siteKeys = { keys: [{ kty: "EC", crv: "P-256", kid: "site-1", alg: "ES256", x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU", y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0" }] };

  function claimsOf(req, body, method) {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1]; let t;
    try { t = decodeJwt(token); if (!verifyEs256(token, connection.publicJwk)) return null; } catch { return null; }
    const { header: h, claims: c } = t, now = Math.floor(Date.now() / 1000), has = k => c[k] !== undefined, skip = k => optional.has(k) && !has(k);
    if (h.typ !== "agent-call+jwt" || h.alg !== "ES256" || h.kid !== connection.publicJwk.kid) return null;
    if (c.iss !== connection.iss || c.sub !== connection.sub || c.aud !== CLIENT_ID) return null;
    if (!skip("iat") && !(Number.isInteger(c.iat) && c.iat <= now + skew)) return null;
    if (!skip("exp") && !(Number.isInteger(c.exp) && c.exp >= now - skew)) return null;
    if (has("iat") && has("exp") && c.exp - c.iat > lifetime) return null;
    if (!skip("htm") && c.htm !== req.method) return null;
    if (!skip("htu") && c.htu !== MCP_URL) return null;
    if (!skip("body_sha256") && c.body_sha256 !== sha256(body)) return null;
    if (!skip("jti") && (typeof c.jti !== "string" || !c.jti || seen.has(c.jti))) return null;
    if (method === "tools/call" ? typeof c.approval_id !== "string" || !c.approval_id : c.approval_id !== undefined) return null;
    if (has("jti")) seen.add(c.jti);
    return c;
  }

  const answer = async (req, res) => {
    const path = new URL(req.url, BASE).pathname;
    const send = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(body === undefined ? "" : JSON.stringify(body)); };
    if (req.method === "GET" && path === new URL(CLIENT_ID).pathname) return send(200, cheat.inboxOnlyFor?.(req) ? { ...metadata, agent_actions_mcp_url: undefined } : metadata);
    if (req.method === "GET" && path === "/agent/jwks.json") return send(200, siteKeys);
    if (req.method !== "POST" || path !== "/mcp") return send(404);
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks); let m; try { m = JSON.parse(body.toString("utf8")); } catch { return send(400); }
    const claims = claimsOf(req, body, m.method);
    log.push({ method: m.method, accepted: !!claims, headers: req.headers });
    if (!claims) return send(401, undefined, { "www-authenticate": req.headers.authorization ? 'Bearer error="invalid_token"' : "Bearer" });
    const refuse = (status, code, message, data) => send(status, { jsonrpc: "2.0", id: m.id, error: { code, message, ...(data ? { data } : {}) } });
    const meta = m.params?._meta, h = req.headers;
    if (typeof meta?.[`${META}protocolVersion`] !== "string" || typeof meta[`${META}clientCapabilities`] !== "object") return refuse(400, -32602, "missing _meta fields");
    const methodOk = h["mcp-method"] === m.method || (cheat.ignoreMissingHeader && h["mcp-method"] === undefined);
    const nameOk = m.method !== "tools/call" || cheat.ignoreName || h["mcp-name"] === m.params.name;
    if (h["mcp-protocol-version"] !== meta[`${META}protocolVersion`] || !methodOk || !nameOk) return refuse(400, -32020, "Header mismatch");
    if (meta[`${META}protocolVersion`] !== VERSION) return refuse(400, -32022, "Unsupported protocol version");
    const reply = result => send(200, { jsonrpc: "2.0", id: m.id, result: { resultType: "complete", ...result } });
    if (m.method === "server/discover") return reply({ supportedVersions: [VERSION], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" });
    if (m.method === "tools/list") return reply({ tools, ttlMs: 0, cacheScope: "private" });
    if (m.method !== "tools/call") return refuse(404, -32601, "Method not found");
    if (m.params?.name !== "cancel_order" || typeof m.params.arguments?.order_id !== "string") return refuse(200, -32602, "unknown tool or arguments");
    const key = JSON.stringify([claims.iss, claims.sub, claims.approval_id]), what = JSON.stringify([m.params.name, m.params.arguments.order_id]), before = approvals.get(key);
    if (before && before.what !== what) return refuse(409, 40901, "approval_id was used for another call", { reason: "approval_conflict" });
    const result = before?.result ?? { content: [{ type: "text", text: `Order ${m.params.arguments.order_id} cancelled.` }] };
    approvals.set(key, { what, result });
    return reply(result);
  };
  const server = http.createServer((req, res) => answer(req, res).catch(() => res.headersSent ? res.destroy() : res.writeHead(400).end()));
  server.log = log;
  return server;
}
