// Websites that keep every rule of the profile, in ways that an earlier checker took for a fault. None of them may get a FAIL.
// The site is the fixture of the attack tests of round 2 without a fault, so what differs is only what each test names.
// Run: node --test conformance/test/compliant-site.test.mjs
import test from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { runSite } from "../xac-check.mjs";
import { report } from "../lib/report.mjs";
import { createCheatingSite, BASE, CLIENT_ID } from "./attack2-site-fixture.mjs";

const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
const connection = { iss: "https://provider.test", sub: "test-sub", privateJwk: { ...pair.privateKey.export({ format: "jwk" }), kid: "test-1" }, publicJwk: { ...pair.publicKey.export({ format: "jwk" }), kid: "test-1" } };

/** A run against the sound fixture. front(req, res) may answer a request itself (it returns true), before the site sees it. */
async function check({ tools, front, ...extra } = {}) {
  const site = createCheatingSite({ connection, cheat: tools ? { tools } : {} }), listener = site.listeners("request")[0];
  const server = front ? http.createServer((req, res) => front(req, res) || listener(req, res)) : site;
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  try {
    const map = { [BASE]: `http://127.0.0.1:${server.address().port}` };
    const made = await runSite(CLIENT_ID, { map, connection, call: "cancel_order", args: { order_id: "A-100" }, ...extra });
    const r = report({ kind: "site", target: CLIENT_ID, results: made.results, missing: made.missing, notChecked: [], map, startedAt: Date.now() });
    return { r, failed: r.results.filter(x => x.status === "FAIL").map(x => `${x.id}: ${x.detail}`), skipped: r.results.filter(x => x.status === "SKIP").map(x => x.id) };
  } finally { server.closeAllConnections(); server.close(); }
}
const tool = inputSchema => [{ name: "cancel_order", description: "Cancels an order.", inputSchema }];
const order = { order_id: { type: "string" } };

for (const [name, schema] of [
  ["data of const and default that looks like a reference", { type: "object", $anchor: "top", properties: { ...order,
    link: { const: { $ref: "#" } }, more: { default: { $dynamicRef: "#top", $anchor: "top", next: { $ref: "https://elsewhere.example/schema.json" } } }, kind: { enum: [{ $ref: "#top" }] } }, examples: [{ $ref: "#/properties" }] }],
  ["the same anchor name in two embedded resources", { type: "object", $anchor: "top", properties: { ...order,
    part: { $id: "urn:example:part", type: "object", $defs: { text: { $anchor: "top", type: "string" } }, properties: { value: { $ref: "#top" } } } } }],
  ["the same $dynamicAnchor name in two resources that never meet", { type: "object", properties: { ...order,
    a: { $id: "urn:example:a", type: "object", $defs: { leaf: { $dynamicAnchor: "node", type: "string" } }, properties: { value: { $dynamicRef: "#node" } } },
    b: { $id: "urn:example:b", $dynamicAnchor: "node", type: "object", properties: { value: { type: "string" } } } } }],
  ["a JSON Pointer inside an embedded resource, which names a member of that resource", { type: "object", properties: { ...order,
    item: { $id: "urn:example:item", type: "object", properties: { item: { type: "string" }, other: { $ref: "#/properties/item" } } } } }],
  ["a reference to an embedded resource by its $id", { $id: "https://shop.test/schemas/order", type: "object", properties: { ...order, when: { $ref: "date#/$defs/day" }, again: { $ref: "https://shop.test/schemas/date" } },
    $defs: { date: { $id: "date", type: "object", $defs: { day: { type: "string" } } } } }],
  ["a reference with a broken percent escape", { type: "object", properties: { ...order, share: { $ref: "#/$defs/100%" }, part: { $ref: "#%zz" } }, $defs: { "100%": { type: "string" } } }],
  ["a schema used twice, which is no cycle", { type: "object", properties: { ...order, from: { $ref: "#/$defs/place" }, to: { $ref: "#/$defs/place" }, via: { $dynamicRef: "#place" } }, $defs: { place: { $anchor: "place", type: "object", properties: { city: { $ref: "#/$defs/name" } } }, name: { type: "string" } } }],
]) test(`8.1: a tool schema with ${name} passes`, async () => {
  const { r, failed } = await check({ tools: tool(schema) });
  assert.deepEqual([failed, r.verdict], [[], "pass"]);
});

