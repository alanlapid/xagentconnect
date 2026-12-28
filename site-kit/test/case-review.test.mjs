// What three reviews found in the case, its file and the decision (proposal 0010, sections 5.1 and 7 to 8.2). Each test says
// what has to happen; before the change that came with it, it failed.
import test from "node:test";
import assert from "node:assert/strict";
import { createPrivateKey, sign } from "node:crypto";
import { createMemoryStore, createSiteKit, rulesFile } from "../src/index.mjs";
import { newKey, publicPart, sha256, signJwt } from "../src/jose.mjs";
import { caseEnd, MAX_FILE, readRules, rulesEnd } from "../src/field-rules.mjs";
import { fitFile, readCase } from "../../provider-kit/src/case.mjs";
import { createKeyRing, newKey as ringKey } from "../../provider-kit/src/keys.mjs";
import { arb, bare, claimsOf, download, entry, ID, paper, ruling, toProvider, toSite, trial } from "./case-world.mjs";
import { CLIENT, DAY, HOUR, ISSUER, MINUTE, SITE, sleep } from "./world.mjs";
import { CONDUCT, EXIT, file, hostile, PACE, staff } from "./hostile.mjs";

const three = (p, at) => [1, 2, 3].map(i => p.call(`c-${i}`, at)), rulesOf = () => file([PACE, CONDUCT], { arbiter: entry });
const keysOf = w => ({ field: { keys: [publicPart(w.siteKey)] }, provider: { keys: w.keys.jwks() } });

// --- what can carry a hold --------------------------------------------------------------------------------------
test("only calls that the notice names, close enough to each other, carry a count", () => {
  const p = paper({ notice: { evidence: bare(three(paper()))} }), other = [1, 2, 3].map(i => p.call(`cancel-${i}`)), r = p.read(p.bySite(other)); assert.deepEqual([r.problems, r.notice.state, r.pieces.map(x => [x.class, x.named]), r.mayUphold], [[], "shown", Array(3).fill(["third_party", false]), false]); assert.match(r.lines.join("\n"), /THE NOTICE DOES NOT NAME IT/);
  const s = Math.floor(Date.now() / 1000), q = paper({ rule: { ...PACE, window_seconds: 10 }, facts: { from: s - 205, to: s - 200 } });
  for (const [apart, may] of [[110, false], [7, false], [6, true], [4, true]]) { const pieces = [-apart, 0, apart].map((d, i) => q.call(`c-${i}`, q.s - 202 + d)), x = q.read(q.bySite(pieces, { jws: q.say({ evidence: bare(pieces) }) })); assert.deepEqual([x.notice.state, x.mayUphold], ["shown", may], `${apart} seconds apart`); }
});

test("what the provider found when the notice came is heard: a hold against the rules is not upheld", () => {
  const p = paper(), pieces = three(p), jws = p.say({ evidence: bare(pieces) }), web = p.bySite(pieces, { jws }); assert.equal(p.read(web).mayUphold, true);
  const r = p.read(web, p.byProvider([], { jws, checked: { state: "against_the_rules", why: "calls" } })); assert.deepEqual([r.notice.state, r.outside.length, r.mayUphold], ["shown", 3, false]); assert.match(r.lines.join("\n"), /cannot be upheld here/);
  assert.equal(p.read(web, p.byProvider([], { jws, checked: { state: "shown" } })).mayUphold, true);
});

test("a side does not take back what it signed by signing it again with another time", () => {
  const p = paper(), pieces = three(p), jws = p.say({ evidence: bare(pieces) }), later = pieces.map(x => p.call(x.id, p.s - 9 * 3600)), files = [p.bySite(pieces, { jws }), p.byProvider(later, { jws })];
  for (const order of [files, [...files].reverse()]) { const r = p.read(...order); assert.deepEqual([r.pieces.map(x => [x.class, x.why]), r.mayUphold], [Array(3).fill(["third_party", "signed"]), true]); }
  // A copy that does not hold counts as if it had not been given: it neither helps nor spoils the other one.
  const forged = pieces.map(x => ({ ...x, jws: p.call(x.id, undefined, {}, undefined, { ...newKey(), kid: p.prov.kid }).jws })); assert.deepEqual(p.read(p.bySite(forged, { jws }), p.byProvider(bare(pieces), { jws })).pieces.map(x => x.class), Array(3).fill("one_party"));
});

