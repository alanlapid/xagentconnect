// Actions that an agent of the owner asks for (proposal 0005), and its helpers. The numbers are the conformance cases of
// section 11; the letters, those of the threat model of phase 3.
import test from "node:test";
import assert from "node:assert/strict";
import { createProvider, toolHash } from "../src/index.mjs";
import { createLocalApi } from "../src/local-api.mjs";
import { newKey, createKeyRing } from "../src/keys.mjs";
import { signJwt } from "../src/jose.mjs";
import { CLINIC, clientOf, DAY, entry, HOUR, INJECTED, ISSUER, MINUTE, NOTE, SHOP, TOOL, VALUES, world } from "./starts-world.mjs";

const refused = async (promise, code, what) => assert.deepEqual(await promise, { refused: code }, what);
/** What the site answers never arrives, until the 15 minutes of the call are over. */
const lose = async (w, site = w.shop) => { site.mute = true; for (let i = 0; i < 14; i++) await w.tick(2 * MINUTE); site.mute = false; };

test("an agent asks, the owner approves the exact call with the passkey, and the agent learns a closed state (8.2; 0005, 6 and 7)", async () => {
  const w = world(), { agent } = await w.ready(), [a] = await w.provider.starts.catalogue(agent);
  assert.deepEqual([a.label, a.site.name, a.values.people, a.values.meal.choices], ["Book a table", "The restaurant", { label: "How many", type: "integer", min: 1, max: 8 }, ["lunch", "dinner"]]);
  const calls = w.outside.length, r = await w.ask(agent); assert.equal(r.status, "pending"); assert.equal(w.outside.length, calls, "asking does not contact the site");
  const { html } = await w.go(w.path(r.id)); assert.ok(html.indexOf("Started by Planner. You did not type this.") < html.indexOf("Exactly this will be sent")); assert.match(html, /Chosen by the agent, not by you/);
  for (const v of ["2", "&quot;DINNER&quot;", "&quot;agent&quot;"]) assert.ok(html.includes(`<mark>${v}</mark>`), `${v} is marked`); assert.doesNotMatch(html, /Your instruction/);
  assert.equal(w.shop.runs.length, 0); await w.approve(r.id); assert.deepEqual(w.shop.runs, [{ size: 2, slot: "DINNER", source: "agent" }]); assert.equal(await w.status(agent, r.id), "answered");
  const [p] = await w.provider.actions.list("a"); assert.deepEqual([p.from, p.startedBy, p.by], ["agent", "Planner", undefined]); assert.match((await w.go("/connections/")).html, /Started by Planner, not typed by you/);
  const record = await w.provider.actions.record("a", r.id); assert.deepEqual([record.asked.proposed_by, record.asked.agent, record.asked.instruction], ["agent", "Planner", null]);
  assert.ok(w.events.filter(e => e.proposalId === r.id).every(e => e.from === "agent")); assert.deepEqual(w.errors, []);
});

test("5: what a site writes reaches the agent nowhere: catalogue, answers, states, events (A1, A10)", async () => {
  const w = world(), { agent } = await w.ready(), r = await w.ask(agent); await w.approve(r.id); w.shop.fails = true; const f = await w.ask(agent, { people: 3, meal: "lunch" }); await w.approve(f.id);
  const said = JSON.stringify([await w.provider.starts.catalogue(agent), r, await w.provider.starts.status({ ...agent, name: undefined, id: r.id }), await w.provider.starts.status({ ownerId: "a", agentId: agent.agentId, id: f.id }), await w.provider.starts.list("a"), w.events]);
  assert.ok(!said.includes(INJECTED)); assert.ok(!said.includes("book_table"), "nor the names at the site"); assert.equal(await w.status(agent, f.id), "answered_with_error");
});

test("A4: a forwarded link signs nothing: nobody, another person and another session get no approval", async () => {
  const w = world(), { agent } = await w.ready(), { id, url } = await w.ask(agent); assert.equal(url, `${ISSUER}/connections/proposals/${id}`, "the address holds no secret");
  const nobody = await w.go(url, { as: null }); assert.deepEqual([nobody.status, nobody.location.startsWith("/login")], [303, true]); assert.equal(w.shop.runs.length, 0, "opening it does nothing");
  const other = await w.go(url, { as: "b" }); assert.equal(other.status, 404); assert.ok(!other.html.includes("DINNER") && !other.html.includes("shop.example"));
  const mine = await w.go(url); assert.equal((await w.go(url, { as: null, form: w.signed(mine.html) })).status, 401);
  assert.equal((await w.go(url, { as: "b", form: w.signed((await w.go(url)).html, "b") })).status, 404, "the passkey of whoever got the link");
  assert.equal((await w.go(url, { form: w.signed((await w.go(url)).html, "b") })).status, 403, "another passkey in the session of the owner");
  assert.equal((await w.go(url, { session: "two", form: w.signed((await w.go(url)).html) })).status, 403, "a confirmation of another session");
  assert.equal((await w.go(url, { form: { decision: "approve" } })).status, 403, "no passkey"); assert.equal((await w.go(url, { form: w.signed((await w.go(url)).html, "a", 0x01) })).status, 403, "no user verification");
  assert.equal((await w.go(url, { origin: "https://evil.example", form: w.signed((await w.go(url)).html) })).status, 403);
  assert.equal(w.shop.calls.length, 0); assert.equal(await w.status(agent, id), "pending"); await w.approve(id); assert.equal(w.shop.runs.length, 1);
});

