// ATTACK TESTS (robustness round 1): websites that break a MUST of the profile and that the checker does not fail today.
// Each test states the behaviour the checker should have: at least one FAIL. The first test shows that the fixture itself is sound.
// Run: node --test conformance/test/attack-site.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { runSite } from "../xac-check.mjs";
import { report } from "../lib/report.mjs";
import { createCheatingSite, BASE, CLIENT_ID } from "./attack-site-fixture.mjs";

const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
const privateJwk = { ...pair.privateKey.export({ format: "jwk" }), kid: "test-1" };
const connection = { iss: "https://provider.test", sub: "test-sub", privateJwk, publicJwk: { ...pair.publicKey.export({ format: "jwk" }), kid: "test-1" } };

async function check(cheat, extra = {}) {
  const server = createCheatingSite({ connection, cheat });
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  try {
    const map = { [BASE]: `http://127.0.0.1:${server.address().port}` };
    const made = await runSite(CLIENT_ID, { map, connection, call: "cancel_order", args: { order_id: "A-100" }, ...extra });
    const r = report({ kind: "site", target: CLIENT_ID, results: made.results, missing: made.missing, notChecked: [], map, startedAt: Date.now() });
    return { r, failed: r.results.filter(x => x.status === "FAIL").map(x => x.id), log: server.log };
  } finally { server.closeAllConnections(); server.close(); }
}
const mustFail = ({ r, failed }, what) => assert.ok(r.verdict === "fail" && failed.length > 0, `${what}: the verdict is "${r.verdict}" with ${r.counts.pass} passed and no FAIL`);

test("the fixture without a fault passes, so the faults below are the only difference", async () => {
  const { r, failed } = await check({});
  assert.deepEqual([r.verdict, failed], ["pass", []]);
});

test("8.3: a site that allows 3 minutes of clock difference (the limit is 30 s) must fail", async () => {
  mustFail(await check({ skew: 200 }), "tokens that expired up to 200 s ago, or that start 200 s from now, are accepted");
});

test("8.3: a site that accepts call tokens that live 5 minutes (the limit is 60 s) must fail", async () => {
  mustFail(await check({ lifetime: 300 }), "exp may be 300 s after iat");
});

for (const claim of ["jti", "body_sha256", "htu", "htm", "exp", "iat"]) test(`8.3: a site that verifies ${claim} only when the token carries it must fail`, async () => {
  mustFail(await check({ optional: [claim] }), `a call token without ${claim} is accepted`);
});

test("8.1: a site that does not compare Mcp-Name with the body must fail", async () => {
  mustFail(await check({ ignoreName: true }), "tools/call with another tool in Mcp-Name is run");
});

test("8.1: a site that accepts a request without Mcp-Method must fail", async () => {
  mustFail(await check({ ignoreMissingHeader: true }), "a missing header is not answered with 400 and -32020");
});

const tool = inputSchema => [{ name: "cancel_order", description: "Cancels an order.", inputSchema }];
test("8.1: a tool schema with a cycle of $dynamicRef must fail", async () => {
  mustFail(await check({ tools: tool({ $dynamicAnchor: "node", type: "object", properties: { order_id: { type: "string" }, next: { $dynamicRef: "#node" } } }) }), "a cycle of $dynamicRef");
});

test("8.1: a tool schema with a cycle of $ref through an anchor must fail", async () => {
  mustFail(await check({ tools: tool({ type: "object", properties: { order_id: { type: "string" }, next: { $ref: "#node" } }, $defs: { node: { $anchor: "node", type: "object", properties: { next: { $ref: "#node" } } } } }) }), "a cycle of $ref by anchor");
});

test('a site that was checked without any connection must not get "pass" (README: pass is "with a real connection")', async () => {
  // The cheat: the document leaves agent_actions_mcp_url out for the checker, whose requests can be told apart (see the report). Every check of section 8 then
  // goes away, nothing is named as missing, and the statement says that a real connection was made.
  const { r } = await check({ inboxOnlyFor: () => true }, { connection: undefined, call: undefined });
  assert.deepEqual(r.results.filter(x => x.section.startsWith("8")).map(x => x.status), ["SKIP"]);
  assert.notEqual(r.verdict, "pass", `verdict "${r.verdict}", missing ${JSON.stringify(r.missing)}, statement: ${r.statement}`);
});
