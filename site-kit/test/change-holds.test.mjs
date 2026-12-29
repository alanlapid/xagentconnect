// A change of provider and what a site holds (proposal 0017, section 8 and T16; proposal 0010): both kits and one site
// over HTTP. What the site held and counted against the connection before goes on against the one that takes its place,
// and only then: no statement moves a hold onto another account, and none takes one away from anybody.
import test from "node:test";
import assert from "node:assert/strict";
import { sha256, signJwt } from "../../provider-kit/src/jose.mjs";
import { rulesFile } from "../src/index.mjs";
import { decodeJwt } from "../src/jose.mjs";
import { connectionId } from "../src/connections.mjs";
import { A, AT_A, AT_B, B, changeWorld, CLIENT, DAY, EVE_AT_B, HOUR, OWN, SITE } from "./change-world.mjs";

const TYP = "agent-provider-change+jwt", EXIT = `${SITE}/orders`;
const PACE = { id: "pace", kind: "rate", tools: ["hold_order"], limit: 2, per: "connection", window_seconds: 3600, text: "At most two holds an hour.", then: "hold", max_hold_hours: 24 };
const CONDUCT = { id: "respect", kind: "conduct", tools: ["hold_order"], text: "No holds made only to keep others out.", then: "hold", max_hold_hours: 72 };
const staff = id => ({ method: "POST", headers: { origin: SITE, "x-staff": id } });
const tool = (name, runs) => ({ name, description: `Does ${name}.`, inputSchema: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"], additionalProperties: false }, run: async args => { runs.push(`${name} ${args.order_id}`); return "Done it."; } });
const told = w => w.siteErrors.filter(e => e.startsWith("change:")).map(e => e.split(": ").at(-1));

/** A site with rules, and two providers. providerChange: whether the site takes a statement. reads: whether the new provider reads holds (0010). */
async function world({ providerChange = true, reads = true } = {}) {
  const runs = [], on = { playbook: true, field: true, providerChange: true };
  const w = await changeWorld({ site: { ...on, door: true, providerChange }, a: on, b: { ...on, field: reads },
    siteMore: { actions: [tool("hold_order", runs), tool("cancel_order", runs)], field: { rules: [rulesFile({ origin: SITE, draft: { rules: [PACE, CONDUCT], exit_tools: ["cancel_order"], exit_url: EXIT } })], staff: q => q.headers["x-staff"] ?? null } } });
  let n = 0;
  /** The owner asks for an action at a provider and approves it. Answers whether the site ran it. */
  w.does = async (p, name = "hold_order", { owner = "a", index = 0 } = {}) => {
    const before = runs.length, c = (await p.connections(owner))[index], order = `A-${++n}`; let id; try { ({ id } = await p.provider.actions.propose({ ownerId: owner, connectionId: c.id, tool: name, args: { order_id: order }, instruction: `${name} ${order}` })); } catch (e) { assert.match(e.message, /The site holds this action/); return false; } // a provider that knows of the hold does not offer it
    const path = `/connections/proposals/${id}`;
    await p.go(path, { form: p.signed((await p.go(path)).html) }).catch(() => {}); for (let i = 0; i < 5; i++) { w.skip(1100); await p.provider.tick(); }
    return runs.length > before;
  };
  /** A person of the team holds the account, for what happened a moment ago. */
  w.hold = async (account = "me", hours = 24) => { w.skip(5000); return w.shop.field.hold(staff("s1"), { account, rule: "respect", from: w.now() - 2000, hours }); };
  w.cases = async (account = "me") => (await w.shop.field.of(account)).map(c => [c.caseId, c.state]);
  w.ledger = async (iss, sub) => (await w.siteStore.get("ledger", connectionId(iss, sub)))?.value ?? null;
  /** The list of the provider before, to the new one, and the site again. */
  w.move = async ({ address = AT_A, to = AT_B } = {}) => { const r = await w.a.leave({ address, to }); assert.equal(r.status, 200, r.text); if (to === OWN) w.own = "b"; assert.equal((await w.b.arrive(r.text)).status, 303); const back = await w.connect(w.b, to); assert.equal(back.status, 303, back.text); return r.text; };
  /** What a new provider that does not look would do: hand on whatever statement it was given. */
  w.plant = async (owner, agentId, to, jws) => { await w.b.provider.change.forget(owner); assert.ok(await w.b.store.create("arrival", sha256(`arrival\n${owner}`), { ownerId: owner, agentId, from: A, to, at: w.now(), entries: [{ clientId: CLIENT, host: "shop.example", statement: jws, until: w.now() + DAY }] }, { group: owner })); };
  /** A statement that the provider before really signs, about any connection that it has. */
  w.statement = async (sub, change = {}) => { const t = Math.floor(w.now() / 1000); return signJwt(w.a.keys.current(), TYP, { iss: A, sub, aud: CLIENT, to: AT_B, iat: t, exp: t + 3600, jti: `j-${Math.random()}`, ...change }); };
  w.atB = async () => (await w.b.provider.holds.list("a")).map(h => [h.caseId ?? h.case_id, h.state, h.inForce]);
  return Object.assign(w, { did: runs });
}

test("a hold that a person of the team made goes on against the new connection, until it would have ended, and no longer", async () => {
  const w = await world(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); assert.equal(await w.does(w.a), true);
    const made = await w.hold(), subA = await w.a.sub(); assert.equal(await w.does(w.a), false, "held at the provider before");
    await w.move(); const now = await w.connection(); assert.deepEqual([now.issuer, now.changedFrom], [B, A]); assert.deepEqual(told(w), []);

    // The same case, with the same end, for the same account.
    assert.deepEqual(await w.cases(), [[made.caseId, "open"]]); assert.equal((await w.shop.field.of("me"))[0].until, made.until);
    assert.equal(await w.does(w.b), false, "the action is still held"); assert.equal(await w.does(w.b, "cancel_order"), true, "and what lets a person leave is never held");
    // The new provider is told of it with a notice for its own connection: the same case, start and end, and nothing of the old name.
    const subB = await w.b.sub(), list = await w.b.provider.holds.list("a"); assert.equal(list.length, 1); assert.deepEqual([list[0].state, list[0].inForce], ["shown", true]);
    const first = (await w.ledger(A, subA)), second = await w.ledger(B, subB); assert.deepEqual(second.cases, first.cases); assert.equal(second.last, first.last);
    const kept = (await w.siteStore.get("hold", made.caseId)).value.claims; assert.deepEqual([kept.aud, kept.sub], [A, subA], "the case itself stays as it was signed");

    // A second person of the team can still confirm a longer hold, and the new provider learns of it.
    const longer = await w.shop.field.confirm(staff("s2"), made.caseId, { hours: 48 }); assert.equal(longer.until, made.since + 48 * HOUR); assert.equal(await w.does(w.b), false);
    // It ends when it would have ended, without anybody doing anything.
    w.skip(48 * HOUR); for (let i = 0; i < 3; i++) await w.b.provider.tick(); assert.deepEqual(await w.cases(), [[made.caseId, "ended"]]); assert.equal(await w.does(w.b), true, "the hold is over, also for the new connection");
    assert.deepEqual([...w.a.errors, ...w.b.errors], []);
  } finally { w.close(); }
});

test("the notice for the new connection says the same hold: the case, its start, its end, its rule and its facts", async () => {
  const w = await world(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(), subA = await w.a.sub();
    // What the site answers to the new provider, as it goes over the wire.
    const said = []; w.siteSays = (which, path, r) => { if (which === "b" && path === "/mcp") said.push(r.json?.result?._meta); };
    await w.move(); const subB = await w.b.sub(); assert.equal(await w.does(w.b), false); assert.equal(await w.does(w.b, "cancel_order"), true);
    const notices = said.flatMap(m => m?.["com.xagentconnect/holds"] ?? []).map(x => decodeJwt(x)), [n] = notices; assert.ok(notices.length >= 2, "in each list of tools");
    const before = (await w.siteStore.get("hold", made.caseId)).value.claims, c = n.claims;
    assert.equal(n.header.typ, "agent-hold+jwt"); assert.deepEqual([c.iss, c.aud, c.sub], [CLIENT, B, subB]); assert.notEqual(c.sub, subA); assert.notEqual(c.jti, before.jti);
    const { aud: _a, sub: _s, jti: _j, ...same } = c, { aud: _a2, sub: _s2, jti: _j2, ...was } = before; assert.deepEqual(same, was, "nothing else is different, and nothing is longer");
    assert.ok(notices.every(x => x.claims.jti === c.jti && x.claims.sub === subB), "the same notice each time it is read");
    assert.ok(!JSON.stringify(said).includes(subA) || subA === subB, "the name that the provider before gave is not in it");
  } finally { w.close(); }
});

test("the site refuses by itself: a new provider that does not read holds sends the call, and the site does not run it", async () => {
  const w = await world({ reads: false }); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(); const said = []; w.siteSays = (which, path, r) => { if (which === "b" && path === "/mcp") said.push(r.json?.result); };
    await w.move(); assert.equal(w.b.provider.holds, undefined); assert.equal(await w.does(w.b), false); assert.equal(await w.does(w.b, "cancel_order"), true);
    const refused = said.filter(r => r?.isError && r._meta?.["com.xagentconnect/hold"]); assert.equal(refused.length, 1); assert.match(refused[0].content[0].text, new RegExp(`This site holds it until .* Case ${made.caseId}`));
    assert.equal(decodeJwt(refused[0]._meta["com.xagentconnect/hold"]).claims.sub, await w.b.sub());
  } finally { w.close(); }
});