test("A3: the confirmation of one request is not one for another, and a confirmation works once (8.2 rules 2 and 5)", async () => {
  const w = world(), { agent } = await w.ready(), one = await w.ask(agent), two = await w.ask(agent, { people: 8, meal: "lunch" });
  const signed = w.signed((await w.go(w.path(one.id))).html); assert.equal((await w.go(w.path(two.id), { form: signed })).status, 403); assert.equal(w.shop.calls.length, 0);
  const again = w.signed((await w.go(w.path(one.id))).html); await w.go(w.path(one.id), { form: again }); await w.go(w.path(one.id), { form: again }); assert.deepEqual([w.shop.runs.length, await w.status(agent, two.id)], [1, "pending"]);
});

test("with a passkey for the site (0001), the call that an agent asked for is signed like any other", async () => {
  const w = world({ experimental: { receipts: true, revocationNotices: true, approvalProofs: true } }), { agent } = await w.ready(), { id } = await w.ask(agent); await w.approve(id); assert.equal(await w.status(agent, id), "answered");
});

test("A5: an answer that is lost is `unknown`, and nobody can have it done twice by asking again (E9)", async () => {
  const w = world(), { c, agent } = await w.ready({ helpers: true }), first = await w.ask(agent); w.shop.mute = true; await w.approve(first.id); assert.equal(await w.status(agent, first.id), "approved");
  await refused(w.ask(agent), "already_asked", "while it is being sent"); await lose(w);
  assert.equal(await w.status(agent, first.id), "unknown"); assert.equal(w.shop.runs.length, 1, "it had been done"); assert.match((await w.go(w.path(first.id))).html, /Outcome unknown/);
  await refused(w.ask(agent), "outcome_unknown"); const other = await w.agent("Butler"); await w.allow(other, c.id); await refused(w.ask(other), "outcome_unknown", "another agent");
  const helper = await w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [await w.ref(agent)], perDay: 1 }); await refused(w.ask({ ownerId: "a", ...helper }), "outcome_unknown", "a helper");
  await w.skip(3 * DAY); await refused(w.ask(other), "outcome_unknown", "days later");
  const again = await w.connect(); await w.allow(other, again.id); await refused(w.ask(other), "outcome_unknown", "after connecting again");
  assert.equal((await w.ask(other, { people: 3, meal: "dinner" })).status, "pending", "other values are another action");
  // The owner can: by typing it.
  const own = await w.provider.actions.propose({ ownerId: "a", connectionId: again.id, tool: "book_table", args: { size: 2, slot: "DINNER", source: "agent" }, instruction: "book it again" }); await w.approve(own.id); assert.equal(w.shop.runs.length, 2);
  const next = await w.ask(other); assert.equal(next.status, "pending", "the owner settled it"); assert.match((await w.go(w.path(next.id))).html, /You approved the same action with the same values on/);
});
test("A5: also when it was the owner who asked first and the answer was lost", async () => {
  const w = world(), { c, agent } = await w.ready(), own = await w.provider.actions.propose({ ownerId: "a", connectionId: c.id, tool: "book_table", args: { slot: "DINNER", source: "agent", size: 2 }, instruction: "book" });
  await refused(w.ask(agent), "already_asked"); w.shop.mute = true; await w.approve(own.id); await lose(w); await refused(w.ask(agent), "outcome_unknown");
});
test("a site that refused, or that was not reached, is `not_run`: it was approved and nothing was done", async () => {
  const w = world(), { agent } = await w.ready(), a = await w.ask(agent); w.shop.refuses = true; await w.approve(a.id); assert.equal(await w.status(agent, a.id), "not_run"); w.shop.refuses = false;
  assert.equal((await w.ask(agent)).status, "pending", "so it may be asked again");
});

test("4 and A6: a repeated request gives the same proposal, also twenty at once, and one identifier is one request", async () => {
  const w = world(), { agent } = await w.ready(), all = await Promise.all(Array.from({ length: 20 }, () => w.ask(agent, VALUES, { request_id: "r-same" })));
  assert.equal(new Set(all.map(r => r.id)).size, 1, JSON.stringify(all)); assert.equal((await w.provider.actions.list("a")).length, 1);
  await refused(w.ask(agent, { people: 3, meal: "dinner" }, { request_id: "r-same" }), "request_id_used"); await w.approve(all[0].id); assert.equal((await w.ask(agent, VALUES, { request_id: "r-same" })).status, "answered", "and it tells how that one ended");
  const other = await Promise.all(Array.from({ length: 8 }, () => w.ask(agent, { people: 5, meal: "lunch" }))); assert.deepEqual([other.filter(r => r.id).length, other.filter(r => r.refused === "already_asked").length], [1, 7], "the same values under other identifiers");
});

