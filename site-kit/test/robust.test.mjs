// What three reviews of the drafts for v0.2 found, each as a test: the two kits over HTTP, and somebody hostile, slow or
// mistaken on one side. The names in brackets are sections of the specification or of the proposals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkStore as checkSiteStore, createMemoryStore, createSiteKit } from "../src/index.mjs";
import { newKey, publicPart } from "../src/jose.mjs";
import { checkStore, createMemoryStore as providerStore } from "../../provider-kit/src/store.mjs";
import { CLIENT, DAY, HANDLE, HOUR, MINUTE, opaque, proposal, SITE, sleep, world } from "./world.mjs";

const open = async (t, options) => { const w = await world(options); t.after(w.close); await w.connect(); return w; };
const status = async w => (await w.list())[0]?.status;

// --- the store ------------------------------------------------------------------------------------------
test("a store whose versions are only texts keeps the promises, and everything works on it: messages, rings, moves, data and actions", async t => {
  assert.deepEqual(await checkStore(opaque(providerStore())), []); assert.deepEqual(await checkSiteStore(opaque(createMemoryStore())), []);
  const w = await open(t, { store: opaque }); await w.allow();
  const sent = await w.shop.send("me", "Is it Friday?"); await w.reply(sent.id); await w.until(() => w.news.length);
  assert.deepEqual(w.news[0].replies.map(r => r.text), ["Friday is fine."]);
  const asked = w.toProvider.length; assert.equal((await w.shop.replies("me", sent.id)).replies.length, 1, "what the ring brought was kept"); assert.equal(w.toProvider.length, asked);
  w.skip(3 * HOUR); assert.equal((await w.shop.replies("me", sent.id)).replies.length, 1, "and what comes later too");
  await w.raw(proposal()); const [p] = await w.until(async () => { const x = await w.waiting(); return x.length && x; }); await w.approve(p.id); assert.equal(w.runs.length, 1); assert.equal(await status(w), "sent");
  const { id } = await w.own({ order_id: "A-7" }); await w.approve(id); assert.equal(w.runs.length, 2);
  for (let i = 0; i < 3; i++) { w.skip(10 * DAY); await w.provider.tick(); await w.shop.tick(); }
  assert.ok(await w.shop.connection("me"), "renewed when idle"); assert.deepEqual([w.runs.length, w.bells.length], [2, 1], "a job that is done stays done");
  assert.deepEqual([w.errors, w.siteErrors], [[], []]);
});
test("checkStore finds a store that gives the same version after a write", async () => {
  for (const [check, make] of [[checkStore, providerStore], [checkSiteStore, createMemoryStore]]) {
    const inner = make(), get = inner.get; assert.match((await check({ ...inner, get: async (...a) => { const r = await get(...a); return r && { ...r, version: 1 }; } })).join(), /another version/);
  }
});

// --- actions ----------------------------------------------------------------------------------------------
test("an answer that is too long with its receipt loses its text, never the receipt, and is not taken for no answer (8.4; 0004, 5)", async t => {
  const long = (args, { ran }) => { ran({ arguments: args, recipients: Array.from({ length: 20 }, (_, i) => ({ kind: "email", value: `somebody-${i}@example.org` })), reference: "H-1" }); return "x".repeat(256 * 1024 - 1100); };
  const w = await open(t, { provider: { receipts: true }, site: { receipts: true }, run: long }), { id } = await w.own(); await w.approve(id);
  const [p] = await w.list(); assert.deepEqual([p.status, w.runs.length, w.calls.filter(m => m === "tools/call").length], ["sent", 1, 1]);
  const record = JSON.parse((await w.go(`/connections/proposals/${id}/record`)).html); assert.ok(record.receipt?.jws, "the receipt came"); assert.ok((await w.go(`/connections/proposals/${id}`)).html.includes("The answer was too long to send"));
});
test("a long text without a receipt, and a long refusal, arrive as an answer too", async t => {
  const { ActionRefused } = await import("../src/index.mjs"); let how;
  const w = await open(t, { run: () => how() }), size = 256 * 1024;
  how = () => "x".repeat(size); await w.approve((await w.own({ order_id: "A-1" })).id); assert.equal(await status(w), "sent");
  how = () => { throw new ActionRefused("n".repeat(size)); }; await w.approve((await w.own({ order_id: "A-2" })).id); assert.equal(await status(w), "site_error");
  assert.equal(w.calls.filter(m => m === "tools/call").length, 2, "neither was asked again");
  assert.match((await w.go(`/connections/proposals/${(await w.list())[0].id}`)).html, /The action was not run\. The reason was too long to send/);
  await assert.rejects(w.shop.settle("x", "y".repeat(size)), /too long/);
});
test("a final answer is final whatever is in it: the action is not sent again, and the owner sees that it was done (8.4)", async t => {
  const w = await open(t); w.fault = (to, init, r) => { if (to === "/mcp" && JSON.parse(init.body).method === "tools/call") { r.json.result.content = [{ type: { toString: 0, valueOf: 0 } }, null, 7]; r.text = JSON.stringify(r.json); } };
  await w.approve((await w.own()).id); assert.equal(w.runs.length, 1);
  for (let i = 0; i < 6; i++) { w.skip(181_000); await w.provider.tick(); }
  assert.deepEqual([w.calls.filter(m => m === "tools/call").length, await status(w)], [1, "sent"]);
});

