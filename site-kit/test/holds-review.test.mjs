// Proposal 0010 against a site that lies, and what three reviews of it found. One test for each finding, with what should happen.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { createField, rulesFile } from "../src/field.mjs";
import { createMemoryStore } from "../src/index.mjs";
import { connectionId } from "../src/connections.mjs";
import { readRules } from "../src/field-rules.mjs";
import { decodeJwt, newKey, publicPart, sha256 } from "../src/jose.mjs";
import { verifiedBy } from "../../provider-kit/src/jose.mjs";
import { CLIENT, DAY, HOUR, ISSUER, proposal, SITE, world } from "./world.mjs";
import { assisted, CONDUCT, EXIT, file, hostile, LEAVE, PACE, rulesAt, staff } from "./hostile.mjs";

const SECOND = 1000, MINUTE = 60 * SECOND;

// --- what a hostile site tells the provider --------------------------------------------------------------
test("the same facts do not hold twice, also when notices without value fill the list of cases", async t => {
  const w = await hostile(); t.after(w.close); const s = w.s(), facts = { from: s - 10, to: s - 5 };
  w.say([await w.notice({ facts })]); assert.equal((await w.peek())[0].inForce, true); w.say([]); await w.peek();
  const again = async () => { w.say([await w.notice({ facts })]); await w.peek(); return (await w.live()).length; }; assert.equal(await again(), 0);
  for (let i = 0; i < 4; i++) { w.say(await Promise.all(Array.from({ length: 20 }, () => w.notice({ iat: s - 5000, tools: ["hold_order", "cancel_order"] })))); await w.peek(); }
  assert.ok((await w.holds()).some(h => h.state === "shown"), "a case that stopped something is not pushed out"); assert.equal(await again(), 0);
  await w.read(100 * DAY); assert.equal((await w.holds()).length, 0, "the cases are gone"); assert.equal(await again(), 0, "and the facts stay used");
});

test("what a site counts is compared with what this provider sent", async t => {
  /** A site that got n calls of this action, and what it says of them. */
  const told = async (n, say) => {
    const w = await hostile(); t.after(w.close); w.takesAll = true; const s = w.s(); for (let i = 0; i < n; i++) assert.equal(await w.can("hold_order"), "sent");
    const calls = (await w.store.list("sent", "a", 50)).map(r => r.value).filter(v => v.tool === "hold_order").map(v => ({ kind: "call", id: v.id, s256: v.bodies[0] })); assert.equal(calls.length, n); w.skip(1000);
    w.say([await w.notice({ rule: "pace", facts: { from: s, to: w.s() }, evidence: say(calls) })]); await w.peek(); const [h] = await w.holds(); return { on: h.inForce, page: (await w.go("/connections/holds")).html };
  };
  assert.equal((await told(3, calls => calls)).on, true, "three calls, and it names them");
  for (const [n, say] of [[0, () => []], [2, calls => calls], [3, () => [{ kind: "own_record" }]], [3, ([a]) => [{ ...a, s256: sha256("other") }]], [3, ([a]) => [{ ...a, id: "other" }]]]) {
    const r = await told(n, say); assert.equal(r.on, false); assert.match(r.page, /counts calls that this provider did not send, or does not say which ones/);
  }
});

test("a new version counts 7 days after this provider first saw it, whatever it says of itself", async t => {
  const w = await hostile(); t.after(w.close); assert.equal(await w.can("cancel_order"), "sent"); const one = w.rules; w.files[rulesAt(1)] = one;
  const from = w.at(w.now()); w.rules = file([PACE, CONDUCT, LEAVE], { exit_tools: [] }, { rules_version: 2, valid_from: from, earlier: [{ rules_version: 1, s256: sha256(one), url: SITE + rulesAt(1), valid_until: from }] });
  await w.read(HOUR + 5000); w.skip(5000); const leave = async () => { const s = w.s(); w.say([await w.notice({ rule: "leave", tools: ["cancel_order"], facts: { from: s - 1, to: s - 1 } })]); await w.peek("hold_order"); return w.can("cancel_order"); };
  assert.equal(await leave(), "sent"); assert.match((await w.go("/connections/holds")).html, /when the rule did not count/);
  w.say([]); w.skip(6 * DAY); assert.equal(await leave(), "sent"); w.say([]); w.skip(DAY + 3 * HOUR); assert.match(await leave(), /^refused: .*holds this action/, "after the week it is a rule like any other");
});

