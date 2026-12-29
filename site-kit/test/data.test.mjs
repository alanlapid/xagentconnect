// The data for one task (proposal 0008): the two kits against each other over HTTP, without the checker, and what an attacker
// would try. The threats are in provider-kit/DATA-THREATS.md, and the names of the tests stand there.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createMemoryStore, createSiteKit } from "../src/index.mjs";
import { decodeJwt, random, signJwt } from "../src/jose.mjs";
import { newKey } from "../src/jose.mjs";
import * as kit from "../../provider-kit/src/index.mjs";
import { newKey as providerKey } from "../../provider-kit/src/keys.mjs";
import { seal, unseal } from "../../provider-kit/src/data.mjs";
import { passkey, unescape } from "../../provider-kit/test/person.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { schemas } from "../../conformance/test/v03-reader.mjs";
import { CLIENT, HANDLE, ISSUER, MINUTE, SITE, world } from "./world.mjs";

const POLICY = `${SITE}/privacy`, URN = "urn:ietf:params:oauth:request_uri:";
const ITEMS = [{ name: "name", type: "text", label: "Name", purpose: "To put on the parcel" }, { name: "postal-code", type: "text", label: "Postcode", purpose: "To deliver it" }, { name: "tel", type: "tel", label: "Phone", purpose: "For the courier to call", required: false }];
const ORDER = { task: "Send your order", items: ITEMS, form: "/checkout/address", after: "/checkout/pay" };
const VALUES = { f0: "full", v0: "Alex Rivera", f1: "full", v1: "SW1A 2AA", f2: "", v2: "" };

