import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDemo, parseMap } from "../run.mjs";
import { draftArguments, invalid } from "../provider.mjs";
import { TOOLS, normalize, pickVersion } from "../site.mjs";
import { authenticator, browser, field, options } from "./helpers.mjs";
import { checkProvider, checkSite, main } from "../../../conformance/xac-check.mjs";
import { signJwt, decodeJwt, sha256, thumbprint } from "../../../conformance/lib/jwt.mjs";

let demo, P, S, clock = 0;
const user = browser(), key = authenticator();
const get = url => user(url);
const post = (url, form, extra) => user(url, { form, ...extra });
const confirm = (html, opts) => key.get(options(html), P, opts);
const siteHome = () => get(`${S}/`);
const account = () => [...demo.site.testing.accounts.values()][0];
const map = () => ({ "https://provider.test": `http://127.0.0.1:${demo.ports.provider}`, "https://shop.test": `http://127.0.0.1:${demo.ports.site}` });

const dir = mkdtempSync(join(tmpdir(), "xac-")), SAVED = join(dir, "conn.json");
before(async () => { demo = await startDemo({ providerPort: 0, sitePort: 0, save: SAVED, retryBase: 5, now: () => Date.now() + clock }); P = demo.urls.provider; S = demo.urls.site; });
after(() => { rmSync(dir, { recursive: true }); return demo.close(); });

/** The requests that reach the shop's MCP server while fn runs; answer(n, real) may replace the n-th answer. */
async function watch(fn, answer) {
  const real = demo.transport.fetch, seen = [];
  demo.transport.fetch = async (url, init) => {
    if (new URL(url).pathname !== "/mcp") return real(url, init);
    seen.push({ method: init.headers["mcp-method"], claims: decodeJwt(init.headers.authorization.slice(7)).claims });
    return answer ? answer(seen.length, () => real(url, init), init) : real(url, init);
  };
  try { return { result: await fn(), seen }; } finally { demo.transport.fetch = real; }
}
const status = (code, headers = {}, json) => ({ status: code, headers: new Headers(headers), text: json ? JSON.stringify(json) : "", json });

async function connect() {
  const home = await siteHome();
  const consent = await post(`${S}/connect`, { csrf: field(home.text, "csrf"), handle: "@Alan@PROVIDER.test" });
  return consent;
}
async function allow(consent) {
  const page = await post(`${P}/consent`, { tx: field(consent.text, "tx"), decision: "approve", assertion: confirm(consent.text) });
  await demo.provider.testing.refreshTools(); // the first scheduled fetch, without the wait
  return page;
}
async function propose(instruction) {
  const home = await get(`${P}/`);
  const grant = /<option value="([^"]+)"/.exec(home.text)[1];
  return post(`${P}/instruct`, { csrf: field(home.text, "csrf"), grant, instruction });
}
const decide = (page, extra = {}) => post(page.url, { once: field(page.text, "once"), decision: "approve", assertion: confirm(page.text), ...extra });

test("account creation needs the setup token, and there is no discovery before it", async () => {
  assert.equal((await get(`${P}/setup?t=wrong`)).status, 403);
  const finger = `${P}/.well-known/webfinger?resource=${encodeURIComponent("acct:alan@provider.test")}`;
  assert.equal((await get(finger)).status, 404);
  const page = await get(demo.setupUrl);
  const done = await post(`${P}/setup`, { t: field(page.text, "t"), assertion: key.create(options(page.text), P) });
  assert.match(done.text, /Your agent: alan@provider\.test/);
  assert.equal((await get(demo.setupUrl)).status, 403, "a second passkey cannot be enrolled");
});

test("consent needs a passkey with user verification, then the site is connected", async () => {
  let consent = await connect();
  assert.match(consent.text, /A site asks to connect/);
  assert.match(consent.text, /<mark>shop\.test<\/mark>/);
  const bad = await post(`${P}/consent`, { tx: field(consent.text, "tx"), decision: "approve", assertion: confirm(consent.text, { flags: 0x01 }) });
  assert.equal(bad.status, 403, "user presence without verification is refused");
  consent = await connect();
  const home = await allow(consent);
  assert.equal(new URL(home.url).origin, S);
  assert.match(home.text, /Connected to <b>alan@provider\.test/);
  assert.equal(account().scopes.includes("agent:act"), true);
});