test("a version that the site no longer publishes holds nothing, also when no other file names it", async t => {
  const w = await hostile({ rules: file([PACE, CONDUCT, LEAVE], { exit_tools: [] }) }); t.after(w.close); const old = w.rules;
  w.rules = file([PACE, CONDUCT], {}, { rules_version: 2, valid_from: w.at(w.now()) }); await w.read(HOUR + 5000); w.skip(20 * DAY); await w.read();
  w.say([await w.notice({ rule: "leave", in: old, tools: ["cancel_order"] })]); await w.peek("hold_order"); assert.equal((await w.holds()).length, 1); assert.equal(await w.can("cancel_order"), "sent");
});

test("the arbiter's decision counts, before or after the site's, and whichever comes first in the list", async t => {
  const arb = newKey(), id = "https://arbiter.example", arbiter = { id, name: "Chamber", url: `${id}/shop`, jwks: { keys: [{ ...publicPart(arb), use: "sig", alg: "ES256" }] } };
  for (const order of ["site first", "arbiter first", "one list"]) {
    const w = await hostile({ rules: file([PACE, CONDUCT], { arbiter }) }); t.after(w.close);
    const caseId = w.newId(), s = w.s(), n = await w.notice({ case_id: caseId, iat: s, confirmed: true, until: s + 300 * 3600 }), no = await w.decision(caseId, "upheld"), yes = await w.decision(caseId, "lifted", id, arb);
    if (order === "site first") { w.say([n], [no]); await w.peek(); assert.equal((await w.live())[0].decision, "upheld"); } else if (order === "arbiter first") { w.say([n], [yes]); await w.peek(); assert.equal((await w.live()).length, 0, order); }
    w.say([n], [no, yes]); await w.peek(); assert.equal((await w.live()).length, 0, order); assert.equal((await w.holds())[0].decision, "lifted");
    const [x] = (await w.provider.exportOwner("a")).holds; assert.equal(Object.keys(x.decisions).length, 2, "both are kept");
  }
});

test("the addresses to leave and to object are those of the rules file, not those of the notice", async t => {
  const w = await hostile(); t.after(w.close); w.say([await w.notice({ exit_url: "https://evil.example/exit", appeal_url: "https://evil.example/appeal" })]); await w.peek(); assert.equal((await w.holds())[0].state, "against_the_rules");
  const { html } = await w.go("/connections/holds"), [x] = (await w.provider.exportOwner("a")).holds; assert.ok(!html.includes("evil.example")); assert.ok(html.includes(EXIT)); assert.ok(![x.exit_url, x.appeal_url].some(u => u?.includes("evil.example")));
});

test("what a hold stops does not take the place of asking to cancel: neither the person's own nor an agent's", async t => {
  const w = await hostile(); t.after(w.close); for (let i = 0; i < 10; i++) await w.prepare("hold_order");
  w.say([await w.notice({ confirmed: true, until: w.s() + 300 * 3600 })]); await w.read(); assert.equal((await w.live()).length, 1); assert.equal((await w.waiting()).length, 10); assert.equal(await w.can("cancel_order"), "sent");
  const a = await assisted(); t.after(a.close); for (const o of ["o1", "o2", "o3"]) assert.equal((await a.ask("Hold an order", o)).status, "pending");
  const from = a.now(); a.skip(2000); await a.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from }); await a.act(); assert.equal((await a.provider.holds.list("a"))[0].inForce, true); assert.equal((await a.ask("Cancel an order", "o1")).status, "pending");
});

test("a list of actions that was asked for before a hold began does not end it", async t => {
  const w = await assisted(); t.after(w.close); const list = { armed: true }, until = new Promise(done => { list.go = done; });
  const waits = await w.provider.actions.propose({ ownerId: "a", connectionId: w.id, tool: "cancel_order", args: { order_id: "S-1" }, instruction: "cancel S-1" });
  w.fault = async (to, init, r) => { if (to === "/mcp" && JSON.parse(init.body).method === "tools/list" && list.armed) { list.armed = false; list.waits = true; await until; } return r; };
  const slow = w.approve(waits.id); await w.until(() => list.waits); w.skip(2000); const from = w.now() - 1000; await w.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from }); w.skip(1000); await w.act();
  assert.equal((await w.provider.holds.list("a"))[0].inForce, true); w.skip(1000); list.go(); await slow; assert.equal((await w.provider.holds.list("a"))[0].inForce, true, "the late list knew nothing of it");
  await assert.rejects(w.act("hold_order"), /holds this action/);
  // And one that is asked for afterwards ends it, when the site lifted it.
  await w.shop.field.lift((await w.shop.field.of("me"))[0].caseId); w.skip(1000); await w.act(); assert.equal((await w.provider.holds.list("a"))[0].inForce, false);
});

