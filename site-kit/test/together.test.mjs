// What belongs to two modules at once, with both kits over HTTP: a hold of a site (0010) and an agent that asks (0005), the
// end of a provider with cases open, and an address that comes with somebody else behind (0013, section 6).
import test from "node:test";
import assert from "node:assert/strict";
import { rulesFile } from "../src/index.mjs";
import { connectionId } from "../src/connections.mjs";
import { decodeJwt, sha256, signingKeys, verifiedBy } from "../src/jose.mjs";
import { toolHash } from "../../provider-kit/src/index.mjs";
import { CLIENT, DAY, HANDLE, HOUR, ISSUER, SITE, world } from "./world.mjs";

const RULE = { id: "respect", kind: "conduct", tools: ["hold_order"], text: "No holds made only to keep others out.", then: "hold", max_hold_hours: 72 };
const staff = id => ({ method: "POST", headers: { origin: SITE, "x-staff": id } });
const tool = name => ({ name, description: `Does ${name}.`, inputSchema: { type: "object", properties: { order_id: { type: "string" }, note: { type: "string" } }, required: ["order_id"], additionalProperties: false } });
const orders = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`o${i + 1}`, `A-${i + 1}`]));
const entry = (name, label) => ({ site: CLIENT, name: "The shop", tool: name, hash: toolHash(tool(name)), label, values: { order: { label: "Which order", type: "choice", choices: orders, to: "order_id" } } });

/** Both kits, with the rules of the site and an agent of the owner that may ask, also through helpers. */
async function both() {
  const w = await world({ provider: { field: true, playbook: true }, site: { playbook: true, bell: true, field: true }, providerMore: { starts: { catalogue: [entry("hold_order", "Hold an order"), entry("cancel_order", "Cancel an order")] } },
    siteMore: { field: { rules: [rulesFile({ origin: SITE, draft: { rules: [RULE], exit_tools: ["cancel_order"], exit_url: `${SITE}/orders` } })], staff: q => q.headers["x-staff"] ?? null } } });
  await w.connect(); const P = w.provider, { agentId, key } = await P.starts.connect({ ownerId: "a", name: "Planner" }); let n = 0;
  Object.assign(w, { agentId, secret: key,
    let: async () => { const csrf = w.fields((await w.go("/connections/starts")).html).csrf, r = await w.go(`/connections/starts/${agentId}/review`, { form: { csrf, connection: w.id, helpers: "1" } }); assert.equal((await w.go(`/connections/starts/${agentId}`, { form: w.signed(r.html) })).status, 303); },
    refs: async (id = agentId) => Object.fromEntries((await P.starts.catalogue({ ownerId: "a", agentId: id })).map(x => [x.label, x.action_ref])),
    ask: async (label = "Hold an order", order = "o1", id = agentId) => P.starts.request({ ownerId: "a", agentId: id, action_ref: (await w.refs(agentId))[label], values: { order }, request_id: `r-${++n}` }),
    status: async (id, who = agentId) => (await P.starts.status({ ownerId: "a", agentId: who, id })).status,
    path: id => `/connections/proposals/${id}`, page: async id => (await w.go(w.path(id))).html,
    /** A person of the site holds hold_order. The provider reads it with the list before another call. */
    hold: async ({ hours = 24, read = true } = {}) => { const from = w.now(); w.skip(2000); const h = await w.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from, hours }); if (read) await w.look(); return h; },
    look: async () => { const { id } = await P.actions.propose({ ownerId: "a", connectionId: w.id, tool: "cancel_order", args: { order_id: `Z-${++n}` }, instruction: "cancel it" }); await w.approve(id); assert.equal((await P.actions.get("a", id)).status, "sent"); },
    later: async ms => { w.skip(ms); await P.tick(); await P.tick(); } });
  await w.let(); return w;
}
const held = w => w.runs.filter(([name]) => name === "hold_order").length;

test("while a site holds an action, neither an agent nor its helper gets it before the owner, and leaving still works", async () => {
  const w = await both(); try {
    const refs = await w.refs(), helper = await w.provider.starts.delegate({ ownerId: "a", agentId: w.agentId, actions: Object.values(refs), perDay: 3 }); assert.ok(helper.key, JSON.stringify(helper));
    const h = await w.hold(), before = w.toSite.length;
    assert.deepEqual(await w.ask(), { refused: "held" }); assert.deepEqual(await w.ask("Hold an order", "o2", helper.agentId), { refused: "held" }, "a closed word, and nothing of the site");
    assert.equal((await w.provider.starts.list("a"))[0].usedToday, 0, "it costs nothing of the day"); assert.equal(w.toSite.length, before, "and the site hears nothing of it");
    assert.match((await w.go("/connections/starts")).html, /because the site holds that action for now/);
    const out = await w.ask("Cancel an order", "o1", helper.agentId); assert.equal(out.status, "pending"); await w.approve(out.id); assert.equal(await w.status(out.id), "answered", "what lets the person leave is never held");
    await w.shop.field.lift(h.caseId); await w.later(HOUR + 5000); const again = await w.ask(); assert.equal(again.status, "pending"); await w.approve(again.id); assert.equal(await w.status(again.id), "answered"); assert.equal(held(w), 1); assert.deepEqual(w.errors, []);
  } finally { w.close(); }
});