test("what was counted goes on: the limit of a rule is not new at the new provider, and old calls never start a hold there", async () => {
  const w = await world(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); assert.equal(await w.does(w.a), true); assert.equal(await w.does(w.a), true);
    await w.move(); const subB = await w.b.sub(); assert.equal((await w.ledger(B, subB)).events.length, 2); assert.ok((await w.ledger(B, subB)).events.every(e => e.c === 1));
    // The third in the hour. At the provider before it would have been held; here it is refused, and nothing is held: the
    // new provider did not send the first two, so no notice for it could name them.
    assert.equal(await w.does(w.b), false, "the limit counts the calls of the connection before"); assert.deepEqual(await w.cases(), []); assert.equal(await w.does(w.b), false);
    // When the hour of the rule is over, the count is new, and a hold rests on calls of this connection only.
    w.skip(HOUR); assert.equal(await w.does(w.b), true); assert.equal(await w.does(w.b), true); assert.equal(await w.does(w.b), false);
    const [made] = await w.shop.field.of("me"); assert.equal(made.state, "open"); assert.equal(made.facts.count, 3); assert.equal(made.evidence.length, 3);
    const claims = (await w.siteStore.get("hold", made.caseId)).value.claims; assert.deepEqual([claims.aud, claims.sub], [B, subB]);
    const [h] = await w.b.provider.holds.list("a"); assert.deepEqual([h.state, h.inForce], ["shown", true], "which the new provider can compare with what it sent");
  } finally { w.close(); }
});

