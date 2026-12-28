// What a second review found in the case and the arbiter (proposal 0010, sections 5.1 and 7 to 8.2). Most of it is one
// question: who can take a case, or a part of it, away from an arbiter. Each test says what has to happen.
import test from "node:test";
import assert from "node:assert/strict";
import { createMemoryStore, createSiteKit, rulesFile } from "../src/index.mjs";
import { newKey, publicPart, sha256, signJwt, thumbprint } from "../src/jose.mjs";
import { caseEnd, readRules, sharesKey } from "../src/field-rules.mjs";
import { readDecision } from "../src/hold-notice.mjs";
import { readCase } from "../../provider-kit/src/case.mjs";
import { thumbprint as theirThumbprint } from "../../provider-kit/src/jose.mjs";
import { sameKey } from "../../conformance/lib/case-checks.mjs";
import { arb, bare, claimsOf, download, entry, ID, paper, ruling, trial } from "./case-world.mjs";
import { CLIENT, DAY, HOUR, ISSUER, SITE } from "./world.mjs";
import { CONDUCT, EXIT, file, hostile, PACE, staff } from "./hostile.mjs";

const three = (p, at) => [1, 2, 3].map(i => p.call(`c-${i}`, at)), LIFT = { outcome: "lifted", reason: "It was a swap." }, UPHOLD = { outcome: "upheld", reason: "Three." }, WORDS = "Ana Garcia, ana@home.example";
/** The answer of the site to an objection, that tells the person of the arbiter. After it, they have 72 hours (section 8.2). */
const no = (p, claims = p.n) => ruling(claims, "upheld", { iss: CLIENT }, p.site, Math.max(p.s, claims.iat)), LATER = 72 * HOUR + 1000;
/** One case on paper: the file of the person, and those that the site can make about the same number. */
function scene(options) {
  const p = paper(options), pieces = three(p), evidence = bare(pieces), jws = p.say({ evidence }), site = (change = {}, list = pieces, key) => { const claims = { ...p.n, evidence, ...change }; return p.bySite(list, { claims, jws: p.say(claims, key), decisions: [no(p, claims)], appealed_at: Math.max(p.s, claims.iat) }); };
  return { p, pieces, evidence, jws, site, person: p.byProvider(evidence, { jws, checked: { state: "shown" } }), other: { iat: p.n.iat - 1 }, old: { iat: p.s - 31 * 86400, until: p.s - 30 * 86400 + 5 } };
}
const twoThings = x => { assert.deepEqual([x.notice.state, x.notice.why, x.mayUphold], ["against_the_rules", "again", false]); assert.match(x.lines.join("\n"), /THE SITE SIGNED TWO NOTICES/); };

// --- who can take a case away -------------------------------------------------------------------------------------
test("a site that comes first with another notice of the case does not keep the person out: both are there, against the site", async () => {
  for (const change of [{ iat: -1 }, { facts: 4 }, { rule: 1 }]) for (const siteFirst of [true, false]) {
    const { p, person, site } = scene(), first = site({ ...(change.iat ? { iat: p.n.iat - 1 } : {}), ...(change.facts ? { facts: { ...p.n.facts, count: 4 } } : {}), ...(change.rule ? { rule: { ...p.n.rule, s256: sha256("other rules") } } : {}) }), court = p.court();
    const [k] = siteFirst ? [await court.take(first), await court.take(person)] : [await court.take(person), await court.take(first)], x = court.look(k);
    assert.deepEqual([court.list().length, [...x.read].sort()], [1, ["field", "provider"]]); twoThings(x);
    await assert.rejects(court.decide("noa", k, UPHOLD), /can only be lifted/); assert.equal((await court.decide("noa", k, LIFT)).sent.provider, "taken");
  }
});

