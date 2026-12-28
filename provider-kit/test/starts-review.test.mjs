// Proposal 0005, the export and the end of an operator: what three reviews found, one test for each, with what should happen.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createLocalApi } from "../src/local-api.mjs";
import { random } from "../src/jose.mjs";
import { CLINIC, clientOf, DAY, HOUR, MINUTE, SHOP, VALUES, world } from "./starts-world.mjs";

const ARGS = { size: 2, slot: "DINNER", source: "agent" }, sha256 = v => createHash("sha256").update(v).digest("base64url");
const refused = async (promise, code, what) => assert.deepEqual(await promise, { refused: code }, what);
/** What the site answers never arrives, until the 15 minutes of the call are over. */
const lose = async w => { w.shop.mute = true; for (let i = 0; i < 14; i++) await w.tick(2 * MINUTE); w.shop.mute = false; };
const own = async (w, c, args = ARGS) => { const p = await w.provider.actions.propose({ ownerId: "a", connectionId: c.id, tool: "book_table", args, instruction: "book" }); await w.approve(p.id); return p; };
const paused = async w => (await w.provider.starts.list("a"))[0].permissions[0].paused;

// --- the same action twice ---------------------------------------------------------------------------------
test("an outcome that nobody knows stays unknown when a later attempt did nothing, and ends when one was done", async () => {
  const w = world(), { c, agent } = await w.ready(), first = await w.ask(agent); w.shop.mute = true; await w.approve(first.id); await lose(w); assert.equal(w.shop.runs.length, 1); await refused(w.ask(agent), "outcome_unknown");
  w.shop.refuses = true; await own(w, c); w.shop.refuses = false; assert.equal((await w.provider.actions.list("a"))[0].status, "refused"); await refused(w.ask(agent), "outcome_unknown");
  await own(w, c); w.skip(HOUR); assert.notEqual((await w.ask(agent)).refused, "outcome_unknown", "the person looked and did it again");
});

test("what an agent asked for is looked at again when it is opened and when it is approved", async () => {
  for (const lost of [false, true]) {
    const w = world(), { c, agent } = await w.ready(), waits = await w.ask(agent), before = w.signed((await w.go(w.path(waits.id))).html); if (lost) w.shop.mute = true; await own(w, c); if (lost) await lose(w); assert.equal(w.shop.runs.length, 1);
    await w.go(w.path(waits.id), { form: before }); assert.equal(w.shop.runs.length, 1, "a page that was opened before says nothing of it, so it does not approve");
    const { html } = await w.go(w.path(waits.id)); assert.match(html, lost ? /answer was lost, so it may have been done/ : /You approved the same action/); await w.go(w.path(waits.id)); assert.equal(w.shop.runs.length, 1);
  }
});

test("an unknown outcome is found again behind more than 2,000 later records", async () => {
  const w = world(), { c, agent } = await w.ready(), first = await w.ask(agent); w.shop.mute = true; await w.approve(first.id); await lose(w); await refused(w.ask(agent), "outcome_unknown"); w.skip(1000);
  for (let i = 0; i < 2100; i++) await w.store.create("proposal", `later-${i}`, { ownerId: "a", connection: c.id, clientId: clientOf(SHOP), host: "shop.example", tool: "other", args: {}, status: "sent", at: w.now(), approvedAt: w.now(), endedAt: w.now() }, { group: "a", expiresAt: w.now() + 30 * DAY });
  await refused(w.ask(agent), "outcome_unknown"); await w.skip(10 * DAY); await refused(w.ask(agent), "outcome_unknown");
});

test("records from before the kit had this index are read once", async () => {
  const w = world(), { agent } = await w.ready(), first = await w.ask(agent); w.shop.mute = true; await w.approve(first.id); await lose(w); for (let rows; (rows = await w.store.list("same", "a", 200)).length;) for (const r of rows) await w.store.take("same", r.id);
  await refused(w.ask(agent), "outcome_unknown");
});

