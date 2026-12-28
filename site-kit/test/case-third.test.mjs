// What a third review found in the arbiter (proposal 0010, section 8.2). Most of it is one question: what can a side change of
// a case by publishing something else afterwards? What was checked when a file came in stays as it was found.
import test from "node:test";
import assert from "node:assert/strict";
import { newKey, publicPart, sha256, signJwt } from "../src/jose.mjs";
import { caseEnd } from "../src/field-rules.mjs";
import { readDecision } from "../src/hold-notice.mjs";
import { readCase } from "../../provider-kit/src/case.mjs";
import { createArbiter } from "../../examples/fair-field/arbiter.mjs";
import { arb, bare, claimsOf, download, entry, ID, paper, trial } from "./case-world.mjs";
import { CLIENT, DAY, HOUR, ISSUER, SITE } from "./world.mjs";
import { staff } from "./hostile.mjs";

const LIFT = { outcome: "lifted", reason: "It was a swap." }, UPHOLD = { outcome: "upheld", reason: "Three." }, AGAINST = { state: "against_the_rules", why: "calls" }, at = `${SITE}/.well-known/agent-client/`;
/** One case on paper: the file of the person, and one of the site with any key and any notice. */
function scene(options, checked = { state: "shown" }) {
  const p = paper(options), pieces = [1, 2, 3].map(i => p.call(`c-${i}`)), evidence = bare(pieces), jws = p.say({ evidence }), n = { ...p.n, evidence };
  /** key: that of the file. notice: that of the notice, if it is another one. */
  const site = ({ key = p.site, notice = key, change = {}, list = pieces, more = {} } = {}) => { const claims = { ...n, ...change }; return signJwt(key, "agent-case-file+jwt", { ...claimsOf(p.bySite(list, { claims, jws: signJwt(notice, "agent-hold+jwt", claims) })), ...more }); };
  return { p, pieces, evidence, jws, n, site, person: p.byProvider(evidence, { jws, checked }) };
}
/** Another key under the name of this one. */
const twin = key => ({ ...newKey(), kid: key.kid }), text = x => x.lines.join("\n"), onlyLift = async (court, k) => { assert.equal(court.look(k).mayUphold, false); await assert.rejects(court.decide("noa", k, UPHOLD), /can only be lifted/); };

// --- what was checked stays checked -----------------------------------------------------------------------------------
test("a site that puts another key under the same name does not take out the file of the person, nor get its hold upheld", async () => {
  for (const change of [{}, { until: scene().n.until }]) {
    const s = scene({}, AGAINST), other = twin(s.p.site); let keys = s.p.pub.field.keys; const court = s.p.court({ keys: () => keys }), k = await court.take(s.person); await court.take(s.site()); await onlyLift(court, k);
    keys = [publicPart(other)]; await court.take(s.site({ key: other, change })); const x = court.look(k);
    assert.deepEqual([[...x.read].sort(), x.problems, x.notice.signed], [["field", "provider"], [], true]); await onlyLift(court, k); assert.doesNotMatch(text(x), /did not sign its notice/);
    // Nor when the person brings the same file again, or after the keys are gone altogether.
    await court.take(s.person); keys = []; await court.take(s.person); assert.deepEqual([court.look(k).read.length, court.look(k).notice.signed], [2, true]); await onlyLift(court, k);
  }
});

test("a provider that puts another key under the same name does not take out what it signed, once the site has given it", async () => {
  const s = scene(), { p } = s, court = p.court(), k = await court.take(s.site()); assert.equal(court.look(k).mayUphold, true);
  const other = twin(p.prov); p.pub.provider.keys = [publicPart(other)]; await court.take(signJwt(other, "agent-case-file+jwt", claimsOf(p.byProvider([], { jws: s.jws, checked: { state: "shown" } })))); const x = court.look(k);
  assert.deepEqual([x.read, x.problems, x.pieces.map(q => q.class), x.mayUphold], [["field", "provider"], [], Array(3).fill("third_party"), true]);
});

