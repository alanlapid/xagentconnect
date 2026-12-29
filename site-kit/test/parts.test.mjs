// The parts on their own: handles, fetch rules, discovery from hostile answers, schemas, the store, the configuration, the keys file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ActionRefused, checkStore, createMemoryStore, createSiteKit, inert, normalizeHandle, safeFetch } from "../src/index.mjs";
import { createDiscovery } from "../src/discovery.mjs";
import { createConnections } from "../src/connections.mjs";
import { createTrust } from "../src/trust.mjs";
import { decodeJwt, newKey, publicPart, signJwt, signingKeys, verifiedBy } from "../src/jose.mjs";
import { argumentProblem, schemaProblem } from "../src/schema.mjs";
import { retryAfter } from "../src/errors.mjs";
import { allows, highestCommon, versionsFor } from "../src/versions.mjs";
import { createMemoryStore as providerStore } from "../../provider-kit/src/store.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { checkSite } from "../../conformance/xac-check.mjs";

const read = p => readFileSync(new URL(p, import.meta.url), "utf8"), wire = n => JSON.parse(read(`../../examples/wire/${n}.json`));

test("handles as the test vectors say (3.2)", () => {
  const v = JSON.parse(read("../../conformance/vectors/handles.json"));
  for (const x of v.valid) assert.equal(normalizeHandle(x.input).handle, x.handle);
  for (const x of v.invalid) assert.throws(() => normalizeHandle(x.input), undefined, x.why);
});

test("files shared with the rest of the repository are the same", () => {
  assert.equal(read("../src/safe-fetch.mjs"), read("../../conformance/lib/safe-fetch.mjs"));
  assert.equal(read("../src/common-schema.mjs"), read("../../conformance/lib/common-schema.mjs"));
  assert.equal(read("../src/handle.mjs"), read("../../provider-kit/src/handle.mjs"));
  assert.equal(read("../assets/connect-agent.js"), read(`../../brand/button/releases/connect-agent-${JSON.parse(read("../../brand/button/releases.json")).find(r => r.released).version}.js`), "the newest released button");
});

test("requests go only to public addresses over https (10.1)", async () => {
  for (const [url, code] of [["http://example.com/", "not_https"], ["https://u:p@example.com/", "not_https"], ["https://127.0.0.1/", "not_public"], ["https://[::1]/", "not_public"], ["https://[::ffff:10.0.0.1]/", "not_public"], ["https://169.254.169.254/", "not_public"], ["https://100.64.0.1/", "not_public"]]) await assert.rejects(safeFetch(url), { code }, url);
  await assert.rejects(safeFetch("https://a.example/", { lookup: async () => [{ address: "93.184.215.14", family: 4 }, { address: "10.0.0.1", family: 4 }] }), { code: "not_public" });
});

const HOST = "https://p.example", good = () => ({
  finger: { subject: "acct:a@p.example", links: [{ rel: "http://openid.net/specs/connect/1.0/issuer", href: HOST }, { rel: "urn:agent-handle:rel:agent-card", href: `${HOST}/card` }] },
  meta: { ...wire("provider-metadata"), issuer: HOST, authorization_endpoint: `${HOST}/authorize`, token_endpoint: `${HOST}/token`, revocation_endpoint: `${HOST}/revoke`, jwks_uri: `${HOST}/jwks` },
  card: { ...wire("agent-card"), supportedInterfaces: [{ url: `${HOST}/a2a/a`, protocolBinding: "JSONRPC", protocolVersion: "1.0", tenant: "t" }] },
  resource: { resource: `${HOST}/a2a/a`, authorization_servers: [HOST] } });
const serve = (w, special = {}) => { const asked = []; return { asked, ...createDiscovery({ versions: ["0.1", "0.2"], fetch: async url => {
  asked.push(url); const u = new URL(url);
  if (special[url]) return special[url];
  const json = { "/.well-known/webfinger": w.finger, "/.well-known/openid-configuration": w.meta, "/card": w.card, "/.well-known/oauth-protected-resource/a2a/a": w.resource }[u.pathname];
  return { status: json ? 200 : 404, headers: new Headers({ "content-type": "application/json" }), json };
} }) }; };

