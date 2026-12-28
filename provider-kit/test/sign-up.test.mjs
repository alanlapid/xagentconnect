// Creating the agent while a site is being connected (section 6.6): the provider kit and the website kit, end to end, with
// a software passkey. T1 to T15 are the rows of ../SIGN-UP-THREATS.md.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createKeyRing, createMemoryStore, createProvider } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { publicKey, readAccountKey } from "../src/passkey.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { CLIENT, HOUR, ISSUER, MINUTE, SITE, world } from "../../site-kit/test/world.mjs";
import { passkey, unescape } from "./person.mjs";

const AT = "@agents.test", CREATE = "/connections/sign-up/create";

/** A product with accounts of its own, as README.md shows it. */
function product({ at = AT, signUp = {}, on = true } = {}) {
  const accounts = [], sessions = new Map(), p = { accounts, sessions, asked: [], lost: false };
  const agents = () => accounts.flatMap(a => a.agents);
  p.add = (handle, key = passkey(), n = accounts.length + 1) => { const a = { id: `u${n}`, key, passkeys: [{ id: key.id, publicKey: key.publicKey }], agents: [{ id: `ag${n}`, ownerId: `u${n}`, handle, discoverable: true }] }; accounts.push(a); return a; };
  p.signIn = a => { const s = `sess${sessions.size + 1}x${a.id}`; sessions.set(s, a.id); return s; };
  p.create = async ({ handle, passkey, ip }) => {
    p.asked.push({ handle, passkey, ip }); await p.during?.(handle);
    if (agents().some(a => a.handle === handle)) return null;
    const n = accounts.length + 1, a = { id: `u${n}`, passkeys: [passkey], agents: [{ id: `ag${n}`, ownerId: `u${n}`, handle, discoverable: true }] }; accounts.push(a);
    const session = p.signIn(a); return { ownerId: a.id, session, setCookie: [`s=${session}; Path=/; HttpOnly`, "theme=dark; Path=/"] };
  };
  p.options = { reuseAddresses: false, ...(on ? { signUp: { at, create: (...a) => p.create(...a), ...signUp } } : {}),
    agents: { byHandle: async h => agents().find(a => a.handle === h) ?? null, byId: async id => agents().find(a => a.id === id) ?? null, ofOwner: async o => accounts.find(a => a.id === o)?.agents ?? [] },
    auth: { owner: async r => { const s = /(?:^|; )s=(\w+)/.exec(r.headers.get("cookie") ?? "")?.[1], id = sessions.get(s); return id ? { id, session: s } : null; }, signInUrl: next => `/login?next=${encodeURIComponent(next)}`, passkeys: async o => accounts.find(a => a.id === o)?.passkeys ?? [] } };
  return p;
}

