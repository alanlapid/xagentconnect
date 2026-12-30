// Proposal 0017 from the side of whoever wants an account that is not theirs: what a review of the first draft tried.
// The module must give nobody more than they had without it, and must take nothing away from v0.1 or from 0.2.
import test from "node:test";
import assert from "node:assert/strict";
import { sha256, signJwt } from "../../provider-kit/src/jose.mjs";
import { createKeyRing } from "../../provider-kit/src/index.mjs";
import { newKey } from "../../provider-kit/src/keys.mjs";
import { createMemoryStore } from "../src/index.mjs";
import { connectionId } from "../src/connections.mjs";
import { createChange } from "../src/change.mjs";
import { decodeJwt } from "../src/jose.mjs";
import { A, AT_A, AT_B, B, changeWorld, CLIENT, EVE_AT_B, HOUR, OWN, SITE } from "./change-world.mjs";

const TYP = "agent-provider-change+jwt";
const told = w => w.siteErrors.filter(e => e.startsWith("change:")).map(e => e.split(": ").at(-1));

/** The site's half alone: one account "me" with a connection of the provider before, and the keys pinned for it. */
function alone({ suspended } = {}) {
  let t = 1_800_000_000_000; const now = () => t, store = createMemoryStore({ now }), ring = createKeyRing({ keys: [newKey()], endorsements: [] }, { now });
  const old = { id: connectionId(A, "sub-ana"), value: { iss: A, sub: "sub-ana", account: "me", handle: AT_A, connectedAt: t - HOUR, pinned: ring.jwks(), ...(suspended ? { suspended } : {}) } };
  const accounts = { me: old, eve: { id: connectionId(A, "sub-eve"), value: { iss: A, sub: "sub-eve", account: "eve", handle: "eve@agents.test", connectedAt: t - HOUR, pinned: ring.jwks() } } };
  const change = createChange({ store, now, clientId: CLIENT, connections: { ofAccount: async who => accounts[who] ?? null } });
  const sign = (more = {}, signer = ring.current(), header) => { const s = Math.floor(t / 1000); return signJwt(signer, TYP, { iss: A, sub: "sub-ana", aud: CLIENT, to: AT_B, iat: s, exp: s + 3600, jti: `j-${Math.random()}`, ...more }, header); };
  return { change, sign, ring, store, accounts, skip: ms => { t += ms; }, take: (jws, account = "me", handle = AT_B) => change.accept(jws, { issuer: B, handle, account }) };
}

test("one statement, asked many times at the same moment, counts once", async () => {
  const x = alone(), jws = await x.sign(), answers = await Promise.all(Array.from({ length: 25 }, () => x.take(jws)));
  assert.equal(answers.filter(a => a.from === A).length, 1); assert.equal(answers.filter(a => a.refused === "used").length, 24);
  x.skip(2 * HOUR); assert.deepEqual(await x.take(jws), { refused: "expired" }, "and after its time it is not looked at");
});

test("a statement about somebody else's connection moves nothing, and does not use up the statement of its owner", async () => {
  const x = alone(), jws = await x.sign();
  // The same provider signed it, for the same site: only the account that is signed in is another one.
  assert.deepEqual(await x.take(jws, "eve"), { refused: "connection" }); assert.deepEqual(await x.take(jws, "nobody"), { refused: "connection" });
  assert.deepEqual(await x.take(jws, "eve", EVE_AT_B), { refused: "address" });
  assert.deepEqual(await x.take(jws), { from: A, id: connectionId(A, "sub-ana") }, "whoever tried first did not spend it");
});

test("only a key pinned for the old connection signs a statement: not a newer key, not one that the statement brings", async () => {
  const x = alone(), other = createKeyRing({ keys: [newKey()], endorsements: [] }).current(), [pin] = x.ring.jwks();
  assert.deepEqual(await x.take(await x.sign({}, other)), { refused: "signature" }, "a key of the provider that the site cannot reach from a pin");
  assert.deepEqual(await x.take(await x.sign({}, { kid: pin.kid, sign: b => other.sign(b) })), { refused: "signature" }, "another key under the pinned name");
  // A statement cannot bring its own key or change how it is checked.
  const { header, claims } = decodeJwt(await x.sign()), b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");
  for (const more of [{ alg: "none" }, { alg: "HS256" }, { crit: ["exp"] }, { typ: "JWT" }]) assert.equal((await x.take(`${b64({ ...header, ...more })}.${b64(claims)}.`)).refused, "type");
  x.accounts.me.value.pinned = []; assert.deepEqual(await x.take(await x.sign()), { refused: "signature" }, "no pins, no statement");
  delete x.accounts.me.value.pinned; assert.deepEqual(await x.take(await x.sign()), { refused: "signature" });
});