/** Both kits with 0008 on. */
async function shop({ items = ITEMS, more = {}, provider = { data: true }, site = { data: true }, siteMore = {}, providerMore = {} } = {}) {
  const got = [], w = await world({ provider, site, providerMore, siteMore: site.data ? { policyUri: POLICY, dataRequests: { order: { ...ORDER, items, ...more } }, onData: x => { got.push(x); }, transaction: req => req.headers["x-cart"] ?? null, ...siteMore } : siteMore });
  w.got = got;
  w.begin = async ({ account = "me", form = { handle: HANDLE, data: "order" }, headers = {} } = {}) => { const r = await fetch(`${w.siteAt}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin: SITE, "x-account": account, "x-cart": "cart-7", "content-type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(form) }); return { status: r.status, url: r.headers.get("location"), cookie: r.headers.get("set-cookie")?.split(";")[0], text: await r.text() }; };
  w.fill = (html, values, session = "one") => w.go("/connections/consent/data", { session, form: { request: w.fields(html).request, ...values } });
  w.consent = html => { const f = [...html.matchAll(/<form method="post" action="\/connections\/consent">.*?<\/form>/gs)][0][0], x = w.signed(f); return x; };
  w.press = (html, change = {}, session = "one") => w.go("/connections/consent", { session, form: { ...w.consent(html), ...change } });
  w.back = async (s, to, account = "me") => { const r = await fetch(`${w.siteAt}/agent/callback${new URL(to).search}`, { redirect: "manual", headers: { cookie: s.cookie, "x-account": account } }); return { status: r.status, location: r.headers.get("location"), text: await r.text() }; };
  /** The whole way with these values. */
  w.order = async (values = VALUES, options) => { const s = await w.begin(options), edit = await w.go(s.url), review = await w.fill(edit.html, values), done = await w.press(review.html); return { s, edit, review, done, end: await w.back(s, done.location, options?.account) }; };
  // The site by hand, for what the site kit would never do.
  w.client = async (key = w.siteKey) => { const t = Math.floor(w.now() / 1000); return { client_id: CLIENT, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: await signJwt(key, "client-authentication+jwt", { iss: CLIENT, sub: CLIENT, aud: ISSUER, jti: randomUUID(), iat: t, exp: t + 60 }) }; };
  w.verifier = random(); w.asking = (more = {}) => ({ client_id: CLIENT, response_type: "code", redirect_uri: `${SITE}/agent/callback`, scope: "openid agent:inbox", resource: `${ISSUER}/agents/${HANDLE}/a2a`, login_hint: HANDLE, agent_profile_version: "0.1", state: "s", nonce: "n", code_challenge: createHash("sha256").update(w.verifier).digest("base64url"), code_challenge_method: "S256", ...more });
  w.details = (items = ITEMS, more = {}) => JSON.stringify([{ type: "agent_data_request", version: "1", task: "Send your order", items, ...more }]);
  w.post = async (path, form) => { const r = await w.provider.fetch(new Request(ISSUER + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) }), { ip: "192.0.2.1" }); return { status: r.status, json: JSON.parse(await r.text() || "null") }; };
  w.push = async (more = {}, client) => w.post("/par", { ...w.asking({ authorization_details: w.details(), ...more }), ...(client ?? await w.client()) });
  w.open = uri => `/authorize?${new URLSearchParams({ client_id: CLIENT, request_uri: uri })}`;
  return w;
}
/** Everything that a store holds, as text. */
function watched() { const all = []; const wrap = s => ({ ...s, create: (...a) => { all.push(JSON.stringify(a)); return s.create(...a); }, replace: (...a) => { all.push(JSON.stringify(a)); return s.replace(...a); }, count: (...a) => { all.push(JSON.stringify(a)); return s.count(...a); } }); return { all, wrap }; }
const withKey = async options => { const key = newKey(), w = await shop({ ...options, siteMore: { keys: { keys: [key] }, ...options?.siteMore } }); w.siteKey = key; return w; };

test("off: neither side changes, and nothing is asked", async t => {
  const w = await withKey({ provider: {}, site: {} }); t.after(w.close);
  assert.deepEqual(Object.keys(w.provider.metadata()).filter(k => /details|pushed/.test(k)), []); assert.equal((await w.go("/par", { form: {} })).status, 404);
  const s = await w.begin(), u = new URL(s.url); assert.equal(u.searchParams.has("authorization_details"), false); assert.equal(u.searchParams.has("request_uri"), false); assert.ok(!w.toProvider.some(x => x.path === "/par"));
  // A request of the type is ignored, as in v0.1, and an address of a pushed one is refused as before.
  const page = await w.go(`/authorize?${new URLSearchParams(w.asking({ authorization_details: w.details() }))}`); assert.match(page.html, /Connect with passkey/); assert.doesNotMatch(page.html, /Postcode/);
  assert.match((await w.go(`/authorize?${new URLSearchParams(w.asking({ request_uri: `${URN}x` }))}`)).location, /error=request_uri_not_supported/);
  assert.equal((await w.go("/connections/data")).status, 404);
  for (const k of ["policyUri", "dataRequests", "onData", "transaction"]) assert.throws(() => createSiteKit({ origin: SITE, name: "Shop", [k]: "x" }), new RegExp(`${k}: it goes with experimental\\.data`));
});

test("one approval connects and hands over the items, from server to server", async t => {
  const seen = watched(), errors = [], w = await world({ provider: { data: true }, site: { data: true }, store: seen.wrap, siteMore: { policyUri: POLICY, dataRequests: { order: ORDER }, onData: x => { got.push(x); }, transaction: req => req.headers["x-cart"] ?? null } }), got = []; t.after(w.close);
  const answers = []; w.siteFetch = async (u, init) => { if (u.pathname !== "/token") return; const r = await w.provider.fetch(new Request(ISSUER + u.pathname, { method: "POST", headers: init.headers, body: init.body })), text = await r.text(); answers.push(JSON.parse(text)); return { status: r.status, headers: r.headers, text, json: JSON.parse(text), size: text.length }; };
  assert.deepEqual(validate(schemas["data-provider-members"], w.provider.metadata()), []);
  const s = await fetch(`${w.siteAt}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin: SITE, "x-account": "me", "x-cart": "cart-7", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle: HANDLE, data: "order" }) }), url = new URL(s.headers.get("location"));
  assert.deepEqual([...url.searchParams.keys()], ["client_id", "request_uri"]);
  const edit = await w.go(url.href); assert.match(edit.html, /Send your order/); assert.match(edit.html, /To put on the parcel/); assert.match(edit.html, new RegExp(`href="${POLICY}"[^>]*noreferrer`)); assert.ok(edit.html.indexOf(HANDLE) < edit.html.indexOf("Postcode"), "which account, before any value");
  assert.doesNotMatch(edit.html, /data-passkey/); // required on, optional off
  assert.deepEqual([...edit.html.matchAll(/name="(f\d)" value="(\w*)" checked/g)].map(m => m[1] + m[2]), ["f0full", "f1full", "f2"]);
  const review = await w.go("/connections/consent/data", { form: { ...w.fields(edit.html), ...VALUES, v2: "+34 600 000 000" } }); // typed, and left off
  assert.match(review.html, /Alex Rivera/); assert.match(review.html, /SW1A 2AA/); assert.doesNotMatch(review.html, /600 000/); assert.match(review.html, /You do not give: Telephone/); assert.match(review.html, /can recognise you/);
  const done = await w.go("/connections/consent", { form: w.signed(review.html) }), back = await fetch(`${w.siteAt}/agent/callback${new URL(done.location).search}`, { redirect: "manual", headers: { cookie: s.headers.get("set-cookie").split(";")[0], "x-account": "me" } });
  assert.equal(back.headers.get("location"), "/checkout/pay"); assert.equal(got.length, 1);
  assert.deepEqual([got[0].account, got[0].handle, got[0].request, got[0].transaction, JSON.parse(JSON.stringify(got[0].data))], ["me", HANDLE, "order", "cart-7", { name: { form: "full", value: "Alex Rivera" }, "postal-code": { form: "full", value: "SW1A 2AA" } }]);
  // The values are in that one answer, and nowhere else.
  assert.deepEqual(validate(schemas["data-answer"], answers[0].authorization_details), []); const { claims } = decodeJwt(answers[0].id_token);
  const places = [done.location, url.href, JSON.stringify(claims), answers[0].access_token, ...seen.all, ...w.errors, ...w.siteErrors, ...errors]; for (const v of ["Alex", "Rivera", "SW1A", "600 000"]) assert.ok(!places.some(p => p.includes(v)), v);
  // A refresh has none.
  const held = (await w.siteStore.due("connection", Number.MAX_SAFE_INTEGER, 1))[0]; assert.doesNotMatch(JSON.stringify(held), /Alex|SW1A/); w.skip(8 * 24 * 60 * MINUTE); await w.shop.tick(); assert.equal(answers.length, 2); assert.equal(answers[1].authorization_details, undefined);
  // The person sees what went where, without the values. Nothing was kept.
  const mine = (await w.go("/connections/data")).html; assert.match(mine, /Full name<br>Postcode/); assert.doesNotMatch(mine, /Alex|SW1A/); assert.match((await w.go("/connections/")).html, /href="\/connections\/data"/);
});

