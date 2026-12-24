import test from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { checkProvider, checkSite, normalizeHandle, main } from "../xac-check.mjs";
import { validate } from "../lib/validate.mjs";
import { sha256, signJwt, verifyEs256, signingKeys, thumbprint } from "../lib/jwt.mjs";
import { sseResponse } from "../lib/sse.mjs";
import { digest, versions } from "../../spec/freeze.mjs";
import { createProvider } from "../../examples/provider.mjs";
import { createSite } from "../../examples/site.mjs";

const root = new URL("../../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const CLIENT_ID = "https://shop.test/.well-known/agent-client/client.json";
const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
const privateJwk = { ...pair.privateKey.export({ format: "jwk" }), kid: "test-1" };
const connection = { iss: "https://provider.test", sub: "test-sub", privateJwk, publicJwk: { ...pair.publicKey.export({ format: "jwk" }), kid: "test-1" } };

async function run(server, origin, fn) {
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  try { return await fn({ [origin]: `http://127.0.0.1:${server.address().port}` }); }
  finally { server.closeAllConnections(); server.close(); }
}
const provider = (broken = [], extra = {}) => run(createProvider({ broken }), "https://provider.test",
  map => checkProvider("alan@provider.test", { map, token: "dev-token", inbox: "https://provider.test/agents/alan/a2a", ...extra }));
const site = (broken = [], extra = {}) => run(createSite({ broken, connection }), "https://shop.test",
  map => checkSite(CLIENT_ID, { map, connection, call: "cancel_order", args: { order_id: "A-100" }, ...extra }));
const failed = results => results.filter(r => r.status === "FAIL").map(r => r.name);

test("every example matches its schema", () => {
  const names = readdirSync(new URL("schemas/", root)).map(f => f.replace(".schema.json", ""));
  assert.ok(names.length >= 20);
  for (const n of names) assert.deepEqual(validate(JSON.parse(read(`schemas/${n}.schema.json`)), JSON.parse(read(`examples/wire/${n}.json`))), [], n);
});

test("signing up during a connection (6.6): prompt=create goes without resource, everything else needs it", () => {
  const schema = n => JSON.parse(read(`schemas/${n}.schema.json`)), example = n => JSON.parse(read(`examples/wire/${n}.json`));
  const ok = (n, change) => { const v = example(n); change(v); return validate(schema(n), v).length === 0; };
  assert.ok(ok("authorization-request", v => { v.prompt = "create"; delete v.resource; delete v.login_hint; }));
  assert.ok(ok("authorization-request", v => { v.prompt = "create"; delete v.resource; }));
  assert.ok(ok("authorization-request", v => { v.prompt = "consent"; }));
  assert.ok(!ok("authorization-request", v => { v.prompt = "create"; }));
  assert.ok(!ok("authorization-request", v => { v.prompt = "create login"; delete v.resource; }));
  assert.ok(!ok("authorization-request", v => { delete v.resource; }));
  assert.ok(!ok("authorization-request", v => { delete v.login_hint; }));
});

test("the call token example binds the example body", () => {
  assert.equal(JSON.parse(read("examples/wire/call-token.json")).claims.body_sha256, sha256(read("examples/wire/tools-call-request.body")));
});

test("schemas reject what the profile forbids", () => {
  const check = (name, change) => {
    const value = JSON.parse(read(`examples/wire/${name}.json`)); change(value);
    assert.notDeepEqual(validate(JSON.parse(read(`schemas/${name}.schema.json`)), value), [], name);
  };
  check("webfinger", v => v.links.push(v.links[0]));
  check("provider-metadata", v => { v.code_challenge_methods_supported = ["plain"]; });
  check("client-metadata", v => { v.client_secret = "x"; });
  check("jwks", v => { v.keys[0].d = "x"; });
  check("send-message-request", v => { v.params.configuration.returnImmediately = false; });
  check("tools-call-request", v => { v.params._meta["io.modelcontextprotocol/clientCapabilities"] = { sampling: {} }; });
});

test("a published version has not changed, and schemas carry their frozen address (2.1)", () => {
  const { latest, versions: all } = versions();
  assert.ok(all[latest]);
  for (const [n, v] of Object.entries(all)) {
    if (v.sha256) assert.equal(digest(v), v.sha256, `version ${n} is published: a change needs a new number`);
    for (const f of readdirSync(new URL(`${v.schemas}/`, root))) assert.equal(JSON.parse(read(`${v.schemas}/${f}`)).$id, `https://xagentconnect.com/schemas/${n}/${f}`);
  }
});

test("the validator refuses keywords it does not implement", () => {
  assert.throws(() => validate({ dependentRequired: {} }, {}));
});

test("schemas accept what the profile allows and refuse the rest of the review's cases", () => {
  const schema = n => JSON.parse(read(`schemas/${n}.schema.json`)), example = n => JSON.parse(read(`examples/wire/${n}.json`));
  const ok = (n, change) => { const v = example(n); return validate(schema(n), change(v) ?? v).length === 0; };
  for (const [scope, good] of [["openid agent:inbox", 1], ["agent:inbox openid", 1], ["agent:act agent:inbox openid", 1], ["openid agent:act", 0], ["agent:inbox", 0], ["openid agent:inbox email", 0], ["openid agent:inbox ", 0]]) {
    assert.equal(ok("authorization-request", v => { v.scope = scope; }), !!good, scope);
    assert.equal(ok("token-response", v => { v.scope = scope; }), !!good, scope);
  }
  assert.ok(!ok("authorization-request", v => { delete v.agent_profile_version; }));
  assert.ok(ok("token-response", v => { delete v.id_token; }), "a refresh may omit the ID token (6.4)");
  assert.ok(ok("token-response", v => { delete v.refresh_token; }), "a refresh may omit the refresh token (6.4)");
  for (const bad of ["", null, 1]) assert.ok(!ok("token-response", v => { v.refresh_token = bad; }), "a refresh token that is there is a string");
  const client = { "client-metadata": (v, x) => { v.client_id = x; }, "authorization-request": (v, x) => { v.client_id = x; }, "token-request": (v, x) => { v.client_id = x; }, "revocation-request": (v, x) => { v.client_id = x; },
    "client-assertion": (v, x) => { v.claims.iss = v.claims.sub = x; }, "call-token": (v, x) => { v.claims.aud = x; } };
  for (const [n, set] of Object.entries(client)) {
    assert.ok(ok(n, v => set(v, "https://shop.example:8443/.well-known/agent-client/@shop.json")), n);
    for (const bad of ["c?v=1", "c?", "c#x", "c#"].map(x => `https://shop.example/.well-known/agent-client/${x}`).concat("https://u@shop.example/.well-known/agent-client/c", "https://u:p@shop.example/.well-known/agent-client/c", "https://shop.example/c"))
      assert.ok(!ok(n, v => set(v, bad)), `${n}: ${bad} (5)`);
  }
  assert.ok(ok("id-token", v => { delete v.claims.nonce; }), "the ID token of a refresh needs no nonce (6.4)");
  assert.ok(!ok("id-token", v => { delete v.claims.agent_handle; }));
  for (const n of ["token-request", "revocation-request"]) assert.ok(!ok(n, v => { delete v.client_id; }), `${n} needs client_id, also beside an assertion (6.1)`);
  assert.ok(ok("client-metadata", v => { v.token_endpoint_auth_methods_supported = ["private_key_jwt", "tls_client_auth"]; }), "an unknown method is ignored");
  assert.ok(!ok("client-metadata", v => { v.token_endpoint_auth_methods_supported.push("client_secret_basic"); }));
  assert.ok(!ok("client-metadata", v => { v.token_endpoint_auth_methods_supported = ["tls_client_auth"]; }));
  assert.ok(!ok("client-metadata", v => { delete v.jwks_uri; }), "private_key_jwt without keys");
  assert.ok(!ok("client-metadata", v => { v.jwks = example("jwks"); }), "jwks and jwks_uri");
  assert.ok(ok("client-metadata", v => { delete v.jwks_uri; v.jwks = example("jwks"); }));
  assert.ok(!ok("client-metadata", v => { v.token_endpoint_auth_methods_supported = ["none"]; }), "actions with none");
  assert.ok(ok("client-metadata", v => { v.token_endpoint_auth_methods_supported = ["none"]; delete v.jwks_uri; delete v.agent_actions_mcp_url; }));
  assert.ok(ok("client-metadata", v => { v.some_future_member = 1; }), "unknown members are ignored (2.1)");
  const rsa = { kty: "RSA", kid: "r", n: "AQAB", e: "AQAB" };
  assert.ok(!ok("jwks", v => { v.keys = [rsa]; }), "only RSA");
  assert.ok(ok("jwks", v => { v.keys.unshift(rsa); }));
  assert.ok(!ok("jwks", v => { delete v.keys[0].kid; }));
  assert.ok(!ok("key-endorsement", v => { v.payload.jwk = rsa; }));
  for (const part of ["header", "claims"]) assert.ok(!ok("client-assertion", v => { delete v[part][part === "header" ? "kid" : "iat"]; }));
  assert.ok(!ok("token-request", v => { v.client_assertion = "x"; delete v.client_assertion_type; }));
  assert.ok(ok("tools-list-request", v => { v.params.cursor = ""; }));
  assert.ok(!ok("call-error", v => { v.error.data.reason = "approval_in_progress"; }));
  assert.ok(ok("call-error", v => { v.error = { code: -32020, message: "Header mismatch" }; }));
  const own = href => ({ rel: "urn:agent-handle:rel:issuer", href });
  assert.ok(ok("webfinger", v => { v.links.push(own("https://agents.example")); }), "the domain's own login issuer may stay");
  assert.ok(!ok("webfinger", v => { v.links.push(own("https://a.example"), own("https://b.example")); }));
});

test("only P-256 keys sign for the profile, and keys are compared by thumbprint (8.3)", () => {
  const key = connection.publicJwk, token = signJwt({ alg: "ES256" }, {}, privateJwk);
  assert.equal(verifyEs256(token, key), true);
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }), rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "test-1" };
  const [h, c] = token.split("."), forged = `${h}.${c}.${sign("sha256", Buffer.from(`${h}.${c}`), rsa.privateKey).toString("base64url")}`;
  assert.equal(verifyEs256(forged, rsaJwk), false);
  const p384 = generateKeyPairSync("ec", { namedCurve: "P-384" }).publicKey.export({ format: "jwk" });
  for (const bad of [rsaJwk, p384, null, { ...key, alg: "ES384" }, { ...key, use: "enc" }, { ...key, kid: "" }, { ...key, kid: undefined }, { ...key, x: undefined }, privateJwk]) assert.deepEqual(signingKeys([bad]), []);
  assert.deepEqual(signingKeys(undefined), []);
  assert.equal(verifyEs256(signJwt({ alg: "ES256", crit: ["x"], x: 1 }, {}, privateJwk), key), false, "crit (2.1)");
  assert.equal(verifyEs256(token, { ...key, x: "A".repeat(43), y: "A".repeat(43) }), false, "not a point of the curve");
  assert.throws(() => thumbprint(rsaJwk));
  assert.equal(thumbprint(key), thumbprint({ ...key, kid: "other", alg: "ES256" }));
  assert.notEqual(thumbprint(key), thumbprint({ ...generateKeyPairSync("ec", { namedCurve: "P-256" }).publicKey.export({ format: "jwk" }), kid: key.kid }));
  // computed by hand from RFC 7638, section 3.2: the required members in alphabetical order, without white space
  const jwk = JSON.parse(read("examples/wire/jwks.json")).keys[0];
  assert.equal(thumbprint(jwk), sha256(`{"crv":"P-256","kty":"EC","x":"${jwk.x}","y":"${jwk.y}"}`));
});

