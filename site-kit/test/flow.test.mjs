// The kit against two providers of this repository that share no code with it, with a software passkey, and the checker.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import http from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDev } from "../dev/server.mjs";
import { ActionRefused, createMemoryStore } from "../src/index.mjs";
import { startDemo } from "../../examples/demo/run.mjs";
import { authenticator, field, options } from "../../examples/demo/test/helpers.mjs";
import { checkSite, main } from "../../conformance/xac-check.mjs";
import { signJwt, sha256 } from "../../conformance/lib/jwt.mjs";
import { startDev as startKitProvider, HANDLE as KIT_HANDLE } from "../../provider-kit/dev/server.mjs";
import { browser } from "../../provider-kit/test/person.mjs";

const SITE = "https://your-site.example", HOLD = { order_id: "A-101" };
const dir = mkdtempSync(join(tmpdir(), "xac-site-")), SAVED = join(dir, "conn.json"), saved = () => JSON.parse(readFileSync(SAVED, "utf8"));
const quiet = [];
let demo, dev, person, key, P, S, clock = 0, runs = 0, gate, fault;
const now = () => Date.now() + clock;

/** Stands between the site and the provider: fault(req, body, forward) may answer in its place, or lose the answer. */
let proxy;
async function startProxy(port) {
  proxy = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks);
    const forward = () => new Promise((done, failed) => http.request({ host: "127.0.0.1", port, path: req.url, method: req.method, headers: req.headers }, r => { const all = []; r.on("data", c => all.push(c)); r.on("end", () => done({ status: r.statusCode, headers: r.headers, body: Buffer.concat(all) })); }).on("error", failed).end(body));
    const r = await (fault ? fault(req, body.toString(), forward) : forward());
    if (!r) return req.socket.destroy(); // the answer is lost
    const headers = { ...r.headers }; delete headers["content-length"]; delete headers["transfer-encoding"]; res.writeHead(r.status, headers); res.end(typeof r.body === "string" || Buffer.isBuffer(r.body) ? r.body : JSON.stringify(r.body));
  });
  await new Promise(done => proxy.listen(0, "127.0.0.1", done));
  return proxy.address().port;
}
const answer = (status, body, headers = {}) => ({ status, body, headers: { "content-type": "application/json", ...headers } });

const home = () => person.go(`${S}/`);
const post = (path, form = {}, o = {}) => person.go(`${S}${path}`, { form, ...o });
const account = () => [...dev.shop.accounts.keys()].at(-1), order = id => dev.shop.accounts.get(account()).orders.find(o => o.id === id);
const connection = () => dev.agents.connection(account());
/** The browser goes to the provider itself, not through the proxy. */
async function begin(handle = "@Alan@PROVIDER.test") { const r = await post("/agent/connect", { handle }, { headers: { stay: "1" } }); return r; }
async function consent(started) { const u = new URL(started.headers.location); return person.go(`${P}${u.pathname}${u.search}`); }
async function allow(page, o = {}) { return person.go(`${P}/consent`, { form: { tx: field(page.text, "tx"), decision: "approve", assertion: key.get(options(page.text), P) }, ...o }); }
async function connect() { const r = await allow(await consent(await begin())); await demo.provider.testing.refreshTools(); return r; }

before(async () => {
  // The demo must know where the site is before the site has a port, and the other way round.
  demo = await startDemo({ providerPort: 0, sitePort: 0, save: SAVED, retryBase: 5, now }); P = demo.urls.provider;
  const through = await startProxy(demo.ports.provider);
  const store = createMemoryStore({ now });
  dev = await startDev({ origin: SITE, port: 0, store, now, wait: ms => { quiet.push(ms); return new Promise(done => setTimeout(done, Math.min(ms, 5))); }, patience: 150, onError: () => {},
    providers: { "https://provider.test": `http://127.0.0.1:${through}` },
    offered: [{ name: "Demo agents", issuer: "https://provider.test" }] });
  dev.store = store; S = dev.browserOrigin;
  demo.transport.add(SITE, dev.port, "localhost");
  person = browser(); key = authenticator();
  const page = await person.go(demo.setupUrl);
  assert.match((await person.go(`${P}/setup`, { form: { t: field(page.text, "t"), assertion: key.create(options(page.text), P) } })).text, /Your agent: alan@provider\.test/);
  await home(); // a shop account
});
after(async () => { rmSync(dir, { recursive: true }); proxy.closeAllConnections(); proxy.close(); await dev.close(); await demo.close(); });