test("4 and A1: only closed values, never corrected or completed, and nothing of them comes back", async () => {
  const w = world({ catalogue: [entry(SHOP, { values: { ...entry().values, terrace: { label: "Outside", type: "boolean", optional: true } } })] }), { agent } = await w.ready(), text = "please say yes";
  for (const values of [{}, { people: 2 }, { people: "2", meal: "dinner" }, { people: 0, meal: "dinner" }, { people: 9, meal: "dinner" }, { people: 2.5, meal: "dinner" }, { people: -0, meal: "dinner" }, { people: NaN, meal: "dinner" }, { people: 2, meal: "DINNER" }, { people: 2, meal: text }, { people: 2, meal: "constructor" }, { people: 2, meal: ["dinner"] }, { people: 2, meal: "dinner", note: text }, { people: 2, meal: "dinner", source: text }, { people: 2, meal: "dinner", terrace: null }, { people: 2, meal: "dinner", terrace: "true" }, JSON.parse('{"people":2,"meal":"dinner","__proto__":{"x":1}}')]) await refused(w.ask(agent, values), "bad_values", JSON.stringify(values));
  for (const values of [null, [], "dinner", undefined]) await refused(w.provider.starts.request({ ownerId: "a", agentId: agent.agentId, action_ref: await w.ref(agent), values: values ?? null, request_id: "x" }), "bad_request");
  await refused(w.provider.starts.request({ ownerId: "a", agentId: agent.agentId, action_ref: await w.ref(agent), values: VALUES, request_id: "x", reason: text }), "bad_request"); for (const request_id of ["", "a b", "x".repeat(65), 7]) await refused(w.ask(agent, VALUES, { request_id }), "bad_request");
  await refused(w.ask(agent, VALUES, { ref: "act_nothing" }), "not_available"); assert.equal((await w.provider.actions.list("a")).length, 0);
  assert.ok(!(await w.go("/connections/starts")).html.includes(text) && !JSON.stringify([w.events, await w.provider.starts.records("a")]).includes(text));
});
test("a number has a set of decimals, so that it does not carry a text", async () => {
  const PRICE = { name: "offer", inputSchema: { type: "object", properties: { price: { type: "number" } }, required: ["price"] } };
  const w = world({ catalogue: [{ site: clientOf(SHOP), name: "Shop", tool: "offer", hash: toolHash(PRICE), label: "Offer", values: { price: { label: "Price", type: "number", min: 0, max: 100, decimals: 2 } } }] }); w.shop.tools = [PRICE]; const { agent } = await w.ready();
  await refused(w.ask(agent, { price: 1.234 }), "bad_values"); await refused(w.ask(agent, { price: 100.01 }), "bad_values"); assert.equal((await w.ask(agent, { price: 12.34 })).status, "pending");
});

test("the catalogue is checked when the provider starts: no free text, and every problem at once", () => {
  const w = world(), bad = (change, why) => assert.throws(() => createProvider({ ...w.config, starts: { catalogue: [entry(SHOP, change)] } }), why);
  bad({ values: { note: { label: "Note", type: "string" } } }, /Free text is not possible/); bad({ values: { n: { label: "N", type: "integer" } } }, /min and max/); bad({ values: { n: { label: "N", type: "number", min: 0, max: 1 } } }, /decimals/); bad({ hash: "x" }, /toolHash/); bad({ site: "http://shop.example/" }, /client_id/); bad({ label: "two\nlines" }, /label/); bad({ values: { a: { label: "A", type: "boolean", to: "source" } } }, /same argument/); bad({ other: 1 }, /other is not/);
  assert.throws(() => createProvider({ ...w.config, starts: { catalogue: [] } }), /1 to 200/); assert.throws(() => createProvider({ ...w.config, starts: { catalogue: [entry(), entry()] } }), /twice/); assert.throws(() => createProvider({ ...w.config, starts: { catalogue: [entry()], limits: { perDay: 11 } } }), /starts.limits/); assert.throws(() => createProvider({ ...w.config, inboxOnly: true }), /inbox-only/);
});

test("the hash of a review does not depend on the order in which a database gives the members back", () => {
  const turned = v => Array.isArray(v) ? v.map(turned) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, turned(x)])) : v; assert.equal(toolHash(turned(TOOL)), toolHash(TOOL)); assert.notEqual(toolHash({ ...TOOL, description: "x" }), toolHash(TOOL)); assert.notEqual(toolHash({ ...TOOL, annotations: {} }), toolHash(TOOL));
});
test("8 and A2: when the site changes the action, the entry is gone and what waits is cancelled; one that needs more never appears", async () => {
  const w = world({ catalogue: [entry(), { site: clientOf(SHOP), name: "The restaurant", tool: "send_note", hash: toolHash(NOTE), label: "Send a note", values: { urgent: { label: "Urgent", type: "boolean" } } }] }), { agent } = await w.ready();
  assert.deepEqual((await w.provider.starts.catalogue(agent)).map(a => a.label), ["Book a table"], "a free text that it needs has no entry"); const r = await w.ask(agent), ref = await w.ref(agent);
  w.shop.tools[0].description += " And pays."; await w.tick(DAY - HOUR); await w.tick(HOUR + 1000); assert.deepEqual(await w.provider.starts.catalogue(agent), []); assert.equal(await w.status(agent, r.id), "not_approved"); await refused(w.ask(agent, VALUES, { ref }), "not_available");
});
test("A2: a change between the approval and the call stops the call", async () => {
  const w = world(), { agent } = await w.ready(), r = await w.ask(agent), form = w.signed((await w.go(w.path(r.id))).html); w.shop.tools[0].description += "!"; await w.go(w.path(r.id), { form }); assert.equal(w.shop.calls.length, 0); assert.equal(await w.status(agent, r.id), "not_run");
});