// --- who is behind an agent (6.4) ---------------------------------------------------------------------------
test("an agent that passes to another person is a new one for every site, also after the first person was erased; that person keeps the old identifier", async t => {
  for (const leave of [w => w.provider.connections.endAll("a"), w => w.provider.eraseOwner("a"), async () => {}]) {
    const w = await open(t), ana = await w.sub(); await leave(w);
    w.agent = { ...w.agent, ownerId: "e" }; await w.connect({ account: "eve", session: "eve" }); const eve = await w.sub(); assert.notEqual(eve, ana);
    w.agent = { ...w.agent, ownerId: "z" }; await w.connect({ account: "zoe", session: "zoe" }); const zoe = await w.sub(); assert.equal(new Set([ana, eve, zoe]).size, 3);
    w.agent = { ...w.agent, ownerId: "e" }; await w.connect({ account: "eve", session: "eve" }); assert.equal(await w.sub(), eve, "stable for each person");
    w.agent = { ...w.agent, ownerId: "a" }; await w.connect(); assert.equal(await w.sub(), ana);
  }
});
test("a connection from before the marks were kept still says whose the identifier is", async t => {
  const w = await open(t), ana = await w.sub(); for (const { id } of await subjects(w)) await w.store.take("subject", id);
  w.agent = { ...w.agent, ownerId: "e" }; await w.connect({ account: "eve", session: "eve" }); assert.notEqual(await w.sub(), ana);
});
/** As a kit without marks left it: the connections, and no mark. */
const unmarked = async w => { for (const { id } of await subjects(w)) await w.store.take("subject", id); };
const eveAfter = async (w, days = 0) => { w.skip(days * DAY); w.agent = { ...w.agent, ownerId: "e" }; await w.connect({ account: "eve", session: "eve" }); return w.sub(); };
test("a connection from before the marks gets its own when it ends, whoever ends it, so it holds after the record is gone", async t => {
  for (const [who, end] of [["all of an owner", w => w.provider.connections.endAll("a")], ["one", w => w.provider.connections.end("a", w.id)], ["the site", w => w.shop.disconnect("me")]]) {
    const w = await open(t), ana = await w.sub(), id = w.id; await unmarked(w); await end(w); await w.until(async () => (await w.store.get("connection", id)).value.endedAt);
    w.skip(31 * DAY); assert.equal(await w.store.get("connection", id), null, "control: the record is gone"); assert.notEqual(await eveAfter(w), ana, who);
  }
});
test("and when the site renews it, so it holds for another client_id of that host too", async t => {
  const { createSubjects } = await import("../../provider-kit/src/subjects.mjs"), { hkdfSync } = await import("node:crypto"), w = await open(t), ana = await w.sub(); await unmarked(w);
  w.skip(2 * HOUR); await w.shop.send("me", "Good morning."); // the access token is over: the site renews first
  await subjects(w); // the mark is there again. The same key as the provider, and a client_id that nobody connected before:
  const same = createSubjects({ store: w.store, subjectKey: Buffer.from(hkdfSync("sha256", "p".repeat(40), "", "xagentconnect sub", 32)), connections: { find: async () => null } }), other = `${SITE}/other/client.json`;
  assert.equal(await same.of("1", other, "a"), ana, "control: one identifier for each host"); assert.notEqual(await same.of("1", other, "e"), ana);
  assert.notEqual(await eveAfter(w), ana);
});
test("keepMarks covers at once what nobody renews or ends: live connections, and those that ended up to 30 days before", async t => {
  for (const ended of [false, true]) {
    const w = await open(t), ana = await w.sub(); if (ended) await w.provider.connections.endAll("a"); await unmarked(w);
    await w.provider.connections.keepMarks("a"); await w.provider.connections.keepMarks("a"); await subjects(w);
    await w.store.take("connection", w.id); assert.notEqual(await eveAfter(w), ana, `ended: ${ended}`);
    w.agent = { ...w.agent, ownerId: "a" }; await w.connect(); assert.equal(await w.sub(), ana, "and Ana keeps hers");
  }
});
/** The marks have no group and no time: they are found by the id that the kit works out. */
async function subjects(w) { const { sha256 } = await import("../../provider-kit/src/jose.mjs"), id = sha256(`1\n${new URL(CLIENT).host}`); assert.ok(await w.store.get("subject", id)); return [{ id }]; }
test("the new person inherits nothing of the one before: no message, no reply, no switch and no passkey for the site", async t => {
  const w = await open(t, { provider: { playbook: true, bell: true, approvalProofs: true } }); await w.allow();
  const task = (await w.raw(null)).result.task.id; await w.reply(task, "a private answer of Ana");
  assert.match(JSON.stringify(await w.rpc("GetTask", { id: task })), /a private answer of Ana/, "control");
  w.agent = { ...w.agent, ownerId: "e" }; await w.connect({ account: "eve", session: "eve" });
  const row = (await w.siteStore.due("connection", Number.MAX_SAFE_INTEGER, 10)).find(x => x.value.account === "eve"); assert.ok(row);
  for (const { id, value } of await w.siteStore.due("connection", Number.MAX_SAFE_INTEGER, 10)) if (value.account !== "eve") await w.siteStore.take("connection", id);
  assert.doesNotMatch(JSON.stringify(await w.rpc("GetTask", { id: task })), /Ana/); assert.ok(!(await w.provider.playbook.state("e", w.id)).some(m => m.on));
});