test("a site whose earlier rules never answer costs one reading a bounded time, and is not asked again within the hour", async t => {
  const w = await hostile(); t.after(w.close); const old = Array.from({ length: 29 }, (_, i) => ({ rules_version: i + 1, s256: sha256(`x${i}`), url: SITE + rulesAt(i + 1), valid_until: w.at(w.now()) }));
  w.rules = file([PACE, CONDUCT], {}, { rules_version: 30, earlier: old }); w.slow = async to => { if (/rules-\d+\.json$/.test(to)) { w.skip(5 * SECOND); throw Object.assign(new Error("timeout"), { code: "timeout" }); } };
  const s = w.s(); w.say([await w.notice({ rule: "respect" }), await w.notice().then(() => w.notice({ rule: "pace" }))]); w.asked.length = 0; const before = w.now(); await w.read(DAY + HOUR);
  const reads = w.asked.filter(p => /rules-\d+\.json$/.test(p)); assert.ok(reads.length > 0 && reads.length <= 6, `${reads.length} readings`); assert.equal(new Set(reads).size, reads.length, "none of them twice"); assert.ok(w.now() - before - DAY - HOUR < 60 * SECOND, "well within the lease of a piece of work"); assert.ok(s);
});

test("a sentence that looks like an address does not void the file, and whoever writes it is told", () => {
  const read = change => readRules(file([PACE], {}, change), CLIENT), text = v => ({ rules: [{ ...PACE, text: v }] });
  for (const v of ["At most two bookings.Ask us", "Not before 10.am", "Node.js courses only"]) { const r = read(text(v)); assert.equal(r.problem, undefined, v); assert.equal(r.doc.rules[0].text, v); }
  assert.match(read(text("Not for twoyoo.com")).doubt, /names an address or a host/); assert.throws(() => rulesFile({ origin: SITE, draft: { rules: [{ ...PACE, text: "Not for twoyoo.com" }], exit_tools: [], exit_url: EXIT } }), /names an address or a host/);
  for (const k of ["allowance", "blocked_days", "listing"]) assert.equal(read({ [k]: 1 }).problem, undefined, `${k}: what is not known is ignored`);
  for (const k of ["allowed_providers", "denylist", "block_list", "issuers"]) assert.match(read({ [k]: [] }).problem, /tell providers apart/, k);
});

// --- the site kit alone --------------------------------------------------------------------------------
const WHO = { iss: ISSUER, sub: "s", account: "me" }, OPEN = { id: "open", kind: "quantity", tools: ["book"], limit: 1, per: "connection", text: "One open.", then: "refuse" }, NICE = { id: "respect", kind: "conduct", tools: ["book"], text: "Be nice.", then: "hold", max_hold_hours: 336 };
const signed = (list, more = {}) => rulesFile({ origin: SITE, draft: { rules: list, exit_tools: ["cancel"], exit_url: `${SITE}/x` }, ...more });
function make(list, open = {}, more = {}) {
  let clock = 0, n = 0; const now = () => Date.now() + clock, store = createMemoryStore({ now }), conn = { id: connectionId(WHO.iss, WHO.sub), value: WHO };
  const f = createField({ store, connections: { ofAccount: async a => a === "me" ? conn : null }, now, wait: ms => new Promise(d => setTimeout(d, ms)), origin: SITE, clientId: CLIENT, pageOrigin: SITE, signingKey: newKey(), onError: e => { throw e; }, options: { rules: [signed(list)], open, staff: r => r.headers["x-staff"] ?? null, ...more } });
  return { f, store, now, id: conn.id, skip: ms => { clock += ms; }, call: (name = "book") => f.enter(WHO, { name, approvalId: `a${++n}`, body: sha256("b"), what: `w${n}` }), hold: () => f.team.hold(staff("ana"), { account: "me", rule: "respect", from: now() - 1000 }) };
}
const ready = async list => { const w = make(list); await w.f.publish(); w.skip(5000); return w; };