test("discovery accepts a good provider, and the profile's own issuer relation goes first (4.1)", async () => {
  const d = await serve(good()).discover("@A@P.example");
  assert.deepEqual([d.handle, d.issuer, d.inbox, d.tenant, d.version], ["a@p.example", HOST, `${HOST}/a2a/a`, "t", "0.1"]);
  const w = good(); w.finger.links[0].href = "https://staff.example"; w.finger.links.push({ rel: "urn:agent-handle:rel:issuer", href: HOST });
  assert.equal((await serve(w).discover("a@p.example")).issuer, HOST);
});

test("discovery refuses everything that does not fit (4)", async () => {
  const cases = {
    "another subject": w => { w.finger.subject = "acct:b@p.example"; }, "two issuers": w => { w.finger.links.push({ ...w.finger.links[0] }); }, "two cards": w => { w.finger.links.push({ ...w.finger.links[1] }); }, "two own issuers": w => { for (let n = 0; n < 2; n++) w.finger.links.push({ rel: "urn:agent-handle:rel:issuer", href: HOST }); },
    "links that are not a list": w => { w.finger.links = { length: 1 }; }, "a link that is null": w => { w.finger.links = [null]; }, "http issuer": w => { w.finger.links[0].href = "http://p.example"; }, "http card": w => { w.finger.links[1].href = "http://p.example/card"; }, "javascript card": w => { w.finger.links[1].href = "javascript:1"; },
    "other issuer in the metadata": w => { w.meta.issuer = "https://q.example"; }, "a slash more": w => { w.meta.issuer = `${HOST}/`; }, "no version": w => { delete w.meta.agent_profile_versions_supported; }, "future version": w => { w.meta.agent_profile_versions_supported = ["0.3"]; }, "versions as text": w => { w.meta.agent_profile_versions_supported = "0.1 0.2"; }, "no versions": w => { w.meta.agent_profile_versions_supported = []; }, "no iss": w => { delete w.meta.authorization_response_iss_parameter_supported; },
    "plain PKCE": w => { w.meta.code_challenge_methods_supported = ["plain"]; }, "http token endpoint": w => { w.meta.token_endpoint = "http://p.example/token"; }, "javascript authorization endpoint": w => { w.meta.authorization_endpoint = "javascript:alert(1)"; }, "scopes as text": w => { w.meta.scopes_supported = "openid agent:inbox"; },
    "no JSONRPC inbox": w => { w.card.supportedInterfaces[0].protocolVersion = "0.3"; }, "an inbox of another provider": w => { w.resource.authorization_servers = ["https://q.example"]; }, "another resource": w => { w.resource.resource = `${HOST}/a2a/b`; }, "no resource metadata": w => { delete w.resource; } };
  for (const [name, change] of Object.entries(cases)) { const w = good(); change(w); await assert.rejects(serve(w).discover("a@p.example"), { name: "SiteKitError" }, name); }
});

test("the highest version both speak, number by number; none in common is no version (2.1)", () => {
  const VERSIONS = ["0.1", "0.2"];
  for (const [on, versions] of [[undefined, ["0.1"]], [{}, ["0.1"]], [{ receipts: true, door: true, approvalProofs: "required" }, ["0.1"]], [{ playbook: true }, VERSIONS], [{ bell: true }, VERSIONS]]) assert.deepEqual(versionsFor(on), versions);
  for (const [offered, version] of [[["0.1"], "0.1"], [["0.2"], "0.2"], [["0.1", "0.2"], "0.2"], [["0.2", "0.1", "0.3"], "0.2"], [["0.3"], undefined], [[], undefined], [undefined, undefined], ["0.2", undefined], [[0.2], undefined], [["0.20"], undefined], [{ 0: "0.2" }, undefined]]) assert.equal(highestCommon(offered, VERSIONS), version, JSON.stringify(offered));
  assert.equal(highestCommon(["0.9", "0.10"], ["0.10", "0.9"]), "0.10"); assert.equal(highestCommon(["0.9", "1.0"], ["1.0", "0.9"]), "1.0");
  for (const c of [undefined, null, {}, { version: "0.1" }, { version: 0.2 }, { version: "0.4" }]) for (const module of ["playbook", "bell", "mandates", "delegates"]) assert.equal(allows(c, module), false);
  // 0.3 is 0.2 and two modules (proposal 0016, section 4): it was added to each on purpose.
  for (const module of ["playbook", "bell"]) for (const version of ["0.2", "0.3"]) assert.equal(allows({ version }, module), true); for (const module of ["mandates", "delegates"]) { assert.equal(allows({ version: "0.2" }, module), false); assert.equal(allows({ version: "0.3" }, module), true); }
  assert.equal(highestCommon(["0.1", "0.2"], ["0.1"]), "0.1"); assert.equal(highestCommon(["0.2"], ["0.1"]), undefined);
});