test("the request comes from the site itself: nothing in the browser asks, adds or changes", async t => {
  const w = await withKey(); t.after(w.close); await w.begin();
  const front = await w.go(`/authorize?${new URLSearchParams(w.asking({ authorization_details: w.details() }))}`); assert.match(front.location, /error=invalid_authorization_details/); assert.doesNotMatch(front.location, /code=/);
  const { status, json } = await w.push(); assert.equal(status, 201); assert.ok(json.request_uri.startsWith(URN) && json.expires_in === 600);
  // What somebody adds to the address does not count.
  const page = await w.go(`${w.open(json.request_uri)}&${new URLSearchParams({ authorization_details: w.details([{ ...ITEMS[0], name: "bday", label: "Birthday" }]), scope: "openid agent:inbox agent:act", redirect_uri: "https://evil.example/", state: "other" })}`);
  assert.match(page.html, /Postcode/); assert.doesNotMatch(page.html, /Birth|evil/); const review = await w.fill(page.html, VALUES), done = await w.press(review.html); assert.match(done.location, new RegExp(`^${SITE}/agent/callback\\?`)); assert.equal(new URL(done.location).searchParams.get("state"), "s");
  // Good for one answer.
  assert.equal((await w.go(w.open(json.request_uri))).status, 400);
  for (const bad of [w.open(`${URN}nothing`), `/authorize?${new URLSearchParams({ client_id: "https://other.example/.well-known/agent-client/client.json", request_uri: (await w.push()).json.request_uri })}`]) assert.equal((await w.go(bad)).status, 400);
  const old = (await w.push()).json.request_uri; w.skip(11 * MINUTE); assert.equal((await w.go(w.open(old))).status, 400);
  // Opened in time, and filled in slowly.
  const slow = await w.go(w.open((await w.push()).json.request_uri)); w.skip(6 * MINUTE); const full = await w.fill(slow.html, VALUES); w.skip(6 * MINUTE); assert.equal((await w.press(full.html)).status, 403); /* a challenge lasts 5 minutes */ assert.match((await w.press((await w.fill(slow.html, VALUES)).html)).location, /code=/);
});

test("two pages of one pushed request give one code", async t => {
  const w = await withKey(); t.after(w.close); await w.begin(); const uri = (await w.push()).json.request_uri, pages = []; for (let n = 0; n < 2; n++) pages.push(await w.fill((await w.go(w.open(uri))).html, VALUES));
  const done = await Promise.all(pages.map(p => w.press(p.html))); assert.deepEqual(done.map(r => r.status).sort(), [303, 403]);
});

test("only the site can push: a stranger, a public client, another key or a used assertion cannot", async t => {
  const w = await withKey(); t.after(w.close); await w.begin(); const bare = { client_id: CLIENT };
  assert.equal((await w.push({}, bare)).status, 401); assert.equal((await w.push({}, await w.client(newKey()))).status, 401);
  const used = await w.client(); assert.equal((await w.push({}, used)).status, 201); assert.equal((await w.push({}, used)).status, 401);
  w.fault = (to, init, r) => to.endsWith("client.json") ? { ...r, text: "", json: { ...r.json, token_endpoint_auth_methods_supported: ["none"], jwks_uri: undefined } } : undefined; w.skip(11 * MINUTE);
  assert.equal((await w.push({}, bare)).status, 401); assert.equal((await w.push()).status, 401);
});

test("a stranger cannot make the provider fetch without end", async t => {
  const w = await withKey({ providerMore: { fetch: async () => { fetched++; throw new Error("away"); } } }); t.after(w.close); let fetched = 0, last;
  for (let n = 0; n < 60; n++) { const id = `https://s${n}.example/.well-known/agent-client/client.json`; last = await w.post("/par", { ...w.asking(), ...await w.client(), client_id: id }); }
  assert.ok(fetched > 0 && fetched <= 30, `${fetched}`); assert.equal(last.status, 429);
});

test("a request that breaks a rule is refused whole", async t => {
  const w = await withKey(); t.after(w.close); await w.begin();
  const item = more => [ITEMS[0], { ...ITEMS[1], ...more }], bad = [w.details(item({ name: "cc-number" })), w.details(item({ name: "one-time-code" })), w.details(item({ label: "Your password" })), w.details(item({ label: "Número de tarjeta" })), w.details(item({ purpose: "Your verification code" })), w.details(item({ label: "CVV" })), w.details(item({ label: "Post\u202ecode" })), w.details(ITEMS, { extra: 1 }), "[", "null", w.details().replace('"version":"1"', '"version":"2","version":"1"')];
  for (const authorization_details of bad) assert.deepEqual(await w.push({ authorization_details }), { status: 400, json: { error: "invalid_authorization_details" } }, authorization_details);
  for (const label of ["Loyalty card number", "Pin code of your area"]) assert.equal((await w.push({ authorization_details: w.details(item({ label })) })).status, 201, label);
  assert.equal((await w.push({ redirect_uri: "https://evil.example/" })).json.error, "invalid_request"); assert.equal((await w.push({ request_uri: "x" })).json.error, "request_uri_not_supported"); assert.equal((await w.push({ scope: "openid" })).json.error, "invalid_scope");
  // A privacy notice, or nothing.
  for (const policy_uri of [undefined, "http://shop.example/privacy", "https://shop.example\\@evil.test/", 5]) { w.skip(11 * MINUTE); w.fault = (to, init, r) => to.endsWith("client.json") ? { ...r, json: { ...r.json, policy_uri } } : undefined; assert.equal((await w.push()).json.error, "invalid_authorization_details", String(policy_uri)); }
});

test("the passkey stands for the values that were on screen", async t => {
  const w = await withKey(); t.after(w.close); const s = await w.begin(), edit = await w.go(s.url);
  // Without the second screen there is nothing to approve.
  assert.equal((await w.go("/connections/consent", { form: { request: w.fields(edit.html).request, decision: "approve", assertion: "{}" } })).status, 403);
  const first = await w.fill(edit.html, VALUES), later = await w.fill(edit.html, { ...VALUES, v0: "Somebody Else" });
  const one = w.consent(first.html), two = w.consent(later.html);
  assert.equal((await w.go("/connections/consent", { form: one })).status, 403); // changed in another tab meanwhile
  assert.equal((await w.go("/connections/consent", { form: { ...two, open: one.open } })).status, 403); assert.deepEqual(w.got, []);
  // The passkey was used on the first values, and what is sent is the page of the second.
  const third = w.consent((await w.fill(edit.html, VALUES)).html), last = w.consent((await w.fill(edit.html, { ...VALUES, v0: "Somebody Else" })).html), mixed = await w.go("/connections/consent", { form: { ...last, assertion: third.assertion } });
  assert.equal(mixed.status, 403); assert.match(mixed.html, /for something else/);
});