test("a notice that the site made shorter since does not spoil its case, and two that say different things do", () => {
  const p = paper(), pieces = three(p), evidence = bare(pieces), short = { ...p.n, evidence, until: p.n.until - 3600 }, web = p.bySite(pieces, { jws: p.say(short), claims: short, decisions: [ruling(short, "upheld", { iss: CLIENT }, p.site, p.s)] }), mine = p.byProvider([], { jws: p.say({ evidence }), decisions: [ruling(p.n, "lifted", {}, arb, p.s)] });
  for (const r of [p.read(web, mine), p.read(mine, web)]) { assert.deepEqual([r.problems, r.notice.state, r.notice.claims.until, r.notice.shortened, r.until, r.mayUphold], [[], "shown", short.until, true, caseEnd(short), true]); assert.deepEqual(r.decisions.map(d => d.outcome).sort(), ["lifted", "upheld"]); assert.match(r.lines.join("\n"), /The sooner one counts/); }
  const other = { ...p.n, evidence, facts: { ...p.n.facts, count: 4 } }, x = p.read(p.bySite(pieces, { jws: p.say(other), claims: other }), mine); assert.deepEqual([x.notice.state, x.notice.why, x.mayUphold], ["against_the_rules", "again", false]);
  // A second person made it longer: that is the one that counts.
  const c = paper({ rule: CONDUCT }), one = c.call("c-1"), long = { ...c.n, evidence: bare([one]), confirmed: true, until: c.n.iat + 300 * 3600 }, y = c.read(c.bySite([one], { jws: c.say(long), claims: long }), c.byProvider([], { jws: c.say({ evidence: long.evidence }) })); assert.deepEqual([y.notice.state, y.notice.claims.until, y.notice.shortened, y.mayUphold], ["shown", long.until, undefined, true]);
});

test("facts from when the rules had stopped counting carry nothing, and an arbiter reads until when in the newest file", async () => {
  const p = paper(), pieces = three(p), jws = p.say({ evidence: bare(pieces) }), web = p.bySite(pieces, { jws }), at = ms => new Date(Math.floor(ms / 1000) * 1000).toISOString();
  for (const [end, state, may] of [[p.now - 200_000, "against_the_rules", false], [p.now - 50_000, "shown", true]]) for (const listed of [true, false]) {
    const doc = JSON.parse(p.rules), newest = JSON.stringify({ ...doc, rules_version: 2, valid_from: at(end), earlier: [{ rules_version: 1, s256: sha256(p.rules), url: `${SITE}/.well-known/agent-client/rules-1.json`, valid_until: at(end) }] }); assert.equal(rulesEnd(JSON.parse(newest), 1), Date.parse(at(end))); if (!listed) { assert.equal(rulesEnd({ ...JSON.parse(newest), earlier: [] }, 1), Date.parse(at(end))); continue; }
    const court = p.court({ newest }), k = await court.take(web), x = court.look(k); assert.deepEqual([x.notice.state, x.notice.why, x.mayUphold], [state, state === "shown" ? undefined : "before", may]); if (!may) await assert.rejects(court.decide("noa", k, { outcome: "upheld", reason: "No." }), /can only be lifted/);
  }
});

// --- a notice that nobody can check -------------------------------------------------------------------------------
test("a site that changes its key and does not say so does not leave the person without an arbiter: the hold can be lifted, and not upheld", async () => {
  const p = paper({ listed: newKey() }), evidence = bare(three(p)), jws = p.say({ evidence }), mine = p.byProvider(evidence, { jws }), court = p.court(), k = await court.take(mine), x = court.look(k);
  assert.deepEqual([x.notice.state, x.notice.signed, x.notice.follows, x.mayUphold, x.outside], ["unchecked", false, true, false, []]); assert.match(x.lines.join("\n"), /NOBODY CAN SAY that the site signed it/);
  await assert.rejects(court.decide("noa", k, { outcome: "upheld", reason: "No." }), /can only be lifted/); assert.equal((await court.decide("noa", k, { outcome: "lifted", reason: "Nobody shows that it is theirs." })).sent.provider, "taken");
});

test("a notice that nobody can check opens nothing if it is not as the rules ask, if the rules name no arbiter, or under a key that the site publishes", async () => {
  const p = paper({ listed: newKey() }), evidence = bare(three(p)), asked = [], court = p.court({ asked }), refused = /site signed that notice/;
  await assert.rejects(court.take(p.byProvider(evidence, { jws: p.say({ evidence, facts: { ...p.n.facts, count: 1 } }) })), refused);
  asked.length = 0; await assert.rejects(court.take(p.byProvider(evidence, { jws: p.say({ evidence }, { ...newKey(), kid: p.pub.field.keys[0].kid }) })), refused); assert.ok(!asked.some(u => u.startsWith(ISSUER)), "nobody asks an address of a false notice for anything");
  const other = paper({ listed: newKey(), draft: { arbiter: { ...entry, id: "https://other.example" } } }); await assert.rejects(other.court().take(other.byProvider(evidence, { jws: other.say({ evidence }) })), refused);
});