test("an end of the rules that the site writes afterwards does not change what the file of the site was read with, and can only speak for the person", async () => {
  const s = scene(), { p } = s; let newest = p.rules; const court = p.court({ newest: () => newest }), k = await court.take(s.site()); assert.equal(court.look(k).mayUphold, true);
  newest = JSON.stringify({ ...JSON.parse(p.rules), rules_version: 2, earlier: [{ rules_version: 1, s256: sha256(p.rules), url: `${at}rules-1.json`, valid_until: new Date(p.now - DAY).toISOString() }] });
  assert.equal(court.look(k).mayUphold, true); await court.take(s.person); assert.deepEqual([court.look(k).notice.why, court.look(k).read.length], ["before", 2]); await onlyLift(court, k); assert.equal((await court.decide("noa", k, LIFT)).sent.provider, "taken");
});

test("the reader takes what was found out before for one file, and the rest as it is now", () => {
  const s = scene(), { p } = s, now = { id: ID, rules: p.rules, field: { keys: [publicPart(twin(p.site))] }, provider: p.pub.provider, now: p.now }, silent = p.byProvider(s.evidence, { jws: s.jws }); assert.equal(readCase([silent], now).read.length, 0); assert.deepEqual([readCase([silent], { ...now, field: p.pub.field }).read.length, readCase([s.person], now).notice.follows, readCase([s.person], now).otherKey, readCase([s.person], now).mayUphold], [1, true, true, false], "and with the word of the provider it can be lifted");
  const before = { file: s.person, signed: "yes", field: p.pub.field }, r = readCase([before], now); assert.deepEqual([r.read, r.notice.signed, r.notice.state], [["provider"], true, "shown"]); assert.deepEqual([readCase([{ ...before, signed: "unknown" }], now).notice.follows, readCase([{ ...before, signed: "no" }], now).read.length], [true, 0]);
  assert.equal(readCase([{ ...before, id: "https://other.example" }], now).read.length, 1, "who reads is not a member of a file");
});

// --- who comes in -----------------------------------------------------------------------------------------------------
test("another key under the same name does not keep the person out: with the word of the provider that it checked the notice, the hold can be lifted", async () => {
  for (const checked of [{ state: "shown" }, AGAINST]) {
    const s = scene({}, checked), other = twin(s.p.site); let keys = [publicPart(other)]; const court = s.p.court({ keys: () => keys }), k = await court.take(s.person), x = court.look(k);
    assert.deepEqual([x.notice.state, x.notice.signed, x.notice.follows], ["unchecked", false, true]); assert.match(text(x), /ANOTHER KEY/); await onlyLift(court, k);
    // Another notice that the site signs with the new key is judged by itself (section 9), so it may carry the hold. The one of the person is set
    // aside, and whoever decides reads what the provider found about it. With the true key back it counts.
    await court.take(s.site({ key: other, change: { iat: s.n.iat - 1 } })); const later = court.look(k); assert.match(text(later), /^SET ASIDE: The file of the provider/); assert.equal(later.mayUphold, true);
    assert.match(later.lines[0], checked === AGAINST ? /when it got that one: against_the_rules \(.+\)\.$/ : /when it got that one: shown\.$/);
    keys = s.p.pub.field.keys; await court.take(s.person); assert.equal(court.look(k).notice.twice, true); await onlyLift(court, k);
  }
  // The limits: a provider that does not say that it checked it, one that could not, rules that ask for something else, and the site itself.
  const s = scene(), other = twin(s.p.site), asked = [], court = s.p.court({ keys: () => [publicPart(other)], asked }), refused = /Nobody can say/;
  for (const checked of [undefined, { state: "unchecked" }]) await assert.rejects(court.take(s.p.byProvider(s.evidence, { jws: s.jws, checked })), refused); assert.ok(!asked.some(u => u.startsWith(ISSUER)));
  await assert.rejects(court.take(s.p.byProvider(s.evidence, { jws: s.p.say({ facts: { ...s.n.facts, count: 1 } }), checked: { state: "shown" } })), refused); await assert.rejects(court.take(s.site({ key: other, notice: s.p.site })), refused);
});

test("a site that takes its key away and says that those rules had ended before does not keep the person out", async () => {
  const s = scene({ listed: newKey() }), { p } = s, past = new Date(p.now - DAY).toISOString(), next = more => JSON.stringify({ ...JSON.parse(p.rules), rules_version: 2, valid_from: past, ...more });
  for (const newest of [next({ earlier: [{ rules_version: 1, s256: sha256(p.rules), url: `${at}rules-1.json`, valid_until: past }] }), next()]) {
    const court = p.court({ newest }), k = await court.take(s.person); await onlyLift(court, k); assert.match(text(court.look(k)), /ENDED: the newest rules file/); assert.equal((await court.decide("noa", k, LIFT)).sent.provider, "taken");
  }
});

