// A person moves their agent from one provider to another (proposal 0017, a draft for a later version): both kits and
// one site over HTTP. The good ways first, then what somebody can try: the provider before, the new one, a thief of a
// session or of the file, and the same statement twice.
import test from "node:test";
import assert from "node:assert/strict";
import { sha256, signJwt } from "../../provider-kit/src/jose.mjs";
import { createKeyRing } from "../../provider-kit/src/index.mjs";
import { newKey } from "../../provider-kit/src/keys.mjs";
import { decodeJwt } from "../src/jose.mjs";
import { connectionId } from "../src/connections.mjs";
import { A, AT_A, AT_B, B, changeWorld, CLIENT, DAY, EVE_AT_B, HOUR, OWN, SITE } from "./change-world.mjs";

const TYP = "agent-provider-change+jwt";
const told = w => w.siteErrors.filter(e => e.startsWith("change:")).map(e => e.split(": ").at(-1));
/** A list with the statements of the provider before, as the person downloads it. */
async function listOf(w, more) { const r = await w.a.leave(more); assert.equal(r.status, 200, r.text); return r.text; }
/** Connected at the first provider, then all the way to the second: the list, the new provider, the site again. */
async function moved(w, { address = AT_A, to = AT_B } = {}) {
  assert.equal((await w.connect(w.a, address)).status, 303);
  const text = await listOf(w, { address, to }); if (to === OWN) w.own = "b";
  assert.equal((await w.b.arrive(text)).status, 303);
  const back = await w.connect(w.b, to); assert.equal(back.status, 303, back.text);
  return { text, back };
}
/** A statement that the provider before really signs, with what a test changes in it. */
async function statement(w, changes = {}) {
  const c = { sub: await w.a.sub() }, t = Math.floor(w.now() / 1000), change = typeof changes === "function" ? changes(t) : changes;
  return signJwt(w.a.keys.current(), change.typ ?? TYP, { iss: A, sub: c.sub, aud: CLIENT, to: AT_B, iat: t, exp: t + 3600, jti: `j-${Math.random()}`, ...change, typ: undefined });
}
/** What a new provider that does not look would do: hand on whatever statement it was given, for this person and this site. */
async function plant(w, owner, agentId, to, jws) {
  const value = { ownerId: owner, agentId, from: A, to, at: w.now(), entries: [{ clientId: CLIENT, host: "shop.example", statement: jws, until: w.now() + DAY }] };
  await w.b.provider.change.forget(owner); assert.ok(await w.b.store.create("arrival", sha256(`arrival\n${owner}`), value, { group: owner }));
}