test("the notice that the site did sign takes the place of one that nobody could check", async () => {
  const p = paper(), pieces = three(p), evidence = bare(pieces), court = p.court(), jws = p.say({ evidence }), false_ = p.say({ evidence, iat: p.n.iat - 1 }, newKey()); const k = await court.take(p.byProvider(evidence, { jws: false_ })); assert.equal(court.look(k).notice.follows, true);
  assert.equal(await court.take(p.bySite(pieces, { jws })), k); const x = court.look(k); assert.deepEqual([x.notice.state, x.read, x.mayUphold], ["shown", ["field"], true]); await assert.rejects(court.take(p.byProvider(evidence, { jws: false_ })), /says something else/);
});

// --- a file always arrives ----------------------------------------------------------------------------------------
test("a notice that names a piece twice, or has anything that is not of its form, holds nobody", async t => {
  const w = await hostile({ rules: rulesOf() }); t.after(w.close); w.takesAll = true; await w.can("hold_order"); w.skip(1000); const sent = (await w.store.list("sent", "a", 10))[0].value, piece = { kind: "call", id: sent.id, s256: sent.bodies[0] }, facts = { from: w.s() - 60, to: w.s() - 1 }, name = "Ana Garcia, ana@home.example";
  const good = claimsOf(await w.notice()), bad = { "a piece twice": { facts, evidence: [piece, piece] }, "a member more": { customer: name }, "in a piece": { evidence: [{ kind: "own_record", id: "r-1", note: name }] }, "words as a reference": { evidence: [{ kind: "own_record", id: name }] }, "words as the id of a message": { evidence: [{ kind: "message", id: name, s256: sha256("m") }] }, "words as an action": { tools: ["hold_order", name] } };
  for (const [why, change] of Object.entries(bad)) { w.say([await w.notice(change)]); await w.peek(); assert.deepEqual((await w.holds()).map(h => [h.state, h.inForce]), [["no_valid_reason", false]], why); }
  const signed = c => signJwt(w.siteKey, "agent-hold+jwt", c), s = w.s(), base = { ...good, iat: s, until: s + 3600, facts: { ...good.facts, from: s - 1, to: s - 1 } }; for (const c of [{ ...base, rule: { ...base.rule, note: name } }, { ...base, facts: { ...base.facts, note: name } }, { ...base, facts: { ...base.facts, count: name } }]) { w.say([signed(c)]); await w.peek(); assert.deepEqual((await w.holds()).map(h => h.state), ["no_valid_reason"]); }
  // The first of two members with one name is hidden from whoever reads the last.
  const input = `${signed(base).split(".")[0]}.${Buffer.from(JSON.stringify(base).replace("{", `{"jti":"${name}",`)).toString("base64url")}`; w.say([`${input}.${sign("sha256", Buffer.from(input), { key: createPrivateKey({ key: w.siteKey, format: "jwk" }), dsaEncoding: "ieee-p1363" }).toString("base64url")}`]); await w.peek(); assert.deepEqual((await w.holds()).map(x => x.state), ["no_valid_reason"]);
  w.say([signed(base)]); await w.peek(); assert.equal((await w.live()).length, 1, "and the same without it does");
});

test("signatures of a site that are too large go as hashes, and the person's file is read", async t => {
  const w = await hostile({ rules: rulesOf(), provider: { field: true, messageProofs: true } }); t.after(w.close); await w.shop.send("me", "Hi."); const sub = await w.sub(), evidence = [], from = w.s();
  for (let i = 0; i < 20; i++) { const parts = [{ text: `Hello ${i}.` }], messageId = `m-${i}`, content = sha256(JSON.stringify({ parts })), jws = signJwt({ ...w.siteKey }, "agent-message+jwt", { iss: CLIENT, aud: ISSUER, sub, iat: w.s(), message_id: messageId, content_sha256: content, ...(i % 2 ? { pad: "x".repeat(2500) } : {}) });
    const a = await w.rpc("SendMessage", { message: { messageId, role: "ROLE_USER", parts, metadata: { agent_message_proof: jws } } }); assert.ok(a.result, JSON.stringify(a)); evidence.push({ kind: "message", id: messageId, s256: content }); }
  w.skip(2000); w.say([await w.notice({ facts: { from, to: w.s() - 1 }, evidence })]); await w.peek(); const [h] = await w.holds(); assert.equal(h.state, "shown");
  const mine = await download(w, h.caseId), r = readCase([mine], { id: ID, rules: w.rules, ...keysOf(w), now: w.now() }); assert.deepEqual([r.problems, r.pieces.length], [[], 20]); assert.ok(!mine.includes("eHh4"), "nothing of the padding"); assert.deepEqual(claimsOf(mine).pieces.map(p => !!p.jws), evidence.map((_, i) => i % 2 === 0));
});

test("a file is cut until it fits, the largest signatures first, and what is left is the same", () => {
  const p = paper(), pieces = Array.from({ length: 20 }, (_, i) => p.call(`c-${i}`, p.s - 100, { jti: "j".repeat(i < 10 ? 2000 : 1) })), claims = claimsOf(p.bySite(pieces)), again = signJwt(p.site, "agent-case-file+jwt", fitFile({ ...claims, pieces: [...pieces, ...pieces] })); 
  assert.ok(again.length <= MAX_FILE); assert.deepEqual(bare(claimsOf(again).pieces), bare(pieces), "each piece once"); assert.deepEqual(p.read(again).problems, []);
  const wide = { ...claims, pieces: Array.from({ length: 20 }, (_, i) => p.call(`w-${i}`, p.s - 100, { jti: "j".repeat(i < 12 ? 2500 : 1900) })) }, cut = claimsOf(signJwt(p.site, "agent-case-file+jwt", fitFile(wide))); assert.ok(signJwt(p.site, "agent-case-file+jwt", wide).length > MAX_FILE); const left = cut.pieces.map(x => !!x.jws); assert.ok(left.includes(false) && left.slice(12).every(Boolean), JSON.stringify(left)); assert.deepEqual(p.read(signJwt(p.site, "agent-case-file+jwt", cut)).problems, []);
});

test("a provider with a very long name for its key costs the site that signature, and not its file", async t => {
  const k = { ...ringKey(), kid: "k".repeat(6500) }, w = await trial({ ring: createKeyRing({ keys: [k], endorsements: [] }) }); t.after(w.close); const h = await w.held(); await w.object(h.caseId);
  const theirs = await w.shop.field.file(staff("marta"), h.caseId), get = async p => (await fetch(w.siteAt + p)), r = readCase([theirs], { id: ID, now: w.now(), rules: await (await get("/.well-known/agent-client/rules.json")).text(), field: await (await get("/agent/jwks.json")).json(), provider: { keys: w.keys.jwks() } }); assert.deepEqual([r.problems, r.pieces.map(p => p.class)], [[], Array(3).fill("one_party")]);
});

test("neither side gives a file that an arbiter would refuse", async t => {
  // This provider's own key has a name that no reader takes: it says so, and gives nothing.
  const w = await trial({ ring: createKeyRing({ keys: [{ ...ringKey(), kid: "k".repeat(300) }], endorsements: [] }) }); t.after(w.close); const h = await w.held(); assert.match(await download(w, h.caseId, 409), /cannot make a file that the arbiter could read/);
  await w.object(h.caseId); const end = Date.parse(h.until); w.skip(end + 29.9 * DAY - w.now()); assert.ok(await w.shop.field.file(staff("marta"), h.caseId)); assert.ok(await w.object(h.caseId)); w.skip(DAY); assert.ok(await w.record(h.caseId), "the answer can still be read"); await assert.rejects(w.shop.field.file(staff("marta"), h.caseId), /could not read a file of this case/);
});

test("the form is closed inside too: a notice, a decision or a call with a member more is refused", () => {
  const p = paper({ rule: CONDUCT }), extra = { person: "Ana Garcia, ana@home.example" }, no = (f, why) => { const r = p.read(f); assert.equal(r.read.length, 0); assert.match(r.problems.join(), why); }, said = change => signJwt(p.site, "agent-hold-decision+jwt", { ...claimsOf(ruling(p.n, "upheld", { iss: CLIENT }, p.site, p.s)), ...change });
  no(p.bySite([], { jws: p.say(extra) }), /its notice has a member/i); no(p.bySite([], { decisions: [said(extra)] }), /members of a decision/); no(p.bySite([], { decisions: [said({ jti: extra })] }), /members of a decision/); no(p.bySite([], { decisions: [said({ reason: "x".repeat(4000) })] }), /members of a decision/); no(p.bySite([p.call("c-1", p.s - 100, extra)]), /signed piece/); no(p.bySite([{ ...p.call("c-1"), jws: `${Buffer.from("Ana Garcia").toString("base64url")}.e30.AA` }]), /signed piece/); no(p.bySite([{ kind: "own_record", id: "a waiter, 600 000 000" }]), /known kind/);
  no(p.byProvider([], { appealed_at: p.s }), /only the site/i); no(p.bySite([], { checked: { state: "shown" } }), /only the provider/i); assert.deepEqual(p.read(p.bySite([], { decisions: [said()], appealed_at: p.s })).problems, []); assert.deepEqual(p.read(p.byProvider([], { checked: { state: "shown" } })).problems, []);
});

// --- nothing goes too soon, and nothing stays for ever ------------------------------------------------------------
test("an arbiter keeps what the first notice of a case said: another start neither ends the case nor gets another decision", async () => {
  const p = paper(), clock = { ms: 0 }, court = p.court({ clock }), pieces = three(p), evidence = bare(pieces), jws = p.say({ evidence }), k = await court.take(p.byProvider([], { jws })); await court.decide("noa", k, { outcome: "lifted", reason: "It was a swap." });
  const old = { ...p.n, evidence, iat: p.s - 31 * 86400, until: p.s - 30 * 86400 + 5 }; await assert.rejects(court.take(p.bySite([], { jws: p.say(old), claims: old })), /says something else/);
  const short = { ...p.n, evidence, until: p.n.iat + 60 }; await court.take(p.bySite(pieces, { jws: p.say(short), claims: short })); clock.ms = 10_000; assert.deepEqual([court.list().length, court.decided(k).length], [1, 1]); await assert.rejects(court.decide("noa", k, { outcome: "upheld", reason: "Three." }), /can only lift/);
  // The file with the sooner end goes at that end, and the other one stays until its own.
  clock.ms = (caseEnd(short) - p.s) * 1000 + 1000; assert.deepEqual([court.list().length, court.look(k).read], [1, ["provider"]]); clock.ms = (caseEnd(p.n) - p.s) * 1000 + 1000; assert.deepEqual(court.list(), []);
});

test("an end that no rule allows keeps nothing for longer than 14 days and 30 more, at the arbiter and at the provider", async t => {
  const p = paper(), claims = { ...p.n, until: 95_000_000_000 }, clock = { ms: 0 }, court = p.court({ clock }); assert.equal(caseEnd(claims), p.n.iat + 44 * 86400); await court.take(p.bySite([], { jws: p.say(claims), claims })); clock.ms = 43 * DAY; assert.equal(court.list().length, 1); clock.ms = 44 * DAY; assert.deepEqual(court.list(), []);
  const w = await hostile({ rules: rulesOf() }); t.after(w.close); w.say([await w.notice({ until: 95_000_000_000 }), await w.notice({ iat: 94_000_000_000, until: 95_000_000_000 })]); await w.peek(); assert.ok((await w.holds()).every(h => h.state === "against_the_rules")); w.say([]); assert.equal((await w.store.list("case", "a", 5)).length, 2); w.skip(46 * DAY); assert.deepEqual([(await w.store.list("case", "a", 5)).length, (await w.store.list("hold", "a", 5)).length], [0, 0]);
});

test("new holds never push out one that the person can still object to: the one too many stops nothing", async t => {
  const w = await hostile({ rules: rulesOf() }); t.after(w.close); const caseId = w.newId(), n = await w.notice({ case_id: caseId }); w.say([n]); await w.peek(); assert.equal((await w.live()).length, 1); w.skip(5 * MINUTE); const base = claimsOf(n).iat;
  for (let l = 0; l < 3; l++) { const list = []; for (let i = 0; i < 20; i++) { const iat = base + 2 + (l * 20 + i) * 2; list.push(await w.notice({ iat, facts: { from: iat - 1, to: iat - 1 } })); } w.say(list); await w.peek(); }
  const all = await w.holds(); assert.deepEqual([all.filter(h => h.state === "shown").length, all.filter(h => h.state === "unchecked").length], [60, 1]); assert.ok(all.some(h => h.caseId === caseId)); assert.equal(await toProvider(w, ruling(claimsOf(n), "lifted", {}, arb, w.s())), 202); assert.ok(await download(w, caseId));
});

test("31 days after the hold the site has no signed call, also if somebody objected on the last day; until then its file has them", async t => {
  const w = await trial(); t.after(w.close); const h = await w.held(), end = Date.parse(h.until); w.skip(end + 29.9 * DAY - w.now()); const code = await w.object(h.caseId); assert.ok(code);
  assert.equal((await w.record(h.caseId)).pieces, undefined); assert.equal(claimsOf(await w.shop.field.file(staff("marta"), h.caseId)).pieces.filter(p => p.jws).length, 3, "they are apart, and still there"); w.skip(end + 31 * DAY - w.now());
  assert.ok(await w.record(h.caseId)); assert.equal(await w.siteStore.get("piece", sha256(`case\n${h.caseId}`)), null); w.skip(10 * DAY); assert.equal(await w.record(h.caseId), undefined);
});

test("a case that is over goes from the provider by the clock, also when the connection ended and a newer one stays, and its facts stay used", async t => {
  const w = await hostile({ rules: rulesOf() }); t.after(w.close); const caseId = w.newId(), n = await w.notice({ case_id: caseId }); w.say([n]); await w.peek(); w.say([]); await w.peek(); w.skip(29 * DAY); await w.provider.tick(); w.say([await w.notice()]); await w.peek(); await w.provider.connections.end("a", w.id); const kept = async () => (await w.store.list("hold", "a", 5))[0]?.value;
  w.skip(DAY); await w.provider.tick(); assert.equal(Object.keys((await kept()).cases).length, 2, "30 days after its until, and not sooner"); w.skip(DAY); await w.provider.tick(); const v = await kept(); assert.deepEqual([Object.hasOwn(v.cases, caseId), Object.keys(v.cases).length], [false, 1]); assert.ok(v.used >= claimsOf(n).iat); w.skip(30 * DAY); await w.provider.tick(); assert.equal(await kept(), undefined);
});

test("two files that arrive together are both there, and of two people who decide together one does", async () => {
  const p = paper(), pieces = three(p), jws = p.say({ evidence: bare(pieces) }), court = p.court({ slow: () => sleep(5) }), [k] = await Promise.all([court.take(p.byProvider([], { jws, checked: { state: "shown" } })), court.take(p.bySite(pieces, { jws }))]); assert.deepEqual(court.look(k).read.sort(), ["field", "provider"]);
  const both = await Promise.allSettled([court.decide("noa", k, { outcome: "lifted", reason: "A swap." }), court.decide("leo", k, { outcome: "upheld", reason: "Three." })]); assert.deepEqual(both.map(x => x.status).sort(), ["fulfilled", "rejected"]); assert.equal(court.decided(k).length, 1);
});

test("a hold that was lifted soon is kept as long as any other, so a decision counts on both sides or on none", async t => {
  const w = await trial(); t.after(w.close); const h = await w.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from: w.now() - 1000 }); await w.shop.field.confirm(staff("luis"), h.caseId, { hours: 336 }); await w.act("cancel_order", "Z-1"); const n = (await w.record(h.caseId)).claims; await w.shop.field.lift(h.caseId); await w.act("cancel_order", "Z-2"); assert.equal((await w.provider.holds.list("a"))[0].inForce, false);
  const say = () => ruling(n, "lifted", {}, arb, Math.floor(w.now() / 1000)); w.skip(31 * DAY); await w.provider.tick(); assert.deepEqual([await toSite(w, say()), await toProvider(w, say())], [202, 202]); w.skip(14 * DAY); assert.deepEqual([await toSite(w, say()), await toProvider(w, say())], [400, 400]);
});

