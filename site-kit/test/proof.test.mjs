// The owner's passkey for this site (proposal 0001): end to end with the provider starter kit, and what a provider that
// signs calls on its own cannot get past.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomUUID, sign } from "node:crypto";
import http from "node:http";
import { startDev } from "../dev/server.mjs";
import { createMemoryStore } from "../src/index.mjs";
import { createActions } from "../src/actions.mjs";
import { connectionId } from "../src/connections.mjs";
import { newKey, publicPart, sha256, signJwt } from "../src/jose.mjs";
import { approvalKeyOf, PROOF } from "../src/proof.mjs";
import { startDev as startKitProvider, HANDLE } from "../../provider-kit/dev/server.mjs";
import { browser, passkey, unescape } from "../../provider-kit/test/person.mjs";

const b64 = v => Buffer.from(v).toString("base64url"), sha = v => createHash("sha256").update(v).digest();
const freePort = () => new Promise(done => { const s = http.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
const HOLD = { name: "hold_order", description: "Puts an order on hold.", inputSchema: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"], additionalProperties: false } };

async function withProvider(experimental, site, body, more = {}) {
  const shopPort = await freePort(), provider = await startKitProvider({ port: 0, shopPort, experimental, ...more }), me = browser(), ran = [];
  const shop = await startDev({ origin: "https://shop.test", port: shopPort, providers: { "https://provider.test": provider.browserOrigin }, experimental: site,
    actions: [{ ...HOLD, run: async (args, ctx) => { ran.push([args, ctx.approval]); return "Held."; } }] });
  try {
    await me.submit(await me.go(`${provider.browserOrigin}/account/setup`), { change: { code: provider.code } });
    await me.go(`${shop.browserOrigin}/`);
    const consent = await me.go(`${shop.browserOrigin}/agent/connect`, { form: { handle: HANDLE } });
    let page = await me.submit(consent);
    const create = /data-site-passkey="([^"]*)"/.exec(page.text)?.[1], forSite = passkey();
    if (create) {
      const form = page.forms.find(f => f.inner.includes("data-site-passkey"));
      page = await me.go(form.action, { form: { ...form.fields, decision: "approve", created: forSite.create(JSON.parse(unescape(create)), provider.browserOrigin) } });
    }
    const [who] = shop.shop.accounts.keys();
    await body({ provider, shop, me, who, forSite, ran, asked: !!create, page });
  } finally { await shop.close(); await provider.close(); }
}

async function approve({ provider, me, forSite }, by) {
  let ask, tool; for (let n = 0; n < 200 && !tool; n++) { ask = await me.go(`${provider.browserOrigin}/ask`); tool = /value="([^"]+ hold_order)"/.exec(ask.text)?.[1]; if (!tool) await new Promise(done => setTimeout(done, 50)); }
  const proposal = await me.submit(ask, { change: { instruction: "Use hold_order for order A-101", tool, args: JSON.stringify({ order_id: "A-101" }) } });
  assert.match(proposal.text, /Approve this action\?/, proposal.text.slice(-300));
  return me.submit(proposal, by === undefined ? {} : { by });
}
const until = async ok => { for (let n = 0; n < 100 && !ok(); n++) await new Promise(done => setTimeout(done, 50)); };

test("required: the person makes a passkey for the site, and the action arrives with its proof", { timeout: 60_000 }, async () => {
  await withProvider({ approvalProofs: true }, { approvalProofs: "required" }, async w => {
    assert.ok(w.asked, "the provider asked for a passkey of this site");
    const held = await w.shop.agents.connection(w.who); assert.equal(held.approvalProof, true); assert.ok(held.scopes.includes("agent:act"));
    await approve(w, w.forSite); await until(() => w.ran.length);
    assert.deepEqual(w.ran, [[{ order_id: "A-101" }, "webauthn-1"]]);
  });
});

test("required, and a provider without proofs: the connection writes, and cannot act", { timeout: 60_000 }, async () => {
  await withProvider({}, { approvalProofs: "required" }, async w => {
    assert.equal(w.asked, false);
    const held = await w.shop.agents.connection(w.who); assert.deepEqual([held.approvalProof, held.scopes], [false, ["agent:inbox"]]);
  });
});