test("a grant of another person starts with a thread of its own, also over a connection that is still live (6.5)", async () => {
  // The kit ends the earlier connection first. This is the second barrier, for one that is made in between.
  const { createConnections } = await import("../../provider-kit/src/connections.mjs"), c = createConnections({ store: providerStore(), now: Date.now, agents: {}, emit: async () => {} });
  const grant = (ownerId, grantId) => ({ agentId: "1", clientId: CLIENT, ownerId, grantId }), id = c.idOf("1", CLIENT), ana = await c.start(id, grant("a", "g1"));
  assert.equal((await c.start(id, grant("a", "g2"))).thread, ana.thread, "control: the same person goes on"); assert.notEqual((await c.start(id, grant("e", "g3"))).thread, ana.thread);
});

// --- the version of a connection (2.1; 0013, 4) ----------------------------------------------------------------
test("an address changed on the way does not leave the two sides with different versions", async t => {
  const w = await world(); t.after(w.close); const { back } = await w.connect({ change: u => u.searchParams.set("agent_profile_version", "0.1") });
  assert.notEqual(back.status, 303); assert.equal(await w.shop.connection("me"), null);
  assert.equal((await w.provider.connections.list("a")).length, 0, "and the grant was given back");
});
test("0.2 is announced only by what needs it, and without it the ID token is that of v0.1", async t => {
  const meta = async w => (await w.shop.connection("me")).version;
  assert.equal(await meta(await open(t)), "0.2");
  assert.equal(await meta(await open(t, { provider: { receipts: true, approvalProofs: true } })), "0.1");
  assert.equal(await meta(await open(t, { site: { receipts: true, door: true } })), "0.1");
});