test("WebFinger redirects: the same host over https, 3 at most (4.1)", async () => {
  const start = `${HOST}/.well-known/webfinger?resource=acct%3Aa%40p.example`, to = location => ({ status: 302, headers: new Headers({ location }) }), w = good();
  const ok = { status: 200, headers: new Headers(), json: w.finger };
  assert.equal((await serve(w, { [start]: to("/1"), [`${HOST}/1`]: to("/2"), [`${HOST}/2`]: to("/3"), [`${HOST}/3`]: ok }).discover("a@p.example")).issuer, HOST);
  for (const s of [{ [start]: to("https://q.example/x") }, { [start]: to("http://p.example/x") }, { [start]: to("https://p.example:8443/x") }, { [start]: to(start) }]) { const d = serve(w, s); await assert.rejects(d.discover("a@p.example"), { code: "not_found" }); assert.ok(d.asked.every(u => new URL(u).host === "p.example")); assert.ok(d.asked.length <= 4); }
});

test("only P-256 signing keys count, whatever they claim (8.3)", () => {
  const k = newKey(), pub = publicPart(k), rsa = { ...generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ format: "jwk" }), kid: "r", alg: "ES256" };
  assert.equal("d" in pub, false);
  assert.deepEqual(signingKeys([rsa, null, { ...pub, kid: "" }, { ...pub, use: "enc" }, { ...pub, alg: "ES384" }, k, { ...pub, x: `${pub.x.slice(0, -1)}B` }, pub].filter(x => x !== undefined)).map(x => x.x).filter(x => x === pub.x), [pub.x]);
  const t = signJwt(k, "x", { a: 1 }); assert.equal(verifiedBy(t, [pub]), true); assert.equal(verifiedBy(`${t.slice(0, -4)}AAAA`, [pub]), false); assert.equal(verifiedBy(t, [publicPart(newKey())]), false);
  assert.throws(() => decodeJwt("a.b")); assert.throws(() => decodeJwt("bnVsbA.bnVsbA.x"));
});

test("a chain of endorsements is followed in any order, and pins are replaced; a long list costs bounded work (8.3)", async () => {
  const [a, b, c, x] = Array.from({ length: 4 }, newKey), iss = HOST, link = (by, to, more = {}, typ = "agent-key+jwt") => signJwt(by, typ, { iss, iat: 1, jwk: publicPart(to), ...more }); let t = 1e12;
  const make = async (keys, endorsements) => {
    const store = createMemoryStore({ now: () => t }), connections = createConnections({ store, now: () => t });
    await connections.link({ iss, sub: "s", account: "me", grant: "g", pinned: [publicPart(a)], refreshedAt: t, maintainAt: t + 1, scopes: [] });
    const trust = createTrust({ connections, now: () => t, discovery: { metadata: async () => ({ jwks_uri: "x", agent_key_endorsements: endorsements }), document: async () => ({ keys: keys.map(publicPart) }) } });
    const got = await trust.keysFor(await connections.ofAccount("me"), "?"); return { got: got.map(k => k.kid), v: (await connections.ofAccount("me")).value };
  };
  let r = await make([c], [link(b, c), link(a, b)]); assert.deepEqual([r.got, r.v.pinned.map(k => k.kid), r.v.suspended], [[c.kid], [c.kid], undefined]);
  for (const bad of [[], [link(a, x, { iss: "https://q.example" })], [link(a, x, {}, "JWT")], [link({ ...x, kid: a.kid }, x)], [null, 1, "a.b.c"]]) { r = await make([x], bad); assert.deepEqual([r.got, r.v.suspended], [[], "keys"]); }
  r = await make([{ ...x, kid: a.kid }], []); assert.equal(r.v.suspended, "keys", "the kid decides nothing");
  r = await make([], []); assert.deepEqual([r.got, r.v.suspended], [[], undefined], "no keys at all: refuse, do not suspend");
  const many = Array.from({ length: 1500 }, () => link({ ...x, kid: a.kid }, b)), began = Date.now(); await make([b], many); assert.ok(Date.now() - began < 5000);
});