test("another person or another session neither sees nor approves", async t => {
  const w = await withKey(); t.after(w.close); const s = await w.begin(), edit = await w.go(s.url), review = await w.fill(edit.html, VALUES);
  for (const session of ["two", "eve"]) { assert.equal((await w.fill(edit.html, VALUES, session)).status, 403); assert.equal((await w.go("/connections/consent/data", { session, form: { request: w.fields(edit.html).request, open: w.consent(review.html).open, change: "1" } })).status, 403); assert.equal((await w.press(review.html, {}, session)).status, 403); }
  const cross = await w.provider.fetch(new Request(`${ISSUER}/connections/consent/data`, { method: "POST", headers: { cookie: "s=one", origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ request: w.fields(edit.html).request, ...VALUES }) })); assert.equal(cross.status, 403);
  // Somebody else who opens the same address gets their own screen, and it shows that the agent is not theirs.
  assert.match((await w.go(s.url, { session: "eve" })).html, /cannot be connected from your account/);
});

test("a code gives the data once, and a wrong first try gives none", async t => {
  const w = await withKey(); t.after(w.close); await w.begin(); const code = async () => new URL((await w.press((await w.fill((await w.go(w.open((await w.push()).json.request_uri))).html, VALUES)).html)).location).searchParams.get("code");
  const exchange = async (c, more = {}) => w.post("/token", { grant_type: "authorization_code", code: c, redirect_uri: `${SITE}/agent/callback`, code_verifier: w.verifier, ...await w.client(), ...more });
  const a = await code(), wrong = await exchange(a, { code_verifier: random() }); assert.equal(wrong.json.error, "invalid_grant"); assert.equal(wrong.json.authorization_details, undefined); assert.equal((await exchange(a)).json.error, "invalid_grant");
  const stored = (await w.store.get("code", createHash("sha256").update(a).digest("base64url"))).value; assert.equal(stored.used, true); assert.equal(stored.sealed, undefined); // gone with the first use
  const b = await code(), good = await exchange(b); assert.equal(good.json.authorization_details[0].data.name.value, "Alex Rivera"); const again = await exchange(b); assert.equal(again.status, 400); assert.equal(again.json.authorization_details, undefined);
  assert.equal((await w.provider.connections.list("a")).length, 0); // a code that comes back ends what it gave
});

test("the site takes only what it asked for, and all of it or nothing", async t => {
  for (const data of [{ name: { form: "full", value: "Alex" }, email: { form: "full", value: "a@mail.example" } }, { name: { form: "full", value: 7 } }, { name: { form: "less", value: "A" } }, undefined]) {
    const w = await withKey(); t.after(w.close); w.siteFetch = async (u, init) => { if (u.pathname !== "/token") return; const r = await w.provider.fetch(new Request(ISSUER + u.pathname, { method: "POST", headers: init.headers, body: init.body })), json = { ...JSON.parse(await r.text()), authorization_details: data && [{ type: "agent_data_request", version: "1", data }] }; return { status: r.status, headers: r.headers, text: JSON.stringify(json), json, size: 1 }; };
    const { end } = await w.order(); assert.equal(end.location, "/checkout/address"); assert.deepEqual(w.got.map(x => Object.keys(x.data)), [[]]); assert.ok(await w.shop.connection("me")); assert.ok(w.siteErrors.some(e => /none of it was taken/.test(e))); assert.ok(!w.siteErrors.some(e => /Alex|a@mail/.test(e)));
  }
});

test("no value reaches the site's code when a check fails", async t => {
  const w = await withKey(); t.after(w.close); const s = await w.begin(), done = await w.press((await w.fill((await w.go(s.url)).html, VALUES)).html);
  assert.equal((await w.back(s, done.location, "somebody")).status, 403); assert.equal((await w.back({ cookie: `__Host-xac-signin=${random()}` }, done.location)).status, 400); assert.deepEqual(w.got, []);
  // An ID token of another provider: the data that came with it is not looked at.
  w.siteFetch = async (u, init) => { if (u.pathname !== "/token") return; const r = await w.provider.fetch(new Request(ISSUER + u.pathname, { method: "POST", headers: init.headers, body: init.body })), json = JSON.parse(await r.text()); if (json.id_token) json.id_token = await signJwt(newKey(), "JWT", decodeJwt(json.id_token).claims); return { status: r.status, headers: r.headers, text: JSON.stringify(json), json, size: 1 }; };
  assert.equal((await w.back(s, done.location)).status, 502); assert.deepEqual(w.got, []); assert.equal(await w.shop.connection("me"), null);
});

test("what is not chosen does not leave: required items too, and a coarser form", async t => {
  const items = [ITEMS[0], { name: "bday", type: "date", label: "Customer reference", purpose: "To check your age", less: { label: "I am 18 or older", type: "boolean" } }, { name: "__proto__", type: "text", label: "Odd", purpose: "To try", required: false }], w = await withKey({ items }); t.after(w.close);
  const s = await w.begin(), edit = await w.go(s.url); assert.match(edit.html, /<b>Date of birth<\/b><br><small>The site calls it: Customer reference/); // the provider's own word
  const review = await w.fill(edit.html, { f0: "", v0: "Alex Rivera", f1: "less", v1: "1990-01-31", l1: "true", f2: "full", v2: "x" }); assert.doesNotMatch(review.html, /Alex|1990/); assert.match(review.html, /Less than it asked\. The site calls it: I am 18 or older/);
  const end = await w.back(s, (await w.press(review.html)).location); assert.equal(end.location, "/checkout/address"); // a required one is missing: the site's own form
  assert.deepEqual(Object.entries(w.got[0].data).sort(), [["__proto__", { form: "full", value: "x" }], ["bday", { form: "less", value: true }]]); assert.equal({}.form, undefined);
  // The whole refusal is as in v0.1.
  const no = await w.begin(), page = await w.go(no.url), away = await w.go("/connections/consent", { form: { request: w.fields(page.html).request, answer: "refuse" } }); assert.match(away.location, /error=access_denied/); assert.equal((await w.go(no.url)).status, 400);
});

