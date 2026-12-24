/** The setup server against abuse: streams, batches, address rotation and crowds. */
import assert from "node:assert/strict";
import http from "node:http";
import { test } from "node:test";
import { toNodeHandler } from "@twoyoo/connect";
import { createApp } from "../src/app.mjs";
import { network } from "../src/limit.mjs";

const NEW = "2026-07-28";
const meta = { "io.modelcontextprotocol/protocolVersion": NEW, "io.modelcontextprotocol/clientInfo": { name: "x", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} };
const config = { origin: "https://xagentconnect.com", clientId: "", clientSecret: "" };
const mcp = (deps = {}) => {
  const app = createApp(config, { log: () => {}, ...deps });
  return (ip, body, headers = {}) =>
    app.handler(new Request("https://xagentconnect.com/api/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-real-ip": ip, ...headers }, body: JSON.stringify(body) }));
};
const ping = (id) => ({ jsonrpc: "2.0", id, method: "ping" });

test("no stream stays open: subscriptions are refused at once, through the Node adapter", { timeout: 10_000 }, async (t) => {
  const server = http.createServer(toNodeHandler(createApp(config, { log: () => {} }).handler));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const post = (method, params = {}) =>
    fetch(`http://127.0.0.1:${server.address().port}/api/mcp`, {
      method: "POST", signal: AbortSignal.timeout(3000),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": NEW, "mcp-method": method },
      body: JSON.stringify({ jsonrpc: "2.0", id: 6, method, params: { _meta: meta, ...params } }),
    });
  for (const method of ["subscriptions/listen", "events/stream"]) {
    const r = await post(method, { notifications: { toolsListChanged: true } });
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { jsonrpc: "2.0", id: 6, error: { code: -32601, message: "Method not found" } });
  }
  const { capabilities } = (await (await post("server/discover")).json()).result;
  assert.deepEqual(capabilities, { tools: { listChanged: false } });
  assert.equal((await (await post("tools/list")).json()).result.tools.length, 5);
});

test("a subscription inside a batch is refused too", async () => {
  const r = await mcp()("203.0.113.9", [ping(1), { jsonrpc: "2.0", id: 2, method: "subscriptions/listen", params: { _meta: meta } }]);
  assert.equal((await r.json()).error.code, -32601);
});

test("every call of a batch counts, and versions without batches refuse them", async () => {
  const post = mcp();
  const batch = Array.from({ length: 90 }, (_, i) => ping(i));
  assert.equal((await post("203.0.113.9", batch)).status, 200);
  assert.equal((await post("203.0.113.9", batch)).status, 200);
  assert.equal((await post("203.0.113.9", batch)).status, 429);
  for (const version of ["2025-06-18", "2025-11-25", NEW]) {
    const r = await post("203.0.113.10", [ping(1)], { "mcp-protocol-version": version });
    assert.equal(r.status, 400, version);
    assert.equal((await r.json()).error.code, -32600);
  }
  assert.equal((await post("203.0.113.10", [ping(1)], { "mcp-protocol-version": "2025-03-26" })).status, 200);
});

test("limits count an IPv6 network, not each of its addresses", async () => {
  assert.equal(network("2001:db8:1:2:3:4:5:6"), network("2001:DB8:1:2::1"));
  assert.notEqual(network("2001:db8:1:2::1"), network("2001:db8:1:3::1"));
  assert.equal(network("2001:db8::1"), "2001:db8:0:0::/64");
  assert.equal(network("::1"), "0:0:0:0::/64");
  assert.equal(network("::ffff:192.0.2.7"), "192.0.2.7");
  assert.equal(network(" 192.0.2.7 "), "192.0.2.7");
  assert.equal(network(""), "");
  assert.equal(network("nonsense"), "nonsense");
  const post = mcp();
  let last;
  for (let i = 1; i <= 201; i++) last = await post(`2001:db8:0:1::${i.toString(16)}`, { jsonrpc: "2.0", method: "notifications/x" });
  assert.equal(last.status, 429);
  assert.equal((await post("2001:db8:0:2::1", { jsonrpc: "2.0", method: "notifications/x" })).status, 202, "the next network is another caller");
});

test("a crowd of callers does not reset the limit on all visits", async () => {
  let visited = 0;
  const post = mcp({ verify: { lookup: async () => { visited++; throw new Error("no such name"); } } });
  const verify = async (n) => (await post(`198.51.${n >> 8}.${n & 255}`, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "verify_site", arguments: { page_url: `https://a${n}.example.com/` } } })).text();
  for (let n = 0; n < 300; n++) await verify(n);
  assert.equal(visited, 900, "300 visits, three addresses each");
  assert.match(await verify(300), /rate_limited/);
  // refused for their size, but counted: the cheapest way to add callers
  for (let n = 0; n < 5100; n++) await post(`10.${n >> 16}.${(n >> 8) & 255}.${n & 255}`, {}, { "content-length": "99999" });
  assert.match(await verify(301), /rate_limited/);
  assert.equal(visited, 900);
});