test("a hold for too many calls goes on too, and the provider before is not asked anything", async () => {
  const w = await world(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); for (const ran of [true, true, false]) assert.equal(await w.does(w.a), ran);
    const [made] = await w.shop.field.of("me"); assert.equal(made.state, "open");
    const text = await (async () => { const r = await w.a.leave(); assert.equal(r.status, 200); return r.text; })(); w.down.add("a"); // the provider before is gone
    assert.equal((await w.b.arrive(text)).status, 303); assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.equal((await w.connection()).changedFrom, A);
    assert.deepEqual(await w.cases(), [[made.caseId, "open"]]); assert.equal(await w.does(w.b), false); assert.equal(await w.does(w.b, "cancel_order"), true);
    // The new provider cannot compare such a hold with what it sent, because it sent none of those calls: the provider kit
    // of today tells the owner so and lets them try, and the site refuses. Proposal 0010 does not say yet how a provider reads
    // a hold that came along. What a person of the team decided, it shows as any other (the first test).
    assert.deepEqual((await w.b.provider.holds.list("a")).map(h => [h.state, h.inForce]), [["against_the_rules", false]]);
    // The site lifts it: over for the new connection at once.
    await w.shop.field.lift(made.caseId); assert.equal(await w.does(w.b), false, "the two calls of the hour before still count for the limit"); w.skip(HOUR); assert.equal(await w.does(w.b), true);
  } finally { w.close(); }
});