test("a notice with an end of long ago neither takes the case away nor spoils the decision, and what the site signed is not forgotten", async () => {
  for (const siteFirst of [true, false]) {
    const { p, person, site, old, pieces, jws } = scene(), clock = { ms: 0 }, court = p.court({ clock }), order = [site(old, []), person]; let k; for (const f of siteFirst ? order : order.reverse()) k = await court.take(f);
    // A decision whose end fits none of the two would count for nobody, so it has none.
    const { jws: said } = await court.decide("noa", k, LIFT); assert.equal(claimsOf(said).until, undefined); for (const n of [p.n, { ...p.n, ...old }]) assert.equal(readDecision(said, { clientId: CLIENT, issuer: ISSUER, notice: n, keys: [], arbiter: entry, now: p.now })?.outcome, "lifted");
    clock.ms = 10_000; assert.deepEqual([court.list(), court.look(k).read, court.decided(k).length], [[k], ["provider"], 1]); twoThings(court.look(k));
    // Not even with a good file afterwards.
    await court.take(p.bySite(pieces, { jws })); twoThings(court.look(k)); await assert.rejects(court.decide("noa", k, UPHOLD), /can only lift/);
    clock.ms = (caseEnd(p.n) - p.s) * 1000 + 1000; assert.deepEqual(court.list(), []);
  }
});

test("a site that takes its key away and puts it back takes no case and no decision away, and gets no opposite one", async () => {
  for (const decided of [true, false]) {
    const { p, person, site, old, pieces, jws } = scene(), clock = { ms: 0 }; let keys = [publicPart(newKey())]; const court = p.court({ clock, keys: () => keys }), k = await court.take(person); assert.equal(court.look(k).notice.signed, false);
    if (decided) await court.decide("noa", k, LIFT); keys = p.pub.field.keys; const took = court.take(site(old, []));
    if (decided) await assert.rejects(took, /says something else/); else twoThings(court.look(await took));
    clock.ms = 10_000; assert.deepEqual(court.list(), [k]); assert.equal(await court.take(p.bySite(pieces, { jws })), k);
    await assert.rejects(court.decide("noa", k, UPHOLD), decided ? /can only lift/ : /can only be lifted/); assert.deepEqual(court.decided(k).map(d => d.outcome), decided ? ["lifted"] : []);
  }
});

test("a side does not replace what it gave with something else, and nothing makes a decided case go sooner", async () => {
  const { p, person, site, other, pieces, jws } = scene(), clock = { ms: 0 }, court = p.court({ clock }), k = await court.take(p.bySite(pieces, { jws, decisions: [no(p)], appealed_at: p.s })), short = { until: p.n.iat + 60 };
  await assert.rejects(court.take(site(other)), /says something else/); assert.equal(court.look(k).mayUphold, true); await assert.rejects(court.decide("noa", k, UPHOLD), /has not been heard/); clock.ms = LATER; await court.decide("noa", k, UPHOLD);
  await assert.rejects(court.take(site(short)), /makes it go sooner/); clock.ms = (caseEnd({ ...p.n, ...short }) - p.s) * 1000 + 1000; assert.equal(court.decided(k).length, 1);
  // Before it is decided the site may still say that its hold ends sooner.
  const again = p.court(); await again.take(p.bySite(pieces, { jws })); await again.take(person); const j = await again.take(site(short)); assert.deepEqual([again.look(j).notice.shortened, again.look(j).notice.claims.until, again.look(j).mayUphold], [true, short.until, true]);
});

test("the person can come after a decision that the site got alone, and then the hold can be lifted", async () => {
  for (const [first, change] of [[UPHOLD, { iat: -1 }], [LIFT, { old: true }]]) {
    const { p, person, site, old, other } = scene(), sent = [], clock = { ms: 0 }, court = p.court({ sent, clock }), k = await court.take(site(change.old ? old : other)); assert.equal(court.mayLift(k), true); if (first === UPHOLD) clock.ms = LATER; await court.decide("noa", k, first);
    await court.take(person); assert.equal(court.mayLift(k), true); await court.decide("noa", k, LIFT); assert.equal(court.mayLift(k), false); await assert.rejects(court.decide("noa", k, LIFT), /This case is decided/);
    const last = sent.filter(s => s.url.startsWith(ISSUER)).at(-1).jws; assert.equal(readDecision(last, { clientId: CLIENT, issuer: ISSUER, notice: p.n, keys: [], arbiter: entry, now: p.now + clock.ms })?.outcome, "lifted", "the provider can use it");
  }
});