test("a decision still reaches a site that takes its address away once the case is there", async () => {
  const s = scene(), sent = []; let newest = s.p.rules; const court = s.p.court({ sent, newest: () => newest, gone: u => newest === undefined && u === `${at}rules.json` }), k = await court.take(s.person); newest = undefined; await court.take(s.person);
  assert.deepEqual((await court.decide("noa", k, LIFT)).sent, { site: "taken", provider: "taken" }); assert.equal(sent.length, 2);
});

// --- how long, and how much -------------------------------------------------------------------------------------------
test("a later notice of the site does not keep the case for longer than the one that the person has", async () => {
  const s = scene(), { p } = s, clock = { ms: 0 }, court = p.court({ clock }), k = await court.take(s.person), end = (caseEnd(p.n) - p.s) * 1000; clock.ms = end - 5000; const t = p.s + clock.ms / 1000, iat = t - 5;
  await court.take(s.site({ list: [], change: { iat, facts: { ...s.n.facts, from: iat - 50, to: iat - 50 }, until: iat + 20 * 3600 }, more: { iat: t } })); assert.equal(court.look(k).notice.twice, true); clock.ms = end + 1000; assert.deepEqual(court.list(), []);
  // The same start with a later end that nobody confirmed is no better.
  const again = p.court({ clock }); clock.ms = 0; await again.take(s.person); await again.take(s.site({ change: { until: p.n.iat + 13 * 86400 } })); clock.ms = end + 1000; assert.deepEqual(again.list(), []);
});

test("a side may give the very file that is there again, also after the decision, and the case goes when it would have", async () => {
  const s = scene(), { p } = s, clock = { ms: 0 }, court = p.court({ clock }), claims = { ...s.n, until: p.n.until + 3600 }, theirs = s.site({ change: { until: claims.until } }), k = await court.take(theirs);
  await court.take(s.person); await court.take(theirs); await court.decide("noa", k, LIFT); for (const f of [theirs, s.person, s.site({ change: { until: claims.until } })]) assert.equal(await court.take(f), k);
  assert.deepEqual([court.look(k).read.length, court.decided(k).length], [2, 1]); await assert.rejects(court.take(s.site()), /no file makes it go sooner/);
  // It gains no time with it: neither with a later end, nor with the same one.
  await court.take(s.site({ change: { until: claims.until + 86400 } })); clock.ms = (caseEnd(claims) - p.s) * 1000 - 1000; assert.deepEqual(court.list(), [k]); clock.ms += 2000; assert.deepEqual(court.list(), []);
});

test("a notice that nobody can check does not make the file of the site go sooner", async () => {
  const s = scene(), { p } = s, clock = { ms: 0 }, court = p.court({ clock }), claims = { ...s.n, iat: p.n.iat - 1, until: p.n.iat + 60 }; await court.take(p.byProvider([], { claims, jws: p.say(claims, newKey()) })); const k = await court.take(s.site());
  clock.ms = (caseEnd(claims) - p.s) * 1000 + 1000; assert.deepEqual([court.list(), court.look(k).read], [[k], ["field"]]);
});

test("a site does not make a case grow with one notice after another", async () => {
  const s = scene(), { p } = s, clock = { ms: 0 }; let rules = p.rules, taken = 0; const court = p.court({ clock, newest: () => rules }), k = await court.take(s.person);
  for (let i = 0; i < 50; i++) { clock.ms += 3000; rules = JSON.stringify({ n: i }); const t = p.s + clock.ms / 1000, change = { rule: { ...s.n.rule, s256: sha256(rules) }, iat: t - 31 * 86400, until: t - 30 * 86400 + 2 }; await court.take(s.site({ list: [], change, more: { iat: t } })).then(() => taken++, e => assert.match(e.message, /signed two of them already/)); }
  assert.equal(taken, 1); rules = p.rules; assert.equal(court.look(k).notice.twice, true); await court.take(s.site()); assert.equal(court.look(k).read.length, 2, "the notice that the person has still comes in"); await onlyLift(court, k);
});