test("event streams: comments, notifications, CRLF and an unfinished event", () => {
  const answer = '{"jsonrpc":"2.0","id":1,"result":{}}';
  assert.deepEqual(sseResponse(`: hi\r\n\r\ndata: {"jsonrpc":"2.0","method":"x"}\r\n\r\nevent: message\r\ndata: ${answer}\r\n\r\n`, 1), JSON.parse(answer));
  assert.deepEqual(sseResponse('data: {"jsonrpc":"2.0",\ndata: "id":1,"result":{}}\n\n', 1), JSON.parse(answer));
  assert.equal(sseResponse(`data: ${answer}\n`, 1), undefined);
  assert.equal(sseResponse(`data: ${answer}\n\n`, 2), undefined);
});

test("handle normalization (3.2): the test vectors, and the schemas agree", () => {
  const vectors = JSON.parse(read("conformance/vectors/handles.json"));
  const { pattern, maxLength } = JSON.parse(read("schemas/id-token.schema.json")).properties.claims.properties.agent_handle;
  const hint = JSON.parse(read("schemas/authorization-request.schema.json")).properties.login_hint;
  assert.deepEqual([hint.pattern, hint.maxLength], [pattern, maxLength]);
  for (const v of vectors.valid) {
    assert.deepEqual(normalizeHandle(v.input), { handle: v.handle, host: v.host, resource: v.resource });
    assert.equal(normalizeHandle(v.handle).handle, v.handle);
    assert.match(v.handle, new RegExp(pattern));
    assert.ok(v.handle.length <= maxLength);
  }
  for (const v of vectors.invalid) assert.throws(() => normalizeHandle(v.input), undefined, v.why);
});