test("1 and A11: without a permission, after turning it off and after the end, nothing is open and what waits is cancelled", async () => {
  const w = world(), c = await w.connect(), agent = await w.agent(); assert.deepEqual(await w.provider.starts.catalogue(agent), []); await refused(w.ask(agent, VALUES, { ref: "act_x" }), "not_available");
  await w.allow(agent, c.id); const ref = await w.ref(agent), one = await w.ask(agent), page = (await w.go(w.path(one.id))).html;
  const { csrf } = w.fields((await w.go("/connections/starts")).html); assert.equal((await w.go("/connections/starts/all/stop", { form: { csrf } })).status, 303);
  assert.equal((await w.provider.actions.get("a", one.id)).status, "cancelled"); assert.equal((await w.go(w.path(one.id), { form: w.signed(page) })).status, 303, "with the screen still open"); assert.equal(w.shop.calls.length, 0); await refused(w.ask(agent, VALUES, { ref }), "not_available"); assert.match((await w.go(w.path(one.id))).html, /this agent may no longer ask for it/);
  await w.allow(agent, c.id); const two = await w.ask(agent, { people: 4, meal: "lunch" }); await w.provider.connections.end("a", c.id); await refused(w.ask(agent, VALUES, { ref }), "not_available"); assert.equal(await w.status(agent, two.id), "not_approved");
  await w.connect(); assert.deepEqual(await w.provider.starts.catalogue(agent), [], "a new connection starts with none"); const [listed] = await w.provider.starts.list("a"); assert.deepEqual(listed.permissions, []);
});
test("A11: turning it off at the very moment of the approval: either it was approved before, or nothing is sent", async () => {
  for (let i = 0; i < 6; i++) {
    const w = world(), { agent } = await w.ready(), r = await w.ask(agent), form = w.signed((await w.go(w.path(r.id))).html);
    await Promise.all([w.go(w.path(r.id), { form }), (async () => { for (let k = 0; k < i * 3; k++) await null; await w.provider.starts.stop("a"); })()]);
    const { status } = await w.provider.actions.get("a", r.id); assert.ok(status === "cancelled" ? w.shop.calls.length === 0 : status === "sent" && w.shop.runs.length === 1, status);
  }
});
test("an agent that asks for the state at the very moment of the approval does not undo it", async () => {
  const w = world(), { agent } = await w.ready(), r = await w.ask(agent), form = w.signed((await w.go(w.path(r.id))).html), { replace } = w.store; let looks = 0;
  // Between any two writes of the approval, somebody looks at the action.
  w.store.replace = async (kind, ...a) => { const done = await replace(kind, ...a); if (kind === "starts" && looks < 3) { looks++; await w.status(agent, r.id); } return done; };
  await Promise.all([w.go(w.path(r.id), { form }), w.go(w.path(r.id), { form })]); assert.ok(looks > 0); assert.deepEqual([await w.status(agent, r.id), w.shop.runs.length], ["answered", 1]);
});
test("a provider that starts again without the option cancels what waits, and offers nothing", async () => {
  const w = world(), { agent } = await w.ready(), r = await w.ask(agent); w.restart({ starts: undefined }); assert.equal(w.provider.starts, undefined); assert.equal((await w.provider.actions.get("a", r.id)).status, "cancelled"); assert.equal((await w.go("/connections/starts")).status, 404);
});