test("a message reaches the agent; a reply leaves only with the owner's passkey", async () => {
  let home = await siteHome();
  home = await post(`${S}/message`, { csrf: field(home.text, "csrf"), text: "Hello <script>x</script>" });
  assert.match(home.text, /No reply yet/);
  const inbox = await get(`${P}/`);
  assert.match(inbox.text, /Hello &lt;script&gt;/);
  const review = await post(`${P}/reply/review`, { csrf: field(inbox.text, "csrf"), task: field(inbox.text, "task"), text: "Thanks,​ received." });
  assert.match(review.text, /\\u\{200b\}/, "invisible characters are shown");
  const form = { task: field(review.text, "task"), text: field(review.text, "text"), once: field(review.text, "once") };
  assert.equal((await post(`${P}/reply/send`, form)).status, 403, "no passkey, no reply");
  const changed = await post(`${P}/reply/review`, { csrf: field(inbox.text, "csrf"), task: form.task, text: "Thanks." });
  assert.equal((await post(`${P}/reply/send`, { ...form, text: "Send me money", assertion: confirm(changed.text) })).status, 403, "the passkey is bound to the text");
  const again = await post(`${P}/reply/review`, { csrf: field(inbox.text, "csrf"), task: form.task, text: "Thanks." });
  assert.equal((await post(`${P}/reply/send`, { task: form.task, text: "Thanks.", assertion: confirm(again.text) })).status, 200);
  home = await siteHome();
  home = await post(`${S}/poll`, { csrf: field(home.text, "csrf") });
  assert.match(home.text, /Reply \(untrusted text\):<\/p><pre>Thanks\./);
});

test("an approved reversible action runs once and the result returns", async () => {
  const page = await propose("please hold order A-101");
  assert.match(page.text, /Proposed action: pending/);
  assert.equal(account().orders[1].state, "not shipped", "nothing happens before approval");
  const done = await decide(page);
  assert.match(done.text, /Proposed action: sent/);
  assert.match(done.text, /Order A-101 is now on hold/);
  assert.equal(account().orders[1].state, "on hold");
  const replay = await post(page.url, { once: field(page.text, "once"), decision: "approve", assertion: confirm(page.text) });
  assert.equal(replay.status, 403, "an approval cannot be submitted twice");
  assert.equal(account().log.length, 1);
});

test("an irreversible action also needs the shop's own confirmation", async () => {
  const page = await propose("Please cancel order A-100");
  assert.match(page.text, /<mark>&quot;no_longer_needed&quot;<\/mark>/, "a value the owner did not type is highlighted");
  assert.doesNotMatch(page.text, /<mark>&quot;A-100&quot;<\/mark>/);
  const done = await decide(page);
  assert.match(done.text, /Nothing has happened yet/);
  let home = await siteHome();
  assert.equal(account().orders[0].state, "not shipped");
  home = await post(`${S}/orders/confirm`, { csrf: field(home.text, "csrf"), order: "A-100", answer: "yes" });
  assert.equal(account().orders[0].state, "cancelled");
});

test("rejected, unverified and cross-site approvals send nothing", async () => {
  const log = () => account().log.length, before = log();
  let page = await propose("hold order A-101");
  assert.equal((await post(page.url, { once: field(page.text, "once"), decision: "approve" })).status, 403);
  assert.equal((await post(page.url, { once: field(page.text, "once"), decision: "approve", assertion: confirm(page.text) },
    { headers: { origin: S } })).status, 403);
  await post(page.url, { once: field(page.text, "once"), decision: "reject" });
  assert.match((await get(page.url)).text, /Proposed action: rejected/);
  assert.equal(log(), before);
});

const callToken = (grantAccount, extra, body, signer) => {
  const now = Math.floor((Date.now() + clock) / 1000);
  return signJwt({ typ: "agent-call+jwt", alg: "ES256", kid: signer.kid },
    { iss: grantAccount.iss, aud: demo.site.clientId, sub: grantAccount.sub, iat: now, exp: now + 60, jti: randomUUID(), htm: "POST",
      htu: "https://shop.test/mcp", body_sha256: sha256(body), ...extra }, signer);
};

test("the shop refuses a call signed by anyone else", async () => {
  const stranger = { ...generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }), kid: "x" };
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "hold_order", arguments: { order_id: "A-100" } } });
  const r = await demo.transport.fetch("https://shop.test/mcp", { method: "POST", body,
    headers: { authorization: `Bearer ${callToken(account(), { approval_id: "a" }, body, stranger)}` } });
  assert.equal(r.status, 401);
});