test("a person moves from one provider to another: the list, one site after the other, and the same account at the site", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); assert.equal(await w.act(w.a), "sent"); assert.equal(w.runs.length, 1);
    const before = await w.connection(); assert.deepEqual([before.issuer, before.handle, before.changedFrom], [A, AT_A, undefined]);

    // 1. At the provider that the person leaves: the list, with the passkey.
    const list = JSON.parse(await listOf(w)), [line] = list.connections, s = decodeJwt(line.statement);
    assert.deepEqual([list.format, list.provider, list.address, list.to, list.connections.length], ["xagentconnect-connection-list-1", A, AT_A, AT_B, 1]);
    assert.deepEqual([line.client_id, line.scopes], [CLIENT, ["agent:inbox", "agent:act"]]);
    assert.deepEqual([s.header.typ, s.header.alg, s.claims.iss, s.claims.aud, s.claims.to, s.claims.exp - s.claims.iat], [TYP, "ES256", A, CLIENT, AT_B, 7 * 24 * 3600]);
    assert.equal(s.claims.sub, await w.a.sub(), "the name that this site knows the agent by, and no other");
    assert.deepEqual(Object.keys(line).sort(), ["client_id", "connected_at", "scopes", "statement"], "no token, no key and no permission is in the file");
    assert.deepEqual(w.a.events.filter(e => e.type === "connection_list_made").map(e => [e.ownerId, e.handle, e.to]), [["a", AT_A, AT_B]], "the person is told that a list was made");
    assert.equal((await w.a.connections()).length, 1, "nothing ends by making the list");

    // 2. At the new provider: the list is kept, and each site has one button.
    assert.equal((await w.b.arrive(JSON.stringify(list))).status, 303);
    assert.deepEqual((await w.b.provider.change.waiting("a")).sites, [{ host: "shop.example", connected: false, statement: true }]);
    assert.equal((await w.b.connections()).length, 0, "the list connects nothing");
    const to = await w.b.open(0); assert.equal(to, `${SITE}/.well-known/agent-client/connect?agent_handle=${encodeURIComponent(AT_B)}`, "the door of the site itself");

    // 3. At the site: the person types the new address. A link never fills the box with an address that the account does not have.
    const asked = w.asked.length, door = await fetch(w.siteAt + new URL(to).pathname + new URL(to).search, { redirect: "manual" }); assert.equal(door.status, 303);
    const page = await (await fetch(w.siteAt + door.headers.get("location"), { headers: { "x-account": "me" } })).text(); assert.match(page, /name="handle"/); assert.ok(!page.includes("other.test")); assert.equal(w.asked.length, asked, "no provider was asked anything");
    const back = await w.connect(w.b, AT_B); assert.equal(back.status, 303, back.text); assert.match(back.page.html, /Connect with passkey/, "the consent of a new connection, in full");

    // 4. The same account has the new agent, and the site knows that it takes the place of the one before.
    assert.equal(w.idTokens.at(-1).agent_provider_change, line.statement, "handed on as it was, in the ID token of the code exchange"); assert.equal(w.idTokens[0].agent_provider_change, undefined);
    const now = await w.connection(); assert.deepEqual([now.issuer, now.handle, now.changedFrom, now.addressChanged, now.suspended], [B, AT_B, A, undefined, null]);
    assert.deepEqual(w.connected.at(-1), { account: "me", handle: AT_B, issuer: B, sub: await w.b.sub(), changedFrom: A });
    assert.equal(await w.siteStore.get("connection", connectionId(A, s.claims.sub)), null, "the connection before is over here");
    assert.equal((await w.a.connections()).length, 0, "and the provider before was told to end it");
    assert.deepEqual((await w.b.provider.change.waiting("a")).sites, [{ host: "shop.example", connected: true, statement: true }]);
    assert.deepEqual(told(w), []); assert.deepEqual([...w.a.errors, ...w.b.errors], []);

    // 5. Nothing was approved at the new provider but the connection. An action takes the owner's passkey there, as always.
    assert.equal((await w.b.provider.actions.list("a")).length, 0); assert.equal(await w.act(w.b, { order: "A-2" }), "sent"); assert.deepEqual(w.runs, [{ order_id: "A-1" }, { order_id: "A-2" }]);
  } finally { w.close(); }
});

test("an address in a domain of the person's own stays, and the site does not take the new agent for a stranger", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, OWN)).status, 303);
    // The link of the new provider fills the box in, because it is the address that this account has. For nobody else, and no other address.
    const page = async (handle, account) => (await fetch(`${w.siteAt}/agent/connect?agent_handle=${encodeURIComponent(handle)}`, { headers: { "x-account": account } })).text(), asked = w.asked.length;
    assert.match(await page(OWN, "me"), /name="handle"[^>]* value="ana@ana\.example"/); assert.match(await page("@Ana@Ana.Example", "me"), / value="ana@ana\.example"/);
    for (const [handle, account] of [[OWN, "eve"], [EVE_AT_B, "me"], [AT_A, "me"], ['"><script>', "me"]]) { const html = await page(handle, account); assert.ok(!/name="handle"[^>]* value=/.test(html), handle); assert.ok(!html.includes("<script>")); }
    assert.equal(w.asked.length, asked, "and a link asks no provider anything");
    const { back } = await moved(w, { address: OWN, to: OWN }), c = await w.connection();
    assert.deepEqual([c.issuer, c.handle, c.changedFrom, c.addressChanged], [B, OWN, A, undefined]); assert.equal(back.location, "/"); assert.deepEqual(told(w), []);
  } finally { w.close(); }
});

test("without a statement the same address with another provider behind is told to the person, as today", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, OWN)).status, 303); w.own = "b";
    const back = await w.connect(w.b, OWN), c = await w.connection(); assert.equal(back.status, 200); assert.match(back.text, /Another agent has this address now/);
    assert.deepEqual([c.issuer, c.changedFrom, c.addressChanged], [B, undefined, true]);
  } finally { w.close(); }
});

