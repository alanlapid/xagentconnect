// An address is given out once (proposal 0013, section 6), and the end of an operator: 0003, 0004 and the export.
import test from "node:test";
import assert from "node:assert/strict";
import { createProvider } from "../src/index.mjs";
import { verifiedBy, decodeJwt } from "../src/jose.mjs";
import { CLINIC, clientOf, DAY, HOUR, INJECTED, ISSUER, SHOP, VALUES, world } from "./starts-world.mjs";

const finger = (w, handle) => w.go(`/.well-known/webfinger?resource=${encodeURIComponent(`acct:${handle}`)}`, { as: null });
const card = (w, handle) => w.go(`/agents/${handle}/agent-card.json`, { as: null });
const say = (w, access, text = "Hello", handle = "ana@agents.test") => w.provider.fetch(new Request(`${ISSUER}/agents/${handle}/a2a`, { method: "POST", headers: { authorization: `Bearer ${access}`, "a2a-version": "1.0", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId: text, role: "ROLE_USER", parts: [{ text }] } } }) }));
/** What the kit does without being waited for. It looks at most 250 times, so a slow machine only takes longer. */
const until = async (what, ok) => { for (let n = 0; n < 250; n++) { await new Promise(done => setTimeout(done, 20)); if (await ok()) return; } assert.fail(`never: ${what}`); };
/** The product gives ana's name to eve. */
const passTo = (w, ownerId, change = {}) => { w.agents[0] = { ...w.agents[0], id: "9", ownerId, ...change }; };

