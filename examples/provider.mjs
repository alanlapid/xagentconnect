// TEST FIXTURE. NOT A CONFORMING PROVIDER AND NOT SAFE TO DEPLOY.
// It serves only what ../conformance checks without a user: discovery, metadata, agent card and an
// inbox that takes one static development token. The OAuth endpoints refuse everything. There is no consent, no approval.
// BREAK=name[,name] introduces a deliberate fault so the checker's failures can be tested.
import http from "node:http";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export function createProvider({ base = "https://provider.test", token = "dev-token", broken = [] } = {}) {
  const has = b => broken.includes(b);
  const inbox = `${base}/agents/alan/a2a`;
  const host = new URL(base).host;
  const tasks = new Map(), byMessage = new Map();
  const jwk = { kty: "EC", crv: "P-256", kid: "example-1", use: "sig", alg: "ES256",
    x: "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU", y: "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0" };
  const docs = {
    "/.well-known/openid-configuration": {
      issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, jwks_uri: `${base}/jwks.json`,
      revocation_endpoint: `${base}/revoke`, response_types_supported: ["code"], subject_types_supported: ["pairwise"],
      scopes_supported: ["openid", "agent:inbox", "agent:act"], code_challenge_methods_supported: has("pkce") ? ["plain"] : ["S256"],
      client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true,
      token_endpoint_auth_methods_supported: ["private_key_jwt", "none"], token_endpoint_auth_signing_alg_values_supported: ["ES256"],
      id_token_signing_alg_values_supported: ["ES256", "RS256"], agent_profile_versions_supported: ["0.1"] },
    "/jwks.json": { keys: [has("privatekey") ? { ...jwk, d: "not-a-real-key" } : has("rsa") ? { kty: "RSA", kid: "example-1", n: "AQAB", e: "AQAB" } : jwk, ...(has("samekid") ? [jwk] : [])] },
    "/agents/alan/agent-card.json": {
      name: "alan.provider.test", description: "Agent inbox", version: "1",
      supportedInterfaces: [{ url: inbox, protocolBinding: "JSONRPC", protocolVersion: "1.0" }], capabilities: {},
      securitySchemes: { oauth: { httpAuthSecurityScheme: { scheme: "Bearer" } } }, securityRequirements: [{ schemes: { oauth: { list: [] } } }],
      defaultInputModes: ["text/plain"], defaultOutputModes: ["text/plain"],
      skills: [{ id: "inbox", name: "Inbox", description: "Accepts messages for the owner", tags: ["inbox"] }] },
    "/.well-known/oauth-protected-resource/agents/alan/a2a": { resource: has("prm") ? `${base}/other` : inbox, authorization_servers: [base] },
  };
  const answer = async (req, res) => {
    const url = new URL(req.url, base);
    const send = (status, body, type = "application/json", extra = {}) => {
      res.writeHead(status, { "content-type": type, ...extra });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    if (url.pathname === "/.well-known/webfinger") {
      const resource = url.searchParams.get("resource");
      const cors = has("acao") ? {} : { "access-control-allow-origin": "*" };
      if (resource !== `acct:alan@${host}`) return send(404, undefined, "text/plain", cors);
      const links = [
        { rel: "http://openid.net/specs/connect/1.0/issuer", href: base },
        { rel: "urn:agent-handle:rel:agent-card", href: `${base}/agents/alan/agent-card.json` }];
      if (has("twoissuers")) links.push({ rel: links[0].rel, href: "https://other.test" });
      return send(200, { subject: has("subject") ? "acct:someone@else.test" : resource, links }, "application/jrd+json", cors);
    }
    if (req.method === "GET" && docs[url.pathname]) return send(200, docs[url.pathname]);
    if (!has("nooauth")) {
      if (req.method === "GET" && url.pathname === "/authorize") return send(400, { error: "invalid_request" });
      if (req.method === "POST" && ["/token", "/revoke"].includes(url.pathname)) return send(401, { error: "invalid_client" }, "application/json", { "www-authenticate": "Bearer" });
    }
    if (req.method === "POST" && url.pathname === "/agents/alan/a2a") {
      let raw = ""; for await (const c of req) { raw += c; if (raw.length > 200_000) return send(413); }
      if (!has("openinbox") && req.headers.authorization !== `Bearer ${token}`) return send(401, undefined, "text/plain", has("challenge") ? {} : { "www-authenticate": 'Bearer error="invalid_token"' });
      let m; try { m = JSON.parse(raw); } catch { return send(400); }
      const reply = result => send(200, { jsonrpc: "2.0", id: m.id, result });
      if (m.method === "SendMessage") {
        const key = m.params?.message?.messageId;
        let task = has("nodedupe") ? undefined : byMessage.get(key);
        if (!task) {
          task = { id: randomUUID(), status: { state: "TASK_STATE_WORKING" }, metadata: { agent_reply_until: new Date(Date.now() + 14 * 864e5).toISOString() } };
          tasks.set(task.id, task); byMessage.set(key, task);
        }
        return reply({ task });
      }
      if (m.method === "GetTask" && tasks.has(m.params?.id)) return reply(tasks.get(m.params.id));
      if (m.method === "GetTask") return send(200, { jsonrpc: "2.0", id: m.id, error: { code: -32001, message: "Task not found" } });
      return send(200, { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "not supported by this fixture" } });
    }
    send(404);
  };
  // a request that cannot be read (GET //, a body cut short) ends there, not the process
  return http.createServer((req, res) => answer(req, res).catch(() => res.headersSent ? res.destroy() : res.writeHead(400).end()));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const port = Number(process.env.PORT ?? 4001);
  createProvider({ broken: (process.env.BREAK ?? "").split(",") }).listen(port, "127.0.0.1", () =>
    console.log(`example provider (test fixture) on http://127.0.0.1:${port}, standing in for https://provider.test`));
}