test("a hold that comes while the request of an agent waits: it cannot be approved, and the agent is told only that it waits", async () => {
  const w = await both(); try {
    const { id } = await w.ask(), old = w.signed((await w.go(w.path(id))).html), h = await w.hold(), html = await w.page(id);
    assert.match(html, /You cannot approve it now/); assert.match(html, /Started by Planner/); assert.ok(!html.includes("Approve with passkey"));
    const r = await w.go(w.path(id), { form: old }); assert.equal(r.status, 409, "nor with a passkey given before the hold"); assert.equal(await w.status(id), "pending"); assert.equal(held(w), 0);
    await w.shop.field.lift(h.caseId); await w.later(HOUR + 5000); await w.approve(id); assert.equal(await w.status(id), "answered"); assert.equal(held(w), 1);
  } finally { w.close(); }
});

test("a hold that the provider learns only after the approval: nothing is sent, and the agent hears not_run", async () => {
  const w = await both(); try {
    const { id } = await w.ask(); await w.hold({ read: false }); await w.approve(id);
    assert.equal((await w.provider.actions.get("a", id)).status, "not_sent"); assert.equal(await w.status(id), "not_run"); assert.ok(!w.calls.includes("tools/call")); assert.equal(held(w), 0);
    assert.deepEqual(await w.ask(), { refused: "held" });
  } finally { w.close(); }
});

test("three requests that ran out of time during a hold do not pause the agent; three that the owner let pass do", async () => {
  const w = await both(); try {
    for (const o of ["o1", "o2", "o3"]) assert.equal((await w.ask("Hold an order", o)).status, "pending");
    const h = await w.hold(); await w.shop.field.confirm(staff("luis"), h.caseId, { hours: 72 }); await w.later(25 * HOUR);
    let [p] = (await w.provider.starts.list("a"))[0].permissions; assert.equal(p.paused, false, "the owner could not approve them");
    await w.shop.field.lift(h.caseId); await w.later(DAY + 5000);
    for (const o of ["o4", "o5", "o6"]) assert.equal((await w.ask("Hold an order", o)).status, "pending"); await w.later(25 * HOUR);
    [p] = (await w.provider.starts.list("a"))[0].permissions; assert.equal(p.paused, true);
  } finally { w.close(); }
});

test("a refusal by the owner counts also during a hold", async () => {
  const w = await both(); try {
    const ids = []; for (const o of ["o1", "o2", "o3"]) ids.push((await w.ask("Hold an order", o)).id); await w.hold(); for (const id of ids) await w.refuse(id);
    assert.equal((await w.provider.starts.list("a"))[0].permissions[0].paused, true);
  } finally { w.close(); }
});

test("a provider closes with a case open: the export is enough to object at the site, and to check what was signed", async () => {
  const w = await both(); try {
    const waits = (await w.ask()).id, h = await w.hold(); await w.shop.field.confirm(staff("luis"), h.caseId, { hours: 72 }); await w.look();
    await w.provider.closing.announce({ at: w.now() + 30 * DAY + HOUR, owners: ["a"] });
    // Announcing changes nothing for the hold, and the page of the download names it.
    assert.equal((await w.provider.holds.list("a"))[0].inForce, true); const page = (await w.go("/connections/export")).html; assert.match(page, /A site holds some of your actions now/);
    await w.later(30 * DAY - 40 * HOUR); assert.doesNotMatch((await w.go("/connections/export")).html, /A site holds some/, "that one is over");
    const h2 = await w.hold(); await w.shop.field.confirm(staff("luis"), h2.caseId, { hours: 72 }); await w.look();
    const file = JSON.parse((await w.go("/connections/export", { form: w.signed((await w.go("/connections/export")).html) })).html), mine = file.holds.find(x => x.case_id === h2.caseId);
    assert.deepEqual([mine.state, mine.in_force, mine.tools, mine.rule, mine.decided_by, mine.confirmed, mine.appeal_url, mine.exit_url, mine.site, mine.connection, mine.decision], ["shown", true, ["hold_order"], RULE.text, "person", true, `${SITE}/agent/appeals`, `${SITE}/orders`, CLIENT, w.id, null]);
    assert.ok(verifiedBy(mine.notice, signingKeys([mine.key])), "the notice can be checked with the file alone"); assert.equal(decodeJwt(mine.notice).claims.case_id, h2.caseId); assert.ok(!JSON.stringify(file).includes(w.secret));
    await w.later(41 * HOUR); assert.equal(await w.provider.closing.end("a"), 1); await w.later(5000);
    assert.ok((await w.shop.connection("me")).suspended, "the site takes nothing more from it"); assert.equal(await w.status(waits), "not_approved"); assert.deepEqual(await w.ask(), { refused: "bad_request" }, "nothing is open to the agent");
    // The provider forgets everything. The person has the file.
    const [open] = (await w.provider.exportOwner("a")).holds.filter(x => x.in_force); assert.equal(open.case_id, h2.caseId, "the end of the connection does not take the case away"); assert.match((await w.go("/connections/holds")).html, /To object/);
    await w.provider.eraseOwner("a"); assert.deepEqual(await w.provider.holds.list("a"), []); assert.deepEqual((await w.provider.exportOwner("a")).holds, []);
    const object = async form => (await fetch(w.siteAt + new URL(mine.appeal_url).pathname, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) })).text();
    const code = /<strong>([\w-]+)<\/strong>/.exec(await object({ do: "object", case_id: mine.case_id, text: "They were for my family." }))[1]; await w.shop.field.answer(staff("ana"), mine.case_id, { outcome: "lifted", reason: "Right." });
    const jws = await object({ do: "file", case_id: mine.case_id, code }); assert.ok(verifiedBy(jws, signingKeys([mine.key]))); assert.equal(decodeJwt(jws).claims.outcome, "lifted");
  } finally { w.close(); }
});

