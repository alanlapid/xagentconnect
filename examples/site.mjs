// TEST FIXTURE. NOT A CONFORMING SITE AND NOT SAFE TO DEPLOY.
// It shows one way to verify a call token (spec 8.3). Missing on purpose: the OAuth client side,
// fetching and caching the provider's keys, key pinning and endorsements, a persistent replay store
// and the site's own authorization. The trusted connection is handed in by the test.
// BREAK=name[,name] introduces a deliberate fault so the checker's failures can be tested.
import http from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { decodeJwt, verifyEs256, sha256 } from "../conformance/lib/jwt.mjs";

export function createSite({ base = "https://shop.test", connection, broken = [], sse = false } = {}) {
  const has = b => broken.includes(b);
  const clientId = `${base}/.well-known/agent-client/client.json`;
  const seenJti = new Set(), approvals = new Map();
  const tools = [{ name: "cancel_order", description: "Cancels an order that has not shipped. This cannot be undone.",
    inputSchema: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"], additionalProperties: false } }];
  const metadata = {
    client_id: has("clientid") ? `${base}/elsewhere` : clientId, client_name: "Example Shop",
    redirect_uris: [`${has("redirect") ? "https://elsewhere.test" : base}/agent/callback`],
    token_endpoint_auth_methods_supported: ["private_key_jwt"], id_token_signed_response_alg: "ES256",
    jwks_uri: `${base}/agent/jwks.json`, agent_actions_mcp_url: `${base}/mcp` };
  const siteKeys = { keys: [{ kty: "EC", crv: "P-256", kid: "site-1", alg: "ES256",
    x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU", y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0" }] };

  function check(req, body, method) {
    if (!connection) return null;
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
    let t; try { t = decodeJwt(token); } catch { return null; }
    const { header: h, claims: c } = t, now = Math.floor(Date.now() / 1000);
    try { if (!has("signature") && !verifyEs256(token, connection.publicJwk)) return null; } catch { return null; }
    if (h.typ !== "agent-call+jwt" || h.alg !== "ES256" || h.kid !== connection.publicJwk.kid) return null;
    if (c.iss !== connection.iss || c.sub !== connection.sub) return null;
    if (!has("aud") && c.aud !== clientId) return null;
    if (!(Number.isInteger(c.iat) && Number.isInteger(c.exp) && c.iat <= now + 30 && (has("lifetime") || c.exp - c.iat <= 60))) return null;
    if (!has("expired") && c.exp < now - 30) return null;
    if (c.htm !== req.method || c.htu !== `${base}/mcp`) return null;
    if (!has("body") && c.body_sha256 !== sha256(body)) return null;
    if (typeof c.jti !== "string" || (!has("jti") && seenJti.has(c.jti))) return null;
    if (method === "tools/call" ? typeof c.approval_id !== "string" : !has("approvalid") && c.approval_id !== undefined) return null;
    seenJti.add(c.jti);
    return c;
  }

  const VERSION = "2026-07-28", META = "io.modelcontextprotocol/";
  /** MCP's own checks of a request, made after the call token: [status, code, message, data] or null. */
  function malformed(req, m) {
    const meta = m.params?._meta, h = req.headers;
    if (typeof meta?.[`${META}protocolVersion`] !== "string" || typeof meta[`${META}clientCapabilities`] !== "object") return [400, -32602, "missing _meta fields"];
    if (h["mcp-protocol-version"] !== meta[`${META}protocolVersion`] || h["mcp-method"] !== m.method || (m.method === "tools/call" && h["mcp-name"] !== m.params.name))
      return has("headers") ? null : [400, -32020, "Header mismatch"];
    if (meta[`${META}protocolVersion`] !== VERSION) return [400, -32022, "Unsupported protocol version", { supported: [VERSION], requested: meta[`${META}protocolVersion`] }];
    return ["server/discover", "tools/list", "tools/call"].includes(m.method) ? null : [404, -32601, "Method not found"];
  }

  const answer = async (req, res) => {
    const path = new URL(req.url, base).pathname;
    const send = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
    if (req.method === "GET" && path === new URL(clientId).pathname) return send(200, metadata);
    if (req.method === "GET" && path === "/agent/jwks.json") return send(200, siteKeys);
    if (req.method !== "POST" || path !== "/mcp") return send(404);
    const chunks = []; let size = 0;
    for await (const c of req) { if ((size += c.length) > 65_536) return send(413); chunks.push(c); }
    const body = Buffer.concat(chunks);
    let m; try { m = JSON.parse(body.toString("utf8")); } catch { return send(400); }
    const claims = check(req, body, m.method);
    if (!claims && !has("open")) {
      if (!has("challenge")) res.setHeader("www-authenticate", req.headers.authorization ? 'Bearer error="invalid_token"' : "Bearer");
      return send(401);
    }
    const refuse = (status, code, message, data) => send(status, { jsonrpc: "2.0", id: m.id, error: { code, message, ...(data ? { data } : {}) } });
    const bad = malformed(req, m);
    if (bad) return refuse(...bad);
    const reply = result => {
      const message = JSON.stringify({ jsonrpc: "2.0", id: m.id, result: { resultType: "complete", ...result } });
      if (!sse) return send(200, JSON.parse(message));
      // Allowed by MCP: a comment and a notification first, and a stream left open after the response.
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`: hello\n\ndata: {"jsonrpc":"2.0","method":"notifications/progress","params":{}}\n\nevent: message\ndata: ${message}\n\n`);
    };
    if (m.method === "server/discover") return reply({ supportedVersions: ["2026-07-28"], capabilities: { tools: {} }, ttlMs: 0, cacheScope: "private" });
    if (m.method === "tools/list" && has("pages")) return m.params.cursor === undefined ? reply({ tools: [], nextCursor: "", ttlMs: 0, cacheScope: "private" }) : reply({ tools: [...tools, ...tools], ttlMs: 0, cacheScope: "private" });
    if (m.method === "tools/list") return reply({ tools, ttlMs: 0, cacheScope: "private" });
    if (m.method === "tools/call" && m.params?.name === "cancel_order" && typeof m.params.arguments?.order_id === "string") {
      // One execution per (iss, sub, approval_id). Nothing here awaits, so check and record are atomic.
      const key = JSON.stringify([claims?.iss, claims?.sub, claims?.approval_id]);
      const what = JSON.stringify([m.params.name, m.params.arguments.order_id]);
      const before = approvals.get(key);
      if (before && has("throttle")) return send(429, { jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "slow down" } });
      if (before && before.what !== what && !has("replay")) return has("reason") ? send(409) : refuse(409, 40901, "approval_id was used for another call", { reason: "approval_conflict" });
      const result = before?.what === what ? before.result : { content: [{ type: "text", text: `Order ${m.params.arguments.order_id} cancelled.` }] };
      approvals.set(key, { what, result });
      return reply(result);
    }
    refuse(200, -32602, "unknown tool or arguments");
  };
  // a request that cannot be read (GET //, a body cut short) ends there, not the process
  return http.createServer((req, res) => answer(req, res).catch(() => res.headersSent ? res.destroy() : res.writeHead(400).end()));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.env.PORT ?? 4002);
  const file = process.env.TEST_CONNECTION;
  const connection = file ? JSON.parse(readFileSync(file, "utf8")) : undefined;
  if (connection) connection.publicJwk ??= { ...connection.privateJwk, d: undefined };
  createSite({ connection, broken: (process.env.BREAK ?? "").split(",") }).listen(port, "127.0.0.1", () =>
    console.log(`example site (test fixture) on http://127.0.0.1:${port}, standing in for https://shop.test`));
}