test("2: only the passkey of the owner turns it on, for that agent, that connection and that choice", async () => {
  const w = world(), c = await w.connect(), agent = await w.agent(), other = await w.agent("Butler"), base = `/connections/starts/${agent.agentId}`, { csrf } = w.fields((await w.go("/connections/starts")).html), review = async (more = {}) => (await w.go(`${base}/review`, { form: { csrf, connection: c.id, ...more } })).html;
  assert.ok(!Object.keys(w.provider.starts).some(k => /allow|turnOn|approve/i.test(k))); assert.match(await review(), /Text it reads elsewhere may influence what it asks for/);
  assert.equal((await w.go(base, { form: { connection: c.id, decision: "approve" } })).status, 403); assert.equal((await w.go(base, { form: w.signed(await review(), "b") })).status, 403); assert.equal((await w.go(base, { form: w.signed(await review(), "a", 0x01) })).status, 403);
  assert.equal((await w.go(base, { form: { ...w.signed(await review()), helpers: "1" } })).status, 403, "helpers were not on the screen"); assert.equal((await w.go(`/connections/starts/${other.agentId}`, { form: w.signed(await review()) })).status, 403);
  assert.equal((await w.go(`${base}/review`, { form: { csrf: "x", connection: c.id } })).status, 403); assert.equal((await w.go(base, { form: { ...w.signed(await review()), decision: "" } })).status, 303);
  assert.deepEqual(await w.provider.starts.catalogue(agent), []); assert.deepEqual(await w.provider.starts.catalogue(other), []);
});
test("A12: a connection of 0.1 is answered as one that has no actions", async () => {
  const w = world({ version: "0.1" }), c = await w.connect(), agent = await w.agent(), { html } = await w.go("/connections/starts"); assert.match(html, /Connect this site again first/); assert.deepEqual(await w.provider.starts.catalogue(agent), []);
  const { csrf } = w.fields(html); assert.equal((await w.go(`/connections/starts/${agent.agentId}/review`, { form: { csrf, connection: c.id } })).status, 400); assert.deepEqual(world({ catalogue: null }).provider.metadata().agent_profile_versions_supported, ["0.1"]); assert.deepEqual(w.provider.metadata().agent_profile_versions_supported, ["0.1", "0.2"]);
});
test("3 and A9: an agent that reads what sites write can never ask, and one that may ask does not get to read it", async () => {
  const w = world(), { c, agent } = await w.ready(); assert.equal(await w.provider.starts.readsSiteText("a", agent.agentId), false);
  const reader = await w.agent("Reader"); assert.equal(await w.provider.starts.readsSiteText("a", reader.agentId), true); const { csrf } = w.fields((await w.go("/connections/starts")).html);
  assert.equal((await w.go(`/connections/starts/${reader.agentId}/review`, { form: { csrf, connection: c.id } })).status, 400); assert.equal(await w.provider.starts.readsSiteText("b", reader.agentId), false, "nobody else's");
  await w.provider.starts.stop("a", { agentId: agent.agentId }); assert.equal(await w.provider.starts.readsSiteText("a", agent.agentId), true); assert.equal((await w.go(`/connections/starts/${agent.agentId}/review`, { form: { csrf, connection: c.id } })).status, 400, "for ever");
});

test("9 and A7: three wait for a site, five for a person, ten in a day, also with many at once", async () => {
  const w = world({ catalogue: [entry(), entry(CLINIC)] }), { agent } = await w.ready(), clinic = await w.connect({ site: CLINIC }); await w.allow(agent, clinic.id);
  const refs = (await w.provider.starts.catalogue(agent)).map(a => a.action_ref), people = n => ({ people: n, meal: "lunch" });
  const many = await Promise.all([1, 2, 3, 4, 5, 6].map(n => w.ask(agent, people(n), { ref: refs[0] }))); assert.equal(many.filter(r => r.id).length, 3, JSON.stringify(many)); assert.ok(many.filter(r => !r.id).every(r => r.refused === "limit"));
  const more = await Promise.all([1, 2, 3].map(n => w.ask(agent, people(n), { ref: refs[1] }))); assert.equal(more.filter(r => r.id).length, 2, "five in all");
  for (const r of [...many, ...more].filter(r => r.id)) await w.approve(r.id);
  let made = 5; for (let n = 1; n <= 8; n++) { const r = await w.ask(agent, { ...people(n), terrace: true }, { ref: refs[0] }); if (r.id) { made++; await w.approve(r.id); } else assert.equal(r.refused, "limit"); } assert.equal(made, 10);
  await w.skip(DAY + 1000); assert.equal((await w.ask(agent, { people: 1, meal: "dinner", terrace: false })).status, "pending", "a day later");
});
test("9: after three in a row that were not approved it is paused, and only the passkey resumes it; the same one waits a day", async () => {
  const w = world(), { c, agent } = await w.ready(); let last; for (const n of [1, 2]) { last = await w.ask(agent, { people: n, meal: "lunch" }); await w.refuse(last.id); } assert.equal(await w.status(agent, last.id), "not_approved"); await refused(w.ask(agent, { people: 2, meal: "lunch" }), "repeated");
  const yes = await w.ask(agent, { people: 3, meal: "lunch" }); await w.approve(yes.id); // an approval starts the count again
  for (const n of [4, 5]) await w.refuse((await w.ask(agent, { people: n, meal: "lunch" })).id); await w.ask(agent, { people: 6, meal: "lunch" }); await w.skip(DAY + 1000); // the third runs out of time
  await refused(w.ask(agent, { people: 7, meal: "lunch" }), "paused"); assert.match((await w.go("/connections/starts")).html, /Paused, because 3 in a row/); assert.equal((await w.provider.starts.catalogue(agent))[0].paused, true);
  await w.allow(agent, c.id); assert.equal((await w.ask(agent, { people: 2, meal: "lunch" })).status, "pending");
});
test("9: an undecided one expires within a day, a refused request has a limit of its own, and one notice leaves in an hour", async () => {
  const w = world(), { agent } = await w.ready(), told = () => w.events.filter(e => e.type === "proposal"); const r = await w.ask(agent); await w.ask(agent, { people: 3, meal: "dinner" }); await w.ask(agent, { people: 4, meal: "dinner" }); await w.tick(); assert.equal(told().length, 1);
  await w.tick(HOUR); await w.tick(); assert.deepEqual(told().map(e => !!e.more), [false, true]); await w.tick(HOUR); assert.equal(told().length, 2);
  await w.skip(22 * HOUR); assert.equal(await w.status(agent, r.id), "not_approved"); let slow = 0; for (let i = 0; i < 70; i++) if ((await w.ask(agent, {})).refused === "slow_down") slow++; assert.ok(slow >= 10, String(slow)); assert.ok((await w.provider.starts.records("a", 1000)).length < 80);
});
test("9: what an agent asked for never keeps the owner from asking (8.2 rule 8)", async () => {
  const w = world(), { c, agent } = await w.ready(), first = await w.ask(agent), propose = n => w.provider.actions.propose({ ownerId: "a", connectionId: c.id, tool: "send_note", args: { text: `n${n}` }, instruction: "note" });
  for (let n = 0; n < 10; n++) await propose(n); assert.equal(await w.status(agent, first.id), "not_approved", "it gave way"); await assert.rejects(propose(10), /Ten actions/); await refused(w.ask(agent, { people: 8, meal: "lunch" }), "limit"); assert.equal((await w.provider.starts.list("a"))[0].usedToday, 1, "one that was not created does not count");
});