test("the button is the standard one, and says nothing else", async () => {
  const page = await home();
  assert.match(page.text, /<connect-agent action="\/agent\/connect"><\/connect-agent>/);
  assert.match(page.text, /<noscript><a href="\/agent\/connect">Connect Agent<\/a><\/noscript>/);
  assert.equal((await person.go(`${S}/agent/connect-agent.js`)).text, readFileSync(new URL("../../brand/button/releases/connect-agent-0.1.0.js", import.meta.url), "utf8"));
});

test("a connection starts only from a form of this site, by a signed-in account", async () => {
  assert.equal((await post("/agent/connect", { handle: "alan@provider.test" }, { origin: "https://evil.example" })).status, 403);
  assert.equal((await post("/agent/connect", { handle: "alan@provider.test" }, { origin: "null" })).status, 403);
  assert.equal((await post("/agent/connect", { handle: "alan@provider.test" }, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  assert.equal((await browser().go(`${S}/agent/connect`, { form: { handle: "alan@provider.test" } })).status, 401);
  assert.equal((await begin("not a handle")).status, 400);
  assert.equal((await begin("nobody@provider.test")).status, 400);
  assert.equal((await person.go(`${S}/agent/connect`, { headers: {} })).status, 200, "the page without scripts");
});

test("the request to the provider has everything 6.1 asks for, and the cookie is bound to this browser", async () => {
  const r = await begin(), q = new URL(r.headers.location).searchParams;
  assert.equal(r.status, 303);
  assert.match(r.headers["set-cookie"][0], /HttpOnly; SameSite=Lax/);
  assert.deepEqual([q.get("response_type"), q.get("client_id"), q.get("redirect_uri"), q.get("scope"), q.get("login_hint"), q.get("agent_profile_version"), q.get("code_challenge_method")],
    ["code", `${SITE}/.well-known/agent-client/client.json`, `${SITE}/agent/callback`, "openid agent:inbox agent:act", "alan@provider.test", "0.1", "S256"]);
  assert.match(q.get("resource"), /^https:\/\/provider\.test\//);
  for (const k of ["state", "nonce", "code_challenge"]) assert.match(q.get(k), /^[\w-]{43}$/);
});

test("the way back: another browser, another account, another issuer, a refusal", async () => {
  const state = async () => new URL((await begin()).headers.location).searchParams.get("state"), ISS = encodeURIComponent("https://provider.test");
  let s = await state();
  assert.match((await browser().go(`${S}/agent/callback?code=x&iss=${ISS}&state=${s}`)).text, /not belong to a connection started in this browser/);
  assert.match((await person.go(`${S}/agent/callback?code=x&iss=${ISS}&state=wrong`)).text, /not belong/);
  assert.match((await person.go(`${S}/agent/callback?error=access_denied&iss=${ISS}&state=${s}`)).text, /was not allowed/, "a wrong state did not spoil the sign-in under way");
  assert.match((await person.go(`${S}/agent/callback?error=access_denied&iss=${ISS}&state=${s}`)).text, /not belong/, "it works once");
  s = await state(); assert.match((await person.go(`${S}/agent/callback?code=x&state=${s}`)).text, /unexpected provider/);
  s = await state(); assert.match((await person.go(`${S}/agent/callback?code=x&state=${s}&iss=https%3A%2F%2Fother.test`)).text, /unexpected provider/);
  s = await state(); assert.match((await person.go(`${S}/agent/callback?code=x&state=${s}&state=${s}&iss=${ISS}`)).text, /cannot be read/);
  const real = dev.shop.accounts; // the same browser, signed in to another account of the shop
  const cookie = /xac-signin=[\w-]{43}/.exec((await (async () => { clock += 61_000; const r = await begin(); s = new URL(r.headers.location).searchParams.get("state"); return r; })()).headers["set-cookie"][0])[0];
  const other = browser(), first = await other.go(`${S}/`), shop = first.headers["set-cookie"][0].split(";")[0];
  assert.match((await browser().go(`${S}/agent/callback?code=x&state=${s}&iss=${ISS}`, { headers: { cookie: `${cookie}; ${shop}` } })).text, /another account/);
  real.delete([...real.keys()].at(-1));
  assert.equal(await connection(), null);
});

test("an ID token that is wrong in any way connects nothing and is revoked", async () => {
  const forged = change => async (req, body, forward) => {
    const r = await forward(); if (req.url !== "/token") return r;
    const t = JSON.parse(r.body), [h, c] = t.id_token.split(".").slice(0, 2).map(x => JSON.parse(Buffer.from(x, "base64url"))), signer = saved().privateJwk;
    const made = change(c, h, t); return answer(200, { ...t, id_token: signJwt(made?.header ?? h, c, made?.key ?? signer) });
  };
  const stranger = { ...generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }) };
  const cases = { handle: c => { c.agent_handle = "eve@provider.test"; }, "no handle": c => { delete c.agent_handle; }, nonce: c => { c.nonce = "x"; }, aud: c => { c.aud = "https://other.example"; }, "two aud": c => { c.aud = [c.aud, "x"]; },
    iss: c => { c.iss = "https://other.example"; }, exp: c => { c.exp = 1; }, iat: c => { c.iat += 3600; }, sub: c => { delete c.sub; }, key: () => ({ key: stranger }), alg: (c, h) => ({ header: { ...h, alg: "none" } }), crit: (c, h) => ({ header: { ...h, crit: ["x"] } }),
    scope: (c, h, t) => { t.scope = "openid"; }, "no refresh token": (c, h, t) => { delete t.refresh_token; } };
  for (const [name, change] of Object.entries(cases)) {
    clock += 61_000; let revoked = 0;
    const page = await consent(await begin()), wrong = forged(change);
    fault = (req, body, forward) => { if (req.url === "/revoke") revoked++; return wrong(req, body, forward); };
    try { assert.match((await allow(page)).text, /does not match the address you typed/, name); } finally { fault = undefined; }
    assert.equal(await connection(), null, name);
    assert.equal(revoked, name === "no refresh token" ? 0 : 1, name);
  }
});

test("a person connects their agent, and the checker finds nothing wrong", async () => {
  clock += 61_000;
  const page = await connect();
  assert.match(page.text, /Your agent: <b>@alan@provider\.test<\/b>/);
  assert.deepEqual((await connection()).scopes, ["agent:inbox", "agent:act"]);
  clock = 0; // the checker uses the real time
  const map = { [SITE]: S };
  const r = await checkSite(dev.agents.clientId, { map, connection: saved(), call: "hold_order", args: HOLD });
  assert.deepEqual(r.filter(x => x.status !== "PASS"), []);
  assert.ok(r.length > 40, String(r.length));
  assert.equal(order("A-101").holds, 1, "the repeat of the checker ran nothing");
  const lines = [], log = console.log; console.log = l => lines.push(l);
  try { assert.equal(await main(["site", dev.agents.clientId, "--map", `${SITE}=${S}`, "--connection", SAVED, "--call", "hold_order", "--args", JSON.stringify(HOLD)]), 0); } finally { console.log = log; }
  assert.match(lines.join("\n"), / 0 failed, 0 warnings, 0 skipped/);
});

test("the checker reads a playbook a site publishes, and fails a broken one", async () => {
  const id = "https://shop.test/.well-known/agent-client/client.json", at = "https://shop.test/.well-known/agent-client/playbook.json";
  const book = JSON.parse(readFileSync(new URL("../playbooks/reservations.json", import.meta.url), "utf8"));
  let served;
  const server = (await import("node:http")).createServer((req, res) => { const d = req.url.endsWith("playbook.json") ? served : { client_id: id, client_name: "Shop", redirect_uris: ["https://shop.test/agent/callback"], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_methods_supported: ["none"], agent_playbook_url: at }; res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(d)); });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const run = async () => (await checkSite(id, { map: { "https://shop.test": `http://127.0.0.1:${server.address().port}` } })).filter(x => x.section === "0007");
  try {
    served = { ...book, client_id: id };
    const good = await run(); assert.ok(good.length >= 6, String(good.length));
    assert.deepEqual(good.filter(x => x.status === "FAIL").map(x => x.name), ["a site with a playbook uses private_key_jwt"]);
    served = { ...book, client_id: "https://other.test/x", moves: [book.moves[0], book.moves[0]] };
    const bad = (await run()).filter(x => x.status === "FAIL").map(x => x.name);
    for (const n of ["playbook client_id equals the client_id", "playbook has each move once for a category"]) assert.ok(bad.includes(n), n);
  } finally { server.close(); }
});

test("a message goes out, the owner replies, and the site shows it as text", async () => {
  const { id } = await dev.agents.send(account(), "Hello <b>x</b>");
  let r = await dev.agents.replies(account(), id);
  assert.deepEqual([r.replies, r.done], [[], false]);
  const inbox = await person.go(`${P}/`), review = await person.go(`${P}/reply/review`, { form: { csrf: field(inbox.text, "csrf"), task: id, text: "Fine <script>" } });
  await person.go(`${P}/reply/send`, { form: { task: id, text: "Fine <script>", assertion: key.get(options(review.text), P) } });
  let polls = 0; fault = (req, body, forward) => { if (body.includes("GetTask")) polls++; return forward(); };
  try {
    assert.deepEqual((await dev.agents.replies(account(), id)).replies, [], "not asked again within 30 seconds"); assert.equal(polls, 0);
    clock += 31_000; const both = await Promise.all([1, 2].map(() => dev.agents.replies(account(), id))); assert.equal(polls, 1, "two pages at once ask once");
    r = both.find(x => x.replies.length); assert.equal(r.replies[0].text, "Fine <script>");
    clock += 36_500; await dev.agents.replies(account(), id); assert.equal(polls, 2); clock += 31_000; await dev.agents.replies(account(), id); assert.equal(polls, 2, "the interval grows");
  } finally { fault = undefined; }
  dev.shop.accounts.get(account()).messages.push({ id, text: "Hello" });
  assert.match((await home()).text, /Fine &lt;script&gt;/);
  await assert.rejects(dev.agents.replies("somebody else", id), /No agent is connected/);
  await assert.rejects(dev.agents.replies(account(), "other"), /no such message/);
  await assert.rejects(dev.agents.send(account(), "x".repeat(4001)), /4,000/);
});

test("a lost answer to a message is repeated with the same messageId; a 429 is not", async () => {
  const ids = []; let n = 0;
  fault = async (req, body, forward) => { if (!body.includes("SendMessage")) return forward(); ids.push(JSON.parse(body).params.message.messageId); const r = await forward(); return n++ ? r : null; };
  try { await dev.agents.send(account(), "once"); } finally { fault = undefined; }
  assert.equal(ids.length, 2); assert.equal(ids[0], ids[1]);
  fault = async (req, body, forward) => body.includes("SendMessage") ? (n++, answer(429, {}, { "retry-after": "40" })) : forward(); n = 0;
  try { await assert.rejects(dev.agents.send(account(), "busy"), e => e.code === "busy" && e.retryAfter === 40 && typeof e.messageId === "string"); } finally { fault = undefined; }
  assert.equal(n, 1);
});

test("refresh: one at a time, repeated if its answer is lost or after Retry-After, and a 503 ends nothing", async () => {
  const stale = async () => { clock += 100 * 60_000; }; // access tokens live 1 hour, and an earlier test turned the clock back
  let n = 0; const assertions = new Set(), count = fn => { n = 0; fault = async (req, body, forward) => { if (req.url !== "/token") return forward(); n++; const q = new URLSearchParams(body); assertions.add(q.get("client_assertion")); assert.equal(q.get("client_id"), dev.agents.clientId); return fn(n, forward); }; };
  try {
    await stale(); count((_, f) => f()); await Promise.all([1, 2, 3].map(i => dev.agents.send(account(), `together ${i}`))); assert.equal(n, 1);
    await stale(); count(async (i, f) => { const r = await f(); return i === 1 ? null : r; }); await dev.agents.send(account(), "lost"); assert.equal(n, 2);
    await stale(); quiet.length = 0; count((i, f) => i === 1 ? answer(503, {}, { "retry-after": "7" }) : f()); await dev.agents.send(account(), "busy"); assert.equal(n, 2); assert.ok(quiet.includes(7000));
    await stale(); count(() => answer(503, {}, { "retry-after": "500" })); quiet.length = 0; await assert.rejects(dev.agents.send(account(), "down"), e => e.code === "unavailable"); assert.ok(quiet.every(ms => ms <= 30_000));
    assert.equal((await connection()).suspended, null);
    count((_, f) => f().then(r => { const { refresh_token: _r, ...t } = JSON.parse(r.body); return answer(200, t); })); // a provider that does not rotate leaves it out
    await dev.agents.send(account(), "up again");
  } finally { fault = undefined; }
  assert.ok(assertions.size >= 7, "a new assertion each time");
  assert.equal(await dev.store.get("refresh", "x"), null);
});

const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
function callSite(name, args, { approval = randomUUID(), claims = {}, signer = saved().privateJwk, method = "tools/call", headers = {}, raw, path = "/mcp" } = {}) {
  const body = raw ?? JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...(method === "tools/call" ? { name, arguments: args } : {}), _meta: META } }), s = Math.floor(now() / 1000), { iss, sub } = saved();
  const token = signJwt({ typ: "agent-call+jwt", alg: "ES256", kid: signer.kid }, { iss, sub, aud: dev.agents.clientId, iat: s, exp: s + 60, jti: randomUUID(), htm: "POST", htu: `${SITE}/mcp`, body_sha256: sha256(body), ...(method === "tools/call" ? { approval_id: approval } : {}), ...claims }, signer);
  return fetch(S + path, { method: "POST", body, headers: { "content-type": "application/json", "mcp-protocol-version": "2026-07-28", "mcp-method": method, ...(name ? { "mcp-name": name } : {}), authorization: `Bearer ${token}`, ...headers } }).then(async r => ({ status: r.status, headers: r.headers, json: await r.json().catch(() => undefined) }));
}