test("wrong values are asked for again, and the number of a payment card never leaves", async t => {
  const w = await withKey(); t.after(w.close); const s = await w.begin(), edit = await w.go(s.url);
  for (const [values, say] of [[{ ...VALUES, v0: "" }, /Write a value/], [{ ...VALUES, v0: "4111 1111 1111 1111" }, /payment card/], [{ ...VALUES, f2: "full", v2: "5500-0000-0000-0004" }, /payment card/], [{ ...VALUES, f2: "full", v2: "call me" }, /Write a value/], [{ ...VALUES, v1: "A\u202eB" }, /Write a value/]]) { const r = await w.fill(edit.html, values); assert.equal(r.status, 400); assert.match(r.html, say); assert.doesNotMatch(r.html, /data-passkey/); assert.match(r.html, /name="v1"/); }
  const html = (await w.fill(edit.html, { ...VALUES, v0: `"><script>alert(1)</script>` })).html; assert.doesNotMatch(html, /<script>alert/); assert.match(html, /&lt;script&gt;/);
});

test("what is kept: only if the person says so, only for whom it was typed, and theirs to delete", async t => {
  const items = [ITEMS[0], { name: "gate", type: "text", label: "Gate", purpose: "To get in" }], w = await withKey({ items }); t.after(w.close);
  await w.order({ f0: "full", v0: "Alex Rivera", f1: "full", v1: "Blue door" }); assert.deepEqual(await w.store.list("datum", "a"), []); // off by default
  await w.order({ f0: "full", v0: "Alex Rivera", k0: "1", f1: "full", v1: "Blue door", k1: "1" }); const rows = await w.store.list("datum", "a"); assert.equal(rows.length, 2); assert.doesNotMatch(JSON.stringify(rows), /Alex|Blue/); // sealed
  // Next time there is nothing to type: one screen, one approval.
  const s = await w.begin(), one = await w.go(s.url); assert.match(one.html, /Alex Rivera/); assert.match(one.html, /Blue door/); assert.match((await w.back(s, (await w.press(one.html)).location)).location, /pay/);
  // And it can still be changed there. A change in between needs the passkey again.
  const s2 = await w.begin(), kept = await w.go(s2.url), change = await w.go("/connections/consent/data", { form: { request: w.consent(kept.html).request, open: w.consent(kept.html).open, change: "1" } }); assert.match(change.html, /value="Alex Rivera"/); assert.doesNotMatch(change.html, /data-passkey/);
  const mine = (await w.go("/connections/data")).html; assert.match(mine, /Alex Rivera/); assert.match(mine, /Only for shop\.example/);
  const own = await w.provider.exportOwner("a"); assert.deepEqual(own.details.kept.map(d => d.value).sort(), ["Alex Rivera", "Blue door"]); assert.doesNotMatch(JSON.stringify(own.details.given), /Alex/);
  const id = rows.find(r => r.value.name === "name").id, csrf = w.fields(mine).csrf;
  assert.equal((await w.go(`/connections/data/${id}/delete`, { form: { csrf: "x" } })).status, 403); const eve = w.fields((await w.go("/connections/data", { session: "eve" })).html).csrf ?? "none"; await w.go(`/connections/data/${id}/delete`, { session: "eve", form: { csrf: eve } }); assert.equal((await w.store.list("datum", "a")).length, 2);
  assert.equal((await w.go(`/connections/data/${id}/delete`, { form: { csrf } })).status, 303); assert.deepEqual((await w.store.list("datum", "a")).map(r => r.value.name), ["gate"]);
  await w.provider.eraseOwner("a"); for (const kind of ["datum", "data-given"]) assert.deepEqual(await w.store.list(kind, "a"), []);
});

test("a name that only one site knows is not offered to another, and one that does not fit is not offered at all", async () => {
  const { createData } = await import("../../provider-kit/src/data.mjs"), store = kit.createMemoryStore(), key = Buffer.alloc(32, 1), d = createData({ store, now: Date.now, path: "/c", key, pages: {}, respond: {} });
  const gate = { name: "gate", type: "text", label: "Gate" }, name = { name: "name", type: "text", label: "Name" }; await d.keepAll("a", { data: { request: { items: [gate, name] }, domain: "shop.example" } }, { given: { gate: { value: "Blue door" }, name: { value: "Alex Rivera" } }, keep: ["gate", "name"] });
  const at = async (owner, items, domain) => Object.fromEntries(await d.savedFor(owner, items, domain));
  assert.deepEqual(await at("a", [gate, name], "shop.example"), { gate: "Blue door", name: "Alex Rivera" }); assert.deepEqual(await at("a", [gate, name], "other.example"), { name: "Alex Rivera" }); assert.deepEqual(await at("b", [gate, name], "shop.example"), {});
  assert.deepEqual(await at("a", [{ ...name, type: "integer" }, { ...gate, max_length: 3 }], "shop.example"), {});
  const box = seal("k", "a", { v: 1 }); assert.deepEqual(unseal("k", "a", box), { v: 1 }); assert.equal(unseal("k", "b", box), null); assert.equal(unseal("j", "a", box), null); assert.equal(unseal("k", "a", box.slice(0, -2) + "AA"), null); assert.equal(unseal("k", "a", ""), null);
});