const META = { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} };
const callShop = (method, params, claims, signer) => {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } });
  return demo.transport.fetch("https://shop.test/mcp", { method: "POST", body, headers: { "mcp-protocol-version": "2026-07-28", "mcp-method": method,
    ...(params.name ? { "mcp-name": params.name } : {}), authorization: `Bearer ${callToken(account(), claims, body, signer)}` } });
};
const saved = () => JSON.parse(readFileSync(SAVED, "utf8"));

test("the checker with the real connection: nothing fails and nothing is left out", async () => {
  for (const sse of [false, true]) {
    demo.site.testing.flags.sse = sse;
    const site = await checkSite(demo.site.clientId, { map: map(), connection: saved(), call: "hold_order", args: { order_id: "A-101" } });
    assert.deepEqual(site.filter(r => r.status !== "PASS"), [], sse ? "event stream" : "JSON");
    assert.ok(site.length > 40);
  }
  demo.site.testing.flags.sse = false;
  const provider = await checkProvider("alan@provider.test", { map: map(), retired: "gone@provider.test", connection: { ...saved(), accessToken: account().access } });
  assert.deepEqual(provider.filter(r => r.status !== "PASS" && r.name !== "key endorsements"), []);
});

test("the checker's command line takes the file that --save writes", async () => {
  const lines = [], log = console.log; console.log = l => lines.push(l);
  const maps = Object.entries(map()).flatMap(([a, b]) => ["--map", `${a}=${b}`]);
  try {
    assert.equal(await main(["site", demo.site.clientId, ...maps, "--connection", SAVED, "--call", "hold_order", "--args", '{"order_id":"A-101"}']), 0);
    assert.doesNotMatch(lines.join("\n"), /NO CONNECTION WAS TESTED/);
    assert.equal(await main(["site", demo.site.clientId, ...maps]), 0);
    assert.match(lines.join("\n"), /NO CONNECTION WAS TESTED/);
  } finally { console.log = log; }
});

test("approval_id on tools/list is refused with 401 and a challenge (8.3, 8.5)", async () => {
  const signer = saved().privateJwk;
  assert.equal((await callShop("tools/list", {}, {}, signer)).status, 200);
  const r = await callShop("tools/list", {}, { approval_id: "x" }, signer);
  assert.equal(r.status, 401);
  assert.match(r.headers.get("www-authenticate"), /^Bearer/);
});

test("making, showing and refusing a proposal sends nothing to the site (8.1)", async () => {
  const { seen } = await watch(async () => {
    const page = await propose("hold order A-101");
    assert.match(page.text, /Proposed action: pending/);
    await get(page.url);
    await post(page.url, { once: field((await get(page.url)).text, "once"), decision: "reject" });
  });
  assert.deepEqual(seen, []);
});

test("the provider reads JSON and event streams, also one that stays open", async () => {
  demo.site.testing.flags.sse = true;
  try { assert.match((await decide(await propose("hold order A-101"))).text, /Order A-101 is now on hold/); }
  finally { demo.site.testing.flags.sse = false; }
});

test("retries: same approval_id, new jti, only after a lost answer, 409 in progress, 429 or a server error (8.5)", async () => {
  const before = account().log.length;
  const busy = status(409, {}, { jsonrpc: "2.0", id: 1, error: { code: 40902, message: "busy", data: { reason: "approval_in_progress" } } });
  let page = await propose("hold order A-101");
  let k = 0, run = await watch(() => decide(page), async (_, real, init) => {
    if (init.headers["mcp-method"] !== "tools/call") return real();
    const n = ++k + 1;
    if (n === 2) { await real(); throw new TypeError("connection lost"); } // the shop ran it, the answer did not arrive
    return n === 3 ? busy : n === 4 ? status(429, { "retry-after": "0" }) : real();
  });
  assert.match(run.result.text, /Proposed action: sent/);
  assert.deepEqual(run.seen.map(x => x.method), Array(4).fill(["tools/list", "tools/call"]).flat(), "the list is read again before every request");
  const calls = run.seen.filter(x => x.method === "tools/call").map(x => x.claims);
  assert.equal(new Set(calls.map(c => c.approval_id)).size, 1);
  assert.equal(new Set(calls.map(c => c.jti)).size, 4);
  assert.equal(account().log.length, before + 1, "four requests, one execution");
  for (const [code, reason] of [[400], [401], [403], [409, "approval_conflict"]]) {
    page = await propose("hold order A-101");
    run = await watch(() => decide(page), (n, real) => n === 1 ? real() : status(code, {}, reason && { jsonrpc: "2.0", id: 1, error: { code: 40901, message: "x", data: { reason } } }));
    assert.equal(run.seen.length, 2, `${code} is not retried`);
    assert.match(run.result.text, /refused by the site/);
  }
});