test("the owner approves an action at the provider and it runs once; an irreversible one waits for the shop's own question", async () => {
  await connect();
  const propose = async instruction => { const h = await person.go(`${P}/`), grant = /<option value="([^"]+)"/.exec(h.text)[1]; return person.go(`${P}/instruct`, { form: { csrf: field(h.text, "csrf"), grant, instruction } }); };
  const decide = page => person.go(page.url, { form: { once: field(page.text, "once"), decision: "approve", assertion: key.get(options(page.text), P) } });
  order("A-101").state = "not shipped";
  const page = await propose("please hold order A-101"); assert.equal(order("A-101").state, "not shipped");
  assert.match((await decide(page)).text, /Order A-101 is now on hold/); assert.equal(order("A-101").state, "on hold");
  assert.match((await decide(await propose("please cancel order A-100"))).text, /Nothing has happened yet/); assert.equal(order("A-100").state, "not shipped");
  const h = await home(); await post("/confirm", { csrf: field(h.text, "csrf"), order: "A-100", answer: "yes" }); assert.equal(order("A-100").state, "cancelled");
  assert.equal((await callSite("hold_order", { order_id: "A-999" })).json.result.isError, true, "an order of nobody");
});

test("arguments are checked here too, and a repeat gets the stored answer whatever the order of the members", async () => {
  for (const args of [{}, { order_id: "B-1" }, { order_id: 1 }, { ...HOLD, extra: 1 }, [], null, JSON.parse('{"order_id":"A-101","__proto__":1}')]) assert.equal((await callSite("hold_order", args)).json.result.isError, true, JSON.stringify(args));
  assert.equal((await callSite("nothing", {})).json.result.isError, true);
  const approval = randomUUID(), one = await callSite("cancel_order", { order_id: "A-101", reason: "no_longer_needed" }, { approval }), two = await callSite("cancel_order", { reason: "no_longer_needed", order_id: "A-101" }, { approval });
  assert.equal(one.status, 200); assert.deepEqual(two.json.result, one.json.result);
  const other = await callSite("hold_order", HOLD, { approval }); assert.deepEqual([other.status, other.json.error.data.reason], [409, "approval_conflict"]);
});