test("handle normalization (3.2)", () => {
  assert.equal(normalizeHandle(" @Alan@Provider.Example ").resource, "acct:alan@provider.example");
  assert.equal(normalizeHandle("alan.provider.example").resource, "https://alan.provider.example");
  assert.equal(normalizeHandle("alan@bücher.example").host, "xn--bcher-kva.example");
  for (const bad of ["https://a.example", "a.example:443", "a.example/x", "localhost", "a.example.", "127.0.0.1", "[::1]", "a@b@c.example", "a+b@c.example"])
    assert.throws(() => normalizeHandle(bad), undefined, bad);
});

test("the example provider passes what is checked", async () => {
  const results = await provider();
  assert.deepEqual(failed(results), []);
  assert.ok(results.filter(r => r.status === "PASS").length > 15);
});

for (const fault of ["acao", "subject", "twoissuers", "pkce", "privatekey", "rsa", "samekid", "nooauth", "challenge", "prm", "openinbox", "nodedupe"])
  test(`a provider with the "${fault}" fault fails`, async () => assert.notDeepEqual(failed(await provider([fault])), []));

test("the example site passes what is checked", async () => {
  const results = await site();
  assert.deepEqual(failed(results), []);
  assert.deepEqual(results.filter(r => r.status === "WARN" || r.status === "SKIP"), []);
});