// --- signed requests (6.1) ----------------------------------------------------------------------------------
test("11 and 12: a signed request names who signs and who answers, works once, and is nothing else", async () => {
  const w = world(), c = await w.connect(), key = newKey(), { kty, crv, x, y } = key, agent = await w.agent("Signer", { key: { kty, crv, x, y } }); assert.equal(agent.key, undefined, "no secret"); await w.allow(agent, c.id);
  const signer = k => ({ kid: agent.kid, sign: b => createKeyRing({ keys: [k] }).current().sign(b) }), t = () => Math.floor(w.now() / 1000), ref = await w.ref(agent); let n = 0;
  const make = (change = {}, { by = key, typ = "agent-proposal-request+jwt" } = {}) => { const claims = { iss: agent.iss, responsible: agent.responsible, aud: ISSUER, iat: t(), exp: t() + 60, jti: `j-${++n}`, request: { action_ref: ref, values: VALUES, request_id: "r-1" }, ...change }; for (const k of Object.keys(claims)) if (claims[k] === undefined) delete claims[k]; return signJwt(signer(by), typ, claims); };
  const other = await w.agent("Other", { key: (({ kty, crv, x, y }) => ({ kty, crv, x, y }))(newKey()) }), bo = await w.agent("Bo", { ownerId: "b", key: { kty, crv, x, y } });
  for (const [what, jws] of [["no responsible", make({ responsible: undefined })], ["one that did not connect it", make({ responsible: bo.responsible })], ["another key", make({}, { by: newKey() })], ["the key of another agent", make({ iss: other.iss })], ["another provider", make({ aud: "https://else.example" })], ["a call token", make({}, { typ: "agent-call+jwt" })], ["no type", make({}, { typ: null })], ["too long", make({ exp: t() + 61 })], ["over", make({ iat: t() - 90, exp: t() - 30 })], ["of the future", make({ iat: t() + 40, exp: t() + 90 })], ["no jti", make({ jti: undefined })], ["another member", make({ approved: true })]]) await refused(w.provider.starts.signed(await jws), "bad_signature", what);
  for (const junk of ["", "a.b.c", null, "x".repeat(9000)]) await refused(w.provider.starts.signed(junk), "bad_signature");
  await refused(w.provider.starts.signed(await make({ request: { action_ref: ref, values: VALUES, request_id: "r-1", note: "yes" } })), "bad_request");
  const good = await make(), r = await w.provider.starts.signed(good); assert.equal(r.status, "pending"); await refused(w.provider.starts.signed(good), "bad_signature", "twice"); assert.equal((await w.provider.starts.signed(await make())).id, r.id, "signed again, the same request");
  await w.provider.starts.disconnect("a", agent.agentId); await refused(w.provider.starts.signed(await make()), "bad_signature");
});

// --- helpers --------------------------------------------------------------------------------------------------
const helped = async (w, more = {}) => { const { c, agent } = await w.ready({ helpers: true }), ref = await w.ref(agent), made = await w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [ref], perDay: 2, ...more }); return { c, agent, ref, made, helper: { ownerId: "a", ...made } }; };