test("nobody makes a hold longer once the agent is gone", async t => {
  const w = await trial(); t.after(w.close); const h = await w.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from: w.now() - 1000 }); await w.act("cancel_order", "Z-1"); await w.shop.disconnect("me"); await assert.rejects(w.shop.field.confirm(staff("luis"), h.caseId, { hours: 300 }), /not connected any more/);
  const v = await w.record(h.caseId); assert.deepEqual([v.claims.until * 1000, v.claims.confirmed], [h.until, false]); const say = ruling(v.claims, "lifted", {}, arb, Math.floor(w.now() / 1000)); assert.deepEqual([await toSite(w, say), await toProvider(w, say)], [202, 202]);
});

test("when a person asks to be erased, what is over goes, and of a hold in force only the hold stays, until it ends", async t => {
  const w = await trial(); t.after(w.close); const words = ["Ana Garcia", "ana@home.example", "note about her", '"me"'], all = async ids => JSON.stringify(await Promise.all(ids.map(w.record))), a = await w.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from: w.now() - 1000, records: ["note about her"] }); await w.object(a.caseId); await w.shop.field.lift(a.caseId); w.skip(5000);
  const h = await w.held(); await w.object(h.caseId); await w.object(h.caseId); for (const x of words) assert.ok((await all([a.caseId, h.caseId])).includes(x), x); await w.shop.disconnect("me"); assert.deepEqual(await w.shop.field.erase("somebody else"), { erased: 0, inForce: 0 });
  assert.deepEqual(await w.shop.field.erase("me"), { erased: 1, inForce: 1 }); assert.equal(await w.record(a.caseId), undefined); const v = await w.record(h.caseId); for (const x of words) assert.ok(!JSON.stringify(v).includes(x), x); assert.deepEqual([v.pieces, v.claims.case_id], [undefined, h.caseId]); assert.deepEqual(await w.shop.field.erase("me"), { erased: 0, inForce: 0 });
  const r = await w.shop.field.answer(staff("marta"), h.caseId, { outcome: "upheld", reason: "Three." }); assert.equal(r.state, "upheld", "whoever objected still gets an answer"); w.skip(Date.parse(h.until) - w.now() + 1000); assert.equal(await w.record(h.caseId), undefined);
});