test("a yes or no that says no is the same as none; and the page says when the outcome of this action is unknown", async () => {
  const w = world(), { agent } = await w.ready(), a = await w.ask(agent); w.shop.mute = true; await w.approve(a.id); await lose(w); await refused(w.ask(agent, { ...VALUES, terrace: false }), "outcome_unknown");
  const b = await w.ask(agent, { ...VALUES, people: 3 }); assert.equal(b.status, "pending", "another number of people is another table"); assert.match((await w.go(w.path(b.id))).html, /unknown/i);
});

// --- agents, helpers and the pause ---------------------------------------------------------------------------
test("a helper ends when the permission is switched off, and does not come back with it", async () => {
  const w = world(), { c, agent } = await w.ready({ helpers: true }), helper = { ownerId: "a", ...await w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [await w.ref(agent)], perDay: 3, hours: 24 * 30 }) }; assert.ok(await w.provider.starts.byKey(helper.key));
  await w.provider.starts.stop("a"); assert.equal(await w.provider.starts.byKey(helper.key), null); w.skip(10 * DAY); await w.allow(agent, c.id, { helpers: true }); await refused(w.ask(helper), "not_available"); assert.equal((await w.ask(agent)).status, "pending");
});

test("ending a helper does not hide that the person approved nothing", async () => {
  const w = world(), { agent } = await w.ready({ helpers: true }), ref = await w.ref(agent); for (let i = 0; i < 3; i++) { const h = await w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [ref], perDay: 1 }); assert.equal((await w.ask({ ownerId: "a", agentId: h.agentId }, { people: i + 1, meal: "dinner" }, { ref })).status, "pending"); await w.provider.starts.endHelper({ ownerId: "a", agentId: agent.agentId, helperId: h.agentId }); }
  assert.equal(await paused(w), true);
});

test("a site that changes its action does not pause the agent; a person who does not approve does", async () => {
  const w = world(), { c, agent } = await w.ready(), good = structuredClone(w.shop.tools);
  // The list is read before any other call that the person approves, and what waits for the old action ends there.
  const read = async () => { const p = await w.provider.actions.propose({ ownerId: "a", connectionId: c.id, tool: "send_note", args: { text: "Hi." }, instruction: "say hi" }); await w.approve(p.id); };
  for (let i = 0; i < 3; i++) { const r = await w.ask(agent, { people: i + 1, meal: "dinner" }); assert.equal(r.status, "pending"); w.shop.tools[0].description = `x${i}`; await read(); assert.equal((await w.provider.actions.get("a", r.id)).status, "cancelled"); w.shop.tools = structuredClone(good); w.skip(MINUTE); await read(); }
  assert.equal(await paused(w), false); for (let i = 0; i < 3; i++) await w.refuse((await w.ask(agent, { people: i + 1, meal: "lunch" })).id); assert.equal(await paused(w), true);
});

test("a key that does not exist writes nothing", async () => {
  const w = world(); let n = 0; const store = { ...w.store, count: (...a) => { n++; return w.store.count(...a); } }, api = createLocalApi({ provider: w.provider, store });
  for (const kind of ["xak", "xas"]) for (let i = 0; i < 20; i++) assert.equal((await api.fetch(new Request("http://l/v1/catalogue", { headers: { authorization: `Bearer ${kind}_${random(32)}` } }))).status, 401); assert.equal(n, 0);
});

test("a stop between taking a place and making the request costs nothing: not a place, not one of the day, not a refusal", async () => {
  const w = world(), { agent } = await w.ready(), create = w.store.create; let broken = true; w.restart({ store: { ...w.store, create: (kind, ...a) => { if (kind === "proposal" && broken) return new Promise(() => {}); /* the process is gone */ return create.call(w.store, kind, ...a); } } });
  for (let i = 0; i < 3; i++) { w.ask(agent, { people: i + 1, meal: "dinner" }); await new Promise(done => setTimeout(done, 30)); } broken = false; w.skip(6 * MINUTE); assert.equal(await paused(w), false); assert.equal((await w.provider.starts.list("a"))[0].usedToday, 0); for (let i = 0; i < 3; i++) assert.equal((await w.ask(agent, { people: i + 1, meal: "dinner" })).status, "pending");
});