/** Both kits. person(): a browser with its own cookies, address and passkey. */
async function both({ provider = {}, site = {}, more = {}, siteMore = {}, ...rest } = {}) {
  const p = product(rest), w = await world({ provider, site, providerMore: { ...p.options, ...more }, siteMore: { providers: [{ name: "Agents", issuer: ISSUER }], ...siteMore } });
  w.product = p; await w.shop.tick();
  w.person = ({ ip = "192.0.2.1", session, key = passkey() } = {}) => {
    const jar = new Map(session ? [["s", session]] : []), me = { jar, key };
    me.go = async (path, { form, origin = ISSUER, headers = {} } = {}) => {
      const r = await w.provider.fetch(new Request(new URL(path, ISSUER), { method: form ? "POST" : "GET", ...(form ? { body: new URLSearchParams(form).toString() } : {}), headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(form ? { origin, "content-type": "application/x-www-form-urlencoded" } : {}), ...headers } }), { ip });
      for (const c of r.headers.getSetCookie()) { const [, k, v] = /^([^=]+)=([^;]*)/.exec(c); v ? jar.set(k, v) : jar.delete(k); }
      return { status: r.status, location: r.headers.get("location"), headers: r.headers, html: await r.text() };
    };
    /** Presses the provider on the site's panel. Answers the address where the site sends the browser. */
    me.press = async (account = "me") => { const r = await fetch(`${w.siteAt}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin: SITE, "x-account": account, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ provider: ISSUER }) }); me.account = account; me.siteCookie = r.headers.get("set-cookie")?.split(";")[0]; assert.equal(r.status, 303, await r.text()); return r.headers.get("location"); };
    me.name = (page, name, change = {}) => me.go("/connections/sign-up", { form: { ...w.fields(page.html), name, ...change } });
    me.options = page => JSON.parse(unescape(/data-site-passkey="([^"]*)"/.exec(page.html)[1]));
    me.made = (page, { flags, by = key, origin = ISSUER } = {}) => ({ ...w.fields(page.html), created: by.create(me.options(page), origin, flags), decision: "approve" });
    me.create = (page, change = {}, more) => me.go(CREATE, { form: { ...me.made(page), ...change }, ...more });
    me.back = to => fetch(`${w.siteAt}/agent/callback${new URL(to).search}`, { redirect: "manual", headers: { cookie: me.siteCookie, "x-account": me.account } });
    /** All of it: from the button to the connection. */
    me.signUp = async (name, account) => { const page = await me.name(await me.go(await me.press(account)), name); assert.equal(page.status, 200, page.html); const done = await me.create(page); assert.equal(done.status, 303, done.html); return { page, done, back: await me.back(done.location) }; };
    return me;
  };
  /** An authorization request by hand, with its verifier. */
  w.request = (change = {}) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries({ response_type: "code", client_id: CLIENT, redirect_uri: `${SITE}/agent/callback`, scope: "openid agent:inbox agent:act", prompt: "create", agent_profile_version: "0.1", state: "st", nonce: "n", code_challenge: createHash("sha256").update("v".repeat(43)).digest("base64url"), code_challenge_method: "S256", ...change })) if (v !== undefined) q.set(k, v); return `/authorize?${q}`; };
  w.run = async fn => { try { return await fn(); } finally { w.close(); } };
  return w;
}
const using = async (options, fn) => { const w = await both(options); return w.run(() => fn(w, w.product)); };
const error = r => r.location && new URL(r.location, ISSUER).searchParams.get("error");
const tokens = async w => (await w.siteStore.due("connection", Number.MAX_SAFE_INTEGER, 10)).map(r => r.value);

test("somebody without an agent presses the button, creates one and comes back connected", () => using({}, async (w, p) => {
  const me = w.person(), url = await me.press(), sent = new URL(url).searchParams; assert.deepEqual([sent.get("prompt"), sent.get("resource")], ["create", null]);
  const first = await me.go(url); assert.equal(first.status, 200); assert.match(first.html, /<mark>shop\.example<\/mark>/); assert.match(first.html, /@agents\.test/); assert.match(first.html, /\/login\?next=%2Fauthorize/);
  const page = await me.name(first, " Eva "), o = me.options(page);
  // The handle, the host and the scopes are on screen before the ceremony, and it asks for user verification (6.6).
  for (const seen of [/<b translate="no">eva@agents\.test<\/b>/, /<mark>shop\.example<\/mark>/, /Send messages to your agent/, /Offer actions/, /recognise you on other sites/, /creates your account/]) assert.match(page.html, seen);
  assert.deepEqual([o.authenticatorSelection.userVerification, o.rp.id, o.user.name, p.accounts.length], ["required", "agents.test", "eva@agents.test", 0]); assert.doesNotMatch(Buffer.from(o.user.id, "base64url").toString(), /eva/);
  const done = await me.create(page); assert.equal(done.status, 303); assert.match(done.location, /^https:\/\/shop\.example\/agent\/callback\?.*code=/); assert.equal(new URL(done.location).searchParams.get("iss"), ISSUER);
  assert.deepEqual([...me.jar.keys()].sort(), ["s", "theme"], "your cookies are set, and the one of the form is gone");
  assert.deepEqual([p.asked[0].handle, p.asked[0].passkey.id, p.asked[0].passkey.userHandle, p.asked[0].ip], ["eva@agents.test", me.key.id, o.user.id, "192.0.2.1"]);
  const back = await me.back(done.location); assert.equal(back.status, 303, await back.text());
  const [c] = await tokens(w); assert.deepEqual([c.handle, c.inbox, c.scopes], ["eva@agents.test", `${ISSUER}/agents/eva@agents.test/a2a`, ["openid", "agent:inbox", "agent:act"]]);
  assert.deepEqual((await w.provider.connections.list("u1")).map(x => [x.host, x.handle, x.act]), [["shop.example", "eva@agents.test", true]]);
  // The person is signed in here, sees the connection and can end it at once (6.5).
  const home = await me.go("/connections/"); assert.match(home.html, /shop\.example/); await me.go(/action="([^"]*\/end)"/.exec(home.html)[1], { form: { csrf: w.fields(home.html).csrf } }); assert.deepEqual(await w.provider.connections.list("u1"), []);
  assert.deepEqual(w.errors, []); assert.deepEqual(w.siteErrors, []);
}));

test("T1: off, nothing changes: create is not announced and is refused, as before", () => using({ on: false, siteMore: { providers: [] } }, async (w, p) => {
  assert.equal(w.provider.metadata().prompt_values_supported, undefined); const a = p.add("ana@agents.test");
  const out = await w.person().go(w.request()); assert.deepEqual([out.status, /^\/login/.test(out.location)], [303, true]);
  assert.equal(error(await w.person({ session: p.signIn(a) }).go(w.request())), "invalid_request");
  for (const path of ["/connections/sign-up", CREATE]) assert.equal((await w.person().go(path, { form: { request: "x" } })).status, 401);
}));
test("on, the metadata says so and still follows its schema", () => using({}, async w => {
  const m = w.provider.metadata(); assert.ok(m.prompt_values_supported.includes("create")); assert.deepEqual(validate(JSON.parse(readFileSync(new URL("../../schemas/provider-metadata.schema.json", import.meta.url))), m), []); assert.deepEqual(await w.shop.providers(), [{ name: "Agents", issuer: ISSUER }]);
}));

test("T2: before the press nothing is fetched and nothing is kept; after it, the network that asks has a limit", async () => {
  const kept = []; const spy = s => ({ ...s, create: (kind, ...a) => { kept.push(kind); return s.create(kind, ...a); } });
  await using({ store: spy, siteMore: { providers: [] } }, async w => {
    kept.length = 0; const me = w.person(), page = await me.go(w.request()); assert.deepEqual([page.status, w.toSite, kept], [200, [], []]);
    await me.name(page, "eva"); assert.ok(w.toSite.length > 0);
    assert.equal((await w.person().go(w.request({ client_id: "http://10.0.0.1/x" }))).status, 400); assert.equal((await w.person().go(w.request({ state: "x".repeat(9000) }))).status, 400);
  });
});
test("T3: a page of its own, never in a frame, and only its own forms count", () => using({}, async w => {
  const me = w.person(), page = await me.go(w.request()), next = await me.name(page, "eva");
  for (const r of [page, next]) { assert.equal(r.headers.get("x-frame-options"), "DENY"); assert.match(r.headers.get("content-security-policy"), /frame-ancestors 'none'/); assert.equal(r.headers.get("cache-control"), "no-store"); }
  assert.match(page.headers.getSetCookie()[0], /^__Host-xac-sign-up=[\w-]{43}; Path=\/; Max-Age=3600; HttpOnly; SameSite=Lax; Secure$/);
  for (const origin of [SITE, "null"]) { assert.equal((await me.go("/connections/sign-up", { origin, form: { ...w.fields(page.html), name: "eva" } })).status, 403); assert.equal((await me.go(CREATE, { origin, form: me.made(next) })).status, 403); }
  assert.equal((await w.person().name(page, "eva")).status, 403, "a browser without the cookie"); assert.equal(w.product.accounts.length, 0);
}));
test("T4: the request is read as everybody's, and create goes alone and without resource", () => using({}, async (w, p) => {
  const answer = async change => { const me = w.person({ ip: `192.0.2.${++n}` }), page = await me.go(w.request(change)), r = await me.name(page, "eva"); return error(r) ?? r.status; }; let n = 0;
  assert.equal(await answer({}), 200); assert.equal(await answer({ resource: `${ISSUER}/agents/eva@agents.test/a2a` }), "invalid_request"); assert.equal(await answer({ code_challenge_method: "plain" }), "invalid_request"); assert.equal(await answer({ agent_profile_version: "9.9" }), "invalid_request"); assert.equal(await answer({ scope: "openid" }), "invalid_scope"); assert.equal(await answer({ nonce: undefined }), "invalid_request");
  assert.equal(await answer({ redirect_uri: "https://evil.example/back" }), 400);
  // With another value beside it, it is an ordinary request that nobody can answer: sign in, and then refused.
  const both = w.request({ prompt: "create login" }); assert.match((await w.person().go(both)).location, /^\/login/); assert.equal(error(await w.person({ session: p.signIn(p.add("ana@agents.test")) }).go(both)), "invalid_request");
  const me = w.person({ ip: "192.0.2.99" }), page = await me.go(w.request()); assert.equal(error(await me.name(page, "", { answer: "refuse" })), "access_denied");
  assert.equal((await me.go("/connections/sign-up", { form: { request: new URL(w.request({ prompt: undefined }), ISSUER).search.slice(1), name: "eva" } })).status, 400);
}));

test("T5: names are counted before they are looked up, by network and by hour", () => using({ siteMore: { providers: [] } }, async (w, p) => {
  p.add("ana@agents.test"); const tries = async (me, n) => { const page = await me.go(w.request()), out = []; for (let i = 0; i < n; i++) out.push((await me.name(page, i % 2 ? "ana" : `free${i}`)).status); return out; };
  assert.deepEqual(await tries(w.person(), 11), [...Array.from({ length: 10 }, (_, i) => i % 2 ? 409 : 200), 429]); assert.deepEqual(await tries(w.person(), 1), [429], "another browser of the same network"); assert.deepEqual(await tries(w.person({ ip: "198.51.100.7" }), 1), [200], "another network");
  let ok = 0; for (let m = 0; m < 8; m++) { w.skip(MINUTE + 1); ok += (await tries(w.person({ ip: "203.0.113.5" }), 10)).filter(s => s !== 429).length; } assert.equal(ok, 60, "sixty in an hour");
  const wide = []; for (let i = 0; i < 101; i++) wide.push((await tries(w.person({ ip: `2001:db8:1:${i.toString(16)}::1` }), 1))[0]); assert.deepEqual([wide.filter(s => s === 429).length, wide.at(-1)], [1, 429], "somebody with many networks of one /48");
}));
test("T5: a name that somebody has, had, or may not have gets one answer, word for word", () => using({ more: { limits: { signUpNames: 1000 } }, signUp: { allow: async ({ name }) => name !== "rude" } }, async (w, p) => {
  p.add("ana@agents.test"); p.add("bo.agents.test"); p.add("cleo@agents.test").agents[0].discoverable = false; await w.provider.addresses.claim("gone", "old@agents.test"); const me = w.person(), page = await me.go(w.request());
  const seen = new Set(); for (const name of ["ana", "bo", "cleo", "old", "admin", "rude"]) { const r = await me.name(page, name); assert.equal(r.status, 409, name); seen.add(r.html.replaceAll(`value="${name}"`, "")); } assert.equal(seen.size, 1); assert.match([...seen][0], /That handle is taken\. Try another\./);
}));

test("T6: the ceremony counts for this browser, site, handle and scopes, verified, once and in time", () => using({ more: { limits: { signUpNames: 1000 } } }, async (w, p) => {
  const me = w.person(), open = async (name = "eva", change) => me.name(await me.go(w.request(change)), name), refused = async (why, r) => { assert.equal((await r).status, 403, why); assert.equal((await r).location, null, why); assert.equal(p.accounts.length, 0, why); };
  let page = await open(); await refused("no passkey", me.go(CREATE, { form: { ...w.fields(page.html), decision: "approve" } }));
  await refused("the person was not verified", me.create(page, { created: me.key.create(me.options(page), ISSUER, 0x41) })); await refused("the challenge is used up", me.create(page));
  page = await open(); await refused("made on another page", me.create(page, { created: me.key.create(me.options(page), "https://shop.example") }));
  page = await open(); await refused("for another domain", me.create(page, { created: me.key.create({ ...me.options(page), rp: { id: "shop.example" } }, ISSUER) }));
  for (const [why, name, change] of [["another handle", "eve"], ["other scopes", "eva", { scope: "openid agent:inbox" }]]) { page = await open(); await refused(why, me.create(page, { created: me.key.create(me.options(await open(name, change)), ISSUER) })); }
  page = await open(); await refused("an assertion", me.create(page, { created: JSON.stringify({ ...JSON.parse(me.key.create(me.options(page), ISSUER)), ...JSON.parse(me.key.get({ challenge: me.options(page).challenge, rpId: "agents.test" }, ISSUER)) }) }));
  page = await open(); const other = w.person(); await other.go(w.request()); await refused("another browser", other.go(CREATE, { form: me.made(page) }));
  page = await open(); w.skip(5 * MINUTE + 1); await refused("too late", me.create(page));
  const last = await open(), form = me.made(last), twice = await Promise.all([me.go(CREATE, { form }), me.go(CREATE, { form })]); assert.deepEqual(twice.map(r => r.status).sort(), [303, 403]); assert.equal(p.accounts.length, 1);
}));
test("the person can say no on the second page too, and then there is no account", () => using({}, async (w, p) => {
  const me = w.person(), page = await me.name(await me.go(await me.press()), "eva"), no = await me.go(CREATE, { form: { ...w.fields(page.html), answer: "refuse" } });
  assert.equal(error(no), "access_denied"); assert.equal((await me.create(page)).status, 403); assert.equal(p.accounts.length, 0); assert.equal(await w.provider.addresses.free("eva@agents.test"), true); assert.equal((await me.back(no.location)).status >= 400, true); assert.deepEqual(await tokens(w), []);
}));

test("T7: an account that is not new, or not as it was asked, gets no grant and no name", async () => {
  const cases = { "one that existed, with another passkey": (p, a) => { p.accounts[0].passkeys.push(a.passkey); p.accounts[0].agents[0].handle = a.handle; return { ownerId: "u1" }; }, "one with an agent more": (p, a) => { p.accounts[0].passkeys = [a.passkey]; p.accounts[0].agents.push({ id: "x", ownerId: "u1", handle: a.handle, discoverable: true }); return { ownerId: "u1" }; },
    "a passkey that has to wait": (p, a) => { const x = p.add(a.handle); x.passkeys = [{ ...a.passkey, usableFrom: Date.now() + 72 * HOUR }]; return { ownerId: x.id }; }, "another passkey": (p, a) => ({ ownerId: p.add(a.handle).id }), "another handle": (p, a) => { const x = p.add("zoe@agents.test"); x.passkeys = [a.passkey]; return { ownerId: x.id }; }, "nothing": () => undefined, "no session": (p, a) => { const x = p.add(a.handle); x.passkeys = [a.passkey]; return { ownerId: x.id, session: undefined }; } };
  for (const [why, make] of Object.entries(cases)) await using({}, async (w, p) => {
    p.add("ana@agents.test"); p.create = async a => { const r = make(p, a); return r && { session: "s1", setCookie: "s=s1", ...r }; };
    const me = w.person(), r = await me.create(await me.name(await me.go(w.request()), "eva")); assert.equal(r.status, 500, why); assert.equal(r.location, null, why); assert.equal(r.headers.getSetCookie().length, 0, why); assert.match(w.errors.join(), /signUp\.create/, why); assert.doesNotMatch(r.html, /signUp/, why);
  });
});
test("T8: the first passkey gives one grant; the next site needs an assertion, and gets it", () => using({}, async (w, p) => {
  const me = w.person(), { page, done } = await me.signUp("eva"); assert.equal((await me.go(CREATE, { form: me.made(page) })).status, 403); assert.equal((await me.go("/connections/consent", { form: me.made(page) })).status, 403);
  const again = await me.go(w.request()); assert.match(again.html, /data-passkey=/); assert.equal((await me.go("/connections/consent", { form: { ...w.fields(again.html), created: me.key.create({ challenge: JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(again.html)[1])).challenge, rp: { id: "agents.test" } }, ISSUER), decision: "approve" } })).status, 403);
  const next = await me.go(w.request()), f = { ...w.fields(next.html), decision: "approve", assertion: me.key.get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(next.html)[1])), ISSUER) }; assert.match((await me.go("/connections/consent", { form: f })).location, /code=/, "the key that was kept can be verified");
  const replay = await me.back(done.location); assert.ok(replay.status >= 400); assert.equal(p.accounts.length, 1);
}));

test("T9: an address that had a holder is never given again, under 0.1 and in its other form", () => using({ more: { limits: { signUpNames: 1000 } } }, async (w, p) => {
  assert.deepEqual(w.provider.metadata().agent_profile_versions_supported, ["0.1"]); const me = w.person(); await me.signUp("eva"); const old = (await tokens(w))[0];
  await w.provider.eraseOwner("u1"); p.accounts.length = 0; p.sessions.clear(); // the person left, and the product forgot everything
  const next = w.person(), page = await next.go(w.request()); assert.equal((await next.name(page, "eva")).status, 409); assert.equal((await next.name(page, "EVA@agents.test")).status, 409); assert.equal(await w.provider.addresses.free("eva.agents.test"), false);
  // Also if the product gives it by another way: it is not served, though 0.2 is not announced.
  p.add("eva@agents.test", passkey(), 7); assert.equal((await next.go("/.well-known/webfinger?resource=acct:eva@agents.test")).status, 404); assert.equal((await w.provider.fetch(new Request(old.inbox, { method: "POST", headers: { authorization: `Bearer ${old.access}`, "a2a-version": "1.0", "content-type": "application/json" }, body: "{}" }))).status, 401);
}));
test("T9: an account that the product deleted without telling the kit leaves its mark all the same", () => using({}, async (w, p) => {
  const me = w.person(); await me.signUp("eva"); p.accounts.length = 0; p.sessions.clear(); const next = w.person(); assert.equal((await next.name(await next.go(w.request()), "eva")).status, 409);
}));
test("T10: two people at the same time: one gets the name, and the other is told and can go on", () => using({}, async (w, p) => {
  const two = [w.person(), w.person({ ip: "198.51.100.7" })], pages = await Promise.all(two.map(async me => me.name(await me.go(w.request()), "eva"))); p.during = () => new Promise(done => setTimeout(done, 20));
  const r = await Promise.all(two.map((me, i) => me.create(pages[i]))); assert.deepEqual(r.map(x => x.status).sort(), [303, 409]); assert.deepEqual([p.accounts.length, p.asked.length], [1, 1]); const lost = r.findIndex(x => x.status === 409), me = two[lost]; assert.match(r[lost].html, /No account was created/);
  assert.equal((await me.create(await me.name(r[lost], "eva-2"))).status, 303); assert.equal(p.accounts.length, 2);
}));
test("T10: a name whose account was not made is free again; one that the product gave meanwhile is not", () => using({ more: { limits: { signUpNames: 1000 } } }, async (w, p) => {
  const me = w.person(), open = async () => me.name(await me.go(w.request()), "eva"), create = p.create;
  p.create = async () => null; assert.equal((await me.create(await open())).status, 409); assert.equal((await open()).status, 200, "at once");
  p.create = async () => { throw new Error("the database is away"); }; assert.equal((await me.create(await open())).status, 500); assert.equal((await open()).status, 409, "held: nobody knows what was made"); assert.equal(await w.provider.addresses.claim("u9", "eva@agents.test"), false);
  w.skip(5 * MINUTE + 1); p.create = create; const page = await open(); assert.equal(page.status, 200, "and it ends by itself"); p.add("eva.agents.test"); const late = await me.create(page); assert.equal(late.status, 409); assert.equal(p.asked.length, 0);
}));
test("T11: the token opens the new inbox and no other", () => using({}, async (w, p) => {
  p.add("ana@agents.test"); const me = w.person(); await me.signUp("eva"); const [{ access }] = await tokens(w);
  const say = async handle => (await w.provider.fetch(new Request(`${ISSUER}/agents/${handle}/a2a`, { method: "POST", headers: { authorization: `Bearer ${access}`, "a2a-version": "1.0", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId: `m-${handle}`, role: "ROLE_USER", parts: [{ text: "Hello" }] } } }) }))).status;
  assert.equal(await say("eva@agents.test"), 200); assert.equal(await say("ana@agents.test"), 403); assert.deepEqual([(await w.provider.messages.list("u2")).length, (await w.provider.messages.list("u1")).length], [1, 0]);
}));

test("T12: whoever is signed in connects an agent of theirs, with the whole consent of 6.3", () => using({}, async (w, p) => {
  const a = p.add("ana@agents.test"); p.add("bo@agents.test"); const me = w.person({ session: p.signIn(a), key: a.key });
  for (const hint of [undefined, "bo@agents.test", "nobody@agents.test"]) { const page = await me.go(w.request({ login_hint: hint })); assert.match(page.html, /Your handle: <b translate="no">ana@agents\.test/); assert.doesNotMatch(page.html, /bo@|nobody@/); }
  const page = await me.go(await me.press()), form = { ...w.fields(page.html), decision: "approve" }, sign = flags => a.key.get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(page.html)[1])), ISSUER, flags);
  assert.equal((await me.go("/connections/consent", { form })).status, 403, "a session is not enough"); const done = await me.go("/connections/consent", { form: { ...form, assertion: sign() } }); assert.equal((await me.back(done.location)).status, 303); assert.equal((await tokens(w))[0].handle, "ana@agents.test"); assert.deepEqual([p.accounts.length, p.asked.length], [2, 0]);
  // Two agents: they choose, and confirm the one they chose. One that is not to be found is not offered.
  a.agents.push({ id: "ag-b", ownerId: a.id, handle: "work@agents.test", discoverable: true }, { id: "ag-c", ownerId: a.id, handle: "hidden@agents.test", discoverable: false }); const which = await me.go(w.request()); assert.match(which.html, /Which agent/); assert.doesNotMatch(which.html, /hidden@|data-passkey/);
  const link = unescape([...which.html.matchAll(/<a href="([^"]*)" translate="no">work@/g)][0][1]); assert.match((await me.go(link)).html, /Your handle: <b translate="no">work@agents\.test/);
  a.agents.forEach(x => { x.discoverable = false; }); const none = await me.go(w.request()); assert.match(none.html, /has no agent to connect/); assert.match(none.html, /error=access_denied/);
}));
test("T12: somebody who signs in in another tab meanwhile makes no second account", () => using({}, async (w, p) => {
  const a = p.add("ana@agents.test"), me = w.person({ key: a.key }), page = await me.go(w.request()), next = await me.name(page, "eva"); me.jar.set("s", p.signIn(a));
  for (const r of [await me.name(page, "eva"), await me.create(next)]) { assert.equal(r.status, 303); assert.match(r.location, /^\/authorize\?.*prompt=create/); } assert.equal(p.accounts.length, 1); assert.match((await me.go(w.request())).html, /ana@agents\.test/);
}));
test("T13: only names that cannot be taken for another alphabet, or for the provider", () => using({ more: { limits: { signUpNames: 1000 } } }, async w => {
  const me = w.person(), page = await me.go(w.request()); for (const name of ["", "é", "а", "\u212a", "a b", "a.b", "a_b", "-a", "a-", "xn--80ak6aa92e", "ab--c", "a".repeat(64), "eva@evil.example", "a/b", "<b>"]) { const r = await me.name(page, name); assert.equal(r.status, 400, name); assert.doesNotMatch(r.html, /<b>"|value="<b>/); }
  for (const name of ["a", "Eva", "@eva", "eva@agents.test", "eva-2", "a".repeat(63)]) assert.equal((await me.name(page, name)).status, 200, name);
}));
test("T13: a name whose other form is the provider's own host is not given", () => using({ at: "@provider.test", siteMore: { providers: [] }, more: { issuer: "https://agents.provider.test", handleDomains: ["provider.test"] } }, async w => {
  const me = w.person(), go = (path, form) => w.provider.fetch(new Request(`https://agents.provider.test${path}`, { method: form ? "POST" : "GET", body: form && new URLSearchParams(form).toString(), headers: { cookie: [...me.jar].map(x => x.join("=")).join("; "), origin: "https://agents.provider.test", ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) } }));
  const r = await go(w.request()); me.jar.set("__Host-xac-sign-up", /=([\w-]{43})/.exec(r.headers.getSetCookie()[0])[1]); const f = w.fields(await r.text()); assert.equal((await go("/connections/sign-up", { ...f, name: "agents" })).status, 400); assert.equal((await go("/connections/sign-up", { ...f, name: "eva" })).status, 200);
}));
test("a handle can be a host of its own", () => using({ at: ".agents.test" }, async w => { const me = w.person(), { back } = await me.signUp("eva"); assert.equal(back.status, 303); assert.equal((await tokens(w))[0].handle, "eva.agents.test"); assert.equal(await w.provider.addresses.free("eva@agents.test"), false); }));
test("T14: the handle that a site suggests fills in the field, is not looked up and can be changed", () => using({}, async (w, p) => {
  p.add("ana@agents.test"); const me = w.person(), looked = []; const by = p.options.agents.byHandle; p.options.agents.byHandle = h => { looked.push(h); return by(h); };
  const page = await me.go(w.request({ login_hint: "ana@agents.test" })); assert.equal(page.status, 200); assert.match(page.html, /name="name" value="ana"/); assert.doesNotMatch(page.html, /taken/); assert.deepEqual(looked, []);
  for (const hint of ["eva@elsewhere.test", "admin", "\"><script>"]) assert.match((await me.go(w.request({ login_hint: hint }))).html, /name="name" value=""/); assert.match((await me.name(page, "eva")).html, /<b translate="no">eva@agents\.test/); assert.ok(looked.includes("eva@agents.test"));
}));
test("T15: accounts are counted by network, whatever the names", () => using({ more: { limits: { signUpNames: 1000, signUps: 2 } }, siteMore: { providers: [] } }, async (w, p) => {
  const one = async (name, ip) => { const me = w.person({ ip }); return (await me.create(await me.name(await me.go(w.request()), name))).status; };
  assert.deepEqual([await one("a1"), await one("a2"), await one("a3")], [303, 303, 429]); assert.equal(await one("a4", "198.51.100.7"), 303); assert.equal(p.accounts.length, 3); w.skip(HOUR + 1); assert.equal(await one("a3"), 303);
}));