test("a notice that nobody can check, beside another one that the site signed, is set aside and told, in any order; it counts again when the key is back", async () => {
  for (const siteFirst of [true, false]) {
    const now = newKey(), s = scene(), { p, person, other } = s; let keys = [publicPart(now)]; const court = p.court({ keys: () => keys }), site = signJwt(now, "agent-case-file+jwt", claimsOf(p.bySite(s.pieces, { claims: { ...p.n, ...other }, jws: p.say({ ...other, evidence: s.evidence }, now) }))), files = siteFirst ? [site, person] : [person, site];
    await court.take(files[0]); const k = await court.take(files[1]), x = court.look(k); assert.deepEqual([x.read, x.notice.state], [["field"], "shown"]); assert.match(x.lines[0], /^SET ASIDE: The file of the provider/); assert.match(x.problems.join(), /its fault and not the person's/);
    await assert.rejects(court.take(person), /says something else\. Yours is kept/);
    keys = [publicPart(now), ...p.pub.field.keys]; await court.take(person); assert.deepEqual([...court.look(k).read].sort(), ["field", "provider"]); twoThings(court.look(k));
    keys = [publicPart(now)]; await court.take(site); twoThings(court.look(k)); // and what the site signed stays signed
  }
});

test("a site that takes away its key and its rules, one by one or both, does not keep the person out while its newest file names the arbiter", async () => {
  const at = `${SITE}/.well-known/agent-client/`, gone = (...names) => url => names.some(n => url === n), next = (p, change = {}) => JSON.stringify({ ...JSON.parse(p.rules), rules_version: 2, ...change }), listed = p => [{ rules_version: 1, s256: sha256(p.rules), url: `${at}rules-1.json`, valid_until: new Date(p.now + DAY).toISOString() }];
  const cases = { "key and version": [{ listed: newKey() }, p => ({ newest: next(p) })], "the version is listed and its address answers 404": [{ listed: newKey() }, p => ({ newest: next(p, { earlier: listed(p) }), gone: gone(`${at}rules-1.json`) })], "no keys at all": [{}, p => ({ newest: next(p), gone: gone(`${SITE}/k`) })], "the key is there and the rules are not": [{}, () => ({ gone: gone(`${at}rules.json`) })] };
  for (const [name, [options, world]] of Object.entries(cases)) { const { p, person } = scene(options), court = p.court(world(p)), k = await court.take(person), x = court.look(k); assert.deepEqual([x.notice.state, x.mayUphold], ["unchecked", false], name); await assert.rejects(court.decide("noa", k, UPHOLD), /can only be lifted/); assert.equal((await court.decide("noa", k, LIFT)).sent.provider, "taken", name); }
  // The limits: the newest file names nobody or somebody else, or there is none. And the site itself gets nothing by it.
  const refused = /Nobody can say/, { p, person, site } = scene({ listed: newKey() }), { arbiter: _, ...nobody } = JSON.parse(p.rules); for (const more of [{ newest: JSON.stringify({ ...nobody, rules_version: 2 }) }, { newest: next(p, { arbiter: { ...entry, id: "https://other.example" } }) }, { gone: gone(`${at}rules.json`) }]) await assert.rejects(p.court(more).take(person), refused);
  await assert.rejects(p.court({ newest: next(p) }).take(site()), refused);
  // What is only out of reach is not gone: it is asked for later, and nothing opens on it.
  await assert.rejects(p.court({ slow: url => { if (url === `${SITE}/k`) throw new Error("no answer"); } }).take(person), /no answer/);
});

test("a site that takes its rules away, or breaks its newest file, once the case is there does not make its hold look better", async () => {
  for (const after of ["gone", "broken"]) {
    const { p, person, pieces, jws } = scene(); let bad = false; const court = p.court({ gone: url => bad && after === "gone" && url.endsWith("/rules.json"), newest: () => bad ? JSON.stringify({ ...JSON.parse(p.rules), rules_version: 2, valid_from: "soon", earlier: {} }) : p.rules });
    const k = await court.take(person); await court.take(p.bySite(pieces, { jws })); assert.equal(court.look(k).mayUphold, true); bad = true; await court.take(p.bySite(pieces, { jws })); assert.deepEqual([court.look(k).mayUphold, court.look(k).read.length], [false, 2], after); assert.equal(court.mayLift(k), true);
  }
});

// --- no words where only references go ----------------------------------------------------------------------------
test("a jti, a kid or any other member of what is signed inside has no place for words", async t => {
  const p = paper({ rule: CONDUCT }), evidence = [{ kind: "own_record", id: "r-1" }], read = (...f) => p.read(...f).read.length, named = { ...p.site, kid: WORDS }, call = more => p.bySite([p.call("c-1", undefined, more)]);
  assert.equal(read(p.bySite(evidence)), 1); assert.equal(read(p.bySite([p.call("c-1", undefined, { authority_checked_at: p.s - 101 })])), 1);
  for (const f of [p.bySite(evidence, { jws: p.say({ jti: WORDS }) }), p.bySite(evidence, { jws: p.say({}, named) }), p.bySite(evidence, { jti: WORDS }), signJwt(named, "agent-case-file+jwt", claimsOf(p.bySite(evidence))), p.bySite([], { decisions: [ruling(p.n, "upheld", { iss: CLIENT, jti: WORDS }, p.site, p.s)] }), p.bySite([], { decisions: [ruling(p.n, "upheld", { iss: CLIENT }, named, p.s)] }), p.bySite([{ kind: "message", id: WORDS, s256: sha256("m") }]),
    ...["jti", "authority_checked_at", "htm", "htu", "iss", "aud", "iat", "exp", "body_sha256", "approval_id"].map(m => call({ [m]: WORDS })), call({ htu: `${SITE}/${WORDS}` }), p.bySite([p.call("c-1", undefined, {}, undefined, { ...p.prov, kid: WORDS })])]) assert.equal(read(f), 0);
  const w = await hostile({ rules: file([PACE, CONDUCT], { arbiter: entry }) }); t.after(w.close); w.say([await w.notice({ jti: WORDS })]); await w.peek(); assert.deepEqual((await w.holds()).map(h => h.state), ["no_valid_reason"]);
  // The kit of a site says so before it starts, and not when its first hold is refused.
  const kit = key => () => createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [key] }, store: createMemoryStore(), development: true, account: () => null, experimental: { field: true }, field: { rules: [rulesFile({ origin: SITE, draft: { rules: [CONDUCT], exit_tools: ["cancel_order"], exit_url: EXIT } })], staff: () => null }, actions: ["hold_order", "cancel_order"].map(name => ({ name, description: "d", inputSchema: { type: "object", additionalProperties: false }, run: () => "" })) });
  assert.throws(kit({ ...newKey(), kid: "the key of Ana" }), /a kid is at most 200/); assert.ok(kit(newKey())());
});