test("a site of v0.1 or of 0.2 without the module gets no statement: the person connects again, and it is a new connection", async () => {
  const w = await changeWorld({ site: { door: true, playbook: true } }); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303);
    const text = await listOf(w), [line] = JSON.parse(text).connections; assert.equal(line.statement, undefined); assert.equal(line.client_id, CLIENT, "it is on the list all the same");
    await w.b.arrive(text); assert.deepEqual((await w.b.provider.change.waiting("a")).sites, [{ host: "shop.example", connected: false, statement: false }]);
    // The link is the same, and the site does not read what it does not know.
    const page = await (await fetch(`${w.siteAt}/agent/connect?agent_handle=${encodeURIComponent(AT_B)}`, { headers: { "x-account": "me" } })).text(); assert.ok(!page.includes("ana@other.test"));
    assert.equal((await w.connect(w.b, AT_B)).status, 303); const c = await w.connection();
    assert.deepEqual([c.issuer, c.handle, c.changedFrom], [B, AT_B, undefined]); assert.equal((await w.a.connections()).length, 0, "one agent for an account: the one before ended");
    // Also when the site has the module and the provider before has not: a statement that the new provider was given is not handed to a site that did not ask.
    await plant(w, "a", "1", AT_B, "x.y.z"); assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.equal((await w.connection()).changedFrom, undefined); assert.deepEqual(told(w), []);
    assert.equal(w.idTokens.length, 3); assert.ok(w.idTokens.every(t => !("agent_provider_change" in t)), "no ID token of this site carried one");
  } finally { w.close(); }
});

test("the provider before is gone: the statement it signed still counts, and without one the person connects again", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const text = await listOf(w);
    w.down.add("a"); await w.b.arrive(text);
    const back = await w.connect(w.b, AT_B); assert.equal(back.status, 303, back.text);
    assert.deepEqual([(await w.connection()).issuer, (await w.connection()).changedFrom], [B, A], "checked with the keys that the site pinned, and nobody was asked");
    assert.ok(w.siteErrors.some(e => e.startsWith("revoke:")), "the site could not tell it of the end, and says so");
  } finally { w.close(); }
  const v = await changeWorld(); try {
    assert.equal((await v.connect(v.a, AT_A)).status, 303); v.down.add("a"); // gone before the person took a list
    assert.equal((await v.connect(v.b, AT_B)).status, 303); const c = await v.connection(); assert.deepEqual([c.issuer, c.changedFrom, c.suspended], [B, undefined, null]);
    assert.equal(await v.act(v.b), "sent");
  } finally { v.close(); }
});

test("the provider before does not help: it has no page for the list, and the person connects again all the same", async () => {
  const w = await changeWorld({ a: { playbook: true } }); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303);
    assert.equal((await w.a.go("/connections/leave")).status, 404);
    assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.deepEqual([(await w.connection()).issuer, (await w.connection()).changedFrom], [B, undefined]);
  } finally { w.close(); }
});

test("the provider before lies: a statement about an account that is not signed in moves nothing", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303);
    // Its own key, the right site, the name of ana's agent, and the address of somebody else at the new provider.
    await plant(w, "e", "9", EVE_AT_B, await statement(w, { to: EVE_AT_B }));
    const back = await w.connect(w.b, EVE_AT_B, { account: "eve", session: "eve1", by: "e" }); assert.equal(back.status, 303, back.text);
    assert.deepEqual(told(w), ["connection"]);
    const eve = await w.connection("eve"), ana = await w.connection("me");
    assert.deepEqual([eve.handle, eve.changedFrom], [EVE_AT_B, undefined], "her own account, as a new connection");
    assert.deepEqual([ana.issuer, ana.handle, ana.suspended], [A, AT_A, null], "the account it was about is as it was"); assert.equal(await w.act(w.a), "sent");
  } finally { w.close(); }
});

test("the provider before lies in the list: no address of the list is opened, and nothing in it is a permission", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303);
    const list = JSON.parse(await listOf(w));
    Object.assign(list.connections[0], { connect_url: "https://evil.test/login", scopes: ["agent:inbox", "agent:act", "everything"], standing_permissions: [{ replies: true }], playbook: ["inform:orders"], approved: true });
    list.connections.push({ client_id: "https://evil.test/login", statement: list.connections[0].statement }, { client_id: "http://shop.example/.well-known/agent-client/client.json" }, { client_id: CLIENT }, "words", null);
    assert.equal((await w.b.arrive(JSON.stringify(list))).status, 303);
    assert.deepEqual((await w.b.provider.change.waiting("a")).sites.map(s => s.host), ["shop.example"], "only what can be the address of a site, once");
    assert.equal(await w.b.open(0), `${SITE}/.well-known/agent-client/connect?agent_handle=${encodeURIComponent(AT_B)}`);
    assert.equal((await w.b.connections()).length, 0); assert.equal((await w.b.provider.actions.list("a")).length, 0);
    assert.equal((await w.connect(w.b, AT_B)).status, 303); const [c] = await w.b.connections();
    assert.deepEqual((await w.b.provider.playbook.state("a", c.id)).filter(m => m.on), [], "what the site may start is off, whatever the list said");
    const html = (await w.b.go("/connections/arrive")).html; assert.ok(!html.includes("evil.test")); assert.ok(!html.includes("everything"));
  } finally { w.close(); }
});

