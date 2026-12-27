// ATTACK TESTS (robustness round 3), website side: what checker 0.4.0 still gets wrong.
// The site is the fixture of round 2 without a fault, as in compliant-site.test.mjs. Each test states the behaviour the
// checker should have, and fails against 0.4.0.
// Run: node --test conformance/test/attack3-site.test.mjs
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
async function check({ front, ...extra } = {}) {
  const site = createCheatingSite({ connection, cheat: {} }), listener = site.listeners("request")[0];
  const server = http.createServer((req, res) => front(req, res) || listener(req, res));
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  try {
    const map = { [BASE]: `http://127.0.0.1:${server.address().port}` };
    const made = await runSite(CLIENT_ID, { map, connection, call: "cancel_order", args: { order_id: "A-100" }, ...extra });
    const r = report({ kind: "site", target: CLIENT_ID, results: made.results, missing: made.missing, notChecked: [], map, startedAt: Date.now() });
    return { r, failed: r.results.filter(x => x.status === "FAIL").map(x => `${x.id}: ${x.detail}`) };
  } finally { server.closeAllConnections(); server.close(); }
}

test("8.5 (false positive): a site that limits tools/call with a 429 without Retry-After gets no FAIL", { timeout: 120_000 }, async () => {
  // A site that keeps every rule and allows 5 tools/call a minute for a connection. Its 429 has no Retry-After: the table of
  // 8.5 asks for none ("429: too many requests; this one was not run", repeat: yes), and a provider keeps repeating for up
  // to 15 minutes, with waits that grow to 60 s. The limit is reached at the repeat of the finished call. The checker then
  // waits 1, 2 and 4 seconds that the site never named, counts them as "every wait the site asked for", and reports
  // FAIL: "status 429 to 4 repeats ... not the stored result", and two more for the call with other arguments.
  // compliant-site.test.mjs covers the 429 with a long Retry-After, which is incomplete. Without the header it is a FAIL.
  let calls = 0, limited = 0;
  const { r, failed } = await check({ front: (req, res) => {
    if (req.headers["mcp-method"] !== "tools/call") return false;
    if (++calls <= 5) return false;
    limited++; req.resume(); res.writeHead(429).end(); return true; } });
  assert.ok(limited > 0, "the limit was never reached, so this test shows nothing");
  assert.deepEqual(failed, [], `a 429 is "not run, repeat" (8.5) and nothing in v0.1 bounds how long a limit lasts; verdict "${r.verdict}", missing ${JSON.stringify(r.missing)}`);
  assert.equal(r.verdict, "incomplete");
});