test("schemas: what is not understood is refused at the start, and arguments are checked in full", () => {
  const o = (properties, more) => ({ type: "object", properties, additionalProperties: false, ...more });
  for (const s of [{}, null, { type: "object" }, o({ a: { type: "string", $ref: "#" } }), o({ a: { type: "string", pattern: "(" } }), o({ a: {} }), o({}, { required: ["a"] }), o({ a: { type: "array" } }), o({}, { "x-mcp-header": 1 }), o({ a: { type: "constructor" } })]) assert.ok(schemaProblem(s), JSON.stringify(s));
  const s = o({ n: { type: "integer", minimum: 1, maximum: 5 }, l: { type: "array", items: o({ t: { type: "string", minLength: 1, maxLength: 2 } }), maxItems: 2 }, b: { type: "boolean" }, e: { type: "string", enum: ["x"] } }, { required: ["n"] });
  assert.equal(schemaProblem(s), null); assert.equal(argumentProblem(s, { n: 2, l: [{ t: "😀a" }], b: false, e: "x" }), null);
  for (const v of [{}, { n: 1.5 }, { n: 0 }, { n: 6 }, { n: "1" }, { n: 1, l: [{ t: "" }] }, { n: 1, l: [{}, {}, {}] }, { n: 1, l: [{ u: 1 }] }, { n: 1, b: 0 }, { n: 1, e: "y" }, { n: 1, constructor: 1 }, [], null]) assert.ok(argumentProblem(s, v), JSON.stringify(v));
});