test("a site that asks for a passkey of its own gets it in the same visit (0001)", () => using({ provider: { approvalProofs: true }, site: { approvalProofs: "required" } }, async (w, p) => {
  const me = w.person(), page = await me.name(await me.go(await me.press()), "eva"); assert.match(page.html, /asks for a passkey of its own/); const second = await me.create(page); assert.equal(second.status, 200, second.html); assert.match(second.html, /Make a passkey for this site/); assert.equal(p.accounts.length, 1);
  const theirs = passkey(), done = await me.go("/connections/consent/passkey", { form: me.made(second, { by: theirs }) }); assert.equal(done.status, 303, done.html); assert.equal((await me.back(done.location)).status, 303); assert.equal((await tokens(w))[0].approvalKey.credential_id, theirs.id);
}));
test("under 0.2 the grant has its version, and a provider that closes takes nobody new", () => using({ provider: { bell: true }, site: { bell: true } }, async (w, p) => {
  await w.person().signUp("eva"); assert.equal((await tokens(w))[0].version, "0.2"); const me = w.person({ ip: "198.51.100.7" }), page = await me.name(await me.go(w.request()), "bea"); await w.provider.closing.announce({ at: w.now() + 31 * 24 * HOUR });
  assert.equal((await me.create(page)).status, 403); assert.equal((await me.go(w.request())).status, 403); assert.equal(p.accounts.length, 1);
}));
test("a site that was blocked meanwhile gets nobody, and no account is made for it", async () => { let blocked = false; await using({ more: { blocked: () => blocked } }, async (w, p) => { const me = w.person(), page = await me.name(await me.go(w.request()), "eva"); blocked = true; assert.equal((await me.create(page)).status, 403); assert.equal(p.accounts.length, 0); assert.equal(await w.provider.addresses.free("eva@agents.test"), true); }); });