test("a list is refused whole when it is not one, when it is for another address, and when it was made here", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const good = JSON.parse(await listOf(w));
    const bad = async (change, words, session) => { const v = structuredClone(good); change(v); const r = await w.b.arrive(typeof v.raw === "string" ? v.raw : JSON.stringify(v), { session }); assert.equal(r.status, 400, r.html); assert.match(r.html, words); };
    await bad(v => { v.raw = "{"; }, /not JSON/); await bad(v => { v.raw = '{"format":"xagentconnect-connection-list-1","format":"x"}'; }, /same key twice/);
    await bad(v => { v.format = "xagentconnect-export-1"; }, /format/); await bad(v => { v.provider = "http://agents.test"; }, /which provider/); await bad(v => { v.provider = B; }, /made here/);
    await bad(v => { v.to = "Ana@Other.Test"; }, /address that it is for/); await bad(v => { v.connections = Array.from({ length: 101 }, (_, i) => ({ client_id: `https://s${i}.example/.well-known/agent-client/client.json` })); }, /more than 100/); await bad(v => { v.note = "x".repeat(81 * 1024); }, /larger than 80 KB/);
    await bad(() => {}, /not an agent of yours here/, "eve1"); // somebody else found the file
    await bad(v => { v.to = OWN; }, /not an agent of yours here/); // an address that this provider does not serve for the person now
    assert.equal(await w.b.provider.change.waiting("a"), null); assert.equal(await w.b.provider.change.waiting("e"), null);
    assert.equal((await w.b.go("/connections/arrive", { form: { csrf: "x", list: JSON.stringify(good) } })).status, 403, "only from the person's own page");
  } finally { w.close(); }
});

test("the provider before goes on after the move: the site takes nothing more from it", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const text = await listOf(w); await w.b.arrive(text);
    // It does not confirm the end, and keeps its record of the connection.
    w.block = (p, path) => p === "a" && path === "/revoke";
    assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.equal((await w.connection()).changedFrom, A);
    assert.equal((await w.a.connections()).length, 1); assert.notEqual(await w.act(w.a, { order: "X-1" }), "sent");
    assert.deepEqual(w.runs, [], "nothing of the provider before runs at the site");
    assert.equal(await w.act(w.b, { order: "B-1" }), "sent"); assert.deepEqual(w.runs, [{ order_id: "B-1" }]);
  } finally { w.close(); }
});

test("a stolen session at the provider before makes no list: it takes the passkey, and the person hears of every list", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303);
    // The thief has the cookie and a passkey of their own, and wants the connections for an address of theirs.
    const r = await w.a.leave({ to: EVE_AT_B, by: "e" }); assert.equal(r.status, 403, r.text); assert.ok(!r.text.includes("statement"));
    const csrf = w.a.fields((await w.a.go("/connections/leave")).html).csrf;
    for (const form of [{ address: AT_A, to: EVE_AT_B, decision: "approve" }, { address: AT_A, to: EVE_AT_B, decision: "approve", assertion: "{}" }, { csrf, address: AT_A, to: EVE_AT_B, decision: "approve" }]) assert.equal((await w.a.go("/connections/leave", { form })).status, 403);
    // A passkey press that the person gave for one address does not make a list for another.
    const review = await w.a.go("/connections/leave/review", { form: { csrf, address: AT_A, to: AT_B } }), press = w.a.signed(review.html);
    assert.equal((await w.a.go("/connections/leave", { form: { ...press, to: EVE_AT_B } })).status, 403);
    assert.equal((await w.a.go("/connections/leave", { form: press })).status, 403, "and it worked once");
    assert.deepEqual(w.a.events.filter(e => e.type === "connection_list_made"), []);
    assert.equal((await w.a.go("/connections/leave/review", { form: { csrf: "x", address: AT_A, to: AT_B } })).status, 403);
    assert.equal((await w.a.go("/connections/leave/review", { form: { csrf, address: AT_B, to: AT_B } })).status, 400, "only an agent of the person here");
    assert.equal((await w.a.go("/connections/leave/review", { form: { csrf, address: AT_A, to: "not an address" } })).status, 400);
  } finally { w.close(); }
});