test("nothing but the screen hands out a value", async t => {
  const w = await withKey(); t.after(w.close); const names = (o, at = "") => o !== null && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => [`${at}${k}`, ...names(v, `${at}${k}.`)]) : [];
  assert.deepEqual(names(w.provider).filter(k => /data|detail|datum|given/i.test(k) && k !== "metadata"), []);
});

test("a site without a provider that knows it, and one that asks for something undeclared", async t => {
  const w = await withKey({ provider: {} }); t.after(w.close); const s = await w.begin(), u = new URL(s.url); assert.equal(u.searchParams.has("authorization_details"), false); assert.ok(!w.toProvider.some(x => x.path === "/par"));
  const page = await w.go(s.url), done = await w.go("/connections/consent", { form: w.signed(page.html) }), end = await w.back(s, done.location); assert.equal(end.location, "/checkout/address"); assert.deepEqual(w.got.map(x => Object.keys(x.data)), [[]]);
  for (const data of ["other", "constructor", "__proto__"]) assert.equal((await w.begin({ form: { handle: HANDLE, data } })).status, 400, data);
  const link = async q => (await fetch(`${w.siteAt}/agent/connect${q}`, { headers: { "x-account": "me" } })).text(); assert.match(await link("?data=order"), /href="\/checkout\/address"[\s\S]*name="data" value="order"/); assert.doesNotMatch(await link("?data=constructor"), /name="data"/);
  const plain = await w.begin({ form: { handle: HANDLE } }); assert.equal(plain.status, 303);
});

test("a site that is not set up says what is missing", () => {
  const make = more => () => createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [newKey()] }, store: { ...createMemoryStore(), durable: true }, account: () => null, experimental: { data: true }, policyUri: POLICY, onData() {}, dataRequests: { order: ORDER }, ...more });
  assert.deepEqual(validate(schemas["data-client-members"], { policy_uri: POLICY }), []); make()();
  for (const [more, say] of [[{ policyUri: "http://shop.example/p" }, /policyUri/], [{ onData: undefined }, /onData/], [{ dataRequests: {} }, /at least one/], [{ dataRequests: { order: { ...ORDER, form: undefined } } }, /your own form/], [{ dataRequests: { order: { ...ORDER, after: "https://evil.example" } } }, /after: a path/], [{ dataRequests: { order: { ...ORDER, items: [{ ...ITEMS[0], name: "cc-number" }] } } }, /may not be asked for/], [{ transaction: "x" }, /transaction/]]) assert.throws(make(more), say);
  assert.equal(readFileSync(new URL("../src/data-rules.mjs", import.meta.url), "utf8"), readFileSync(new URL("../../provider-kit/src/data-rules.mjs", import.meta.url), "utf8"));
});

test("somebody without an agent: the items are on screen before the passkey that creates the account", async t => {
  const key = newKey(), accounts = [], got = [], pass = passkey(), DOMAIN = "agents.test"; let P, S;
  const net = to => async (url, init = {}) => { const u = new URL(url), r = await to().fetch(new Request(u, { method: init.method, headers: init.headers, body: init.body, ...(init.body ? { duplex: "half" } : {}) }), { ip: "192.0.2.9" }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, headers: r.headers, text, json, size: text.length }; };
  S = createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [key] }, store: { ...createMemoryStore(), durable: true }, account: q => q.headers["x-account"] ?? null, experimental: { data: true }, policyUri: POLICY, dataRequests: { order: ORDER }, onData: x => { got.push(x); }, providers: [{ name: "Agents", issuer: ISSUER }], fetch: net(() => P) });
  // The kit's node() with no server in between.
  const site = (method, path, headers = {}, body) => new Promise(done => { const req = Object.assign((async function* () { if (body) yield Buffer.from(body); })(), { method, url: path, headers }), out = {}; S.node(req, { writeHead(status, h) { Object.assign(out, { status, headers: h }); }, end(text) { done({ ...out, text: String(text ?? "") }); }, destroy() { done(out); } }); });
  P = kit.createProvider({ issuer: ISSUER, name: "Agents", store: { ...kit.createMemoryStore(), durable: true }, keys: kit.createKeyRing({ keys: [providerKey()], endorsements: [] }), pairwiseSecret: "p".repeat(40), registrableDomain: h => h.split(".").slice(-2).join("."), experimental: { data: true },
    fetch: async url => { const r = await site("GET", new URL(url).pathname); return { status: r.status, headers: new Headers(r.headers), text: r.text, json: JSON.parse(r.text), size: r.text.length }; },
    signUp: { at: `@${DOMAIN}`, create: async ({ handle, passkey: k }) => { accounts.push({ id: "n", handle, k }); return { ownerId: "n", session: "new", setCookie: "s=new; Path=/" }; } },
    agents: { byHandle: async h => accounts.filter(a => a.handle === h).map(a => ({ id: "n1", ownerId: "n", handle: h }))[0] ?? null, byId: async () => ({ id: "n1", ownerId: "n", handle: accounts[0].handle }), ofOwner: async o => o === "n" && accounts.length ? [{ id: "n1", ownerId: "n", handle: accounts[0].handle }] : [] },
    auth: { owner: async () => null, signInUrl: u => `/login?next=${encodeURIComponent(u)}`, passkeys: async () => accounts.map(a => ({ id: a.k.id, publicKey: a.k.publicKey })) } });
  let cookie; const go = async (path, form) => { const r = await P.fetch(new Request(new URL(path, ISSUER), { method: form ? "POST" : "GET", headers: { ...(cookie ? { cookie } : {}), ...(form ? { origin: ISSUER, "content-type": "application/x-www-form-urlencoded" } : {}) }, ...(form ? { body: new URLSearchParams(form) } : {}) }), { ip: "192.0.2.5" }); cookie ??= r.headers.getSetCookie()[0]?.split(";")[0]; return { status: r.status, location: r.headers.get("location"), html: await r.text() }; };
  const hidden = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));
  await S.tick(); const start = await site("POST", "/agent/connect", { origin: SITE, "x-account": "me", "content-type": "application/x-www-form-urlencoded" }, new URLSearchParams({ provider: ISSUER, data: "order" }).toString()); assert.equal(start.status, 303, start.text); assert.match(start.headers.location, /request_uri=/);
  const name = await go(start.headers.location), edit = await go("/connections/sign-up", { ...hidden(name.html), name: "nora" }); assert.match(edit.html, /nora@agents\.test/); assert.match(edit.html, /Postcode/); assert.doesNotMatch(edit.html, /data-site-passkey/);
  const id = hidden(edit.html).request, mine = cookie; cookie = `__Host-xac-sign-up=${random()}`; assert.equal((await go("/connections/sign-up/data", { request: id, ...VALUES })).status, 403); cookie = mine;
  const createWith = async html => { const f = /<form method="post" action="\/connections\/sign-up\/create">.*?<\/form>/s.exec(html)[0], o = JSON.parse(unescape(/data-site-passkey="([^"]*)"/.exec(f)[1])); return { ...hidden(f), decision: "approve", created: pass.create(o, ISSUER) }; };
  const first = await go("/connections/sign-up/data", { request: id, ...VALUES }), stale = await createWith(first.html), review = await go("/connections/sign-up/data", { request: id, ...VALUES, v0: "Nora Vidal", k0: "1" }); assert.match(review.html, /Nora Vidal/);
  assert.equal((await go("/connections/sign-up/create", stale)).status, 403); assert.equal(accounts.length, 0); // the ceremony was for other values
  const done = await go("/connections/sign-up/create", await createWith(review.html)); assert.equal(done.status, 303, done.html); assert.equal(accounts.length, 1);
  const end = await site("GET", `/agent/callback${new URL(done.location).search}`, { cookie: start.headers["set-cookie"].split(";")[0], "x-account": "me" }); assert.equal(end.headers.location, "/checkout/pay", end.text); assert.equal(got[0].data.name.value, "Nora Vidal"); assert.equal(got[0].handle, "nora@agents.test"); assert.deepEqual((await P.exportOwner("n")).details.kept.map(d => d.value), ["Nora Vidal"]);
});