test("off: with experimental.field and without providerChange, a new connection has nothing of the one before, as always", async () => {
  const w = await world({ providerChange: false }); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(), subA = await w.a.sub();
    const r = await w.a.leave(); assert.equal(r.status, 200); assert.equal(JSON.parse(r.text).connections[0].statement, undefined, "the site does not say that it takes a statement");
    assert.equal((await w.b.arrive(r.text)).status, 303); assert.equal((await w.connect(w.b, AT_B)).status, 303);
    // A hostile new provider hands one on all the same: the site does not look at it.
    assert.equal(w.idTokens.at(-1).agent_provider_change, undefined); assert.equal((await w.connection()).changedFrom, undefined); assert.deepEqual(told(w), []);
    assert.equal(await w.ledger(B, await w.b.sub()), null, "no ledger was written for the new connection"); assert.deepEqual(await w.cases(), []);
    assert.deepEqual((await w.ledger(A, subA)).cases, [made.caseId], "and the one before is as it was");
  } finally { w.close(); }
});

test("off: a statement handed to a site without providerChange is not read, and carries nothing", async () => {
  const w = await world({ providerChange: false }); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); await w.hold(); const subA = await w.a.sub();
    await w.plant("a", "1", AT_B, await w.statement(subA)); assert.equal((await w.connect(w.b, AT_B)).status, 303);
    assert.equal((await w.connection()).changedFrom, undefined); assert.equal(await w.ledger(B, await w.b.sub()), null); assert.equal(await w.does(w.b), true);
  } finally { w.close(); }
});

test("attack: a statement about the held connection of another account moves no hold onto this one", async () => {
  const w = await world(); try {
    // Two accounts at the site. The agent of "other" is held. Whoever has it wants the hold to land on "me".
    assert.equal((await w.connect(w.a, OWN, { account: "other" })).status, 303); const subOther = w.connected.at(-1).sub, made = await w.hold("other");
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const subMe = w.connected.at(-1).sub; assert.notEqual(subMe, subOther);
    // The provider before signs it, truly, about the held connection, for the address that "me" moves to.
    for (const jws of [await w.statement(subOther), JSON.parse((await w.a.leave({ address: OWN, to: AT_B })).text).connections[0].statement]) {
      assert.equal(decodeJwt(jws).claims.sub, subOther); await w.plant("a", "1", AT_B, jws); const back = await w.connect(w.b, AT_B); assert.equal(back.status, 303, back.text);
      assert.equal(told(w).at(-1), "connection"); assert.equal((await w.connection()).changedFrom, undefined);
      const l = await w.ledger(B, w.connected.at(-1).sub); assert.ok(!l || (l.cases.length === 0 && l.last === 0 && l.events.every(e => !e.c)), "nothing of the other account was written against the new connection"); assert.deepEqual(await w.cases("me"), []);
      assert.equal(await w.does(w.b, "hold_order", { index: 0 }), true, "and its actions run");
      assert.deepEqual(await w.cases("other"), [[made.caseId, "open"]], "the hold is where it was");
    }
  } finally { w.close(); }
});

test("attack: a stolen statement of a held person carries nothing into the account of the thief, and takes nothing from the person", async () => {
  const w = await world(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(), subA = await w.a.sub(), stolen = JSON.parse((await w.a.leave()).text).connections[0].statement;
    // The thief has an account of their own at the site and an agent at the other provider. First the statement as it is, then
    // one that the provider before signs for the thief's own address.
    for (const [jws, why] of [[stolen, "address"], [await w.statement(subA, { to: EVE_AT_B }), "connection"]]) {
      await w.plant("e", "9", EVE_AT_B, jws); const back = await w.connect(w.b, EVE_AT_B, { account: "thief", session: "eve", by: "e" }); assert.equal(back.status, 303, back.text);
      assert.equal(told(w).at(-1), why); assert.equal((await w.connection("thief")).changedFrom, undefined); assert.deepEqual(await w.cases("thief"), []);
      assert.equal(await w.ledger(B, w.connected.at(-1).sub), null);
    }
    // The person is held as before, and their own move still works with the statement that was stolen.
    assert.deepEqual(await w.cases(), [[made.caseId, "open"]]); assert.equal(await w.does(w.a), false);
    await w.plant("a", "1", AT_B, stolen); assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.equal((await w.connection()).changedFrom, A);
    assert.deepEqual(await w.cases(), [[made.caseId, "open"]]); assert.equal(await w.does(w.b), false);
  } finally { w.close(); }
});