// --- who is an arbiter ----------------------------------------------------------------------------------------------
test("an arbiter with a key of the site, of a signer or of the provider is not one, on any side", async t => {
  const w = await hostile({ rules: rulesOf() }); t.after(w.close); const own = { ...entry, jwks: { keys: [publicPart({ ...w.siteKey, kid: "other-name" })] } }, first = w.rules;
  w.rules = file([PACE, CONDUCT], { arbiter: own }, { rules_version: 2, valid_from: w.at(w.now() + 8 * DAY), earlier: [{ rules_version: 1, s256: sha256(first), url: `${SITE}/.well-known/agent-client/rules-1.json`, valid_until: w.at(w.now() + 8 * DAY) }] }); w.files["/.well-known/agent-client/rules-1.json"] = first; await w.read(HOUR + 5000); w.skip(9 * DAY); await w.read(HOUR + 5000);
  const caseId = w.newId(); w.say([await w.notice({ case_id: caseId })], [await w.decision(caseId, "upheld", ID, { ...w.siteKey, kid: "other-name" })]); await w.peek(); const h = (await w.holds()).find(x => x.caseId === caseId); assert.deepEqual([h.state, h.decision], ["shown", undefined]); const v = (await w.store.list("hold", "a", 5))[0].value; assert.equal(v.cases[caseId].arbiter, undefined);
  // The reader, the site kit and the rules file.
  const key = newKey(), p = paper({ draft: { arbiter: { ...entry, jwks: { keys: [publicPart(key)] } } } }), f = p.bySite([], { decisions: [ruling(p.n, "upheld", {}, key, p.s)] }); assert.equal(p.read(f).decisions.length, 1); const shared = readCase([f], { id: ID, rules: p.rules, field: { keys: p.pub.field.keys, retired: [{ key: publicPart(key), from: 1, until: 2 }] }, provider: p.pub.provider, now: p.now }); assert.equal(shared.decisions.length, 0); assert.match(shared.lines.join("\n"), /has a key of one of the sides/);
  const kit = (k, more = {}) => () => createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [k] }, store: createMemoryStore(), development: true, account: () => null, experimental: { field: true }, field: { rules: [rulesFile({ origin: SITE, draft: { rules: [CONDUCT], exit_tools: ["cancel_order"], exit_url: EXIT, arbiter: { ...entry, jwks: { keys: [publicPart(key)] } } } })], staff: () => null }, actions: ["hold_order", "cancel_order"].map(name => ({ name, description: "d", inputSchema: { type: "object", additionalProperties: false }, run: () => "" })), ...more });
  assert.throws(kit(key), /arbiter: it has a key of this site/); assert.throws(kit(newKey(), { retiredKeys: [{ key: publicPart(key), from: 1, until: 2 }] }), /arbiter: it has a key of this site/); assert.ok(kit(newKey())());
  assert.match(readRules(file([CONDUCT], { arbiter: entry }, { signers: [{ id: "https://signs.example", name: "Signs", jwks: entry.jwks, may: ["respect"], until: "2099-01-01T00:00:00Z" }] }), CLIENT).problem, /arbiter has a key of one of the signers/);
});