test("an action that some providers would leave out is said at the start, and offered all the same (0013, 9)", async () => {
  const said = [], make = pattern => createSiteKit({ origin: "https://shop.example", name: "Shop", keys: { keys: [newKey()] }, store: { ...createMemoryStore(), durable: true }, account: () => null, onError: (e, where) => said.push(`${where}: ${e.message}`), actions: [{ name: "book", description: "Books.", inputSchema: { type: "object", properties: { t: { type: "string", pattern } }, additionalProperties: false }, run: () => "ok" }] });
  make("^A-[0-9]{1,6}$"); assert.deepEqual(said, []); assert.ok(make("^(?!all$)[a-z]+$")); assert.equal(said.length, 1); assert.match(said[0], /^action book: inputSchema\.properties\.t: pattern: \(\?!.*Some providers will not offer this action.*0013/);
});

test("the store keeps its promises, and so does the one of the provider starter kit", async () => {
  assert.deepEqual(await checkStore(createMemoryStore()), []); assert.deepEqual(await checkStore(providerStore()), []);
  const broken = createMemoryStore(); broken.create = async () => true; assert.ok((await checkStore(broken)).length);
});

const base = () => ({ origin: "https://shop.example", name: "Shop", keys: { keys: [newKey()] }, account: () => null, store: { ...createMemoryStore(), durable: true } });
test("the configuration is checked at the start, and test settings do not reach production", () => {
  createSiteKit(base());
  const none = () => {}, action = { name: "a", description: "x", inputSchema: { type: "object", additionalProperties: false }, run: none };
  for (const [change, says] of [[{ origin: "http://shop.example" }, /origin/], [{ origin: "https://shop.example/" }, /origin/], [{ keys: {} }, /keys/], [{ keys: { keys: [publicPart(newKey())] } }, /keys/], [{ store: {} }, /store/], [{ store: createMemoryStore() }, /memory store/], [{ local: { browserOrigin: "http://localhost:1" } }, /local/],
    [{ development: true, local: { browserOrigin: "http://localhost:1", origins: { "https://p.example": "http://10.0.0.1:80" } } }, /local\.origins/], [{ actions: [{ ...action, run: 1 }] }, /run/], [{ actions: [action, action] }, /twice/], [{ actions: [{ ...action, name: "a b" }] }, /name/], [{ after: "//evil.example" }, /after/], [{ after: "https://evil.example" }, /after/]])
    assert.throws(() => createSiteKit({ ...base(), ...change }), says);
  const was = process.env.NODE_ENV; process.env.NODE_ENV = "production";
  try { assert.throws(() => createSiteKit({ ...base(), development: true, store: createMemoryStore(), local: { browserOrigin: "http://localhost:1" } }), /never in production/); } finally { if (was === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = was; }
});

test("without a connection the checker finds nothing wrong; without actions there is no MCP address; other addresses are left alone", async () => {
  for (const actions of [[], [{ name: "a", description: "x", inputSchema: { type: "object", additionalProperties: false }, run: () => "x" }]]) {
    const kit = createSiteKit({ ...base(), actions, onError: () => {} }), server = http.createServer(async (req, res) => { if (!await kit.node(req, res)) res.writeHead(418).end(); }); await new Promise(done => server.listen(0, "127.0.0.1", done));
    const at = `http://127.0.0.1:${server.address().port}`, get = (p, o) => fetch(at + p, o);
    try {
      const r = await checkSite(kit.clientId, { map: { "https://shop.example": at } }); assert.deepEqual(r.filter(x => x.status === "FAIL" || x.status === "WARN"), []);
      const m = await (await get("/.well-known/agent-client/client.json")).json(); assert.equal("agent_actions_mcp_url" in m, actions.length > 0); assert.deepEqual(validate(JSON.parse(read("../../schemas/client-metadata.schema.json")), m), []);
      assert.doesNotMatch(await (await get("/agent/jwks.json")).text(), /"d"/);
      assert.equal((await get("/mcp", { method: "POST" })).status, actions.length ? 401 : 418); assert.equal((await get("/other")).status, 418); assert.equal((await get("/agent/jwks.json", { method: "POST" })).status, 405);
      const page = await get("/agent/connect"); assert.equal(page.status, 401); assert.equal(page.headers.get("x-frame-options"), "DENY");
    } finally { server.closeAllConnections(); server.close(); }
  }
});

test("in production the cookie is Secure and __Host-, look-ups are limited, and the test cookie means nothing", async () => {
  const w = good(), asked = [], kit = createSiteKit({ ...base(), account: () => "me", onError: () => {}, fetch: async url => { asked.push(url); return { status: 200, headers: new Headers({ "content-type": "application/json" }), json: { "/.well-known/webfinger": w.finger, "/.well-known/openid-configuration": w.meta, "/card": w.card }[new URL(url).pathname] ?? w.resource }; } });
  const server = http.createServer((req, res) => kit.node(req, res)); await new Promise(done => server.listen(0, "127.0.0.1", done)); const at = `http://127.0.0.1:${server.address().port}`;
  try {
    const send = () => fetch(`${at}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin: "https://shop.example", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle: "a@p.example" }) });
    const first = await send(), to = new URL(first.headers.get("location")); assert.equal(first.status, 303); assert.equal(to.origin, HOST);
    assert.match(first.headers.get("set-cookie"), /^__Host-xac-signin=[\w-]{43}; HttpOnly; SameSite=Lax; Path=\/; Max-Age=900; Secure$/);
    assert.equal(to.searchParams.get("scope"), "openid agent:inbox", "a site without actions asks only for the inbox");
    const secret = /=([\w-]{43})/.exec(first.headers.get("set-cookie"))[1], back = name => fetch(`${at}/agent/callback?error=access_denied&iss=${encodeURIComponent(HOST)}&state=${to.searchParams.get("state")}`, { headers: { cookie: `${name}=${secret}` } }).then(r => r.text());
    assert.match(await back("xac-signin"), /not belong/); assert.match(await back("__Host-xac-signin"), /was not allowed/);
    let last; for (let n = 0; n < 10; n++) last = await send(); assert.equal(last.status, 429); assert.equal(last.headers.get("retry-after"), "60");
  } finally { server.closeAllConnections(); server.close(); }
});

test("a handle whose host is not a public address is never contacted", async () => {
  const d = createDiscovery({ versions: ["0.1", "0.2"], fetch: (url, o) => safeFetch(url, { ...o, lookup: async () => [{ address: "127.0.0.1", family: 4 }], request: () => assert.fail("no request may leave") }) });
  await assert.rejects(d.discover("a@inside.example"), e => e.code === "not_found" && e.cause.code === "not_public");
});

test("text from outside is shown whole and does nothing", () => {
  assert.equal(inert("<b>\"&'</b>\u200b\u202e\n"), "&lt;b&gt;&quot;&amp;&#39;&lt;/b&gt;\\u{200b}\\u{202e}\n");
  const h = v => new Headers(v === undefined ? {} : { "retry-after": v }); assert.deepEqual([h("7"), h(), h("soon"), h(new Date(10_000).toUTCString())].map(x => retryAfter(x, 4000)), [7, 0, 0, 6]);
});

test("bin/keys.mjs: create, add, use, remove", () => {
  const dir = mkdtempSync(join(tmpdir(), "xac-keys-")), file = join(dir, "k.json"), bin = fileURLToPath(new URL("../bin/keys.mjs", import.meta.url)), run = (...a) => execFileSync(process.execPath, [bin, ...a], { encoding: "utf8" }), keys = () => JSON.parse(readFileSync(file, "utf8")).keys.map(k => k.kid);
  try {
    run("create", file); assert.equal(statSync(file).mode & 0o777, 0o600); const [one] = keys(); assert.notEqual(spawnSync(process.execPath, [bin, "create", file]).status, 0);
    run("add", file); const two = keys()[1]; assert.equal(keys()[0], one); run("use", file, two); assert.deepEqual(keys(), [two, one]); assert.notEqual(spawnSync(process.execPath, [bin, "remove", file, two]).status, 0); run("remove", file, one); assert.deepEqual(keys(), [two]);
    createSiteKit({ ...base(), keys: JSON.parse(readFileSync(file, "utf8")) }); assert.deepEqual(readdirSync(dir), ["k.json"]);
  } finally { rmSync(dir, { recursive: true }); }
});

test("the code of the guide runs as it is written", async () => {
  const guide = read("../README.md"), dir = mkdtempSync(join(tmpdir(), "xac-guide-")), here = code => code.replace('"xagentconnect-site-kit"', JSON.stringify(new URL("../src/index.mjs", import.meta.url).href));
  for (const [file, code] of [["server.mjs", /```js\n(import http[\s\S]*?)```/], ["my-site.mjs", /```js\n(\/\/ my-site\.mjs[\s\S]*?)```/]]) writeFileSync(join(dir, file), here(code.exec(guide)[1]));
  const port = await new Promise(done => { const s = http.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); }), at = `http://127.0.0.1:${port}`;
  const { NODE_ENV: _, ...env } = process.env, p = spawn(process.execPath, [join(dir, "server.mjs")], { env: { ...env, PORT: String(port), XAC_SITE_KEYS: JSON.stringify({ keys: [newKey()] }) }, stdio: "inherit" });
  try {
    let page; for (let n = 0; n < 100 && !page; n++) { page = await fetch(at).then(r => r.text()).catch(() => new Promise(done => setTimeout(done, 50))); } assert.match(page, /Sign in as Ann/);
    const signedIn = await fetch(`${at}/sign-in`, { method: "POST", redirect: "manual" }), cookie = signedIn.headers.get("set-cookie").split(";")[0]; page = await fetch(at, { headers: { cookie } }).then(r => r.text());
    assert.ok(page.includes(/```html\n([\s\S]*?)```/.exec(guide)[1].trim()), "the page has the button as step 3 shows it"); assert.match(page, /A-101: not shipped/); assert.doesNotMatch(page, /A-102/);
    assert.deepEqual((await checkSite("https://shop.example/.well-known/agent-client/client.json", { map: { "https://shop.example": at } })).filter(x => ["FAIL", "WARN"].includes(x.status)), []);
  } finally { p.kill(); rmSync(dir, { recursive: true }); }
});

test("the lines of step 6 for the demo provider are a configuration that starts", () => {
  const [, lines] = /```js\n(development: true,\nlocal: [\s\S]*?)```/.exec(read("../README.md")), { NODE_ENV } = process.env; delete process.env.NODE_ENV;
  try { createSiteKit({ ...base(), store: createMemoryStore(), ...new Function(`return {${lines}};`)() }); } finally { if (NODE_ENV !== undefined) process.env.NODE_ENV = NODE_ENV; }
});

test("the playbook example of the guide starts with the template, and its action moves only what the account has", async () => {
  const [, code] = /```js\n(import playbook[\s\S]*?)\nconst agents/.exec(read("../README.md")), playbook = JSON.parse(read("../playbooks/reservations.json"));
  const moved = [], bookings = { move: async (...a) => a[0] === "ann" && moved.push(a) }, moveBooking = new Function("bookings", "ActionRefused", `${code.replace(/^import .*$/m, "")}\nreturn moveBooking;`)(bookings, ActionRefused);
  createSiteKit({ ...base(), actions: [moveBooking], playbook, experimental: { playbook: true } });
  const [, booking_id, slot] = /args: \{ booking_id: "([^"]*)", slot \}[\s\S]*?at\("([^"]*)"\)/.exec(read("../README.md")); assert.equal(argumentProblem(moveBooking.inputSchema, { booking_id, slot }), null);
  assert.equal(await moveBooking.run({ booking_id, slot }, { account: "ann" }), `Booking ${booking_id} is now at ${slot}.`); assert.deepEqual(moved, [["ann", booking_id, slot]]); await assert.rejects(moveBooking.run({ booking_id, slot }, { account: "bob" }), ActionRefused);
});