test("attack: no statement takes a hold away: the ledger before keeps it, and the agent before is held when it comes back", async () => {
  const w = await world(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(), subA = await w.a.sub();
    // Statements that do not count, each of them signed by the provider before or by somebody else: the hold is not touched.
    const s = () => Math.floor(w.now() / 1000), bad = { audience: () => w.statement(subA, { aud: "https://other.example/.well-known/agent-client/client.json" }), expired: () => w.statement(subA, { iat: s() - 7200, exp: s() - 3600 }), connection: () => w.statement("somebody-else"), signature: async () => (await w.statement(subA)).replace(/.(?=.{20}$)/, c => c === "A" ? "B" : "A") };
    for (const [why, make] of Object.entries(bad)) { w.skip(61_000); await w.plant("a", "1", AT_B, await make()); assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.deepEqual((await w.ledger(A, subA)).cases, [made.caseId]); assert.equal(told(w).at(-1), why); assert.equal((await w.connection()).changedFrom, undefined); assert.equal((await w.connect(w.a, AT_A)).status, 303); assert.equal(w.connected.at(-1).sub, subA); assert.equal(await w.does(w.a), false, "back at the provider before, it is held"); }
    // A good one: the hold is against both, the new connection and the one before.
    w.skip(61_000); await w.plant("a", "1", AT_B, await w.statement(subA)); assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.equal((await w.connection()).changedFrom, A); assert.equal(await w.does(w.b), false);
    assert.deepEqual((await w.ledger(A, subA)).cases, [made.caseId], "a copy, and never a move");
    assert.equal((await w.connect(w.a, AT_A)).status, 303); assert.equal(await w.does(w.a), false, "the agent before, connected again, is still held"); assert.deepEqual(await w.cases(), [[made.caseId, "open"]]);
  } finally { w.close(); }
});

test("attack: the same statement twice adds nothing and takes nothing", async () => {
  const w = await world(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(), subA = await w.a.sub(), jws = await w.statement(subA);
    await w.plant("a", "1", AT_B, jws); assert.equal((await w.connect(w.b, AT_B)).status, 303); const subB = await w.b.sub(), first = await w.ledger(B, subB);
    await w.plant("a", "1", AT_B, jws); assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.equal(told(w).at(-1), "connection");
    assert.deepEqual(await w.ledger(B, subB), first); assert.deepEqual(await w.cases(), [[made.caseId, "open"]]); assert.equal(await w.does(w.b), false);
  } finally { w.close(); }
});

test("a failure of the site's own store at the moment of the move sheds nothing: nothing is connected, and the statement is still good", async () => {
  const w = await world(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(), subA = await w.a.sub(), text = (await w.a.leave()).text; assert.equal((await w.b.arrive(text)).status, 303);
    const { create, replace } = w.siteStore; let failed = 0;
    w.siteStore.create = (kind, ...a) => { if (kind === "ledger") { failed++; throw new Error("the database is away"); } return create(kind, ...a); };
    w.siteStore.replace = (kind, ...a) => { if (kind === "ledger") { failed++; throw new Error("the database is away"); } return replace(kind, ...a); };
    const back = await w.connect(w.b, AT_B); assert.notEqual(back.status, 303); assert.ok(failed > 0);
    assert.equal((await w.connection()).issuer, A, "the connection before stands"); assert.deepEqual(await w.cases(), [[made.caseId, "open"]]);
    Object.assign(w.siteStore, { create, replace });
    assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.equal((await w.connection()).changedFrom, A, "the statement was not used up"); assert.deepEqual(await w.cases(), [[made.caseId, "open"]]); assert.equal(await w.does(w.b), false);
    assert.deepEqual((await w.ledger(A, subA)).cases, [made.caseId]);
  } finally { w.close(); }
});