test("a suspended connection still counts, one made again after the statement does not, and an array of audiences is refused", async () => {
  const x = alone({ suspended: "keys" });
  assert.equal((await x.take(await x.sign())).from, A, "the provider before stopped answering: its pinned keys are all that is asked");
  const y = alone(), jws = await y.sign(); y.accounts.me.value.connectedAt += 2 * HOUR; assert.deepEqual(await y.take(jws), { refused: "connection" });
  assert.deepEqual(await y.take(await y.sign({ aud: [CLIENT] })), { refused: "audience" }); assert.deepEqual(await y.take(await y.sign({ aud: [CLIENT, "https://other.example/.well-known/agent-client/client.json"] })), { refused: "audience" });
  for (const bad of [{ x: 1 }, 7, null, ["a.b.c"], "a.b", "a.b.c.d", "x".repeat(5000)]) assert.equal((await y.take(bad)).refused, "form");
});

test("the door keeps the rules of proposal 0012 with the module on: no query reaches the page, and no link fills the box", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, OWN)).status, 303);
    for (const q of [`?agent_handle=${encodeURIComponent(OWN)}`, `?handle=${encodeURIComponent(EVE_AT_B)}&next=https%3A%2F%2Fevil.test%2F`, `?agent_handle=${encodeURIComponent(EVE_AT_B)}&agent_handle=${encodeURIComponent(OWN)}`]) {
      const r = await fetch(`${w.siteAt}/.well-known/agent-client/connect${q}`, { redirect: "manual", headers: { "x-account": "me" } });
      assert.deepEqual([r.status, r.headers.get("location")], [303, "/agent/connect"], q);
    }
    // The page itself, asked with the address that this very account has connected: the box is empty all the same.
    const asked = w.asked.length;
    for (const name of ["agent_handle", "handle", "login_hint"]) for (const value of [OWN, EVE_AT_B, AT_B]) {
      const html = await (await fetch(`${w.siteAt}/agent/connect?${name}=${encodeURIComponent(value)}`, { headers: { "x-account": "me" } })).text();
      assert.match(html, /name="handle"/); assert.ok(!/name="handle"[^>]* value=/.test(html), `${name}=${value}`); assert.ok(!html.includes(value));
    }
    assert.equal(w.asked.length, asked, "and no provider was asked anything");
    // A GET starts nothing, whoever sends it.
    assert.equal((await fetch(`${w.siteAt}/agent/connect?handle=${encodeURIComponent(EVE_AT_B)}`, { method: "GET", redirect: "manual", headers: { "x-account": "me" } })).status, 200);
    assert.deepEqual([(await w.connection()).issuer, (await w.connection()).handle], [A, OWN]);
  } finally { w.close(); }
});

test("a site with the module off does not read a statement, also from a provider that hands one on unasked", async () => {
  const w = await changeWorld({ site: { door: true, playbook: true } }); try {
    // Both providers are made to believe that the site takes statements. The site says nothing of the kind.
    w.siteSays = (which, path, r) => path.endsWith("/client.json") && r.json ? { ...r, json: { ...r.json, agent_provider_change: ["change-1"] } } : r;
    assert.equal((await fetch(`${w.siteAt}/.well-known/agent-client/client.json`).then(r => r.json())).agent_provider_change, undefined);
    assert.equal((await w.connect(w.a, OWN)).status, 303);
    const r = await w.a.leave({ address: OWN, to: OWN }); assert.equal(r.status, 200, r.text); const [line] = JSON.parse(r.text).connections; assert.ok(line.statement, "the provider before signed one");
    w.own = "b"; assert.equal((await w.b.arrive(r.text)).status, 303);
    const back = await w.connect(w.b, OWN), c = await w.connection();
    assert.equal(w.idTokens.at(-1).agent_provider_change, line.statement, "it reached the site, inside the ID token");
    // Exactly what a site of v0.1 or of 0.2 does: a new connection, and the person is told that the address has another agent behind.
    assert.equal(back.status, 200); assert.match(back.text, /Another agent has this address now/);
    assert.deepEqual([c.issuer, c.handle, c.changedFrom, c.addressChanged], [B, OWN, undefined, true]); assert.deepEqual(told(w), []);
    const s = decodeJwt(line.statement).claims; assert.equal(await w.siteStore.get("change", sha256(JSON.stringify([s.iss, s.jti]))), null, "and it kept no mark of it");
    assert.ok(!("changedFrom" in w.connected.at(-1)));
  } finally { w.close(); }
});

test("a provider with the module off has no page, no member and no claim of it", async () => {
  const w = await changeWorld({ a: { playbook: true }, b: { playbook: true } }); try {
    for (const p of [w.a, w.b]) {
      for (const path of ["/connections/leave", "/connections/arrive"]) assert.equal((await p.go(path)).status, 404, path);
      for (const [path, form] of [["/connections/leave", { decision: "approve" }], ["/connections/leave/review", { csrf: "x" }], ["/connections/arrive", { csrf: "x", list: "{}" }], ["/connections/arrive/0/go", { csrf: "x" }], ["/connections/arrive/all/forget", { csrf: "x" }]]) assert.equal((await p.go(path, { form })).status, 404, path);
      assert.equal(p.provider.change, undefined); assert.ok(!("agent_provider_change_supported" in p.provider.metadata()));
    }
    assert.equal((await w.connect(w.a, AT_A)).status, 303); assert.equal((await w.connect(w.b, AT_B)).status, 303);
    assert.ok(w.idTokens.every(t => !("agent_provider_change" in t))); assert.equal((await w.connection()).changedFrom, undefined);
  } finally { w.close(); }
});