// --- moves (0007) ---------------------------------------------------------------------------------------------
test("an operation the owner decided does not come back, however many others the site takes back meanwhile (0007, 6)", async t => {
  const w = await open(t); await w.allow(); const first = proposal(), again = () => w.raw({ ...proposal(), operation_id: first.operation_id, revision: 9 }).then(w.outcome);
  await w.raw(first); await w.refuse((await w.waiting())[0].id); assert.equal(await again(), "old");
  for (let i = 0; i < 130; i++) await w.raw({ move: "withdraw", operation_id: `other-${i}` });
  assert.equal(await again(), "old"); await w.raw({ move: "withdraw", operation_id: first.operation_id }); assert.equal(await again(), "old", "nor by taking it back afterwards");
});
test("nor when the site takes back the very one that was decided, and then many others (0007, 6)", async t => {
  const w = await open(t); await w.allow(); const first = proposal(); await w.raw(first); await w.refuse((await w.waiting())[0].id);
  await w.raw({ move: "withdraw", operation_id: first.operation_id }); for (let i = 0; i < 130; i++) await w.raw({ move: "withdraw", operation_id: `other-${i}` });
  assert.equal(await w.raw({ ...proposal(), operation_id: first.operation_id, revision: 9 }).then(w.outcome), "old"); assert.deepEqual(await w.waiting(), []);
});
test("one that ran out of time does not come back either", async t => {
  const w = await open(t); await w.allow(); const first = proposal({ expires_at: new Date(Date.now() + HOUR).toISOString() }); await w.raw(first); assert.equal((await w.waiting()).length, 1);
  w.skip(2 * HOUR); await w.provider.tick(); await w.shop.send("me", "Good morning."); assert.equal(await w.raw({ ...proposal(), operation_id: first.operation_id, revision: 2 }).then(w.outcome), "old");
});

// --- what a site publishes, read by a provider (5; 0009, 3) ------------------------------------------------------
test("a description of a wrong shape is a mistake of the site, not a failure of the provider", async t => {
  const { metadataProblem, ownAddress } = await import("../../provider-kit/src/sites.mjs"), w = await world(); t.after(w.close);
  for (const change of [{ client_name: { toString: 1 } }, { client_name: 7 }, { token_endpoint_auth_methods_supported: [{ toString: 1 }] }, { redirect_uris: [{}] }]) {
    w.fault = (to, init, r) => { if (to.endsWith("/client.json")) { r.json = { ...r.json, ...change }; r.text = JSON.stringify(r.json); } };
    w.skip(DAY); const r = await w.go((await w.start()).headers.get("location")); assert.equal(r.status, 400, JSON.stringify(change));
    assert.ok(metadataProblem(CLIENT, { status: 200, headers: new Headers({ "content-type": "application/json" }), json: { client_id: CLIENT, redirect_uris: [`${SITE}/x`], id_token_signed_response_alg: "ES256", token_endpoint_auth_methods_supported: ["none"], ...change } }));
  }
  // An address counts only as it is written: another parser could read these as somebody else's.
  for (const bad of ["https://shop.example\\@evil.test/e", " https://shop.example/e", "https://SHOP.example/e", "https://shop.example:443/e", "https://shop.example/a/../e", "https:shop.example/e", "https://shop.example/e?", "https://u@shop.example/e", ["https://shop.example/e"], null]) assert.equal(ownAddress(new URL(CLIENT), bad), undefined, String(bad));
  assert.equal(ownAddress(new URL(CLIENT), "https://shop.example/e"), "https://shop.example/e");
});
test("a list of accepted events that is not a list of texts, each once, takes nothing (0009, 3)", async t => {
  const TASK = "urn:agent-handle:event:task-updated";
  for (const [list, rings] of [[[TASK], 1], [TASK, 0], [[TASK, TASK], 0], [[TASK, 7], 0], [[TASK, null], 0], [{ 0: TASK, length: 1 }, 0]]) {
    const w = await world(); t.after(w.close); w.fault = (to, init, r) => { if (to.endsWith("/client.json")) { r.json.agent_events_accepted = list; r.text = JSON.stringify(r.json); } };
    await w.connect(); const { id } = await w.shop.send("me", "x?"); await w.reply(id); await sleep(60); assert.equal(w.bells.length, rings, JSON.stringify(list));
  }
});