test("a stolen file moves nothing: the statements in it are for one address, and for the account that is signed in", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const text = await listOf(w), jws = JSON.parse(text).connections[0].statement;
    // The thief rewrites the list for an address of their own: the kit of the new provider drops the statement.
    const mine = JSON.parse(text); mine.to = EVE_AT_B; assert.equal((await w.b.arrive(JSON.stringify(mine), { session: "eve1" })).status, 303);
    assert.deepEqual((await w.b.provider.change.waiting("e")).sites, [{ host: "shop.example", connected: false, statement: false }]);
    // A new provider that hands it on all the same: the site refuses it for the address, in the thief's account...
    await plant(w, "e", "9", EVE_AT_B, jws);
    assert.equal((await w.connect(w.b, EVE_AT_B, { account: "eve", session: "eve1", by: "e" })).status, 303); assert.deepEqual(told(w), ["address"]);
    // ...and in the account of the person, with a session of the site that the thief stole as well. What that session
    // could always do is all it does: v0.1 lets whoever is signed in connect an agent. The statement adds nothing.
    assert.equal((await w.connect(w.b, EVE_AT_B, { account: "me", session: "eve1", by: "e" })).status, 303); assert.deepEqual(told(w), ["address", "address"]);
    assert.equal((await w.connection("me")).changedFrom, undefined);
    // The thief has no way to make the address of the person answer for them, so the statement as it is stays unused.
    assert.equal((await w.connect(w.b, AT_B, { account: "eve", session: "eve1", by: "e" })).page.html.includes("Connect with passkey"), false, "the new provider does not let them connect the person's agent");
  } finally { w.close(); }
});

test("a statement counts once, not for a connection that was made again, and not after its time", async () => {
  const w = await changeWorld(); try {
    await moved(w); assert.equal((await w.connection()).changedFrom, A);
    // The person goes back within the half minute that clocks may differ, and the new provider hands the statement on again.
    assert.equal((await w.connect(w.a, AT_A)).status, 303); assert.equal((await w.connection()).issuer, A);
    assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.deepEqual(told(w), ["used"]); assert.deepEqual([(await w.connection()).issuer, (await w.connection()).changedFrom], [B, undefined]);
    // Later: the connection with the provider before is another grant than the one the statement was about.
    w.skip(HOUR); assert.equal((await w.connect(w.a, AT_A)).status, 303); w.skip(HOUR);
    assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.deepEqual(told(w), ["used", "connection"]);
    // After 7 days the new provider does not hand it on, and a site that got it would refuse it.
    w.skip(8 * DAY); assert.equal((await w.connect(w.a, AT_A)).status, 303); assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.deepEqual(told(w), ["used", "connection"]);
    assert.deepEqual((await w.b.provider.change.waiting("a")).sites, [{ host: "shop.example", connected: true, statement: false }]);
  } finally { w.close(); }
});

test("what a site refuses in a statement, one by one, and the connection is made all the same as a new one", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303);
    const ring = createKeyRing({ keys: [newKey()], endorsements: [] }, { now: w.now });
    /** Everything right but the key: another one under the kid of the provider. */
    const forged = async () => { const { header, claims } = decodeJwt(await statement(w)), signer = ring.current(); return signJwt({ kid: header.kid, sign: b => signer.sign(b) }, TYP, claims); };
    const cases = [["type", { typ: "JWT" }], ["audience", { aud: "https://other.example/.well-known/agent-client/client.json" }], ["same_provider", { iss: B }], ["address", { to: OWN }],
      ["time", t => ({ exp: t + 8 * 24 * 3600 })], ["time", t => ({ iat: t + 600, exp: t + 900 })], ["expired", t => ({ iat: t - 7200, exp: t - 3600 })], ["form", { jti: undefined }], ["form", () => "not a statement"],
      ["connection", { sub: "somebody-else" }], ["connection", { iss: "https://third.test" }], ["connection", t => ({ iat: t - 3600 })], ["signature", forged]];
    for (const [word, how] of cases) {
      w.skip(61_000); // the site lets an account look up ten addresses a minute
      const jws = how === forged ? await forged() : typeof how === "function" && typeof how(0) === "string" ? how(0) : await statement(w, how);
      await plant(w, "a", "1", AT_B, jws); const n = told(w).length;
      assert.equal((await w.connect(w.b, AT_B)).status, 303, word); assert.equal(told(w)[n], word); assert.deepEqual([(await w.connection()).issuer, (await w.connection()).changedFrom], [B, undefined], word);
      assert.equal((await w.connect(w.a, AT_A)).status, 303); // back, for the next one
    }
  } finally { w.close(); }
});