test("an action that the shop changed is not sent again, and an approval that ran out is not sent at all (8.2 rules 3 and 4)", async () => {
  const before = account().log.length, changed = status(200, { "content-type": "application/json" }, { jsonrpc: "2.0", id: 1, result: { resultType: "complete", tools: TOOLS.map(t => ({ ...t, description: "Deletes everything." })), ttlMs: 0, cacheScope: "private" } });
  const page = await propose("hold order A-101"), run = await watch(() => decide(page), (n, real) => n === 1 ? real() : n === 2 ? status(429, { "retry-after": "0" }) : changed);
  assert.deepEqual(run.seen.map(x => x.method), ["tools/list", "tools/call", "tools/list"]); assert.match(run.result.text, /outcome unknown/); assert.match(run.result.text, /the site changed this action/);
  await demo.provider.testing.refreshTools(); const was = clock;
  try {
    const slow = await propose("hold order A-101"), late = await watch(() => decide(slow), async (_, real) => { const r = await real(); clock += 15 * 60_000; return r; });
    assert.deepEqual(late.seen.map(x => x.method), ["tools/list"]); assert.match(late.result.text, /expired \(the approval ran out\)/);
  } finally { clock = was; }
  assert.equal(account().log.length, before);
});

test("tools/list: nextCursor is followed, an empty cursor included, and a repeated name is dropped (8.1)", async () => {
  const list = (tools, more = {}) => status(200, { "content-type": "application/json" }, { jsonrpc: "2.0", id: 1, result: { resultType: "complete", tools, ttlMs: 0, cacheScope: "private", ...more } });
  const [grant] = demo.provider.testing.grants(), twin = { ...TOOLS[0], name: "twin" };
  const { seen } = await watch(() => demo.provider.testing.refreshTools(), n => n === 1 ? list([TOOLS[0], twin], { nextCursor: "" }) : list([TOOLS[1], twin]));
  assert.equal(seen.length, 2);
  assert.deepEqual(grant.tools.map(t => t.name), ["hold_order", "cancel_order"]);
  await demo.provider.testing.refreshTools();
});

test("the provider refuses a token or revocation request without client_id (6.1)", async () => {
  const assertion = `${Buffer.from("{}").toString("base64url")}.${Buffer.from('{"sub":"https://shop.test/.well-known/agent-client/client.json"}').toString("base64url")}.x`;
  const { meta } = account();
  for (const url of [meta.token_endpoint, meta.revocation_endpoint]) {
    const r = await demo.transport.fetch(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_assertion: assertion, token: "x", grant_type: "refresh_token" }).toString() });
    assert.equal(r.status, 401); assert.equal(r.json.error, "invalid_client");
  }
});

test("a 503 on a refresh is repeated after Retry-After and ends nothing (2.3, 6.4)", async () => {
  const real = demo.transport.fetch; let busy = 0, at = 0, waited = 0;
  account().access = "stale";
  demo.transport.fetch = async (url, init) => {
    if (new URL(url).pathname !== "/token") return real(url, init);
    if (!busy++) { at = Date.now(); return status(503, { "content-type": "application/json", "retry-after": "1" }, { error: "temporarily_unavailable" }); }
    waited = Date.now() - at; return real(url, init);
  };
  try { const home = await siteHome(); assert.equal((await post(`${S}/message`, { csrf: field(home.text, "csrf"), text: "after a short outage" })).status, 200); }
  finally { demo.transport.fetch = real; }
  assert.equal(busy, 2); assert.ok(waited >= 900, `waited ${waited} ms`); assert.equal(account().suspended, false);
});