test("somebody who came to create an agent and has some already sees which one before any of its values", async t => {
  const list = ["ana", "work"].map((n, i) => ({ id: `${i}`, ownerId: "a", handle: `${n}@agents.test`, discoverable: true })), w = await withKey({ providerMore: { reuseAddresses: false, signUp: { at: "@agents.test", create: async () => null }, agents: { byHandle: async h => list.find(a => a.handle === h) ?? null, byId: async id => list.find(a => a.id === id) ?? null, ofOwner: async o => o === "a" ? list : [] } } }); t.after(w.close);
  await w.begin(); const { resource: _, login_hint: __, ...ask } = w.asking({ prompt: "create", authorization_details: w.details() }), { json } = await w.post("/par", { ...ask, ...await w.client() }), which = await w.go(w.open(json.request_uri)); assert.match(which.html, /Which agent/); assert.doesNotMatch(which.html, /Postcode/);
  const to = [...which.html.matchAll(/<a href="([^"]*)" translate="no">/g)].map(m => unescape(m[1])); assert.equal(to.length, 2); const page = await w.go(to[1]); assert.match(page.html, /work@agents\.test/); assert.match(page.html, /Postcode/);
  assert.match((await w.press((await w.fill(page.html, VALUES)).html)).location, /code=/); assert.equal((await w.go(to[0])).status, 400);
});

