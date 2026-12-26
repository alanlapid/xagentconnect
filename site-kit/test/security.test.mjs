// Attacks found in review, each kept as a test: a hostile provider, a store that fails half way, two sign-ins at once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { createMemoryStore, createSiteKit } from "../src/index.mjs";
import { newKey, publicPart, sha256, signJwt, verifiedBy } from "../src/jose.mjs";
import { argumentProblem } from "../src/schema.mjs";

const SITE = "https://shop.example", ISS = "https://p.example", META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
const json = (value, status = 200) => ({ status, headers: new Headers({ "content-type": "application/json" }), json: value, text: JSON.stringify(value) });

/** A provider in memory that says whatever `lie` makes of its answers, and a site behind real HTTP. The person is whoever the header says. */
async function world({ lie = {}, run = () => "done", store = { ...createMemoryStore(), durable: true }, schema = { type: "object", additionalProperties: false } } = {}) {
  const key = newKey(), codes = new Map(), revoked = [], errors = []; let refreshes = 0, now = 0;
  const w = { key, store, revoked, errors, lie, skip: ms => { now += ms; } };
  const fetcher = async (url, o = {}) => {
    const u = new URL(url), name = u.pathname.split("/").at(-1);
    if (u.pathname === "/.well-known/webfinger") return json({ subject: u.searchParams.get("resource"), links: [{ rel: "http://openid.net/specs/connect/1.0/issuer", href: ISS }, { rel: "urn:agent-handle:rel:agent-card", href: `${ISS}/card/${/acct:(\w+)/.exec(u.searchParams.get("resource"))[1]}` }] });
    if (u.pathname === "/.well-known/openid-configuration") return json({ issuer: ISS, authorization_endpoint: `${ISS}/authorize`, token_endpoint: `${ISS}/token`, revocation_endpoint: `${ISS}/revoke`, jwks_uri: `${ISS}/jwks`, scopes_supported: ["openid", "agent:inbox", "agent:act"], code_challenge_methods_supported: ["S256"],
      client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true, token_endpoint_auth_methods_supported: ["private_key_jwt", "none"], token_endpoint_auth_signing_alg_values_supported: ["ES256"], id_token_signing_alg_values_supported: ["ES256"], agent_profile_versions_supported: ["0.1"], agent_key_endorsements: lie.endorsements });
    if (u.pathname.startsWith("/card/")) return json({ supportedInterfaces: [{ url: `${ISS}/a2a/${name}`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }] });
    if (u.pathname.startsWith("/.well-known/oauth-protected-resource")) return json({ resource: `${ISS}/a2a/${name}`, authorization_servers: [ISS] });
    if (u.pathname === "/jwks") return json({ keys: [publicPart(key), ...(lie.keys ?? [])] });
    const q = new URLSearchParams(o.body);
    if (u.pathname === "/revoke") { if (lie.revoke) return lie.revoke(q); revoked.push(q.get("token")); return json({}); }
    if (u.pathname === "/token" && q.get("grant_type") === "refresh_token") return json({ access_token: `a${++refreshes}`, refresh_token: `r${refreshes}`, token_type: "Bearer" });
    if (u.pathname === "/token") { const { handle, nonce } = codes.get(q.get("code")), s = Math.floor((Date.now() + now) / 1000);
      return json({ access_token: "a", refresh_token: `first-${handle}`, token_type: "Bearer", scope: "openid agent:inbox agent:act", id_token: signJwt(key, "JWT", { iss: ISS, aud: w.kit.clientId, sub: `sub-${handle}`, iat: s, exp: s + 60, nonce, agent_handle: handle }) }); }
    return json({}, 404);
  };
  w.kit = createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [newKey()] }, store, account: req => req.headers["x-account"] ?? null, fetch: fetcher, now: () => Date.now() + now, onError: (e, where) => errors.push(where),
    actions: [{ name: "act", description: "For these tests.", inputSchema: schema, run }] });
  const server = http.createServer((req, res) => w.kit.node(req, res)); await new Promise(done => server.listen(0, "127.0.0.1", done));
  const at = `http://127.0.0.1:${server.address().port}`;
  w.close = () => { server.closeAllConnections(); server.close(); };
  /** Everything up to the provider's redirect. Answers a function that comes back with it. */
  w.begin = async (handle, account = "me") => {
    const r = await fetch(`${at}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin: SITE, "x-account": account, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle }) });
    const q = new URL(r.headers.get("location")).searchParams, code = randomUUID(), cookie = r.headers.get("set-cookie").split(";")[0];
    codes.set(code, { handle, nonce: q.get("nonce") });
    return () => fetch(`${at}/agent/callback?${new URLSearchParams({ code, iss: ISS, state: q.get("state") })}`, { redirect: "manual", headers: { cookie, "x-account": account } });
  };
  w.connect = async (handle, account) => (await w.begin(handle, account))();
  w.call = async (handle, { args = {}, raw, signer = key, approval = randomUUID(), cut } = {}) => {
    const body = raw ?? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "act", arguments: args, _meta: META } }), s = Math.floor((Date.now() + now) / 1000);
    let token = signJwt(signer, "agent-call+jwt", { iss: ISS, sub: `sub-${handle}`, aud: w.kit.clientId, iat: s, exp: s + 60, jti: randomUUID(), htm: "POST", htu: `${SITE}/mcp`, body_sha256: sha256(body), approval_id: approval }); if (cut) token = token.slice(0, -cut);
    const r = await fetch(`${at}/mcp`, { method: "POST", body, headers: { authorization: `Bearer ${token}`, "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "act" } });
    return { status: r.status, json: await r.json().catch(() => undefined) };
  };
  return w;
}

test("two agents connected to one account at once: the one the account does not show cannot act", async () => {
  // Every reader waits at the gate, so both callbacks look at the account before either has written to it.
  const inner = createMemoryStore(); let gate = null, waiting = 0;
  const store = { ...inner, durable: true, async get(kind, id) { const r = await inner.get(kind, id); if (gate && kind === "account") { if (++waiting === 2) gate.open(); await Promise.race([gate.wait, new Promise(done => setTimeout(done, 200))]); } return r; } };
  const w = await world({ store });
  try {
    const both = [await w.begin("one@p.example"), await w.begin("two@p.example")];
    let open; gate = { wait: new Promise(done => { open = done; }), open: () => open() };
    await Promise.all(both.map(back => back())); gate = null;
    const shown = (await w.kit.connection("me")).handle, hidden = shown.startsWith("one") ? "two@p.example" : "one@p.example";
    assert.equal((await w.call(shown)).status, 200); assert.equal((await w.call(hidden)).status, 401);
    assert.ok(w.revoked.includes(`first-${hidden}`), "and its grant ended at the provider");
    await w.kit.disconnect("me"); assert.equal((await w.call(shown)).status, 401); assert.equal((await w.call(hidden)).status, 401);
  } finally { w.close(); }
});

test("the store fails between the two records of a connection: nothing is connected, and nothing can act", async () => {
  const inner = createMemoryStore(); let broken = true;
  const w = await world({ store: { ...inner, durable: true, async create(kind, ...a) { if (broken && kind === "account") throw new Error("the database went away"); return inner.create(kind, ...a); } } });
  try {
    assert.equal((await w.connect("one@p.example")).status, 500); broken = false;
    assert.equal(await w.kit.connection("me"), null); assert.equal((await w.call("one@p.example")).status, 401);
    w.skip(8 * 24 * 3600_000); await w.kit.tick(); assert.ok(w.revoked.length, "tick ends what nobody can see");
    assert.equal(await w.kit.tick(), 0);
  } finally { w.close(); }
});

test("a provider with thousands of keys or endorsements cannot make each call expensive", async () => {
  const fake = i => ({ kty: "EC", crv: "P-256", x: sha256(`x${i}`), y: sha256(`y${i}`), kid: String(i) });
  const stranger = { ...newKey() };
  for (const [name, lie] of [["keys", key => ({ keys: Array.from({ length: 1800 }, (_, i) => fake(i)) })], ["one kid", key => ({ keys: Array.from({ length: 1800 }, (_, i) => ({ ...fake(0), ...publicPart(stranger), kid: "same", x: publicPart(i % 2 ? stranger : key).x, y: publicPart(i % 2 ? stranger : key).y })) })],
    ["endorsements", key => ({ endorsements: Array.from({ length: 700 }, () => signJwt({ ...stranger, kid: key.kid }, "agent-key+jwt", { iss: ISS, iat: 1, jwk: publicPart(newKey()) })) })]]) {
    const w = await world(); Object.assign(w.lie, lie(w.key));
    try {
      assert.equal((await w.connect("one@p.example")).status, 303, name); await w.call("one@p.example"); // the first call may read the list
      const began = performance.now(); for (let n = 0; n < 10; n++) await w.call("one@p.example", { signer: { ...stranger, kid: name === "one kid" ? "same" : w.key.kid } });
      const ms = (performance.now() - began) / 10; assert.ok(ms < 40, `${name}: ${Math.round(ms)} ms for each forged call`);
    } finally { w.close(); }
  }
});

test("numbers that JavaScript would change are refused, so that what runs is what was approved", async () => {
  assert.ok(argumentProblem({ type: "number" }, JSON.parse("1e999"))); assert.ok(argumentProblem({ type: "integer" }, JSON.parse("9007199254740993")));
  assert.equal(argumentProblem({ type: "integer" }, -9007199254740991), null); assert.equal(argumentProblem({ type: "number" }, 1.5), null);
});

test("arguments nested without end are a final refusal, and a cut signature is a 401", async () => {
  let runs = 0; const w = await world({ run: () => { runs++; return "x"; } });
  try {
    await w.connect("one@p.example");
    const deep = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "act", _meta: META } }).replace('"name"', `"arguments":${"[".repeat(30_000)}${"]".repeat(30_000)},"name"`);
    const r = await w.call("one@p.example", { raw: deep }); assert.equal(r.status, 200); assert.ok(r.json.error ?? r.json.result.isError); assert.equal(runs, 0);
    for (const cut of [1, 20, 85]) assert.equal((await w.call("one@p.example", { cut })).status, 401);
  } finally { w.close(); }
});

test("disconnecting ends the token in use now, and says so when the provider did not confirm", async () => {
  const w = await world();
  try {
    await w.connect("one@p.example"); w.lie.revoke = () => json({}, 503);
    assert.deepEqual(await w.kit.disconnect("me"), { revoked: false }); assert.ok(w.errors.includes("revoke")); assert.equal((await w.call("one@p.example")).status, 401);
  } finally { w.close(); }
});