test("simultaneous requests: one jti and one approval each run once", async () => {
  const before = order("A-101").holds ?? 0, approval = randomUUID();
  const all = await Promise.all(Array.from({ length: 8 }, () => callSite("hold_order", HOLD, { approval }))); assert.ok(all.every(r => r.status === 200 || r.json.error.data.reason === "approval_in_progress"));
  const claims = { jti: randomUUID() }, same = await Promise.all(Array.from({ length: 8 }, () => callSite("hold_order", HOLD, { approval, claims })));
  assert.equal(same.filter(r => r.status !== 401).length, 1); assert.equal(order("A-101").holds, before + 1);
});

test("a token for another address, headers that contradict the body, a lifetime over 60 s, a body that is too large", async () => {
  assert.equal((await callSite("hold_order", HOLD, { claims: { htu: `${S}/mcp` } })).status, 401, "the public address counts, not the one of this machine");
  assert.equal((await callSite("hold_order", HOLD, { claims: { approval_id: "" } })).status, 401);
  assert.equal((await callSite("hold_order", HOLD, { headers: { "mcp-name": "cancel_order" } })).json.error.code, -32020);
  assert.equal((await callSite(undefined, undefined, { method: "tools/list", raw: "[]" })).status, 400);
  const bad = await callSite("hold_order", HOLD, { claims: { exp: Math.floor(now() / 1000) + 61, iat: Math.floor(now() / 1000) } }); assert.equal(bad.status, 401); assert.match(bad.headers.get("www-authenticate"), /^Bearer error="invalid_token"$/);
  assert.equal((await fetch(`${S}/mcp`)).status, 405);
  assert.equal((await fetch(`${S}/mcp`, { method: "POST", body: "x".repeat(70_000) }).catch(() => ({ status: 413 }))).status, 413);
});