test("node:http gives every cookie a header of its own", () => using({}, async w => {
  const me = w.person(), page = await me.name(await me.go(w.request()), "eva"), server = http.createServer((q, a) => w.provider.node(q, a)); await new Promise(done => server.listen(0, "127.0.0.1", done));
  try { const r = await fetch(`http://127.0.0.1:${server.address().port}${CREATE}`, { method: "POST", redirect: "manual", headers: { origin: ISSUER, cookie: [...me.jar].map(x => x.join("=")).join("; "), "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(me.made(page)) }); assert.equal(r.status, 303); assert.deepEqual(r.headers.getSetCookie().map(c => c.split("=")[0]), ["s", "theme", "__Host-xac-sign-up"]); } finally { server.close(); server.closeAllConnections(); }
}));
test("the new passkey is kept as COSE bytes without what follows them, and only of the types that were asked for", () => {
  const key = passkey(), o = { challenge: "c", rp: { id: "agents.test" } }, expected = { challenge: "c", origin: ISSUER, rpId: "agents.test" }, raw = JSON.parse(key.create(o, ISSUER)), data = Buffer.from(raw.authenticatorData, "base64url"), read = d => readAccountKey(JSON.stringify({ ...raw, authenticatorData: Buffer.from(d).toString("base64url") }), expected);
  const plain = read(data); assert.equal(plain.id, key.id); assert.deepEqual(publicKey(plain.publicKey).export({ format: "jwk" }), key.publicKey.export({ format: "jwk" })); assert.deepEqual(read(Buffer.concat([data, Buffer.from([0xa0])])), plain);
  const wrong = Buffer.from(data); wrong[wrong.indexOf(Buffer.from([3, 0x26])) + 1] = 0x27; assert.throws(() => read(wrong), /another type/); assert.throws(() => read(data.subarray(0, -5)));
});
test("a configuration that is not complete does not start", async () => {
  const start = async (signUp, more) => createProvider({ issuer: ISSUER, name: "Agents", store: createMemoryStore(), keys: createKeyRing({ keys: [newKey()], endorsements: [] }), pairwiseSecret: "p".repeat(40), registrableDomain: h => h, development: true, ...product({ on: false }).options, signUp, ...more }), create = async () => null;
  for (const [signUp, why] of [[true, /signUp: an object/], [{}, /signUp\.at[\s\S]*signUp\.create/], [{ at: "@other.test", create }, /signUp\.at/], [{ at: "agents.test", create }, /signUp\.at/], [{ at: AT, create, allow: true }, /signUp\.allow/], [{ at: AT, create, links: [{ text: "Terms", url: "javascript:1" }] }, /signUp\.links/], [{ at: AT, create, allowed: () => true }, /allowed is not one of/]]) await assert.rejects(start(signUp), why);
  await start({ at: AT, create });
  await assert.rejects(start({ at: AT, create }, { reuseAddresses: true }), /signUp: not together with reuseAddresses/);
});
test("your terms and your privacy notice are on the page before the account exists", () => using({ signUp: { links: [{ text: "Terms <1>", url: "https://agents.test/terms" }] } }, async w => { const me = w.person(); assert.match((await me.name(await me.go(w.request()), "eva")).html, /<a href="https:\/\/agents\.test\/terms"[^>]*>Terms &lt;1&gt;<\/a>/); }));
test("the holds of names keep their promise on a store alone", async () => {
  const { createAddresses } = await import("../src/addresses.mjs"); let t = 1e12; const now = () => t, store = createMemoryStore({ now }), a = createAddresses({ store, now, key: Buffer.alloc(32, 1), domains: new Set(["agents.test"]), agents: { byHandle: async () => null }, enforced: true, onError() {} });
  const h = await a.hold("eva@agents.test"); assert.equal(await a.hold("eva.agents.test"), null); t += 5 * MINUTE; const other = await a.hold("eva@agents.test"); assert.equal(await other.settle("b"), true); assert.equal(await h.settle("a"), false, "too late"); assert.equal(await h.release(), false); assert.equal(await a.claim("b", "eva@agents.test"), true);
});
test("a hold that ran out takes nothing from the one who holds the name now", async () => {
  const { createAddresses } = await import("../src/addresses.mjs"); let t = 1e12; const now = () => t, store = createMemoryStore({ now }), a = createAddresses({ store, now, key: Buffer.alloc(32, 1), domains: new Set(["agents.test"]), onError: () => {} });
  const late = await a.hold("zoe@agents.test"); t += 5 * MINUTE; const next = await a.hold("zoe@agents.test"); assert.ok(next, "free again");
  assert.equal(await late.release(), false); assert.equal(await late.settle("a"), false, "somebody else is creating it now"); assert.equal(await next.settle("b"), true); assert.equal(await a.claim("a", "zoe@agents.test"), false);
});
test("T2: \"do not connect\" reads the site's document, and that has a limit for the network too", () => using({}, async (w, p) => {
  const me = w.person({ ip: "192.0.2.77" }), page = await me.go(w.request()); let last;
  for (let n = 0; n < 40; n++) last = await me.name(page, "", { answer: "refuse" });
  assert.equal(last.status, 429);
}));
