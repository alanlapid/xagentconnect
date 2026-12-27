// ATTACK TESTS (robustness round 1): providers that break a MUST in what they publish, and that the checker does not fail today.
// No connection is made here, so the best verdict is "incomplete": each test asks for a FAIL, and for exit status 1 in the short form.
// Run: node --test conformance/test/attack-provider.test.mjs
import test from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { main, runProvider } from "../xac-check.mjs";
import { signJwt } from "../lib/jwt.mjs";
import { createProvider } from "../../examples/provider.mjs";

const BASE = "https://provider.test", HANDLE = "alan@provider.test";
const CARD = { rel: "urn:agent-handle:rel:agent-card", href: `${BASE}/agents/alan/agent-card.json` }, OPENID = "http://openid.net/specs/connect/1.0/issuer", OWN = "urn:agent-handle:rel:issuer";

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
const webfinger = links => (path, json) => path === "/.well-known/webfinger" ? { ...json, links } : undefined;

test("the wrapper changes nothing by itself", async () => assert.deepEqual(await failures(() => undefined), []));

for (const [name, links] of [
  ["two agent-card links, the second with an http address", [{ rel: OPENID, href: BASE }, CARD, { ...CARD, href: "http://elsewhere.test/card.json" }]],
  ["two agent-card links, the second without href", [{ rel: OPENID, href: BASE }, CARD, { rel: CARD.rel }]],
  ["two issuers, the second with an http address", [{ rel: OPENID, href: BASE }, { rel: OPENID, href: "http://elsewhere.test" }, CARD]],
  ["two links of the profile's own issuer relation, the second without href", [{ rel: OWN, href: BASE }, { rel: OWN }, CARD]],
]) test(`4.1: WebFinger with ${name} must fail (exactly one of each)`, async () => {
  assert.notDeepEqual(await failures(webfinger(links)), [], "no FAIL: the schema counts only links that also have an https href");
});

test("4.1: the short form must not end with status 0 for a WebFinger answer with two agent cards", () => serving(cheating(webfinger([{ rel: OPENID, href: BASE }, CARD, { rel: CARD.rel }])), async map => {
  const { log, error } = console; console.log = console.error = () => {};
  try { assert.equal(await main(["provider", HANDLE, "--map", `${BASE}=${map[BASE]}`, "--json"]), 1); } finally { Object.assign(console, { log, error }); }
}));

test("8.3: an endorsement whose signer is the key of an earlier endorsement must be verified, and a forged one must fail", async () => {
  // old -> middle -> new. old and middle have left jwks_uri, as after two rotations. The second link is signed by a stranger, not by middle.
  const key = kid => { const p = generateKeyPairSync("ec", { namedCurve: "P-256" }); return { priv: { ...p.privateKey.export({ format: "jwk" }), kid }, pub: { ...p.publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "ES256" } }; };
  const old = key("old"), middle = key("middle"), now = key("new"), stranger = key("middle"), iat = Math.floor(Date.now() / 1000);
  const link = (signer, jwk) => signJwt({ typ: "agent-key+jwt", alg: "ES256", kid: signer.kid }, { iss: BASE, iat, jwk }, signer);
  const failed = await failures((path, json) => path === "/jwks.json" ? { keys: [now.pub] } : path === "/.well-known/openid-configuration" ? { ...json, agent_key_endorsements: [link(old.priv, middle.pub), link(stranger.priv, now.pub)] } : undefined);
  assert.notDeepEqual(failed, [], "no FAIL: the forged link is skipped, although the key that must have signed it is in the endorsement before it");
});