test("requested, and a provider without proofs: as in v0.1, and the site is told", { timeout: 60_000 }, async () => {
  await withProvider({}, { approvalProofs: "requested" }, async w => {
    await approve(w); await until(() => w.ran.length);
    assert.deepEqual(w.ran, [[{ order_id: "A-101" }, "provider_statement"]]);
  });
});

test("off: the site asks for nothing", { timeout: 60_000 }, async () => {
  await withProvider({ approvalProofs: true }, undefined, async w => {
    assert.equal(w.asked, false);
    assert.equal((await w.shop.agents.connection(w.who)).approvalProof, undefined);
  });
});

// --- a provider whose call-signing key does what it likes ---------------------------------------------------
const ISS = "https://provider.test", CLIENT = "https://shop.test/.well-known/agent-client/client.json", URL_ = "https://shop.test/mcp", SUB = "pairwise-1", ORIGIN = "https://provider.test";

function world({ proofs = "required", recorded = true } = {}) {
  const store = createMemoryStore(), signer = newKey(), owner = generateKeyPairSync("ec", { namedCurve: "P-256" }), { x, y } = owner.publicKey.export({ format: "jwk" });
  const key = { type: "webauthn-1", rp_id: "provider.test", origin: ORIGIN, credential_id: "c1", jwk: { kty: "EC", crv: "P-256", x, y } };
  const held = { id: connectionId(ISS, SUB), value: { iss: ISS, sub: SUB, account: "a", handle: "you@provider.test", grant: "g", scopes: ["agent:act"], refreshedAt: Date.now(), ...(recorded ? { approvalKey: key } : {}) } };
  const ran = [], mcp = createActions({ store, now: Date.now, clientId: CLIENT, url: URL_, proofs, onError: () => {}, actions: [{ ...HOLD, run: async a => { ran.push(a); return "Held."; } }],
    connections: { get: async () => held, ofAccount: async () => held }, trust: { keysFor: async () => [publicPart(signer)] } });

  /** A proof as an honest provider makes it, then changed by the parts of `o`. */
  function proof(o = {}) {
    const now = Math.floor(Date.now() / 1000);
    const statement = { type: "urn:agent-handle:approval:1", iss: ISS, aud: CLIENT, sub: SUB, approval_id: o.approvalId ?? "ap1", tool: HOLD, arguments: { order_id: "A-101" }, iat: now, exp: now + 900, nonce: randomUUID(), ...o.statement };
    const bytes = Buffer.from(o.raw ?? JSON.stringify(statement));
    const clientData = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: b64(sha(Buffer.concat([Buffer.from("xac-approval-v1\0"), o.signedBytes ?? bytes]))), origin: ORIGIN, ...o.client }));
    const auth = Buffer.concat([sha(o.rpId ?? "provider.test"), Buffer.from([o.flags ?? 0x05, 0, 0, 0, 0])]);
    return { type: "webauthn-1", statement: b64(bytes), authenticatorData: b64(auth), clientDataJSON: b64(clientData), signature: b64(sign("sha256", Buffer.concat([auth, sha(clientData)]), o.by ?? owner.privateKey)) };
  }
  async function call(p, { args = { order_id: "A-101" }, approvalId = "ap1" } = {}) {
    const meta = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {}, ...(p ? { [PROOF]: p } : {}) };
    const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "hold_order", arguments: args, _meta: meta } })), iat = Math.floor(Date.now() / 1000);
    const token = signJwt(signer, "agent-call+jwt", { iss: ISS, aud: CLIENT, sub: SUB, iat, exp: iat + 60, jti: randomUUID(), htm: "POST", htu: URL_, body_sha256: sha256(body), approval_id: approvalId });
    return mcp.answer({ method: "POST", body, headers: { authorization: `Bearer ${token}`, "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "hold_order" } });
  }
  return { call, proof, ran };
}

test("a good proof runs once, and its repeat runs nothing", async () => {
  const w = world(), p = w.proof();
  assert.equal((await w.call(p)).status, 200); assert.equal((await w.call(p)).status, 200);
  assert.equal(w.ran.length, 1);
});

test("every forged, missing or borrowed proof is refused and nothing runs", async () => {
  const w = world(), stranger = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey, past = Math.floor(Date.now() / 1000) - 3600;
  const honest = w.proof(), other = Buffer.from("another statement");
  const cases = {
    "no proof": undefined, "another passkey": w.proof({ by: stranger }), "another type": { ...honest, type: "x" }, "no signature": { ...honest, signature: undefined },
    "signature over another statement": w.proof({ signedBytes: other }), "statement swapped after signing": { ...honest, statement: w.proof().statement },
    "other arguments": w.proof({ statement: { arguments: { order_id: "A-999" } } }), "another connection": w.proof({ statement: { sub: "somebody" } }), "another site": w.proof({ statement: { aud: "https://evil.example/c" } }),
    "another issuer": w.proof({ statement: { iss: "https://evil.example" } }), "another approval": w.proof({ approvalId: "ap2" }), "another tool text": w.proof({ statement: { tool: { ...HOLD, description: "Looks at an order." } } }),
    expired: w.proof({ statement: { iat: past, exp: past + 900 } }), "lives too long": w.proof({ statement: { exp: Math.floor(Date.now() / 1000) + 3600 } }),
    "another page": w.proof({ client: { origin: "https://evil.example" } }), "cross origin": w.proof({ client: { crossOrigin: true } }), "a registration, not an assertion": w.proof({ client: { type: "webauthn.create" } }),
    "another rp id": w.proof({ rpId: "evil.example" }), "no user verification": w.proof({ flags: 0x01 }), "a key twice": w.proof({ raw: '{"type":"urn:agent-handle:approval:1","type":"urn:agent-handle:approval:1"}' }), "not JSON": w.proof({ raw: "{" }),
  };
  for (const [name, p] of Object.entries(cases)) {
    const r = await w.call(p); assert.equal(r.status, 403, name); assert.equal(r.value.error.data.reason, "approval_proof", name);
  }
  assert.equal((await w.call(honest, { args: { order_id: "A-999" } })).status, 403, "a good proof, other arguments in the call");
  assert.equal((await w.call(honest, { approvalId: "ap9" })).status, 403, "a good proof under another approval_id");
  assert.equal(w.ran.length, 0);
});

test("required with no recorded key refuses; requested with no key is v0.1; a recorded key is always checked", async () => {
  const none = world({ recorded: false }); assert.equal((await none.call(none.proof())).status, 403);
  const v01 = world({ proofs: "requested", recorded: false }); assert.equal((await v01.call(undefined)).status, 200);
  const kept = world({ proofs: "requested" }); assert.equal((await kept.call(undefined)).status, 403);
});

test("a key that cannot be trusted is not recorded", () => {
  const { x, y } = generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ format: "jwk" });
  const good = { type: "webauthn-1", rp_id: "provider.test", origin: "https://provider.test", credential_id: "c1", jwk: { kty: "EC", crv: "P-256", x, y } };
  assert.ok(approvalKeyOf({ agent_approval_key: good }));
  for (const bad of [{ type: "other" }, { origin: "http://provider.test" }, { origin: "https://provider.test/" }, { rp_id: "evil.example" }, { rp_id: "" }, { credential_id: "not base64url!" }, { jwk: { ...good.jwk, d: "x" } }, { jwk: { ...good.jwk, x: "AA" } }, { jwk: { ...good.jwk, y: good.jwk.x } }])
    assert.equal(approvalKeyOf({ agent_approval_key: { ...good, ...bad } }), null, JSON.stringify(bad));
  assert.equal(approvalKeyOf({}), null);
});

test("requested: a provider that says it gives proofs and gives no key gets no actions", { timeout: 60_000 }, async () => {
  const says = listener => (req, res) => {
    if (req.url.includes("openid-configuration")) {
      const head = res.writeHead.bind(res), end = res.end.bind(res); let status;
      res.writeHead = code => { status = code; return res; };
      res.end = body => { head(status, { "content-type": "application/json" }); return end(JSON.stringify({ ...JSON.parse(body), agent_approval_proofs_supported: ["webauthn-1"] })); };
    }
    return listener(req, res);
  };
  await withProvider({}, { approvalProofs: "requested" }, async w => {
    assert.deepEqual((await w.shop.agents.connection(w.who)).scopes, ["agent:inbox"]);
  }, { wrap: says });
});