test("neither who decided a longer hold nor who confirmed it answers the objection; alone, only if nobody confirmed", async () => {
  const w = await ready([NICE]), h = await w.hold(); await w.f.team.confirm(staff("bea"), h.caseId, { hours: 336 }); await w.f.appeal(h.caseId, "No.");
  for (const who of ["ana", "bea"]) for (const nobodyElse of [false, true]) await assert.rejects(w.f.team.answer(staff(who), h.caseId, { outcome: "upheld", reason: "No.", nobodyElse }), /Somebody else answers/);
  assert.equal((await w.f.team.answer(staff("cris"), h.caseId, { outcome: "upheld", reason: "Seen." })).state, "upheld");
  const v = await ready([NICE]), x = await v.hold(); await v.f.appeal(x.caseId, "No."); await assert.rejects(v.f.team.answer(staff("ana"), x.caseId, { outcome: "upheld", reason: "No." }), /say so/); assert.equal((await v.f.team.answer(staff("ana"), x.caseId, { outcome: "upheld", reason: "Alone.", nobodyElse: true })).state, "upheld");
});

test("the record of a connection holds only what a rule counts, for as long as its window", async () => {
  const w = make([OPEN], { open: () => [] }); await w.f.publish(); const events = async () => (await w.store.get("ledger", w.id))?.value.events.length ?? 0; for (let i = 0; i < 30; i++) await (await w.call()).left(true); assert.equal(await events(), 0);
  const r = make([{ ...PACE, tools: ["book"], limit: 100 }]); await r.f.publish(); r.skip(5000); const left = async () => (await r.store.get("ledger", r.id)).value.events.length; for (let i = 0; i < 30; i++) await (await r.call()).left(true); assert.equal(await left(), 30); r.skip(HOUR + 1000); await (await r.call()).left(true); assert.equal(await left(), 1);
});

test("an action keeps its turn while it runs, and loses it if its process stops", async () => {
  const booked = [], w = make([OPEN], { open: () => booked }); await w.f.publish();
  mock.timers.enable({ apis: ["setInterval"] }); try {
    const a = await w.call(); for (let i = 0; i < 12; i++) { w.skip(15 * SECOND); mock.timers.tick(15 * SECOND); await new Promise(d => setTimeout(d, 5)); }
    const second = w.call(); await new Promise(d => setTimeout(d, 20)); booked.push(w.now()); await a.left(true); assert.ok((await second).stop, "after three minutes the second one still waited, and found the place taken");
  } finally { mock.timers.reset(); }
  const x = make([OPEN], { open: () => [] }); await x.f.publish(); assert.ok((await x.call()).left); x.skip(MINUTE + SECOND); assert.ok((await x.call()).left, "nobody renewed it");
});

test("whoever has the number of a case cannot silence the person: a second objection is kept, with its own code", async () => {
  const w = await ready([NICE]), h = await w.hold(), first = await w.f.appeal(h.caseId, "It is not mine."); w.skip(HOUR); const mine = await w.f.appeal(h.caseId, "It is me."); assert.ok(mine.code && mine.again && mine.code !== first.code); assert.equal(mine.answerBy, first.answerBy, "the time to answer does not start again");
  for (let i = 0; i < 3; i++) assert.ok((await w.f.appeal(h.caseId, `${i}`)).code); assert.deepEqual(await w.f.appeal(h.caseId, "one too many"), { again: true });
  const [seen] = await w.f.team.of("me"); assert.equal(seen.appeal.text, "It is not mine."); assert.equal(seen.appeal.more[0].text, "It is me.");
});