// --- what the arbiter learns --------------------------------------------------------------------------------------------
test("the hash of a call does not tell what it said: a new random value for each approval, the same for its repeats, in no token and no file", async t => {
  let lose = 0; const w = await trial(), bodies = [], tokens = []; t.after(w.close); const fault = w.fault; w.fault = async (to, init, r) => { if (to === "/mcp" && JSON.parse(init.body).method === "tools/call") { bodies.push(init.body.toString()); tokens.push(init.headers.authorization ?? init.headers.get?.("authorization")); if (lose-- > 0) return { ...r, status: 503, text: "" }; } return fault ? fault(to, init, r) : r; };
  const secret = ["order-nr-3", "order-nr-5", "order-nr-7"]; lose = 1; await w.act("hold_order", secret[0]); for (let i = 0; i < 4; i++) { w.skip(5000); await w.provider.tick(); } for (const o of secret.slice(1)) { await w.act("hold_order", o); w.skip(1500); }
  const nonces = bodies.map(b => JSON.parse(b).params._meta["com.xagentconnect/nonce"]); assert.ok(bodies.length >= 4); assert.ok(nonces.every(n => /^[\w-]{22}$/.test(n))); assert.equal(bodies[0], bodies[1], "a repeat is the same call"); assert.equal(new Set(nonces).size, 3);
  const [h] = await w.provider.holds.list("a"); await w.object(h.caseId); const files = [await download(w, h.caseId), await w.shop.field.file(staff("marta"), h.caseId)]; for (const n of nonces) for (const x of [...files, ...files.flatMap(f => claimsOf(f).pieces.map(p => p.jws ?? "")), ...tokens]) assert.ok(!Buffer.from(String(x).split(".")[1] ?? "", "base64url").toString().includes(n));
  const tried = bodies.map(b => { const m = JSON.parse(b); delete m.params._meta["com.xagentconnect/nonce"]; return sha256(JSON.stringify(m)); }); assert.ok(files.every(f => !claimsOf(f).pieces.some(p => tried.includes(p.s256))), "without it the hash is another one");
});