test("a decision is not kept after its own end, and nobody gets an opposite one because of that", async () => {
  for (const first of [LIFT, UPHOLD]) {
    const s = scene(), { p } = s, clock = { ms: 0 }, court = p.court({ clock }); await court.take(s.site({ change: { until: p.n.iat + 3600 } })); const k = await court.take(s.person), { jws } = await court.decide("noa", k, first), { until } = claimsOf(jws); assert.equal(until, caseEnd({ ...p.n, until: p.n.iat + 3600 }));
    clock.ms = (until - p.s) * 1000 - 1000; assert.equal(court.decided(k).length, 1); clock.ms += 2000; assert.deepEqual([court.list(), court.decided(k), court.mayUphold(k), court.mayLift(k)], [[k], [], false, first === UPHOLD]); assert.equal(court.look(k).read.length, 1);
    await assert.rejects(court.send(k), /is over/); await assert.rejects(court.decide("noa", k, UPHOLD), /can only lift/);
  }
});

// --- a notice that the site never signed --------------------------------------------------------------------------------
test("with a notice that nobody can check, whoever decides is told to ask the site first, and the site can still give its own afterwards", async () => {
  const s = scene(), { p } = s, court = p.court(), claims = { ...s.n, facts: { ...s.n.facts, count: 9 } }, k = await court.take(p.byProvider([], { claims, jws: p.say(claims, newKey()) })); assert.match(text(court.look(k)), /BEFORE YOU LIFT IT, ask the site/);
  assert.equal((await court.decide("noa", k, LIFT)).sent.site, "taken"); await court.take(s.site()); const x = court.look(k); assert.deepEqual([x.read, x.notice.claims.facts.count], [["field"], s.n.facts.count]); assert.match(text(x), /^SET ASIDE: The file of the provider/);
  await assert.rejects(court.decide("noa", k, UPHOLD), /can only lift/); // a lifted hold does not come back
  const good = p.court(), j = await good.take(s.person); assert.doesNotMatch(text(good.look(j)), /BEFORE YOU LIFT IT/);
});

// --- with both kits --------------------------------------------------------------------------------------------------------
test("the files that both kits make, at an arbiter that reads what they publish, against a site that changes it", async t => {
  const w = await trial(); t.after(w.close); const h = await w.held(); await w.object(h.caseId); const theirs = await w.shop.field.file(staff("marta"), h.caseId), mine = await download(w, h.caseId), own = claimsOf(theirs), { kid } = JSON.parse(Buffer.from(theirs.split(".")[0], "base64url")), other = { ...newKey(), kid }, forged = signJwt(other, "agent-case-file+jwt", { ...own, notice: signJwt(other, "agent-hold+jwt", claimsOf(own.notice)) });
  let keys; const court = () => createArbiter({ ...entry, sites: [CLIENT], key: arb, now: w.now, fetch: async (url, init = {}) => {
    const u = new URL(url), { timeout: _, limit: __, ...rest } = init, r = u.origin === SITE ? await fetch(w.siteAt + u.pathname, rest) : await w.provider.fetch(new Request(url, rest), { ip: "192.0.2.7" }); const body = await r.text(); let json; try { json = JSON.parse(body); } catch { /* not JSON */ }
    return keys && u.origin === SITE && u.pathname.endsWith("jwks.json") ? { status: 200, headers: r.headers, text: "", json: { keys } } : { status: r.status, headers: r.headers, text: body, json }; } });
  // The key changes before the person comes, and once both are there.
  keys = [publicPart(other)]; const late = court(), j = await late.take(mine); assert.match(text(late.look(j)), /ANOTHER KEY/); assert.equal(late.look(j).mayUphold, false);
  keys = undefined; const c = court(), k = await c.take(mine); await c.take(theirs); assert.deepEqual([c.look(k).problems, c.look(k).mayUphold], [[], true]); keys = [publicPart(other)]; await c.take(forged); assert.deepEqual([c.look(k).read, c.look(k).problems, c.look(k).notice.signed], [["provider", "field"], [], true]);
  const { jws, sent } = await c.decide("noa", k, LIFT); assert.deepEqual(sent, { site: "taken", provider: "taken" }); assert.ok(readDecision(jws, { clientId: CLIENT, issuer: ISSUER, notice: claimsOf(own.notice), keys: [], arbiter: entry, now: w.now() + HOUR })); assert.equal((await w.provider.holds.list("a"))[0].inForce, false);
});