test("a hold that ended by itself can be objected to for 30 days, and the answer never brings it back", async t => {
  const w = await assisted(); t.after(w.close); const from = w.now(); w.skip(2000); const h = await w.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from }); await w.act(); assert.equal((await w.provider.holds.list("a"))[0].inForce, true);
  w.skip(25 * HOUR); await w.act(); assert.equal((await w.provider.holds.list("a"))[0].inForce, false); w.skip(28 * DAY); await w.act();
  const page = (await w.go("/connections/holds")).html; assert.ok(page.includes(h.caseId) && page.includes(`${SITE}/agent/appeals`), "the provider still shows where"); const r = await w.object(h.caseId, "It never happened."); assert.equal(r.status, 200); assert.ok(!/no such|not open/i.test(r.html));
  const [seen] = await w.shop.field.of("me"); assert.equal(seen.appeal.text, "It never happened."); await w.shop.field.answer(staff("luis"), h.caseId, { outcome: "upheld", reason: "It did." }); w.skip(1000); assert.equal(await w.act("hold_order"), "sent", "nothing is held again");
  // A second one, left alone: after 30 days there is nothing to object to, and it answers as if it had never been there.
  const again = await ready([NICE]), x = await again.hold(); again.skip(DAY + 30 * DAY - MINUTE); assert.ok((await again.f.appeal(x.caseId, "In time.")).over); const y = await ready([NICE]), z = await y.hold(); y.skip(DAY + 30 * DAY + MINUTE); assert.equal(await y.f.appeal(z.caseId, "Late."), null); assert.equal(await y.f.appeal(`c-${"x".repeat(24)}`, "Never."), null);
  // One that the site lifted was put right already.
  const l = await ready([NICE]), m = await l.hold(); await l.f.appeal(m.caseId, "No."); await l.f.team.answer(staff("bea"), m.caseId, { outcome: "lifted", reason: "Our mistake." }); assert.equal(await l.f.appeal(m.caseId, "Again."), null);
});

test("every version may stay configured for years: 8 months with a new one each 60 days", () => {
  const start = Date.now(), texts = [signed([PACE], { now: start })]; for (let i = 1; i <= 4; i++) texts.push(signed([{ ...PACE, limit: 2 + i }], { earlier: texts, now: start + i * 60 * DAY }));
  const at = start + 280 * DAY, last = JSON.parse(texts[4]); assert.ok(last.earlier.length < 4, "the oldest is not listed any more"); const next = JSON.parse(signed([PACE], { earlier: texts, now: at })); assert.equal(next.rules_version, 6);
  const start_ = (rules, now) => createField({ store: createMemoryStore(), connections: {}, now: () => now, wait: async () => {}, origin: SITE, clientId: CLIENT, pageOrigin: SITE, signingKey: newKey(), onError: e => { throw e; }, options: { rules, staff: () => null } });
  assert.ok(start_(texts, at)); assert.throws(() => start_([texts[0], texts[2]], start + 125 * DAY), "one that still counts for a case cannot be left out");
});

// --- 0011: what a stolen access token can write ----------------------------------------------------------
test("an ordinary message without a signature, from a site that signs, says so on its page", async t => {
  const w = await world({ provider: { playbook: true, messageProofs: true }, site: { playbook: true, messageProofs: "promise" } }); t.after(w.close); await w.connect();
  const page = async id => (await w.go(`/connections/messages/${id}`)).html, forged = await w.raw(), real = await w.shop.send("me", "Real."); assert.match(await page(forged.result.task.id), /This message is not signed/); assert.match(await page(real.id), /Signed by this site/); assert.doesNotMatch(await page(real.id), /not signed/);
  const x = await world({ provider: { playbook: true, messageProofs: true }, site: { playbook: true } }); t.after(x.close); await x.connect(); assert.doesNotMatch((await x.go(`/connections/messages/${(await x.raw()).result.task.id}`)).html, /not signed/, "a site that never said that it signs");
});

test("the export has what the site signed, to check it without the provider, and the move with what became of it", async t => {
  const w = await world({ provider: { playbook: true, messageProofs: true }, site: { playbook: true, messageProofs: "promise" } }); t.after(w.close); await w.connect(); await w.shop.send("me", "Your order moved."); await w.raw();
  const { messages } = await w.provider.exportOwner("a"), mine = messages.find(m => m.message === "Your order moved."); assert.equal(messages.length, 2); assert.equal(messages.find(m => m !== mine).signed, null);
  const { claims } = decodeJwt(mine.signed.proof); assert.ok(verifiedBy(mine.signed.proof, [mine.signed.site_key])); assert.equal(claims.content_sha256, sha256(mine.signed.content)); assert.deepEqual(JSON.parse(mine.signed.content).parts, [{ text: "Your order moved." }]);
  await w.allow(); const x = await world(); t.after(x.close); await x.connect(); await x.allow(); const r = await x.raw(proposal({ summary: "Hold it?" })); await x.until(() => x.outcome(r)); /* the site is answered before its move is worked on */ const [m] = (await x.provider.exportOwner("a")).messages; assert.equal(m.move.move.move ?? m.move.move, "propose"); assert.ok(m.move.outcome);
});