test("both kits still make files that are read, with the time of the check of proposal 0006", async t => {
  const w = await trial({ provider: { field: true, messageProofs: true, checkTime: true } }); t.after(w.close); const h = await w.held(); await w.object(h.caseId); const theirs = await w.shop.field.file(staff("marta"), h.caseId), mine = await download(w, h.caseId), tokens = claimsOf(theirs).pieces.map(p => claimsOf(p.jws)); assert.equal(tokens.length, 3); assert.ok(tokens.every(c => Number.isSafeInteger(c.authority_checked_at)));
  const r = readCase([theirs, mine], { id: ID, rules: await (await fetch(`${w.siteAt}/.well-known/agent-client/rules.json`)).text(), field: await (await fetch(`${w.siteAt}/agent/jwks.json`)).json(), provider: { keys: w.keys.jwks() }, now: w.now() }); assert.deepEqual([r.problems, r.mayUphold], [[], true]);
});

// --- the time of a call that nobody brings the token of -------------------------------------------------------------
test("a call that both sides give without its token counts for the time of a rule only if the provider found that the notice holds", () => {
  const s = Math.floor(Date.now() / 1000), p = paper({ rule: { ...PACE, window_seconds: 10 }, facts: { from: s - 205, to: s - 200 } }), pieces = [-110, 0, 110].map((d, i) => p.call(`c-${i}`, p.s - 202 + d)), evidence = bare(pieces), jws = p.say({ evidence }), may = (site, checked) => p.read(p.bySite(site, { jws }), p.byProvider(evidence, { jws, ...(checked ? { checked } : {}) })).mayUphold;
  assert.deepEqual([undefined, { state: "unchecked" }, { state: "against_the_rules", why: "calls" }, { state: "shown" }].map(c => may(evidence, c)), [false, false, false, true]); assert.equal(may(pieces, { state: "unchecked" }), false); assert.equal(may([pieces[0], ...evidence.slice(1)], { state: "unchecked" }), false);
  const near = [-4, 0, 4].map((d, i) => p.call(`c-${i}`, p.s - 202 + d)); assert.equal(may(near, { state: "unchecked" }), true, "with the tokens, nobody has to say it");
});