test("keys: 1 hour at most, 503 when they cannot be read, endorsed ones followed, others suspend (8.3)", async () => {
  clock += 61 * 60_000; let asked = 0;
  fault = (req, body, forward) => { if (/jwks/.test(req.url)) { asked++; return answer(500, {}); } return forward(); };
  try { for (let n = 0; n < 3; n++) { const r = await callSite("hold_order", HOLD); assert.equal(r.status, 503); assert.ok(r.headers.get("retry-after")); } assert.equal(asked, 1, "not asked again at once"); } finally { fault = undefined; }
  clock += 11_000; assert.equal((await callSite("hold_order", HOLD)).status, 200);

  const old = saved().privateJwk; demo.provider.testing.rotateKey({ endorse: true }); clock += 11_000;
  const page = await (async () => { const h = await person.go(`${P}/`); return person.go(`${P}/instruct`, { form: { csrf: field(h.text, "csrf"), grant: /<option value="([^"]+)"/.exec(h.text)[1], instruction: "hold order A-101" } }); })();
  assert.match((await person.go(page.url, { form: { once: field(page.text, "once"), decision: "approve", assertion: key.get(options(page.text), P) } })).text, /now on hold/, "an unknown kid makes the site look again");
  assert.equal((await callSite("hold_order", HOLD, { signer: old })).status, 401, "a retired key signs nothing");

  // Somebody else's P-256 key under any kid: nothing leads to it.
  demo.provider.testing.rotateKey({ endorse: false }); clock += 61 * 60_000;
  assert.equal((await callSite("hold_order", HOLD, { signer: old })).status, 401);
  assert.equal((await connection()).suspended, "keys");
  await assert.rejects(dev.agents.send(account(), "x"), e => e.code === "reconnect");
  await connect(); assert.equal((await connection()).suspended, null);
});

test("an action that throws is never run again, a slow one goes on, and a person at the site settles what is left", async () => {
  const actions = [{ name: "odd", description: "For this test.", inputSchema: { type: "object", properties: { how: { type: "string" } }, additionalProperties: false }, async run({ how }) { runs++; if (how === "throw") throw new Error("the database went away"); if (how === "refuse") throw new ActionRefused("Not today."); if (how === "slow") await gate; return "ran"; } }];
  // A second instance of the site with other actions and the same store, as after a deployment.
  const { createSiteKit } = await import("../src/index.mjs"), { newKey } = await import("../src/jose.mjs");
  const kit = createSiteKit({ origin: SITE, name: "x", keys: { keys: [newKey()] }, store: dev.store, account: () => null, actions, now, patience: 100, onError: () => {}, development: true, local: { browserOrigin: S, origins: { "https://provider.test": `http://127.0.0.1:${proxy.address().port}` } } });
  const server = http.createServer((req, res) => kit.node(req, res)), was = S; await new Promise(done => server.listen(0, "127.0.0.1", done)); S = `http://localhost:${server.address().port}`;
  try {
    let approval = randomUUID(); const go = how => callSite("odd", { how }, { approval });
    assert.equal((await go("throw")).status, 500); assert.equal((await go("throw")).json.error.data.reason, "approval_in_progress"); assert.equal(runs, 1);
    assert.deepEqual(await kit.unsettled(), []); clock += 11 * 60_000;
    const [left] = await kit.unsettled(); assert.deepEqual([left.name, left.args], ["odd", { how: "throw" }]);
    assert.equal(await kit.settle(left.id, "It did run."), true); assert.equal((await go("throw")).json.result.content[0].text, "It did run."); assert.deepEqual(await kit.unsettled(), []); assert.equal(runs, 1);
    approval = randomUUID(); assert.deepEqual((await go("refuse")).json.result, { resultType: "complete", content: [{ type: "text", text: "Not today." }], isError: true });
    approval = randomUUID(); let open; gate = new Promise(done => { open = done; }); runs = 0;
    assert.equal((await go("slow")).status, 409); open(); await new Promise(done => setTimeout(done, 30)); assert.equal((await go("slow")).json.result.content[0].text, "ran"); assert.equal(runs, 1);
  } finally { S = was; server.closeAllConnections(); server.close(); }
});

test("tick renews what nobody used, and a connection that cannot be renewed stops taking calls after 30 days", async () => {
  assert.equal(await dev.agents.tick(), 0); clock += 8 * 24 * 3600_000; assert.equal(await dev.agents.tick(), 1); assert.equal(await dev.agents.tick(), 0);
  fault = () => null; clock += 31 * 24 * 3600_000;
  try { await dev.agents.tick(); } finally { fault = undefined; }
  assert.equal((await connection()).suspended, "stale"); assert.equal((await callSite("hold_order", HOLD)).status, 401);
});

test("the owner's revocation and the site's own disconnection both end everything", async () => {
  const signIn = async () => { const page = await person.go(demo.urls.provider + "/"); return page; };
  clock += 61_000; await signIn(); await connect(); assert.equal((await callSite("hold_order", HOLD)).status, 200);
  const h = await person.go(`${P}/`); await person.go(`${P}/grants/revoke`, { form: { csrf: field(h.text, "csrf"), grant: /name="grant" value="([^"]+)"/.exec(h.text)[1] } });
  await assert.rejects(dev.agents.send(account(), "still there?"), e => e.code === "reconnect"); assert.equal((await connection()).suspended, "ended"); assert.equal((await callSite("hold_order", HOLD)).status, 401);
  clock += 61_000; await connect(); assert.equal(demo.provider.testing.grants().length, 1);
  assert.equal((await post("/agent/disconnect", {}, { origin: "https://evil.example" })).status, 403); assert.ok(await connection());
  await post("/agent/disconnect"); assert.equal(await connection(), null); assert.equal(demo.provider.testing.grants().length, 0, "the grant ended at the provider too"); assert.equal((await callSite("hold_order", HOLD)).status, 401);
});

test("the same agent linked to another account leaves the first one", async () => {
  clock += 61_000; await connect(); const first = account(), before = person; assert.ok(await dev.agents.connection(first));
  const { id } = await dev.agents.send(first, "private to the first account");
  // Another shop account in another browser, the same agent and the same provider session.
  const two = browser(); await two.go(`${S}/`); const second = account(); assert.notEqual(first, second);
  const started = await two.go(`${S}/agent/connect`, { form: { handle: "alan@provider.test" }, headers: { stay: "1" } }), u = new URL(started.headers.location);
  const page = await before.go(`${P}${u.pathname}${u.search}`), done = await before.go(`${P}/consent`, { form: { tx: field(page.text, "tx"), decision: "approve", assertion: key.get(options(page.text), P) }, headers: { stay: "1" } });
  assert.match((await two.go(done.headers.location)).text, /Your agent: <b>@alan/);
  assert.equal(await dev.agents.connection(first), null); assert.ok(await dev.agents.connection(second));
  await assert.rejects(dev.agents.replies(second, id), /no such message/); await assert.rejects(dev.agents.send(first, "x"), e => e.code === "not_connected");
});

test("the provider starter kit: connect, write, and an approved action", { timeout: 60_000 }, async () => {
  const freePort = await new Promise(done => { const s = http.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });
  const provider = await startKitProvider({ port: 0, shopPort: freePort }), me = browser();
  const site = await startDev({ origin: "https://shop.test", port: freePort, providers: { "https://provider.test": provider.browserOrigin } });
  try {
    await me.submit(await me.go(`${provider.browserOrigin}/account/setup`), { change: { code: provider.code } });
    await me.go(`${site.browserOrigin}/`);
    const page = await me.go(`${site.browserOrigin}/agent/connect`, { form: { handle: KIT_HANDLE } }); assert.match(page.text, /Connect this site to your agent\?/, page.text.slice(-300));
    assert.match((await me.submit(page)).text, /Your agent: <b>@you@provider\.test/);
    const [who] = site.shop.accounts.keys(), { id } = await site.agents.send(who, "Hello"); assert.ok(id);
    let ask, tool; for (let n = 0; n < 200 && !tool; n++) { ask = await me.go(`${provider.browserOrigin}/ask`); tool = /value="([^"]+ hold_order)"/.exec(ask.text)?.[1]; if (!tool) await new Promise(done => setTimeout(done, 50)); }
    const proposal = await me.submit(ask, { change: { instruction: "Use hold_order for order A-101", tool, args: JSON.stringify(HOLD) } }); assert.match(proposal.text, /Approve this action\?/, proposal.text.slice(-300));
    assert.match((await me.submit(proposal)).text, /./);
    for (let n = 0; n < 100 && site.shop.accounts.get(who).orders[1].state !== "on hold"; n++) await new Promise(done => setTimeout(done, 50));
    assert.equal(site.shop.accounts.get(who).orders[1].holds, 1);
    assert.deepEqual(await site.agents.disconnect(who), { revoked: true });
  } finally { await site.close(); await provider.close(); }
});

// 6.6. The demo provider does not create accounts, so it is made to say it does, and the test turns the request
// into the ordinary one before the browser takes it there: everything the site sends and checks is its own.
test("a person without an agent chooses a provider and comes back connected", async () => {
  clock += 2 * 3600_000; // past the hour the list is kept
  await dev.agents.disconnect(account());
  const says = async (req, body, forward) => {
    const r = await forward();
    return req.url === "/.well-known/openid-configuration" ? answer(200, { ...JSON.parse(r.body), prompt_values_supported: ["create"] }) : r;
  };
  const sent = [], watch = (req, body, forward) => { if (req.url === "/token") sent.push(new URLSearchParams(body)); return says(req, body, forward); };
  const choose = () => post("/agent/connect", { provider: "https://provider.test" }, { headers: { stay: "1" } });
  const asUsual = started => {
    const u = new URL(started.headers.location);
    u.searchParams.delete("prompt"); u.searchParams.set("login_hint", "alan@provider.test"); u.searchParams.set("resource", inbox);
    return { headers: { location: u.href } };
  };
  const inbox = new URL((await begin()).headers.location).searchParams.get("resource");

  assert.match((await choose()).text, /does not offer to create an agent/, "it does not say create");
  assert.equal((await post("/agent/connect", { provider: "https://evil.example" })).status, 400, "not of the list");
  clock += 61_000; fault = watch;
  try {
    assert.deepEqual(await dev.agents.providers(), [{ name: "Demo agents", issuer: "https://provider.test" }]);
    assert.match((await home()).text, /<data value="https:\/\/provider\.test">Demo agents<\/data>/);
    const started = await choose(), q = new URL(started.headers.location).searchParams;
    assert.deepEqual([q.get("prompt"), q.get("resource"), q.get("login_hint"), q.get("scope")], ["create", null, null, "openid agent:inbox agent:act"]);
    const page = await allow(await consent(asUsual(started)));
    assert.match(page.text, /Your agent: <b>@alan@provider\.test<\/b>/);
    assert.equal(sent.at(-1).get("resource"), null, "no resource in the exchange");

    // an ID token that names an agent of somebody else's domain connects nothing
    await dev.agents.disconnect(account());
    const again = await consent(asUsual(await choose()));
    fault = async (req, body, forward) => {
      if (req.url !== "/token") return says(req, body, forward);
      const r = await forward(), t = JSON.parse(r.body), [h, c] = t.id_token.split(".").slice(0, 2).map(x => JSON.parse(Buffer.from(x, "base64url")));
      return answer(200, { ...t, id_token: signJwt(h, { ...c, agent_handle: "alan@elsewhere.test" }, saved().privateJwk) });
    };
    assert.match((await allow(again)).text, /does not match the provider you chose/);
    assert.equal(await connection(), null);
  } finally { fault = undefined; }
});