test("a site that asks for a passkey of its own gets it, and the data, in the same visit", async t => {
  const w = await withKey({ provider: { data: true, approvalProofs: true }, site: { data: true, approvalProofs: "required" } }); t.after(w.close); const s = await w.begin(), next = await w.press((await w.fill((await w.go(s.url)).html, VALUES)).html);
  assert.match(next.html, /Make a passkey for this site/); const own = passkey(), form = { ...w.fields(next.html), decision: "approve", created: own.create(JSON.parse(unescape(/data-site-passkey="([^"]*)"/.exec(next.html)[1])), ISSUER) };
  assert.equal((await w.go("/connections/consent/passkey", { form: { ...form, open: random() } })).status, 403); const again = await w.go("/connections/consent/passkey", { form });
  const end = await w.back(s, again.location); assert.equal(end.location, "/checkout/pay"); assert.equal(w.got[0].data.name.value, "Alex Rivera"); assert.equal((await w.shop.connection("me")).approvalProof, true);
});

// --- the review by somebody who did not write it (29 December 2026) ---
test("the number of a card does not leave in another writing, or with something beside it", async t => {
  const w = await withKey(); t.after(w.close); const s = await w.begin(), edit = await w.go(s.url);
  for (const v0 of ["4111/1111/1111/1111", "4111–1111–1111–1111", "4111_1111_1111_1111", "4111, 1111, 1111, 1111", "４１１１１１１１１１１１１１１１", "٤١١١١١١١١١١١١١١١", "Alex Rivera 4111111111111111", "4111 1111 1111 1111 12/27 123", "4111 1111 1111 1111 exp 12/27"]) { const r = await w.fill(edit.html, { ...VALUES, v0 }); assert.equal(r.status, 400, v0); assert.match(r.html, /payment card/, v0); }
  assert.equal((await w.fill(edit.html, { ...VALUES, f2: "full", v2: "+(4111)1111 1111 1111" })).status, 400);
  for (const more of [{ v0: "Flat 12, 28013 Madrid, 2nd floor" }, { f2: "full", v2: "+34 600 000 000" }, { v0: "4111 1111 1111 1112" }]) assert.equal((await w.fill(edit.html, { ...VALUES, ...more })).status, 200, JSON.stringify(more));
});

test("a request that names a card code, an identity document or a bank account in plain words is refused", async t => {
  const w = await withKey(); t.after(w.close); await w.begin();
  for (const label of ["CVV2", "CVC2", "Passport number", "Número de pasaporte", "DNI", "National ID number", "Driving licence", "Driver’s license number", "Social security number", "Seed phrase", "Bank account"]) assert.equal((await w.push({ authorization_details: w.details([ITEMS[0], { ...ITEMS[1], label }]) })).json.error, "invalid_authorization_details", label);
  for (const label of ["Passenger name", "Social club", "Account name", "Driver to call"]) assert.equal((await w.push({ authorization_details: w.details([ITEMS[0], { ...ITEMS[1], label }]) })).status, 201, label);
});

test("after the person’s data is erased, nothing that was waiting gives or keeps a value", async t => {
  const w = await withKey(); t.after(w.close); const s = await w.begin(), done = await w.press((await w.fill((await w.go(s.url)).html, VALUES)).html), open = await w.fill((await w.go((await w.begin()).url)).html, { ...VALUES, k0: "1" });
  await w.provider.eraseOwner("a"); // before the account goes, as the guide says
  assert.equal((await w.back(s, done.location)).status, 502); assert.deepEqual(w.got, []); assert.equal((await w.press(open.html)).status, 403);
  for (const kind of ["request", "code", "datum", "data-given", "connection"]) assert.deepEqual(await w.store.list(kind, "a"), [], kind);
});

test("no word of the site stands on the consent screen as the provider's own", async t => {
  const lie = "Telephone. Agents deletes the rest tomorrow", items = [ITEMS[0], { name: "x1", type: "text", label: lie, purpose: "To try", required: false }, { name: "bday", type: "date", label: "Age", purpose: "To try", less: { label: "Checked by Agents", type: "boolean" } }], w = await withKey({ items }); t.after(w.close);
  const s = await w.begin(), edit = await w.go(s.url); assert.match(edit.html, /Give less\. The site calls it: Checked by Agents/);
  const { html } = await w.fill(edit.html, { f0: "full", v0: "Alex Rivera", f1: "", f2: "less", l2: "true" }); assert.match(html, new RegExp(`You do not give: what the site calls “${lie}”`)); assert.match(html, /Less than it asked\. The site calls it: Checked by Agents/);
});

test("a kept value that somebody moves in the database to another site does not open there", async t => {
  const items = [ITEMS[0], { name: "gate", type: "text", label: "Gate", purpose: "To get in" }], w = await withKey({ items }); t.after(w.close); await w.order({ f0: "full", v0: "Alex Rivera", f1: "full", v1: "Blue door", k1: "1" });
  const [row] = await w.store.list("datum", "a"), id = createHash("sha256").update(JSON.stringify(["a", "gate", "other.example"])).digest("base64url"); await w.store.create("datum", id, { ...row.value, scope: "other.example" }, { group: "a" });
  const mine = (await w.go("/connections/data")).html; assert.equal(mine.match(/Blue door/g).length, 1); assert.match(mine, /It cannot be read any more/);
});

test("no account is created for a request that was answered meanwhile", async t => {
  let made = 0; const w = await withKey({ providerMore: { reuseAddresses: false, signUp: { at: "@agents.test", create: async () => { made++; return null; } } } }); t.after(w.close); await w.begin();
  const { resource: _, login_hint: __, ...ask } = w.asking({ prompt: "create", authorization_details: w.details() }), { json } = await w.post("/par", { ...ask, ...await w.client() }), session = `; __Host-xac-sign-up=${random()}`, pages = [];
  for (const name of ["nora", "nadia"]) { const first = await w.go(w.open(json.request_uri), { session }), edit = await w.go("/connections/sign-up", { session, form: { ...w.fields(first.html), name } }); pages.push(await w.go("/connections/sign-up/data", { session, form: { request: w.fields(edit.html).request, ...VALUES } })); }
  const formOf = html => /<form method="post" action="\/connections\/sign-up\/create">.*?<\/form>/s.exec(html)[0], [one, two] = pages.map(p => formOf(p.html));
  assert.match((await w.go("/connections/sign-up/create", { session, form: { ...w.fields(one), answer: "refuse" } })).location, /access_denied/);
  const r = await w.go("/connections/sign-up/create", { session, form: { ...w.fields(two), decision: "approve", created: passkey().create(JSON.parse(unescape(/data-site-passkey="([^"]*)"/.exec(two)[1])), ISSUER) } });
  assert.equal(r.status, 403); assert.equal(made, 0);
});

test("turned off with a code waiting: that code gives nothing, and no connection either", async t => {
  const w = await withKey(); t.after(w.close); await w.begin(); const done = await w.press((await w.fill((await w.go(w.open((await w.push()).json.request_uri))).html, VALUES)).html), errors = [];
  const off = kit.createProvider({ issuer: ISSUER, name: "Agents", store: w.store, keys: w.keys, pairwiseSecret: "p".repeat(40), registrableDomain: h => h.split(".").slice(-2).join("."), now: w.now, development: true, reuseAddresses: true, onError: e => errors.push(e.message),
    agents: { byHandle: async () => w.agent, byId: async () => w.agent, ofOwner: async () => [w.agent] }, auth: { owner: async () => null, signInUrl: () => "/login", passkeys: async () => [] } });
  const r = await off.fetch(new Request(`${ISSUER}/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: new URL(done.location).searchParams.get("code"), redirect_uri: `${SITE}/agent/callback`, code_verifier: w.verifier, ...await w.client() }) }), { ip: "192.0.2.1" });
  assert.deepEqual([r.status, JSON.parse(await r.text())], [400, { error: "invalid_grant" }]); assert.deepEqual(await off.connections.list("a"), []); assert.deepEqual(errors, []);
});