test("E1 and E7: an address that had a holder does not exist for anybody else, and nothing passes over", async () => {
  const w = world(), { c, agent } = await w.ready(), r = await w.ask(agent); await say(w, c.access_token, "For Ana only"); assert.equal((await finger(w, "ana@agents.test")).status, 200);
  for (const change of [{}, { id: "1" }]) {
    passTo(w, "b", change); const mine = await finger(w, "ana@agents.test"), unknown = await finger(w, "nobody@agents.test"); assert.deepEqual([mine.status, mine.html, [...mine.headers]], [404, unknown.html, [...unknown.headers]], "as one that never was");
    assert.equal((await card(w, "ana@agents.test")).status, 404); assert.match((await w.connect({ as: "b", handle: "ana@agents.test" })).html, /cannot be connected from your account/); assert.equal((await say(w, c.access_token, "again")).status, 401);
  }
  assert.deepEqual([await w.provider.messages.list("b"), await w.provider.actions.list("b"), await w.provider.connections.list("b")], [[], [], []]); assert.equal((await w.go(w.path(r.id), { as: "b" })).status, 404); assert.ok(w.errors.some(e => /belonged to another account before/.test(e)));
  passTo(w, "a", { id: "1" }); assert.equal((await finger(w, "ana@agents.test")).status, 200, "its holder still has it");
});
test("E2: a deleted address stays deleted, also after everything about the person is erased", async () => {
  const w = world(), marks = [], create = w.store.create; w.store.create = (kind, ...a) => { if (kind === "address") marks.push(JSON.stringify(a)); return create(kind, ...a); };
  const { c } = await w.ready(); await w.provider.eraseOwner("a"); passTo(w, "e"); w.people.e = w.people.b;
  assert.equal((await finger(w, "ana@agents.test")).status, 404); assert.equal(await w.provider.addresses.claim("e", "ana@agents.test"), false); assert.equal(await w.provider.addresses.free("ana@agents.test"), false); assert.equal((await say(w, c.access_token)).status, 401);
  assert.equal(await w.provider.addresses.free("eve@agents.test"), true); assert.equal(await w.provider.addresses.claim("e", "eve@agents.test"), true); passTo(w, "e", { handle: "eve@agents.test" }); assert.equal((await finger(w, "eve@agents.test")).status, 200, "a new name works");
  assert.ok(marks.length >= 2 && marks.every(m => !/ana|agents\.test|"a"/.test(m.replace(/"[\w-]{43}"/g, '"mac"')) && !/ana@|agents\.test|"a"/.test(m)), "a mark names nobody"); // the 43 letters of a MAC may spell "ana"
});
test("E2: also when nobody ever looked at the address, and under 0.1, for the day that 0.2 is turned on", async () => {
  const w = world({ version: "0.1", catalogue: null }); await w.provider.eraseOwner("a"); passTo(w, "b"); assert.equal((await finger(w, "ana@agents.test")).status, 200, "0.1 is as it was"); w.restart({ experimental: { bell: true } }); assert.equal((await finger(w, "ana@agents.test")).status, 404);
});
test("E3: the two forms of a name in your own domain are one address; another name is another", async () => {
  const w = world(); assert.equal((await finger(w, "ana@agents.test")).status, 200); w.agents.push({ id: "7", ownerId: "b", handle: "ana.agents.test", discoverable: true }, { id: "8", ownerId: "b", handle: "ana.b@agents.test", discoverable: true });
  assert.equal((await card(w, "ana.agents.test")).status, 404); assert.equal((await card(w, "ana.b@agents.test")).status, 200); assert.equal(await w.provider.addresses.claim("a", "ana.agents.test"), true);
});
test("E4 and E6: names deleted before are reserved for nobody, and of many at once one gets a name", async () => {
  const w = world(); assert.equal(await w.provider.addresses.reserve(["old@agents.test", "older@agents.test"]), 2); assert.equal(await w.provider.addresses.reserve(["old@agents.test"]), 0); for (const who of ["a", "b"]) assert.equal(await w.provider.addresses.claim(who, "old@agents.test"), false);
  const won = await Promise.all(Array.from({ length: 20 }, (_, i) => w.provider.addresses.claim(`p${i}`, "new@agents.test"))); assert.equal(won.filter(Boolean).length, 1); await assert.rejects(w.provider.addresses.claim("a", "Not A Handle"), /normalized/); await assert.rejects(w.provider.addresses.reserve(["X"]), /normalized/);
});
test("a domain of the person's own can change hands with a new proof, and the new holder inherits nothing", async () => {
  let proven = true; const w = world({ domainProven: async () => proven }); w.agents.push({ id: "5", ownerId: "a", handle: "ana.example", discoverable: true }); const c = await w.connect({ handle: "ana.example" }); await say(w, c.access_token, "secret of Ana", "ana.example");
  const agent = await w.agent(); await w.allow(agent, c.id); const r = await w.ask(agent);
  w.agents.at(-1).ownerId = "b"; assert.equal((await card(w, "ana.example")).status, 404, "not by itself"); proven = false; await assert.rejects(w.provider.addresses.newHolder("b", "ana.example"), /not proved/); proven = true; await assert.rejects(w.provider.addresses.newHolder("a", "ana.example"), /not proved/); await w.provider.addresses.newHolder("b", "ana.example");
  assert.equal((await card(w, "ana.example")).status, 200); const next = await w.connect({ as: "b", handle: "ana.example" }); assert.notEqual(next.claims.sub, c.claims.sub, "for the site it is somebody else"); assert.equal((await say(w, c.access_token, "x", "ana.example")).status, 401);
  assert.deepEqual([(await w.provider.messages.list("b")).length, (await w.provider.actions.list("b")).length, (await w.provider.starts.list("b")).length], [0, 0, 0]); assert.equal((await w.provider.actions.get("a", r.id)).status, "cancelled"); w.agents[0].ownerId = "b"; await assert.rejects(w.provider.addresses.newHolder("b", "ana@agents.test"), /given out once/);
});
test("the rule cannot be turned off in production", () => {
  const w = world(), before = process.env.NODE_ENV; process.env.NODE_ENV = "production"; try { assert.throws(() => createProvider({ ...w.config, reuseAddresses: true }), /reuseAddresses: only with development/); } finally { if (before === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = before; }
  assert.throws(() => createProvider({ ...w.config, development: undefined, reuseAddresses: true }), /reuseAddresses/);
});

// --- the end of an operator ---------------------------------------------------------------------------------------
test("D1, D2 and C1: thirty days, no new connections, then each site is told and confirms (0003)", async () => {
  const w = world(), { c } = await w.ready(), { closing } = w.provider; await assert.rejects(closing.end("a"), /announce/); await assert.rejects(closing.announce({ at: w.now() + 29 * DAY }), /30 days/); await assert.rejects(closing.announce({ at: "soon" }), /30 days/);
  await closing.announce({ at: new Date(w.now() + 31 * DAY), owners: ["a", "b"] }); await w.tick(); const told = () => w.events.filter(e => e.type === "closing").map(e => e.ownerId).sort(); await until("both owners were told", () => told().length >= 2); assert.deepEqual(told(), ["a", "b"]); assert.match((await w.go("/connections/")).html, /Agents closes on .*download your data/s);
  const no = await w.connect({ site: CLINIC }); assert.deepEqual([no.status, /takes no new connections/.test(no.html)], [403, true]); assert.equal((await say(w, c.access_token)).status, 200, "what there is goes on"); await assert.rejects(closing.end("a"), /the date you announced/); await assert.rejects(closing.announce({ at: w.now() + DAY }), /30 days/, "nor is it brought forward");
  await w.skip(31 * DAY); assert.equal(await closing.end("a"), 1); await until("the site answered the notice", async () => (await w.provider.connections.ended("a")).some(e => e.state !== "telling")); assert.equal(w.notices.length, 1); const [e] = await w.provider.connections.ended("a"); assert.equal(e.state, "stopped"); assert.equal(w.events.find(e => e.type === "ended").by, "provider_closed"); assert.equal((await say(w, c.access_token)).status, 401);
});
test("D2: a consent page opened before the announcement connects nothing after it; taking the date back opens again", async () => {
  const w = world(), q = new URLSearchParams({ response_type: "code", client_id: clientOf(SHOP), redirect_uri: `${SHOP}/back`, scope: "openid agent:inbox", resource: `${ISSUER}/agents/ana@agents.test/a2a`, login_hint: "ana@agents.test", agent_profile_version: "0.2", state: "s", nonce: "n", code_challenge: "A".repeat(43), code_challenge_method: "S256" }), page = await w.go(`/authorize?${q}`);
  await w.provider.closing.announce({ at: w.now() + 31 * DAY }); assert.equal((await w.go("/connections/consent", { form: w.signed(page.html) })).status, 403); assert.equal(await w.provider.closing.cancel(), true); assert.ok((await w.connect()).id);
});
test("C1: a site that is away is told again, and the notice survives that the person is erased", async () => {
  const w = world(), { c } = await w.ready(); w.shop.down = true; await w.provider.connections.end("a", c.id); await w.tick(); assert.equal((await w.provider.connections.ended("a"))[0].state, "telling"); await w.provider.eraseOwner("a"); w.shop.down = false; await w.tick(HOUR); await w.tick(HOUR); assert.equal(w.notices.length, 1);
});
test("D3, C3 and C4: the export has what was signed on both sides, can be checked with it alone, and has no secret", async () => {
  const w = world({ recordDays: 400 }), { c, agent } = await w.ready({ helpers: true }), helper = await w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [await w.ref(agent)], perDay: 1 }), r = await w.ask(agent); await w.approve(r.id); await say(w, c.access_token, "A message for Ana");
  assert.deepEqual((await w.provider.actions.receipts("a")).map(x => [x.proposalId, x.receipt, x.says]), [[r.id, "valid", "done"]]); await w.provider.connections.end("a", c.id); await until("the site answered the notice", async () => (await w.provider.connections.ended("a")).some(e => e.state !== "telling"));
  const out = await w.provider.exportOwner("a"), text = JSON.stringify(out), [done] = out.actions, [end] = out.notices_of_the_end;
  assert.deepEqual([out.format, out.addresses, out.connections[0].sub, out.connections[0].version, out.messages[0].message, done.status, done.asked.agent], ["xagentconnect-export-1", ["ana@agents.test"], c.claims.sub, "0.2", "A message for Ana", "sent", "Planner"]);
  assert.ok(verifiedBy(done.receipt.jws, [done.receipt.site_key])); assert.ok(verifiedBy(end.acknowledgement, [end.site_key])); assert.equal(decodeJwt(end.acknowledgement).claims.sub ?? c.claims.sub, c.claims.sub); assert.equal(end.state, "already_executed");
  for (const secret of [c.access_token, c.refresh_token, agent.key, helper.key, w.config.pairwiseSecret]) assert.ok(!text.includes(secret)); assert.ok(!/"d":|"key":"xa|grantId|sha256\(/.test(text)); assert.ok(!text.includes("bo@agents.test")); const b = await w.provider.exportOwner("b"); assert.deepEqual([b.connections, b.actions, b.messages], [[], [], []]);
  await w.skip(300 * DAY); assert.equal((await w.provider.exportOwner("a")).actions[0].receipt.checked, "valid", "kept as long as you chose"); await w.skip(101 * DAY); assert.equal((await w.provider.exportOwner("a")).actions.length, 0);
  assert.throws(() => world({ recordDays: 7 }), /recordDays/);
});
test("C3: a missing receipt is listed as missing, and the action stays as the site answered it", async () => {
  const w = world(), { agent } = await w.ready(), call = w.shop.ledger.call; w.shop.ledger.call = async (...a) => { const r = await call(...a); return { ...r, result: { ...r.result, _meta: undefined } }; }; const r = await w.ask(agent); await w.approve(r.id); assert.deepEqual((await w.provider.actions.receipts("a")).map(x => [x.status, x.receipt]), [["sent", "missing"]]); assert.ok(!JSON.stringify(await w.provider.actions.receipts("a")).includes(INJECTED));
});
test("D4: the download takes the passkey of that person, for that and nothing else", async () => {
  const w = world(), { agent } = await w.ready(), { id } = await w.ask(agent, VALUES), page = async () => (await w.go("/connections/export")).html; assert.equal((await w.go("/connections/export", { as: null })).status, 303);
  for (const form of [{ decision: "approve" }, w.signed(await page(), "b"), w.signed(await page(), "a", 0x01), w.signed((await w.go(w.path(id))).html)]) assert.equal((await w.go("/connections/export", { form })).status, 403); assert.equal((await w.go("/connections/export", { session: "two", form: w.signed(await page()) })).status, 403);
  const form = w.signed(await page()), got = await w.go("/connections/export", { form }); assert.equal(got.status, 200); assert.match(got.headers.get("content-disposition"), /attachment/); assert.equal(got.headers.get("cache-control"), "no-store"); assert.equal(JSON.parse(got.html).addresses[0], "ana@agents.test"); assert.equal((await w.go("/connections/export", { form })).status, 403, "once"); assert.equal((await w.go("/connections/export", { form: { answer: "refuse" } })).status, 303);
});