for (const fault of ["clientid", "redirect", "open", "signature", "aud", "expired", "body", "jti", "replay", "lifetime", "approvalid", "throttle", "challenge", "headers", "reason", "pages"])
  test(`a site with the "${fault}" fault fails`, async () => assert.notDeepEqual(failed(await site([fault])), []));

test("a site that answers with event streams passes too", async () => {
  const results = await run(createSite({ connection, sse: true }), "https://shop.test",
    map => checkSite(CLIENT_ID, { map, connection, call: "cancel_order", args: { order_id: "A-100" } }));
  assert.deepEqual(results.filter(r => r.status !== "PASS"), []);
});

test("a 429 is not taken as a stored result or as a rejection", async () => {
  const names = failed(await site(["throttle"]));
  assert.ok(names.includes("a retry returns the stored result or an in-progress error"));
  assert.ok(names.includes("rejects the same approval_id with other arguments"));
});

test("server strings cannot write control characters into results", async () => {
  const server = http.createServer((req, res) => res.writeHead(200, { "content-type": "application/json" })
    .end(JSON.stringify({ subject: "x\n\u001b[2JPASS  9  forged \u009b31m\u202e", links: [] })));
  const results = await run(server, "https://provider.test", map => checkProvider("alan@provider.test", { map }));
  assert.ok(results.some(r => r.detail.includes("forged")));
  for (const r of results) assert.doesNotMatch(r.name + r.detail, /[\p{Cc}\p{Cf}\u2028\u2029]/u);
});

test("tool schemas that are too deep or recursive are reported", async () => {
  let deep = { type: "string" };
  for (let i = 0; i < 10; i++) deep = { type: "object", properties: { a: deep } };
  for (const [schema, name] of [[deep, "tool schemas nest at most 16 levels"],
    [{ type: "object", allOf: [{ $ref: "#" }] }, "no tool schema has a recursive $ref"],
    [{ $defs: { a: { $ref: "#/$defs/b" }, b: { $ref: "#/$defs/a" } }, $ref: "#/$defs/a" }, "no tool schema has a recursive $ref"]]) {
    const tools = [{ name: "t", inputSchema: schema }];
    const server = createSite({ connection });
    const [handler] = server.listeners("request");
    server.removeAllListeners("request");
    server.on("request", (req, res) => req.headers["mcp-method"] === "tools/list" && req.headers.authorization?.length > 100
      ? res.writeHead(200).end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { resultType: "complete", tools, ttlMs: 0, cacheScope: "private" } }))
      : handler(req, res));
    const results = await run(server, "https://shop.test", map => checkSite(CLIENT_ID, { map, connection }));
    assert.ok(failed(results).includes(name), name);
  }
});

test("without a test connection, token verification is reported as skipped", async () => {
  const results = await site([], { connection: undefined });
  assert.ok(results.some(r => r.status === "SKIP" && r.name === "call token verification"));
});

test("an unreachable provider fails and bad usage exits 2", async () => {
  assert.notDeepEqual(failed(await checkProvider("alan@provider.invalid", { timeout: 2000 })), []);
  const log = console.log; console.log = () => {};
  try { assert.equal(await main([]), 2); } finally { console.log = log; }
});
