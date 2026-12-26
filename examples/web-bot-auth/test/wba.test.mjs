import { test } from "node:test";
import assert from "node:assert/strict";
import { createVerifier, signRequest, generateKey, DIRECTORY_PATH, DIRECTORY_TYPE } from "../wba.mjs";

const URL_ = "https://software.test" + DIRECTORY_PATH;
const answer = (keys, { status = 200, type = DIRECTORY_TYPE } = {}) => ({ status, headers: new Headers({ "content-type": type, "cache-control": "max-age=60" }), json: { keys } });

// Appendix E.2.1 of draft-ietf-webbotauth-httpsig-protocol-01, with the public key of its appendix (RFC 9421 B.1.4).
const VECTOR = {
  method: "POST", url: "https://example.com/foo?param=Value&Pet=dog",
  headers: {
    "signature-agent": 'sig2="https://signature-agent.test"',
    "signature-input": 'sig2=("@authority" "signature-agent";key="sig2");created=1735689600;keyid="poqkLGiymh_W0uP6PZFw-dvez3QJT5SolqXBCW38r0U";alg="ed25519";expires=4889289600;nonce="n9p433xm+NJ3ph3upfBIGmsuwHw387YV7Q/F+6BSpGCVjYCqQw6rznNA8PVVLySrAWsv0hQtFioQb6E1YsauiA==";tag="web-bot-auth"',
    signature: "sig2=:CGokAoY/FrPpyuzTe1Fb2kLTAH9Idw6qSFd1+D77r1firsMRCxeuLu5e6O+ek3zQgDMAzjiXtLVfqE00xnABCQ==:",
  },
};
const TEST_KEY = { kty: "OKP", crv: "Ed25519", x: "JrQLj5P_89iXES9-vFgrIy29clF9CC_oPPsw3c5D0bs" };

test("the draft's Ed25519 vector verifies", async () => {
  const v = createVerifier({ fetchDirectory: async () => answer([TEST_KEY]), allowTestKeys: true });
  const [r] = await v.verify(VECTOR);
  assert.equal(r.reason, undefined);
  assert.equal(r.outcome, "verified");
  assert.equal(r.software, "https://signature-agent.test/");
});

test("the published test key is refused unless a test asks for it (draft 6.8)", async () => {
  const v = createVerifier({ fetchDirectory: async () => answer([TEST_KEY]) });
  assert.equal((await v.verify(VECTOR))[0].outcome, "unverified");
});

function setup() {
  const key = generateKey(), state = { keys: [key.publicJwk], down: false, extra: {} };
  let clock = Date.now();
  const v = createVerifier({ now: () => clock, fetchDirectory: async () => { if (state.down) throw new Error("down"); return answer(state.keys, state.extra); } });
  const request = (options = {}, more = {}) => {
    const base = { method: "POST", url: "https://shop.test/mcp", headers: { authorization: "Bearer t" }, body: "{}", ...more };
    return { ...base, headers: signRequest(base, { agentUrl: URL_, ...key }, { now: clock, ...options }) };
  };
  return { v, request, state, key, later: ms => { clock += ms; } };
}
const outcome = async (v, r) => (await v.verify(r, { strict: true }))[0];

test("a signed request is verified, and only once", async () => {
  const { v, request } = setup(), r = request();
  assert.equal((await outcome(v, r)).software, URL_);
  assert.match((await outcome(v, r)).reason, /already used/);
});

test("anything changed after signing is invalid", async () => {
  const { v, request } = setup();
  const r = request();
  for (const changed of [{ method: "PUT" }, { url: "https://other.test/mcp" }, { url: "https://shop.test/other" }, { body: '{"a":1}' },
    { headers: { ...r.headers, authorization: "Bearer other" } },
    { headers: { ...r.headers, "signature-agent": 'sig1="https://evil.test/keys"' } }]) {
    assert.notEqual((await outcome(v, { ...r, ...changed })).outcome, "verified", JSON.stringify(changed));
  }
});

test("time, coverage, tag and parameters are checked", async () => {
  const { v, request, later } = setup();
  const old = request();
  later(61_000);
  assert.equal((await outcome(v, old)).outcome, "invalid", "expired");
  assert.equal((await outcome(v, request({ now: Date.now() + 3600_000 }))).outcome, "invalid", "created in the future");
  assert.match((await outcome(v, request({ lifetime: 3600 }))).reason, /5 minutes/);
  const r = request();
  const edit = (name, from, to) => ({ ...r, headers: { ...r.headers, [name]: r.headers[name].replace(from, to) } });
  assert.equal((await outcome(v, edit("signature-input", 'tag="web-bot-auth"', 'tag="other"'))).outcome, "unverified");
  assert.match((await outcome(v, edit("signature-input", ' "signature-agent";key="sig1"', ""))).reason, /signature-agent/);
  assert.equal((await outcome(v, edit("signature-agent", /$/, ";x=1"))).outcome, "unverified", "a member with parameters is ignored");
  assert.equal((await outcome(v, edit("signature-agent", "https:", "http:"))).outcome, "unverified");
  assert.equal((await outcome(v, { ...r, headers: { ...r.headers, "signature-input": "((" } })).outcome, "invalid");
  assert.equal((await outcome(v, { ...r, headers: {} })).outcome, "unverified", "unsigned");
});

test("the directory: media type and status, a failed fetch keeps keys, a removed key stops", async () => {
  for (const extra of [{ status: 302 }, { type: "application/json" }]) {
    const s = setup(); s.state.extra = extra;
    assert.equal((await outcome(s.v, s.request())).outcome, "unverified");
  }
  const { v, request, state, later } = setup();
  assert.equal((await outcome(v, request())).outcome, "verified");
  state.down = true; later(61_000);
  assert.equal((await outcome(v, request())).outcome, "verified", "the outage evicts nothing");
  state.down = false; state.keys = [];
  assert.equal((await outcome(v, request())).outcome, "unverified");
});