// --- the bell (0009) -------------------------------------------------------------------------------------------
test("a ring without news does not call the site's code, and one with news does, once", async t => {
  const w = await open(t), { id } = await w.shop.send("me", "x?");
  for (let i = 0; i < 4; i++) { w.skip(3000); assert.equal((await w.ring(await w.mint(id))).status, 202); await sleep(30); }
  assert.equal(w.news.length, 0, "nobody answered yet");
  await w.reply(id); await w.until(() => w.news.length); for (let i = 0; i < 4; i++) { w.skip(3000); await w.ring(await w.mint(id)); await sleep(30); }
  assert.equal(w.news.length, 1); await w.reply(id, "And at eight."); w.skip(3000); await w.ring(await w.mint(id)); await w.until(() => w.news.length === 2); assert.equal(w.news[1].replies.length, 2);
});
test("a provider that rings without end is told to wait, and one in a hurry learns nothing about other connections (0009, 5)", async t => {
  const w = await open(t), { id } = await w.shop.send("me", "x?"), all = []; for (let i = 0; i < 70; i++) all.push(await w.ring(await w.mint(id)));
  const over = all.filter(r => r.status !== 202); assert.equal(all.filter(r => r.status === 202).length, 60); assert.ok(over.length === 10 && over.every(r => r.status === 503 && r.after === "60"));
  assert.equal(w.siteErrors.filter(e => /Too many rings/.test(e)).length, 1, "one line in the log");
  assert.deepEqual([(await w.ring("a.b.c")).status, (await w.ring(await w.mint(id, { sub: "nobody" }))).status], [400, 400], "without a good signature, always the same");
  w.skip(61_000); assert.equal((await w.ring(await w.mint(id))).status, 202);
});
test("a ring that somebody repeats does not use up what the provider may ring, and one over the limit counts later (0009, 5)", async t => {
  const w = await open(t), { id } = await w.shop.send("me", "x?"), seen = await w.mint(id), all = []; for (let i = 0; i < 70; i++) all.push((await w.ring(seen)).status);
  assert.deepEqual(all, [202, ...Array(69).fill(400)]); assert.equal((await w.ring(await w.mint(id))).status, 202, "the provider's own next ring");
  for (let i = 0; i < 58; i++) assert.equal((await w.ring(await w.mint(id))).status, 202);
  const over = await w.mint(id); assert.equal((await w.ring(over)).status, 503); w.skip(61_000); assert.deepEqual([(await w.ring(over)).status, (await w.ring(over)).status], [202, 400]);
});
test("what a site cannot check now is not the provider's mistake: 503 and when to come back, and the same ring counts later (v0.1, 2.3)", async t => {
  const w = await open(t), { id } = await w.shop.send("me", "x?"), get = w.siteStore.get, ring = await w.mint(id);
  w.siteStore.get = async () => { throw new Error("the database is away"); };
  const r = await w.ring(ring); assert.equal(r.status, 503); assert.match(r.after, /^\d+$/); assert.doesNotMatch(r.text, /database/);
  w.siteStore.get = get; assert.equal((await w.ring(ring)).status, 202);
});
test("the provider waits as long as the site says, up to an hour, and rings again", async t => {
  for (const [said, from, to] of [["600", 600_000, 601_000], ["999999", HOUR, HOUR + 1000], [null, 5000, 6000], ["soon", 5000, 6000]]) {
    const w = await open(t), { id } = await w.shop.send("me", "x?"); let away = true;
    w.fault = (path, init, r) => path === "/agent/events" && away ? { status: 503, headers: new Headers(said ? { "retry-after": said } : {}), text: "" } : r;
    await w.reply(id); await w.until(() => w.errors.length); away = false; await sleep(20);
    w.skip(from - 1500); await w.provider.tick(); await sleep(20); assert.equal(w.bells.length, 1, `too early: ${said}`);
    w.skip(to - from + 1500); await w.provider.tick(); await w.until(() => w.bells.length === 2);
  }
});
test("erasing a person takes the rings that wait for a site with it", async t => {
  const w = await open(t), { id } = await w.shop.send("me", "x?"); w.fault = path => path === "/agent/events" ? { status: 500, headers: new Headers(), text: "" } : undefined;
  await w.reply(id); await w.until(() => w.errors.length); await w.until(async () => (await w.store.list("bell", "a", 10)).length); await w.provider.eraseOwner("a");
  assert.deepEqual(await w.store.list("bell", "a", 10), []); w.skip(HOUR); await w.provider.tick(); assert.equal(w.bells.length, 1);
});