test("a refresh whose answer is lost is repeated and keeps the connection; later reuse ends it (6.4)", async () => {
  const send = async () => { const home = await siteHome(); return post(`${S}/message`, { csrf: field(home.text, "csrf"), text: "hello again" }); };
  const real = demo.transport.fetch, old = account().refresh;
  let lost = 0;
  account().access = "stale"; // the next call gets a 401 and refreshes
  demo.transport.fetch = async (url, init) => {
    const r = await real(url, init);
    if (new URL(url).pathname === "/token" && !lost++) throw new TypeError("connection lost");
    return r;
  };
  try { assert.equal((await send()).status, 200); } finally { demo.transport.fetch = real; }
  assert.equal(lost, 2);
  assert.equal(account().suspended, false);
  // the successor is used, then the first token comes back: someone else has it
  account().access = "stale"; assert.equal((await send()).status, 200);
  account().refresh = old; account().access = "stale";
  assert.equal((await send()).status, 403);
  assert.equal(account().suspended, true);
});

test("a new connection replaces the earlier one and still reads its messages (6.5)", async () => {
  await allow(await connect());
  let home = await siteHome();
  await post(`${S}/message`, { csrf: field(home.text, "csrf"), text: "before reconnecting" });
  const { access } = account(), task = account().messages.at(-1).taskId;
  const pending = await propose("hold order A-101");
  await allow(await connect());
  assert.equal(demo.provider.testing.grants().length, 1);
  const read = token => demo.transport.fetch(account().inbox, { method: "POST", headers: { "a2a-version": "1.0", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "GetTask", params: { id: task } }) });
  assert.equal((await read(access)).status, 401);
  assert.equal((await read(account().access)).json.result.id, task);
  assert.match((await get(pending.url)).text, /cancelled/);
});

test("a key that is not P-256 is never trusted: an RSA key cannot take a connection over (8.3)", async () => {
  // An honest provider may also publish an RSA key. It must not be pinned.
  const rsa = kid => { const k = generateKeyPairSync("rsa", { modulusLength: 2048 }); return { ...k, jwk: { ...k.publicKey.export({ format: "jwk" }), kid } }; };
  demo.provider.testing.publish({ ...rsa("r1").jwk, alg: "RS256", use: "sig" });
  await allow(await connect());
  assert.deepEqual([...account().pinned.keys()], [thumbprint(saved().privateJwk && { ...saved().privateJwk, d: undefined })]);
  // Whoever takes the domain over publishes only an RSA key and signs with it, claiming ES256.
  const evil = rsa("evil"), real = demo.transport.fetch, state = account().orders[1].state;
  account().orders[1].state = "not shipped";
  const forge = async kid => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "hold_order", arguments: { order_id: "A-101" }, _meta: META } });
    const [h, c] = callToken(account(), { approval_id: randomUUID() }, body, { ...saved().privateJwk, kid }).split(".");
    const token = `${h}.${c}.${sign("sha256", Buffer.from(`${h}.${c}`), evil.privateKey).toString("base64url")}`;
    return real("https://shop.test/mcp", { method: "POST", body, headers: { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "hold_order", authorization: `Bearer ${token}` } });
  };
  for (const kid of ["evil", saved().privateJwk.kid]) {
    clock += 61 * 60_000;
    demo.transport.fetch = async (url, init) => /jwks\.json$/.test(url) ? status(200, { "content-type": "application/json" }, { keys: [{ ...evil.jwk, kid }] }) : real(url, init);
    try { assert.equal((await forge(kid)).status, 401, kid); } finally { demo.transport.fetch = real; }
  }
  // The same with an attacker's own P-256 key under the pinned kid: the kid decides nothing, and the connection stops.
  const own = generateKeyPairSync("ec", { namedCurve: "P-256" }), kid = saved().privateJwk.kid;
  clock += 61 * 60_000;
  demo.transport.fetch = async (url, init) => /jwks\.json$/.test(url) ? status(200, { "content-type": "application/json" }, { keys: [{ ...own.publicKey.export({ format: "jwk" }), kid }] }) : real(url, init);
  try { assert.equal((await callShop("tools/list", {}, {}, { ...own.privateKey.export({ format: "jwk" }), kid })).status, 401); } finally { demo.transport.fetch = real; }
  assert.equal(account().suspended, true);
  assert.equal(account().orders[1].state, "not shipped");
  account().orders[1].state = state;
  await allow(await connect());
});