test("a decision goes into the export with the key that signed it", async () => {
  const w = await both(); try {
    const h = await w.hold(); await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ do: "object", case_id: h.caseId, text: "No." }) });
    await w.shop.field.answer(staff("luis"), h.caseId, { outcome: "upheld", reason: "It happened twice." }); await w.look();
    const [x] = (await w.provider.exportOwner("a")).holds; assert.deepEqual([x.decision.by, x.decision.outcome, x.decision.reason], ["field", "upheld", "It happened twice."]); assert.ok(verifiedBy(x.decision.jws, signingKeys([x.decision.key])));
    assert.deepEqual((await w.provider.exportOwner("z")).holds, [], "and it is only of that person");
  } finally { w.close(); }
});

// --- an address with another agent behind (0013, section 6) ----------------------------------------------
async function told(options) {
  const seen = [], w = await world({ siteMore: { onConnected: x => { seen.push(x); } }, ...options }); w.seen = seen;
  /** The address passes to somebody else, as with a domain that was sold. */
  w.pass = async () => { await w.provider.connections.endAll(w.agent.ownerId); Object.assign(w.agent, { id: "2", ownerId: "z" }); };
  return w;
}

test("an address that this account knew comes with another sub: the person is told, and nothing passes over", async () => {
  const w = await told(); try {
    const first = await w.connect(); assert.equal(first.back.status, 303); assert.equal(w.seen[0].addressChanged, undefined); assert.equal((await w.shop.connection("me")).addressChanged, undefined); const sub = w.seen[0].sub;
    await w.shop.disconnect("me"); assert.equal((await w.connect()).back.status, 303, "the same agent again is nothing new"); assert.equal(w.seen[1].sub, sub);
    await w.shop.disconnect("me"); await w.pass(); const { back } = await w.connect({ session: "zoe" }), html = await back.text();
    assert.equal(back.status, 200); assert.match(html, /Another agent has this address now/); assert.ok(html.includes(HANDLE)); assert.match(html, /action="\/agent\/disconnect"/); assert.ok(!html.includes(sub)); assert.match(back.headers.get("set-cookie"), /Max-Age=0/);
    assert.equal(w.seen[2].addressChanged, true); assert.notEqual(w.seen[2].sub, sub); assert.equal((await w.shop.connection("me")).addressChanged, true);
    assert.equal(await w.siteStore.get("connection", connectionId(ISSUER, sub)), null);
    // Told once. The next time it is the agent that the account knows.
    await w.shop.disconnect("me"); assert.equal((await w.connect({ session: "zoe" })).back.status, 303); assert.equal((await w.shop.connection("me")).addressChanged, undefined);
  } finally { w.close(); }
});

test("also for an account that connected before the site kept this, while the old connection is still there", async () => {
  const w = await told(); try {
    await w.connect(); assert.ok(await w.siteStore.take("address", sha256("me"))); await w.pass(); assert.equal((await w.connect({ session: "zoe" })).back.status, 200); assert.equal(w.seen[1].addressChanged, true);
  } finally { w.close(); }
});

test("another account hears nothing: that somebody here had this address before is not for it to know", async () => {
  const w = await told(); try {
    await w.connect(); await w.shop.disconnect("me"); await w.pass(); assert.equal((await w.connect({ account: "other", session: "zoe" })).back.status, 303); assert.equal(w.seen[1].addressChanged, undefined); assert.equal((await w.shop.connection("other")).addressChanged, undefined);
  } finally { w.close(); }
});

test("a store that fails to keep the address does not undo the connection", async () => {
  const w = await told({ store: s => ({ ...s, create: async (kind, ...a) => { if (kind === "address") throw new Error("full"); return s.create(kind, ...a); } }) }); try {
    assert.equal((await w.connect()).back.status, 303); assert.equal((await w.shop.connection("me")).handle, HANDLE); assert.ok(w.siteErrors.some(e => /^address: full/.test(e)));
  } finally { w.close(); }
});