// --- the work in the background -------------------------------------------------------------------------------
test("one site that does not answer does not hold up the work for another", async () => {
  const w = world(), a = await w.connect(), b = await w.connect({ site: CLINIC }), net = w.config.fetch; let release, hangs = false; const gate = new Promise(done => { release = done; });
  w.restart({ fetch: async (url, init) => { if (hangs && url.startsWith(SHOP) && url.endsWith("/mcp")) await gate; return net(url, init); } }); hangs = true; const stop = w.provider.start({ every: 5 });
  try {
    await w.store.create("job", "slow", { type: "tools", connection: a.id, grantId: (await w.store.get("connection", a.id)).value.grantId, attempt: 1 }, { at: 1 }); await new Promise(done => setTimeout(done, 40));
    const p = await w.provider.actions.propose({ ownerId: "a", connectionId: b.id, tool: "send_note", args: { text: "Hi." }, instruction: "say hi" }); w.shop.mute = false; const clinic = w.sites[CLINIC]; clinic.mute = true; await w.approve(p.id); clinic.mute = false; w.skip(3 * MINUTE);
    for (let i = 0; i < 100 && (await w.provider.actions.get("a", p.id)).status !== "sent"; i++) await new Promise(done => setTimeout(done, 10)); assert.equal((await w.provider.actions.get("a", p.id)).status, "sent");
  } finally { release(); stop(); }
});

// --- what a person takes along ----------------------------------------------------------------------------------
test("a site that writes without end does not push the messages of another out of the export", async () => {
  const w = world(), a = await w.connect(), b = await w.connect({ site: CLINIC }); await w.provider.fetch(new Request(`https://agents.test/agents/ana@agents.test/a2a`, { method: "POST", headers: { "content-type": "application/json", "a2a-version": "1.0", authorization: `Bearer ${b.access_token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId: "m1", role: "ROLE_USER", parts: [{ text: "Your result is ready." }] } } }) }));
  w.skip(1000); const thread = (await w.store.get("connection", a.id)).value.thread; for (let i = 0; i < 10_000; i++) { const o = { expiresAt: w.now() + 44 * DAY }; await w.store.create("task-of", `x${i}`, {}, { group: a.id, ...o }); await w.store.create("task", `x${i}`, { connection: a.id, ownerId: "a", thread, host: "shop.example", clientId: clientOf(SHOP), at: w.now(), until: w.now() + 14 * DAY, text: "Hi.", replies: [] }, { group: "a", ...o }); }
  const x = await w.provider.exportOwner("a"); assert.ok(x.messages.some(m => m.message === "Your result is ready.")); assert.deepEqual(x.not_complete, [`messages of connection ${a.id}`]);
  await w.provider.eraseOwner("a"); for (const id of [a.id, b.id]) assert.equal((await w.store.list("task-of", id, 10)).length, 0);
});

test("the end of an operator reaches every connection, also behind 500 that ended before", async () => {
  const w = world(), { c } = await w.ready(), dead = (await w.store.get("connection", c.id)).value; w.skip(1000);
  for (let i = 0; i < 520; i++) await w.store.create("connection", `old-${sha256(`${i}`)}`, { ...dead, grantId: `g${i}`, endedAt: w.now(), endedBy: "owner" }, { group: "a", expiresAt: w.now() + 90 * DAY });
  await w.provider.closing.announce({ at: w.now() + 31 * DAY }); w.skip(32 * DAY); assert.equal(await w.provider.closing.end("a"), 1);
});