test("without the draft, a call is byte for byte as it was", async t => {
  const w = await trial({ provider: {} }), bodies = []; t.after(w.close); const fault = w.fault; w.fault = async (to, init, r) => { if (to === "/mcp" && JSON.parse(init.body).method === "tools/call") bodies.push(JSON.parse(init.body)); return fault ? fault(to, init, r) : r; }; await w.act(); assert.deepEqual(Object.keys(bodies[0].params._meta).filter(k => k.startsWith("com.xagentconnect/")), []);
});

test("what a site calls its records stays at the site: the notice has a reference that means nothing", async t => {
  const w = await trial(); t.after(w.close); const words = "Ana Garcia, 600 000 000, shouted at a waiter", h = await w.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from: w.now() - 1000, records: [words, words] }); assert.deepEqual(h.evidence.map(e => e.record), [words, words], "your team sees them"); await w.object(h.caseId); await w.act("cancel_order", "Z-1");
  const n = (await w.record(h.caseId)).claims; assert.ok(n.evidence.every(e => /^[\w-]{16}$/.test(e.id))); for (const f of [await w.shop.field.file(staff("marta"), h.caseId), await download(w, h.caseId)]) assert.ok(![f, claimsOf(f).notice].some(x => Buffer.from(x.split(".")[1], "base64url").toString().includes("Garcia")));
});