test("a thief of a session at the new provider plants a list: nothing connects, nothing about the person leaves, and no address of the list is opened", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303);
    const well = host => `https://${host}/.well-known/agent-client/client.json`;
    const list = { format: "xagentconnect-connection-list-1", provider: A, address: AT_A, to: AT_B, made_at: new Date(w.now()).toISOString(), expires_at: new Date(w.now() + HOUR).toISOString(),
      connections: [{ client_id: CLIENT }, { client_id: well("sh0p.example") }, { client_id: well("127.0.0.1") }, { client_id: well("169.254.169.254") }, { client_id: well("[::1]") }, { client_id: well("localhost:8080") },
        { client_id: `${SITE}/.well-known/agent-client/../../login` }, { client_id: `${SITE}/.well-known/agent-client/client.json?next=https://evil.test` }, { client_id: `https://user:pass@shop.example/.well-known/agent-client/client.json` },
        { client_id: "javascript:alert(1)" }, { client_id: `${SITE}/.well-known/agent-client/x"><script>alert(1)</script>` }] };
    // The thief has the cookie, so the page gives them its token. They have no passkey, and the list asks for none.
    assert.equal((await w.b.arrive(JSON.stringify(list), { session: "ana2" })).status, 303);
    const page = (await w.b.go("/connections/arrive")).html, sites = (await w.b.provider.change.waiting("a")).sites;
    assert.ok(!/<script>alert|javascript:|evil\.test|user:pass|\/login/.test(page)); assert.match(page, /never used/); assert.match(page, /ana@other\.test/);
    assert.deepEqual(sites.map(x => x.host), ["shop.example", "sh0p.example", "127.0.0.1", "169.254.169.254", "[::1]", "localhost:8080"], "what cannot be the address of a site is not even a line");
    assert.equal((await w.b.connections()).length, 0); assert.equal((await w.b.provider.actions.list("a")).length, 0);
    // The one real site: its own door, with no query. Every other line: the provider asks the host itself, by the fetch
    // rules of v0.1, 10.1 (here a world that has only one site), and sends the browser nowhere when that fails.
    const before = w.toSite.length; assert.equal(await w.b.open(0), `${SITE}/.well-known/agent-client/connect`);
    assert.ok(w.toSite.slice(before).every(p => !/[?]|ana|other\.test/.test(p)), "looking for the door says nothing about the person");
    for (let i = 1; i < sites.length; i++) assert.equal(await w.b.open(i), null, sites[i].host);
    // A browser lets a form of these pages go to the provider alone, also in where its answer leads: no host of a list is ever in that policy.
    const gone = await w.b.go("/connections/arrive/0/go", { form: { csrf: w.b.fields(page).csrf } }), only = /(^|; )form-action 'self'(;|$)/;
    for (const csp of [(await w.b.go("/connections/arrive")).csp, gone.csp]) { assert.match(csp, only); assert.ok(!/shop|sh0p|example|127\.|169\.|localhost|::1/.test(csp), csp); }
    assert.deepEqual([gone.status, gone.location, gone.refresh], [200, null, `0; url=${SITE}/.well-known/agent-client/connect`], "a page of the provider that goes on by itself, and not a redirect that the browser would stop");
    assert.ok(!/evil\.test|user:pass|\/login|[?#]/.test(gone.refresh + [...gone.html.matchAll(/href="([^"]*)"/g)].map(m => m[1]).join(" ")), "and nothing of the list is in where it goes");
    const csrf = w.b.fields(page).csrf;
    for (const index of ["-1", "1e0", "0x0", "00000", " 0", "all", "__proto__", "99"]) { const r = await w.b.go(`/connections/arrive/${encodeURIComponent(index)}/go`, { form: { csrf } }); assert.deepEqual([r.status, r.location, r.refresh], [404, null, null], index); }
    assert.equal((await w.b.go("/connections/arrive/0/go", { form: { csrf: "x" } })).status, 403, "only from the person's own page");
    assert.equal((await w.b.go("/connections/arrive/0/go")).status, 404, "and never by a GET");
    // The site still has the agent of the provider before, and the person's account is as it was.
    assert.deepEqual([(await w.connection()).issuer, (await w.connection()).handle], [A, AT_A]);
  } finally { w.close(); }
});

test("the button of a site on the list cannot be pressed without end", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const r = await w.a.leave(); assert.equal((await w.b.arrive(r.text)).status, 303);
    const csrf = w.b.fields((await w.b.go("/connections/arrive")).html).csrf, press = () => w.b.go("/connections/arrive/0/go", { form: { csrf } });
    for (let n = 0; n < 60; n++) assert.equal((await press()).status, 200); const late = await press(); assert.deepEqual([late.status, late.location, late.refresh], [429, null, null]);
  } finally { w.close(); }
});
