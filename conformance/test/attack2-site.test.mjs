// ATTACK TESTS (robustness round 2): websites that break a MUST of the profile and that checker 0.3.0 does not fail.
// Each test states the behaviour the checker should have. The first test shows that the fixture itself is sound.
// Run: node --test conformance/test/attack2-site.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { runSite } from "../xac-check.mjs";
import { report, exitCode } from "../lib/report.mjs";
import { createCheatingSite, BASE, CLIENT_ID } from "./attack2-site-fixture.mjs";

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
    return { r, failed: r.results.filter(x => x.status === "FAIL").map(x => x.id), warned: r.results.filter(x => x.status === "WARN").map(x => x.id), log: server.log };
  } finally { server.closeAllConnections(); server.close(); }
}
const mustFail = ({ r, failed }, what) => assert.ok(r.verdict === "fail" && failed.length > 0, `${what}: the verdict is "${r.verdict}" with ${r.counts.pass} passed and no FAIL`);

test("the fixture without a fault passes, so the faults below are the only difference", async () => {
  const { r, failed } = await check({});
  assert.deepEqual([r.verdict, failed], ["pass", []]);
});

test("8.3: a site that allows 100 seconds of clock difference (the limit is 30 s) must fail", async () => {
  // Round 1 showed 200 s. The probes moved from 4 and 5 minutes to 2 minutes, so everything up to 119 s still passes.
  mustFail(await check({ skew: 100 }), "a token that ended 100 s ago, or that starts 100 s from now, is accepted");
});

test("8.3: a site that compares typ only when the header carries it must fail", async () => {
  // Round 1 covered the claims that are verified only when present. The header has the same fault: a wrong typ is refused, a missing one is not.
  mustFail(await check({ typWhenPresent: true }), "a call token without typ is accepted");
});

test("8.3: a site that does not look at alg must fail", async () => {
  // "typ and alg are as expected": the only alg probe is an unsigned token, which fails on its signature anyway.
  mustFail(await check({ anyAlg: true }), 'a call token whose header says alg "HS256", with a good ES256 signature, is accepted');
});

test("8.5: a site whose 401 for a refused token has no WWW-Authenticate must fail", async () => {
  // 7.4: every 401 of an MCP server carries the challenge, with error="invalid_token" if a token was sent. Only the 401 without a token is looked at.
  mustFail(await check({ quiet401: true }), "the 401 answers to a token that was sent carry no challenge");
});

test('8.3: a site that never returns the stored result of a finished call must not get "pass"', async () => {
  // The first call ended with 200 and a result. Every repeat is answered 409 approval_in_progress for good. The checker
  // warns, names nothing as missing, and the verdict is pass: the stored result was never seen.
  const { r, warned } = await check({ neverStored: true });
  assert.deepEqual(warned, ["8.3/a-retry-returns-the-stored-result-or-an-in-progress-error"], "the fault was not even noticed");
  assert.notEqual(r.verdict, "pass", `a finished call that stays "in progress" is only a warning: verdict "${r.verdict}", missing ${JSON.stringify(r.missing)}`);
});

const tool = inputSchema => [{ name: "cancel_order", description: "Cancels an order.", inputSchema }];
test("8.1: a cycle of $dynamicRef written with the schema's own $id must fail", async () => {
  // Only references that begin with # are followed, and the check for references that leave the document reads $ref alone.
  mustFail(await check({ tools: tool({ $id: "urn:example:order", $dynamicAnchor: "node", type: "object", properties: { order_id: { type: "string" }, next: { $dynamicRef: "urn:example:order#node" } } }) }), "a cycle of $dynamicRef through an absolute reference to the same document");
});

test("8.1: a cycle of $dynamicRef with an empty reference (the document itself) must fail", async () => {
  mustFail(await check({ tools: tool({ type: "object", properties: { order_id: { type: "string" }, next: { $dynamicRef: "" } } }) }), 'a cycle of $dynamicRef ""');
});

test("8.1: a cycle of $ref through an anchor whose name is percent-encoded in the reference must fail", async () => {
  // "#%6Eode" is "#node" (RFC 3986, 6.2.2.2). JSON Pointers are decoded by the check, names of anchors are not.
  mustFail(await check({ tools: tool({ type: "object", properties: { order_id: { type: "string" }, next: { $ref: "#%6Eode" } }, $defs: { node: { $anchor: "node", type: "object", properties: { next: { $ref: "#%6Eode" } } } } }) }), "a cycle of $ref by an anchor spelled with a percent-encoded letter");
});

test('a run that was given --connection and --call, and tested no action at all, must not get "pass" or exit status 0', async () => {
  // The document leaves agent_actions_mcp_url out, and the MCP server behind it is wide open to this fault or any other.
  // Whoever ran the check named a test connection and a tool to call: none of it was used, and the run says pass.
  const { r, log } = await check({ hideActions: true, skew: 100_000 });
  assert.equal(log.length, 0, "the MCP server was asked something after all");
  assert.notEqual(r.verdict, "pass", `no request reached the MCP server, missing is ${JSON.stringify(r.missing)}, and the verdict is "${r.verdict}" (exit status ${exitCode(r)})`);
});