// --- connecting ---------------------------------------------------------------------------------------------------
test("a site that tries addresses learns nothing until the visitor goes back by hand, and all misses look the same (6.3)", async t => {
  const w = await world(); t.after(w.close); const url = (await w.start()).headers.get("location"), mine = await w.go(url), not = await w.go(url, { session: "eve" });
  assert.deepEqual([mine.status, mine.location, not.status, not.location], [200, null, 200, null]); assert.match(not.html, /cannot be connected from your account/); assert.doesNotMatch(not.html, new RegExp(HANDLE.replace(".", "\\.")));
  const { back } = await w.connect({ session: "eve" }); assert.notEqual(back.status, 303); assert.equal(await w.shop.connection("me"), null);
});
test("opening a page asks no provider anything, and many looks at once are one (Appendix A)", async t => {
  const asked = [], list = [{ name: "One", issuer: "https://one.example" }, { name: "Two", issuer: "https://two.example" }], store = { ...createMemoryStore(), durable: true }; let up = true;
  const kit = createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [newKey()] }, store, account: () => "me", onError: () => {}, providers: list, fetch: async url => { asked.push(url); await sleep(20); if (!up) throw new Error("away");
    const i = new URL(url).origin; return { status: 200, headers: new Headers({ "content-type": "application/json" }), json: { issuer: i, authorization_endpoint: `${i}/a`, token_endpoint: `${i}/t`, revocation_endpoint: `${i}/r`, jwks_uri: `${i}/j`, scopes_supported: ["openid", "agent:inbox"], code_challenge_methods_supported: ["S256"], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true, token_endpoint_auth_methods_supported: ["private_key_jwt"], token_endpoint_auth_signing_alg_values_supported: ["ES256"], id_token_signing_alg_values_supported: ["ES256"], agent_profile_versions_supported: ["0.1"], prompt_values_supported: i.includes("one") ? ["create"] : [] } }; } });
  const page = async () => { let out = ""; await kit.node({ url: "/agent/connect", method: "GET", headers: {} }, { writeHead() {}, end: b => { out = String(b); } }); return out; };
  assert.doesNotMatch((await Promise.all(Array.from({ length: 50 }, page))).join(), /One/); assert.deepEqual(await kit.providers(), []); assert.equal(asked.length, 0);
  await Promise.all(Array.from({ length: 20 }, () => kit.tick())); assert.equal(asked.length, 2); assert.deepEqual(await kit.providers(), [list[0]]); assert.match(await page(), /One/);
  up = false; const stop = kit.start(); await sleep(40); stop(); assert.equal(asked.length, 2, "still fresh"); assert.deepEqual(await kit.providers(), [list[0]]);
});

// --- keys that no longer sign (0004, 6.1) -----------------------------------------------------------------------------
test("a retired key is published apart, never among those that sign", async () => {
  const now = newKey(), old = newKey(), make = more => createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [now] }, store: createMemoryStore(), development: true, account: () => null, ...more });
  const get = async (kit, url) => { let status, out; const mine = await kit.node({ url, method: "GET", headers: {} }, { writeHead: s => { status = s; }, end: b => { out = b; } }, () => { status = 404; }); return mine ? { status, json: out && JSON.parse(out) } : { status }; };
  const path = "/.well-known/agent-client/retired-keys.json", none = make(); assert.equal((await get(none, path)).status, 404); assert.equal((await get(none, new URL(CLIENT).pathname)).json.agent_retired_keys_url, undefined);
  const kit = make({ retiredKeys: [{ key: old, from: 1, until: 2 }].map(r => ({ ...r, key: publicPart(old) })) }), doc = (await get(kit, path)).json;
  assert.deepEqual(doc, { client_id: CLIENT, retired_keys: [{ key: publicPart(old), from: 1, until: 2 }] }); assert.equal(doc.retired_keys[0].key.d, undefined);
  assert.equal((await get(kit, new URL(CLIENT).pathname)).json.agent_retired_keys_url, `${SITE}${path}`); assert.deepEqual((await get(kit, "/agent/jwks.json")).json.keys.map(k => k.kid), [now.kid]);
  for (const bad of [{}, [{ key: old, from: 1, until: 2 }], [{ key: publicPart(now), from: 1, until: 2 }], [{ key: publicPart(old), from: 2, until: 1 }], [{ key: publicPart(old), from: 1, until: 2 }, { key: publicPart(old), from: 3, until: 4 }], [null]]) assert.throws(() => make({ retiredKeys: bad }), /retiredKeys/, JSON.stringify(bad));
});