test("8.5: a site that limits the requests of this run with 429 and Retry-After passes, after the waits it asks for", { timeout: 60_000 }, async () => {
  // At most 8 requests in a second: the many requests of the check come faster than that.
  let times = [], limited = 0;
  const { r, failed } = await check({ front: (req, res) => { const now = Date.now(); times = times.filter(t => now - t < 1000);
    if (req.method !== "POST" || times.length < 8) { times.push(now); return false; }
    limited++; req.resume(); res.writeHead(429, { "retry-after": "1" }).end(); return true; } });
  assert.ok(limited > 0, "the limit was never reached, so this test shows nothing");
  assert.deepEqual([failed, r.verdict, r.missing], [[], "pass", []]);
});

test("8.5: a site that answers 429 to every tools/call gets no FAIL: the run is incomplete", { timeout: 60_000 }, async () => {
  const { r, failed, skipped } = await check({ front: (req, res) => req.headers["mcp-method"] === "tools/call" && (req.resume(), res.writeHead(429, { "retry-after": "1" }).end(), true) });
  assert.deepEqual([failed, r.verdict, r.missing], [[], "incomplete", ["rate-limited"]]);
  assert.ok(skipped.includes("8.5/the-rest-of-the-checks-of-the-mcp-server"));
});

test("8.5: a 429 that asks for a longer wait than the run keeps says nothing about the stored result, and is no FAIL", { timeout: 60_000 }, async () => {
  // The first tools/call with each approval_id is let through. Every repeat is asked to wait 2 minutes.
  const seen = new Set();
  const { r, failed } = await check({ patience429: 100, front: (req, res) => {
    if (req.headers["mcp-method"] !== "tools/call" || req.headers["mcp-name"] !== "cancel_order") return false;
    const id = JSON.parse(Buffer.from(req.headers.authorization.split(".")[1], "base64url")).approval_id;
    if (!id || !seen.has(id)) { seen.add(id); return false; }
    req.resume(); res.writeHead(429, { "retry-after": "120" }).end(); return true; } });
  assert.deepEqual([failed, r.verdict, r.missing], [[], "incomplete", ["rate-limited"]]);
});

test("5: a site without actions, checked without --connection or --call, keeps its pass once its owner says that it has none", async () => {
  const site = createCheatingSite({ connection, cheat: { hideActions: true } });
  await new Promise(ok => site.listen(0, "127.0.0.1", ok));
  try { const made = await runSite(CLIENT_ID, { map: { [BASE]: `http://127.0.0.1:${site.address().port}` } }); assert.deepEqual([made.results.filter(x => x.status === "FAIL"), made.missing], [[], []]);
    const verdict = inboxOnly => { const r = report({ inboxOnly, kind: "site", target: CLIENT_ID, results: made.results, missing: made.missing, notChecked: [], map: {}, startedAt: Date.now() }); return [r.verdict, r.missing]; };
    assert.deepEqual([verdict(true), verdict(false)], [["pass", []], ["incomplete", ["actions"]]]); }
  finally { site.closeAllConnections(); site.close(); }
});

test("--inbox-only for a site that publishes actions changes nothing but a warning: the actions are still missing", { timeout: 60_000 }, async () => {
  const site = createCheatingSite({ connection, cheat: {} }); await new Promise(done => site.listen(0, "127.0.0.1", done));
  try { const map = { [BASE]: `http://127.0.0.1:${site.address().port}` }, run = async inboxOnly => { const made = await runSite(CLIENT_ID, { map, inboxOnly }), r = report({ inboxOnly, kind: "site", target: CLIENT_ID, results: made.results, missing: made.missing, notChecked: [], map, startedAt: Date.now() }); return [r.verdict, r.missing, r.results.filter(x => x.status === "WARN").map(x => x.id)]; };
    assert.deepEqual(await run(true), ["incomplete", ["connection"], ["8/a-site-that-is-said-to-be-inbox-only-publishes-no-agent-actions-mcp-url"]]); assert.deepEqual(await run(false), ["incomplete", ["connection"], []]);
  } finally { site.closeAllConnections(); site.close(); }
});