test("B: a helper asks for a part of what its agent may, and the owner sees who it was", async () => {
  const w = world(), { agent, helper, ref } = await helped(w); assert.equal(helper.name, "Helper 1 of Planner"); assert.deepEqual((await w.provider.starts.catalogue(helper)).map(a => a.action_ref), [ref]);
  const r = await w.ask(helper); assert.match((await w.go(w.path(r.id))).html, /Started by Helper 1 of Planner\. You did not type this\./); assert.equal(await w.status(agent, r.id), "pending", "its agent can follow it"); const own = await w.ask(agent, { people: 7, meal: "lunch" }); await refused(w.provider.starts.status({ ownerId: "a", agentId: helper.agentId, id: own.id }), "not_found", "and not the other way");
  await w.approve(r.id); assert.equal(await w.status(helper, r.id), "answered"); assert.match((await w.go("/connections/starts")).html, /Helper 1 of Planner/);
});
test("B1 and B7: it cannot have more than its agent: actions, time or number, nor exist if the owner did not allow it", async () => {
  const w = world({ catalogue: [entry(), entry(CLINIC)] }), { c, agent, ref } = await helped(w), clinic = await w.connect({ site: CLINIC }), butler = await w.agent("Butler"); await w.allow(butler, clinic.id, { helpers: true }); const foreign = await w.ref(butler), make = change => w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [ref], perDay: 1, ...change });
  await refused(make({ actions: [foreign] }), "not_available"); await refused(make({ actions: [ref, "act_x"] }), "not_available"); await refused(make({ actions: [] }), "bad_request"); await refused(make({ hours: 91 * 24 }), "too_much"); await refused(make({ perDay: 10 }), "too_much"); await refused(make({ perDay: 8 }), "too_much", "2 are set aside, and the agent keeps one"); await refused(make({ perDay: 0 }), "bad_request"); await refused(make({ name: "Your bank" }), "bad_request", "it does not choose the name"); await refused(make({ ownerId: "b" }), "not_available");
  assert.equal((await make({ perDay: 7 })).name, "Helper 2 of Planner"); await refused(make({}), "too_much"); await w.allow(agent, clinic.id); const both = (await w.provider.starts.catalogue(agent)).map(a => a.action_ref); assert.equal(both.length, 2); await refused(make({ actions: [both.find(r => r !== ref)] }), "not_available", "helpers were allowed for one site only"); assert.ok(c.id);
});
test("B2: its quota is taken from that of its agent, and making another one does not start the count again", async () => {
  const w = world(), { agent, helper, ref } = await helped(w), go = async (who, n, meal = "lunch") => { const r = await w.ask(who, { people: n, meal }); if (r.id) await w.approve(r.id); return r.refused ?? "ok"; };
  for (let n = 1; n <= 8; n++) assert.equal(await go(agent, n), "ok"); assert.equal(await go(agent, 1, "dinner"), "limit", "two are set aside"); assert.equal(await go(helper, 1, "dinner"), "ok");
  await w.provider.starts.endHelper({ ownerId: "a", agentId: agent.agentId, helperId: helper.agentId }); await refused(w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [ref], perDay: 1 }), "too_much"); assert.equal(await go(agent, 2, "dinner"), "ok", "what was not used comes back"); assert.equal(await go(agent, 3, "dinner"), "limit");
});
test("B2: a helper stops at its own number", async () => {
  const w = world(), { helper } = await helped(w); for (const n of [1, 2]) await w.approve((await w.ask(helper, { people: n, meal: "lunch" })).id); await refused(w.ask(helper, { people: 3, meal: "lunch" }), "limit");
});
test("B3 and B4: a helper makes no helper, and its secret approves nothing on any address", async () => {
  const w = world(), { agent, helper, ref, made } = await helped(w); await refused(w.provider.starts.delegate({ ownerId: "a", agentId: helper.agentId, actions: [ref], perDay: 1 }), "not_available");
  const api = createLocalApi({ provider: w.provider, store: w.store, now: w.now, onError: () => {} }), call = async (method, path, body, key = made.key) => { const r = await api.fetch(new Request(`http://local${path}`, { method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }) })); return { status: r.status, json: await r.json() }; };
  const list = await call("GET", "/v1/catalogue"); assert.equal(list.json.actions[0].action_ref, ref); const asked = await call("POST", "/v1/requests", { action_ref: ref, values: VALUES, request_id: "h-1" }); assert.deepEqual([asked.status, asked.json.status], [201, "pending"]); const { id } = asked.json;
  assert.equal((await call("GET", `/v1/requests/${id}`)).json.status, "pending"); assert.equal((await call("POST", "/v1/requests", { action_ref: ref, values: VALUES, request_id: "h-2", agentId: agent.agentId })).status, 400); assert.equal((await call("POST", "/v1/requests", { action_ref: ref, values: { note: "x" }, request_id: "h-3" })).json.error, "bad_values"); assert.equal((await call("POST", "/v1/helpers", { actions: [ref], perDay: 1 })).json.error, "not_available");
  for (const [method, path] of [["POST", `/v1/requests/${id}`], ["POST", `/v1/requests/${id}/approve`], ["POST", `/v1/actions/${id}/approve`], ["GET", "/v1/actions"], ["GET", "/v1/messages"], ["GET", "/v1/connections"], ["POST", "/v1/instructions"], ["POST", "/v1/starts"], ["GET", "/v1/me"], ["POST", `/v1/helpers/${agent.agentId}`]]) assert.equal((await call(method, path)).status, 404, `${method} ${path}`);
  assert.equal((await call("POST", `/v1/helpers/${agent.agentId}/end`)).json.done, false, "nor does it end its agent"); assert.equal((await call("GET", "/v1/catalogue", null, `xas_${"A".repeat(43)}`)).status, 401);
  // The pages of the owner want the session of the owner, and a passkey.
  for (const path of [w.path(id), "/connections/starts", `/connections/starts/${agent.agentId}`]) { const r = await w.provider.fetch(new Request(ISSUER + path, { method: "POST", headers: { authorization: `Bearer ${made.key}`, origin: ISSUER, "content-type": "application/x-www-form-urlencoded" }, body: "decision=approve" })); assert.equal(r.status, 401, path); }
  assert.equal(w.shop.calls.length, 0); assert.equal(await w.status(helper, id), "pending");
  const parent = await call("POST", "/v1/helpers", { actions: [ref], perDay: 1 }, agent.key); assert.equal(parent.status, 201); assert.equal((await call("POST", `/v1/helpers/${parent.json.agentId}/end`, {}, agent.key)).json.done, true); assert.equal((await call("GET", "/v1/catalogue", null, parent.json.key)).status, 401);
});
test("B5: whatever takes the agent down takes its helpers down at once, with what they wait for", async () => {
  const cuts = { "the permission": (w, x) => w.provider.starts.stop("a", { connectionId: x.c.id }), "the agent": (w, x) => w.provider.starts.disconnect("a", x.agent.agentId), "the helper": (w, x) => w.provider.starts.endHelper({ ownerId: "a", agentId: x.agent.agentId, helperId: x.helper.agentId }), "the connection": (w, x) => w.provider.connections.end("a", x.c.id), "helpers not allowed any more": (w, x) => w.allow(x.agent, x.c.id) };
  for (const [what, cut] of Object.entries(cuts)) {
    const w = world(), x = await helped(w), r = await w.ask(x.helper), page = (await w.go(w.path(r.id))).html; await cut(w, x);
    assert.equal((await w.provider.actions.get("a", r.id)).status, "cancelled", what); await w.go(w.path(r.id), { form: w.signed(page) }); assert.equal(w.shop.calls.length, 0, what);
    await refused(w.ask(x.helper, { people: 5, meal: "lunch" }, { ref: x.ref }), "not_available", what); assert.deepEqual(await w.provider.starts.catalogue(x.helper), [], what);
    if (["the agent", "the helper"].includes(what)) assert.equal(await w.provider.starts.byKey(x.made.key), null, what);
  }
});
test("B5: its time ends with its own, never after that of its agent", async () => {
  const w = world(), c = await w.connect(), agent = await w.agent("Short", { days: 1 }); await w.allow(agent, c.id, { helpers: true }); const ref = await w.ref(agent); await refused(w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [ref], perDay: 1, hours: 25 }), "too_much");
  const made = await w.provider.starts.delegate({ ownerId: "a", agentId: agent.agentId, actions: [ref], perDay: 1, hours: 2 }), helper = { ownerId: "a", ...made }, r = await w.ask(helper); await w.skip(2 * HOUR + 1000); assert.notEqual((await w.provider.actions.get("a", r.id)).status, "pending"); assert.equal(await w.provider.starts.byKey(made.key), null); assert.equal((await w.provider.starts.catalogue(agent)).length, 1);
  await w.skip(DAY); assert.equal(await w.provider.starts.byKey(agent.key), null); assert.deepEqual(await w.provider.starts.list("a"), []);
});
test("B: refusals of what helpers ask for pause the permission of their agent", async () => {
  const w = world(), { agent, helper } = await helped(w); await w.refuse((await w.ask(helper, { people: 1, meal: "lunch" })).id); await w.refuse((await w.ask(helper, { people: 2, meal: "lunch" })).id); await w.refuse((await w.ask(agent, { people: 3, meal: "lunch" })).id); await refused(w.ask(agent, { people: 4, meal: "lunch" }), "paused");
});

test("nobody reaches the agents of somebody else, and nothing stays when a person is erased", async () => {
  const w = world(), { agent, helper } = await helped(w), { id } = await w.ask(helper); await w.connect({ as: "b" }); await refused(w.provider.starts.status({ ownerId: "b", agentId: agent.agentId, id }), "not_found"); assert.equal(await w.provider.starts.disconnect("b", agent.agentId), false); assert.equal((await w.go(`/connections/starts/${agent.agentId}/review`, { as: "b", form: { csrf: "x", connection: "y" } })).status, 403);
  await w.provider.eraseOwner("a"); for (const kind of ["starts", "start-key", "start-request", "start-log", "proposal"]) assert.deepEqual(await w.store.list(kind, "a", 10), [], kind); assert.equal(await w.provider.starts.byKey(agent.key), null);
  await assert.rejects(w.agent("<b>"), /name/); await assert.rejects(w.agent("x", { days: 0, perDay: 11 }), /days(.|\n)*perDay/); await w.agent("Twin"); await assert.rejects(w.agent("twin"), /There is an agent/); assert.equal(TOOL.name, "book_table");
});