test("attack: many cases that are over never push a hold in force out of what the new connection is held for", async () => {
  const w = await world(); try {
    // The agent at the new provider was connected here before, and the site still names cases of it that are over.
    assert.equal((await w.connect(w.b, AT_B)).status, 303); const subB = w.connected.at(-1).sub;
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(), subA = await w.a.sub(), first = await w.siteStore.get("hold", made.caseId);
    // Cases that began after the hold and are over, as many as two ledgers can name together.
    const over = async n => { const id = `c-over${String(n).padStart(13, "0")}`, iat = first.value.claims.iat + 1 + n; assert.ok(await w.siteStore.create("hold", id, { ...first.value, lifted: w.now(), claims: { ...first.value.claims, case_id: id, jti: `j-${n}`, iat, until: iat + 60 } }, { expiresAt: w.now() + 30 * DAY })); return id; };
    const ids = []; for (let n = 0; n < 70; n++) ids.push(await over(n)); w.skip(120_000);
    const la = await w.siteStore.get("ledger", connectionId(A, subA)); assert.ok(await w.siteStore.replace("ledger", connectionId(A, subA), la.version, { ...la.value, cases: [made.caseId, ...ids.slice(0, 59)] }, { expiresAt: w.now() + 30 * DAY }));
    assert.ok(await w.siteStore.create("ledger", connectionId(B, subB), { events: [], cases: ids.slice(59), last: 0 }, { expiresAt: w.now() + 30 * DAY }));
    assert.equal(await w.does(w.a), false, "held at the provider before");
    await w.plant("a", "1", AT_B, await w.statement(subA)); assert.equal((await w.connect(w.b, AT_B)).status, 303); assert.equal((await w.connection()).changedFrom, A); assert.equal(w.connected.at(-1).sub, subB);
    const l = await w.ledger(B, subB); assert.ok(l.cases.length <= 60); assert.ok(l.cases.includes(made.caseId), "the hold in force is among what the new connection is held for");
    assert.equal(await w.does(w.b), false, "and the action is still held"); assert.ok((await w.cases()).some(([id, state]) => id === made.caseId && state === "open"));
  } finally { w.close(); }
});

test("without any change of provider too: a new case never pushes a hold in force out of the ledger, however many are over", async () => {
  const w = await world({ providerChange: false }); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303); const made = await w.hold(), subA = await w.a.sub(), first = await w.siteStore.get("hold", made.caseId);
    const ids = []; for (let n = 0; n < 59; n++) { const id = `c-over${String(n).padStart(13, "0")}`, iat = first.value.claims.iat + 1 + n; assert.ok(await w.siteStore.create("hold", id, { ...first.value, lifted: w.now(), claims: { ...first.value.claims, case_id: id, jti: `j-${n}`, iat, until: iat + 60 } }, { expiresAt: w.now() + 30 * DAY })); ids.push(id); }
    w.skip(120_000); const la = await w.siteStore.get("ledger", connectionId(A, subA)); assert.ok(await w.siteStore.replace("ledger", connectionId(A, subA), la.version, { ...la.value, cases: [made.caseId, ...ids], last: first.value.claims.iat + 60 }, { expiresAt: w.now() + 30 * DAY }));
    // One case more, for new facts, and it is lifted at once. The first hold was the oldest of 61.
    const second = await w.hold(); await w.shop.field.lift(second.caseId);
    const l = await w.ledger(A, subA); assert.equal(l.cases.length, 60); assert.ok(l.cases.includes(made.caseId) && l.cases.includes(second.caseId));
    assert.equal(await w.does(w.a), false, "the first hold is still in force"); assert.ok((await w.cases()).some(([id, state]) => id === made.caseId && state === "open"));
  } finally { w.close(); }
});