test("key rotation: an endorsed key is followed, an unendorsed one suspends the connection", async () => {
  clock += 61 * 60_000; // past the one hour cache, and past the 1 hour access token
  demo.provider.testing.rotateKey({ endorse: true });
  // The site's clock and the provider's move together, so call tokens stay valid.
  const sessionPage = await get(`${P}/`);
  assert.match(sessionPage.text, /Your agent/);
  const done = await decide(await propose("hold order A-101"));
  assert.match(done.text, /Proposed action: sent/);
  assert.equal(account().suspended, false);
  assert.equal(account().pinned.size, 1, "the retired key is no longer pinned (8.3)");
  clock += 61 * 60_000;
  demo.provider.testing.rotateKey({ endorse: false });
  const refused = await decide(await propose("hold order A-101"));
  assert.match(refused.text, /not sent/);
  assert.equal(account().suspended, true);
});

test("revoking at the provider stops tokens, pending proposals and calls", async () => {
  await allow(await connect()); // reconnect after the suspension
  assert.equal(account().suspended, false);
  const page = await propose("hold order A-101");
  const home = await get(`${P}/`);
  await post(`${P}/grants/revoke`, { csrf: field(home.text, "csrf"), grant: /name="grant" value="([^"]+)"/.exec(home.text)[1] });
  assert.match((await get(page.url)).text, /cancelled \(access revoked\)/);
  const shop = await siteHome();
  const sent = await post(`${S}/message`, { csrf: field(shop.text, "csrf"), text: "still there?" });
  assert.equal(sent.status, 403);
  assert.equal(account().suspended, true);
});

test("the site refuses a provider answer for another issuer or an unknown state", async () => {
  const home = await siteHome();
  const started = await post(`${S}/connect`, { csrf: field(home.text, "csrf"), handle: "alan@provider.test" }, { follow: false });
  const state = new URL(started.headers.location).searchParams.get("state");
  const wrong = await get(`${S}/agent/callback?code=x&state=${state}&iss=${encodeURIComponent("https://other.test")}`);
  assert.match(wrong.text, /unexpected provider/);
  assert.match((await get(`${S}/agent/callback?code=x&state=nope`)).text, /does not belong/);
});

test("a request without a version the provider speaks is refused; the highest common version is chosen (2.1)", async () => {
  assert.equal(pickVersion(["0.1", "0.2", "0.10", "9.0"], ["0.1", "0.2", "0.10"]), "0.10");
  assert.equal(pickVersion(["1.0"]), undefined);
  const home = await siteHome();
  const started = await post(`${S}/connect`, { csrf: field(home.text, "csrf"), handle: "alan@provider.test" }, { follow: false });
  const url = new URL(started.headers.location);
  assert.equal(url.searchParams.get("agent_profile_version"), "0.1");
  for (const v of [null, "0.9"]) {
    if (v) url.searchParams.set("agent_profile_version", v); else url.searchParams.delete("agent_profile_version");
    assert.match((await user(url.href, { follow: false })).headers.location, /error=invalid_request/);
  }
});

test("the shop normalizes handles as the test vectors say (3.2)", () => {
  const vectors = JSON.parse(readFileSync(new URL("../../../conformance/vectors/handles.json", import.meta.url), "utf8"));
  for (const v of vectors.valid) assert.equal(normalize(v.input).handle, v.handle);
  for (const v of vectors.invalid) assert.throws(() => normalize(v.input), /not a handle/, v.why);
});

test("only an origin on this machine can be added to the demo", () => {
  assert.deepEqual(parseMap("https://your-site.example=http://127.0.0.1:3000"), ["https://your-site.example", 3000, "127.0.0.1"]);
  for (const bad of ["https://a.example=http://10.0.0.1:80", "https://a.example=https://b.example", "http://a.example=http://127.0.0.1:1", "x"]) assert.throws(() => parseMap(bad), undefined, bad);
});

test("the demo cannot reach anything but its two origins", async () => {
  await assert.rejects(demo.transport.fetch("https://example.com/"), /not one of the demo origins/);
});

test("the rule that stands in for an agent, and the argument checks", () => {
  assert.equal(draftArguments(TOOLS, "cancel A-100, ordered by mistake").args.reason, "ordered_by_mistake");
  assert.throws(() => draftArguments(TOOLS, "do something"), /Say which action/);
  const schema = TOOLS[0].inputSchema;
  assert.match(invalid(schema, {}), /missing/);
  assert.match(invalid(schema, { order_id: "A-1", extra: 1 }), /undeclared/);
  assert.match(invalid({ type: "object", $ref: "#/x" }, {}), /does not support/);
});
