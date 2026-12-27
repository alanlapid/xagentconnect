// ATTACK TESTS (robustness round 2): providers that break a MUST in what they publish, and that checker 0.3.0 does not fail.
// No connection is made here, so the best verdict is "incomplete": each test asks for a FAIL, and for exit status 1 in the short form.
// Run: node --test conformance/test/attack2-provider.test.mjs
import test from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import { main, runProvider } from "../xac-check.mjs";
import { createProvider } from "../../examples/provider.mjs";

const BASE = "https://provider.test", HANDLE = "alan@provider.test";

/** The example provider, with some of its JSON documents changed on the way out. change(path, json) answers the new document. */
function cheating(change) {
  const honest = createProvider({ broken: [] }).listeners("request")[0];
  return http.createServer((req, res) => {
    const path = new URL(req.url, BASE).pathname, end = res.end.bind(res);
    res.end = body => { let json; try { json = JSON.parse(body); } catch { return end(body); } const next = res.statusCode === 200 ? change(path, json) : undefined; return end(next === undefined ? body : JSON.stringify(next)); };
    return honest(req, res);
  });
}
async function serving(server, fn) { await new Promise(ok => server.listen(0, "127.0.0.1", ok)); try { return await fn({ [BASE]: `http://127.0.0.1:${server.address().port}` }); } finally { server.closeAllConnections(); server.close(); } }
const failures = change => serving(cheating(change), async map => (await runProvider(HANDLE, { map })).results.filter(r => r.status === "FAIL").map(r => r.id));
const prm = authorization_servers => (path, json) => path.startsWith("/.well-known/oauth-protected-resource") ? { ...json, authorization_servers } : undefined;

test("the wrapper changes nothing by itself", async () => assert.deepEqual(await failures(() => undefined), []));

for (const [name, value] of [
  ["a text that names another server, with the issuer inside it", `${BASE}.elsewhere.example`],
  ["a text, not a list", BASE],
]) test(`4.3: resource metadata whose authorization_servers is ${name} must fail`, async () => {
  // "authorization_servers contains the discovered issuer" is asked with includes(), which a text answers for a part of itself.
  assert.notDeepEqual(await failures(prm(value)), [], "no FAIL: the member is not a list that holds the issuer, and the check says that it contains it");
});

test("4.3: the short form must not end with status 0 for that resource metadata", () => serving(cheating(prm(`${BASE}.elsewhere.example`)), async map => {
  const { log, error } = console; console.log = console.error = () => {};
  try { assert.equal(await main(["provider", HANDLE, "--map", `${BASE}=${map[BASE]}`, "--json"]), 1); } finally { Object.assign(console, { log, error }); }
}));