test("the person is told what the file says of them before they give it", async t => {
  const w = await trial(); t.after(w.close); const h = await w.held(), v = (await w.store.list("hold", "a", 5))[0].value, { html } = await w.go(`/connections/holds/${v.connection}.${h.caseId}/file`); for (const x of [/which actions the site holds/, /when it happened/, /the reason of each decision/, /A very short one/]) assert.match(html, x);
});

// --- the door for decisions ------------------------------------------------------------------------------------------------
test("a decision is looked at offline first, a strange number never reaches the store, and signing it again changes nothing", async t => {
  const reads = [], w = await trial(); t.after(w.close); const h = await w.held(), n = (await w.record(h.caseId)).claims, get = w.siteStore.get, s = Math.floor(w.now() / 1000); w.siteStore.get = (kind, id) => { reads.push([kind, id]); return get.call(w.siteStore, kind, id); };
  for (const d of [ruling(n, "lifted", {}, newKey(), s), ruling(n, "lifted", { iss: CLIENT }, arb, s), ruling(n, "lifted", { case_id: "a\u0000b" }, arb, s), ruling(n, "lifted", { case_id: "x" }, arb, s), ruling(n, "lifted", { note: "She was late." }, arb, s), "junk"]) assert.equal(await toSite(w, d), 400);
  const looked = async id => (await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ do: "look", case_id: id, code: "x" }) })).status; assert.equal(await looked("a\u0000b"), 200); assert.deepEqual(reads.filter(([k]) => k === "hold"), []);
  for (const outcome of ["upheld", "lifted"]) { const [a, b] = [1, 2].map(() => ruling(n, outcome, {}, arb, s)); for (const d of [a, b]) assert.deepEqual([await toSite(w, d), await toProvider(w, d)], [202, 202]); const forged = ruling(n, outcome, {}, { ...newKey(), kid: arb.kid }, s); assert.deepEqual([await toSite(w, forged), await toProvider(w, forged)], [400, 400]); }
  assert.equal((await w.record(h.caseId)).rulings.length, 2); const [x] = (await w.provider.exportOwner("a")).holds; assert.equal(x.decisions.length, 2);
});