// --- who is an arbiter ------------------------------------------------------------------------------------------------
const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_", odd = (k, more = 1) => ({ ...k, x: k.x.slice(0, -1) + A[A.indexOf(k.x.at(-1)) ^ more], y: k.y.slice(0, -1) + A[A.indexOf(k.y.at(-1)) ^ more] });
test("a key written in another way is the same key", async t => {
  const k = publicPart(newKey()), other = publicPart(newKey()); for (const more of [1, 2, 3]) { const o = odd(k, more); assert.notEqual(o.x, k.x); assert.ok(sharesKey({ jwks: { keys: [o] } }, [k])); assert.ok(sharesKey({ jwks: { keys: [k] } }, [o])); assert.ok(sameKey([o], [k])); assert.deepEqual([thumbprint(o), theirThumbprint(o)], [thumbprint(k), thumbprint(k)]); assert.ok(!sharesKey({ jwks: { keys: [o] } }, [other])); }
  assert.match(readRules(file([CONDUCT], { arbiter: entry }, { signers: [{ id: "https://signs.example", name: "Signs", jwks: { keys: [odd(publicPart(arb))] }, may: ["respect"], until: "2099-01-01T00:00:00Z" }] }), CLIENT).problem, /arbiter has a key of one of the signers/);
  // From end to end: the site writes its own key under the name of a chamber.
  const box = { ...entry, name: "Chamber of Commerce", jwks: { keys: [publicPart(newKey())] } }, w = await hostile({ rules: file([PACE, CONDUCT], { arbiter: box }) }); t.after(w.close); const end = w.at(w.now() + 8 * DAY), first = w.rules;
  w.files["/.well-known/agent-client/rules-1.json"] = first; w.rules = file([PACE, CONDUCT], { arbiter: { ...box, jwks: { keys: [{ ...odd(publicPart(w.siteKey)), kid: "chamber" }] } } }, { rules_version: 2, valid_from: end, earlier: [{ rules_version: 1, s256: sha256(first), url: `${SITE}/.well-known/agent-client/rules-1.json`, valid_until: end }] }); await w.read(HOUR + 5000); w.skip(9 * DAY); await w.read(HOUR + 5000);
  const caseId = w.newId(); w.say([await w.notice({ case_id: caseId })], [await w.decision(caseId, "upheld", ID, { ...w.siteKey, kid: "chamber" })]); await w.peek(); const h = (await w.holds()).find(x => x.caseId === caseId); assert.deepEqual([h.state, h.decision], ["shown", undefined]);
});

test("a key that the site signed with before is no arbiter at the provider either, also after the site takes it off its list", async t => {
  const LIST = "/.well-known/agent-client/retired-keys.json", META = "/.well-known/agent-client/client.json";
  for (const listed of [true, false]) {
    const old = newKey(), w = await hostile({ rules: file([PACE, CONDUCT], { arbiter: { ...entry, name: "Chamber of Commerce", jwks: { keys: [{ ...publicPart(old), kid: "chamber" }] } } }) }); t.after(w.close); const meta = await (await fetch(w.siteAt + META)).json();
    if (listed) { w.files[META] = JSON.stringify({ ...meta, agent_retired_keys_url: SITE + LIST }); w.files[LIST] = JSON.stringify({ client_id: CLIENT, retired_keys: [{ key: publicPart(old), from: 1, until: w.s() }] }); }
    await w.read(); await w.read(); if (listed) { w.files[LIST] = JSON.stringify({ client_id: CLIENT, retired_keys: [] }); await w.read(); }
    const caseId = w.newId(); w.say([await w.notice({ case_id: caseId })], [await w.decision(caseId, "upheld", ID, { ...old, kid: "chamber" })]); await w.peek(); const h = (await w.holds()).find(x => x.caseId === caseId); assert.deepEqual([h.state, h.decision], ["shown", listed ? undefined : "upheld"], "a list that nobody can find is a limit of the text");
  }
});
