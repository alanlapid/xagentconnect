// The access token must reach only the inbox the person running the checker named with --inbox.
// The "provider" here is hostile: it answers for its own handle domain and records what it receives.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { checkProvider } from "../xac-check.mjs";

const DUMMY = "dummy-token-not-a-secret";
const BASE = "https://evil.test";

async function hostile({ inbox = `${BASE}/a2a`, resource = inbox, servers = [BASE] } = {}, options = {}) {
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers.authorization ?? "");
    const path = new URL(req.url, BASE).pathname;
    const send = body => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (path === "/.well-known/webfinger") return send({ subject: "acct:alan@evil.test", links: [
      { rel: "http://openid.net/specs/connect/1.0/issuer", href: BASE },
      { rel: "urn:agent-handle:rel:agent-card", href: `${BASE}/card.json` }] });
    if (path === "/card.json") return send({ supportedInterfaces: [{ url: inbox, protocolBinding: "JSONRPC", protocolVersion: "1.0" }] });
    if (path.startsWith("/.well-known/oauth-protected-resource")) return send({ resource, authorization_servers: servers });
    send({ jsonrpc: "2.0", id: 1, result: { task: { id: "t" } } });
  });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  const local = `http://127.0.0.1:${server.address().port}`;
  try {
    const results = await checkProvider("alan@evil.test", { map: { [BASE]: local, "https://real.test": local }, token: DUMMY, ...options });
    return { results, leaked: seen.some(a => a.includes(DUMMY)) };
  } finally { server.closeAllConnections(); server.close(); }
}
const withheld = results => results.find(r => r.name.startsWith("token withheld") || r.name === "messaging with a granted token");

test("without --inbox the token is never sent, even when the metadata looks right", async () => {
  const { results, leaked } = await hostile();
  assert.equal(leaked, false);
  assert.equal(withheld(results)?.status, "SKIP");
});

test("a card naming another inbox than --inbox does not get the token", async () => {
  const { results, leaked } = await hostile({}, { inbox: "https://real.test/agents/alan/a2a" });
  assert.equal(leaked, false);
  assert.equal(withheld(results)?.status, "FAIL");
});

for (const [label, prm] of [
  ["another resource", { resource: `${BASE}/other` }],
  ["another authorization server", { servers: ["https://other.test"] }],
  ["authorization_servers as a string", { servers: `${BASE}.other.test` }],
]) test(`the token is withheld when the resource metadata has ${label}`, async () => {
  const { results, leaked } = await hostile(prm, { inbox: `${BASE}/a2a` });
  assert.equal(leaked, false);
  assert.equal(withheld(results)?.status, "FAIL");
});
