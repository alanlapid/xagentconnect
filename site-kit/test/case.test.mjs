// Proposal 0010, sections 7.1 to 8.2: the file about a case, what a piece is worth, and the decision of an arbiter. Both kits
// over HTTP, and the arbiter of the demo between them.
import test from "node:test";
import assert from "node:assert/strict";
import { rulesFile } from "../src/index.mjs";
import { decodeJwt, newKey, publicPart, sha256, signJwt } from "../src/jose.mjs";
import { caseEnd } from "../src/field-rules.mjs";
import { fileProblem, readCase } from "../../provider-kit/src/case.mjs";
import { compromise, createKeyRing, newKey as ringKey, retire, rotate } from "../../provider-kit/src/keys.mjs";
import { createArbiter } from "../../examples/fair-field/arbiter.mjs";
import { CLIENT, DAY, HOUR, ISSUER, SITE, sleep, world } from "./world.mjs";
import { CONDUCT, EXIT, file, hostile, PACE, staff } from "./hostile.mjs";

const ID = "https://arbiter.example", SECRET = "I only wanted to swap them, says Ana Garcia";
const claimsOf = jws => decodeJwt(jws).claims, arb = newKey();
const entry = { id: ID, name: "Chamber", url: `${ID}/shop`, interest: "None.", jwks: { keys: [publicPart(arb)] } };

/** Both kits as they are, and an arbiter. */
async function trial({ provider = { field: true, messageProofs: true }, ring, draft = {}, rules, fieldMore = {}, ...more } = {}) {
  const w = await world({ provider, site: { field: true, messageProofs: "sign" }, siteMore: { field: { rules: rules ?? [rulesFile({ origin: SITE, draft: { rules: [PACE, CONDUCT], exit_tools: ["cancel_order"], exit_url: EXIT, arbiter: entry, ...draft } })], staff: q => q.headers["x-staff"] ?? null, ...fieldMore } }, ...(ring ? { providerMore: { keys: ring } } : {}), ...more });
  w.court = createArbiter({ ...entry, sites: [CLIENT], key: arb, now: w.now, fetch: async (url, init = {}) => { const u = new URL(url), { timeout, limit, ...rest } = init, r = u.origin === SITE ? await fetch(w.siteAt + u.pathname, rest) : await w.provider.fetch(new Request(url, rest), { ip: "192.0.2.9" }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, headers: r.headers, text, json }; } });
  w.act = async (tool = "hold_order", order_id = `order-nr-${Math.random().toString(36).slice(2, 8)}`) => { const { id } = await w.provider.actions.propose({ ownerId: "a", connectionId: w.id, tool, args: { order_id }, instruction: `${tool} for Ana Garcia` }); await w.approve(id); return (await w.provider.actions.get("a", id)).status; };
  w.holds = () => w.provider.holds.list("a"); w.object = async id => { const r = await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ do: "object", case_id: id, text: SECRET, contact: "ana@home.example" }) }); return /<strong>([\w-]+)<\/strong>/.exec(await r.text())?.[1]; };
  w.look = async (case_id, code) => (await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ do: "look", case_id, code }) })).text();
  w.filePath = async () => { const v = (await w.store.list("hold", "a", 5))[0].value; return `/connections/holds/${v.connection}.${Object.values(v.cases)[0].claims.case_id}/file`; };
  w.mine = async () => { const path = await w.filePath(), r = await w.go(path, { form: w.signed((await w.go(path)).html) }); assert.equal(r.status, 200, r.html); return r.html; };
  w.toProviderOf = async (jws, type = "application/jwt") => { const r = await w.provider.fetch(new Request(`${ISSUER}/decisions`, { method: "POST", headers: { "content-type": type }, body: jws }), { ip: "192.0.2.7" }); return [r.status, await r.text()]; };
  w.toSiteOf = async jws => { const r = await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { "content-type": "application/jwt" }, body: jws }); return [r.status, await r.text()]; };
  w.published = async () => { const j = async (o, p) => { const r = o === SITE ? await fetch(w.siteAt + p) : await w.provider.fetch(new Request(o + p)); return r.status === 200 ? r.json() : null; }; return { rules: await (await fetch(`${w.siteAt}/.well-known/agent-client/rules.json`)).text(), field: { keys: (await j(SITE, "/agent/jwks.json")).keys }, provider: { keys: (await j(ISSUER, "/jwks.json")).keys, retired: (await j(ISSUER, "/.well-known/agent-retired-keys.json"))?.retired_keys ?? [] } }; };
  w.read = async (...files) => readCase(files, { id: ID, now: w.now(), ...await w.published() });
  await w.connect(); w.skip(HOUR); await w.provider.tick(); await w.provider.tick(); return w;
}
/** Held for three calls in an hour, objected, and upheld by the site. */
async function accused(o) {
  const w = await trial(o); for (let i = 0; i < 3; i++) { await w.act(); w.skip(1500); } const [h] = await w.holds(); assert.equal(h.inForce, true); w.caseId = h.caseId; w.code = await w.object(h.caseId); w.skip(2000);
  await w.shop.field.answer(staff("marta"), h.caseId, { outcome: "upheld", reason: "Three in an hour." }); await w.act("cancel_order", "Z-1"); w.claims = claimsOf(claimsOf(await w.shop.field.file(staff("marta"), h.caseId)).notice); return w;
}
const ruling = (w, outcome, change = {}, key = arb, typ = "agent-hold-decision+jwt") => { const n = w.claims; return signJwt(key, typ, { iss: ID, aud: n.aud, sub: n.sub, iat: Math.floor(w.now() / 1000), jti: `${Math.random()}`, case_id: n.case_id, outcome, reason: "Because.", decided_by: "person", until: caseEnd(n), ...change }); };

test("a case from the complaint to the decision: each call that the site counts can be checked, and the decision reaches both sides", async t => {
  const w = await accused(); t.after(w.close); const mine = await w.mine(), theirs = await w.shop.field.file(staff("marta"), w.caseId), k = await w.court.take(mine); assert.equal(await w.court.take(theirs), k);
  const x = w.court.look(k); assert.deepEqual([x.notice.state, x.problems, x.pieces.map(p => [p.kind, p.class, p.why, p.by.length])], ["shown", [], Array(3).fill(["call", "third_party", "signed", 2])], x.lines.join("\n")); assert.deepEqual([x.outside.length, x.mayUphold, x.decisions.map(d => d.outcome)], [3, true, ["upheld"]]);
  assert.deepEqual((await w.court.decide("noa", k, { outcome: "lifted", reason: "They were swapped." })).sent, { site: "taken", provider: "taken" });
  const [h] = await w.holds(); assert.deepEqual([h.inForce, h.decision, h.opposed], [false, "lifted", true]); assert.equal((await w.shop.field.of("me"))[0].state, "lifted"); w.skip(HOUR); assert.equal(await w.act(), "sent", "and it works again");
  await assert.rejects(w.court.decide("noa", k, { outcome: "upheld", reason: "No." }), /can only lift/); await assert.rejects(w.court.decide("", k, { outcome: "lifted", reason: "x" }), /signed-in person/);
});

test("false complaint: calls that nobody made are only the word of the site, and an arbiter cannot uphold on them", async t => {
  const rules = file([PACE, CONDUCT], { arbiter: entry }), w = await hostile({ rules }); t.after(w.close); const evidence = [1, 2, 3].map(i => ({ kind: "call", id: `never-${i}`, s256: sha256(`${i}`) }));
  const n = await w.notice({ rule: "pace", evidence, facts: { from: w.s() - 10, to: w.s() - 5 } }); w.say([n]); await w.peek(); const [h] = await w.holds(); assert.deepEqual([h.state, h.inForce], ["against_the_rules", false]);
  const c = claimsOf(n), site = { keys: [publicPart(w.siteKey)] }, provider = { keys: w.keys.jwks() }, read = (...f) => readCase(f, { id: ID, rules, field: site, provider, now: w.now() });
  const accuse = pieces => signJwt(w.siteKey, "agent-case-file+jwt", { iss: CLIENT, aud: ID, iat: w.s(), exp: caseEnd(c), jti: "j", case_id: c.case_id, notice: n, decisions: [], pieces });
  const bare = read(accuse(evidence)); assert.equal(bare.notice.state, "shown", "the notice looks right by itself"); assert.deepEqual([bare.pieces.map(p => p.class), bare.outside, bare.mayUphold], [Array(3).fill("one_party"), [], false]); assert.match(bare.lines.join("\n"), /Of the 3 calls that the site counts, 0 can be checked/);
  // It makes them up, with its own key: under its own name for it, and under the name of a key of the provider.
  const call = e => ({ iss: ISSUER, aud: CLIENT, sub: c.sub, iat: w.s() - 7, exp: w.s(), jti: e.id, htm: "POST", htu: `${SITE}/mcp`, body_sha256: e.s256, approval_id: e.id });
  const own = read(accuse(evidence.map(e => ({ ...e, jws: signJwt(w.siteKey, "agent-call+jwt", call(e)) })))); assert.deepEqual([own.pieces.map(p => p.class), own.outside, own.mayUphold], [Array(3).fill("indication"), [], false]);
  const posing = read(accuse(evidence.map(e => ({ ...e, jws: signJwt({ ...w.siteKey, kid: provider.keys[0].kid }, "agent-call+jwt", call(e)) })))); assert.deepEqual([posing.pieces.map(p => p.class), posing.mayUphold], [[null, null, null], false]);
  // And the file of the person's side says what was found here, and lists none of them.
  const v = (await w.store.list("hold", "a", 5))[0].value, path = `/connections/holds/${v.connection}.${c.case_id}/file`, mine = (await w.go(path, { form: w.signed((await w.go(path)).html) })).html; assert.deepEqual([claimsOf(mine).checked, claimsOf(mine).pieces], [{ state: "against_the_rules", why: "calls" }, []]);
  const both = read(accuse(evidence), mine); assert.equal(both.mayUphold, false); assert.match(both.lines.join("\n"), /What the provider found when it got it: against_the_rules/);
});

test("a changed piece counts for nothing, a changed file is not read, and a real one from another time is an indication", async t => {
  const w = await accused(); t.after(w.close); const own = claimsOf(await w.shop.field.file(staff("marta"), w.caseId)), other = newKey(), pub = await w.published(), site = { keys: [publicPart(other), ...pub.field.keys] };
  const read = change => { const c = structuredClone(own); change(c); return readCase([signJwt(other, "agent-case-file+jwt", c)], { id: ID, now: w.now(), ...pub, field: site }); }, first = r => [r.pieces[0].class, r.pieces[0].why];
  assert.deepEqual(first(read(() => {})), ["third_party", "signed"]); const jws = own.pieces[0].jws, [a, b, s] = jws.split(".");
  assert.deepEqual(first(read(c => { c.pieces[0].s256 = sha256("x"); })), [null, "altered"]); assert.deepEqual(first(read(c => { c.pieces[0].id = "x"; })), [null, "altered"]); assert.deepEqual(first(read(c => { c.pieces[0].jws = `${a}.${b}.${s[0] === "A" ? "B" : "A"}${s.slice(1)}`; })), [null, "altered"]);
  const body = Buffer.from(JSON.stringify({ ...claimsOf(jws), iat: claimsOf(jws).iat - 1 })).toString("base64url"); assert.deepEqual(first(read(c => { c.pieces[0].jws = `${a}.${body}.${s}`; })), [null, "altered"]);
  const pv = k => w.keys.current().sign(Buffer.from(k)).then(x => `${k}.${x.toString("base64url")}`), signed = change => pv(`${a}.${Buffer.from(JSON.stringify({ ...claimsOf(jws), ...change })).toString("base64url")}`);
  for (const [change, want] of [[{ sub: "somebody-else" }, [null, "other"]], [{ aud: "https://other.example/.well-known/agent-client/client.json" }, [null, "other"]], [{ iat: own.appealed_at - 7200 }, ["indication", "time"]], [{ iat: claimsOf(jws).iat + 1 }, ["third_party", "signed"]]]) { const j = await signed(change); assert.deepEqual(first(read(c => { c.pieces[0].jws = j; })), want, JSON.stringify(change)); }
  const altered = read(c => { c.pieces[0].jws = `${a}.${body}.${s}`; }); assert.deepEqual([altered.outside.length, altered.mayUphold], [2, false], "two of three do not carry a count of three");
  // The file itself.
  const raw = await w.shop.field.file(staff("marta"), w.caseId), p = raw.split("."), claims = claimsOf(raw), bent = `${p[0]}.${Buffer.from(JSON.stringify({ ...claims, pieces: [] })).toString("base64url")}.${p[2]}`;
  for (const [f, why] of [[bent, /changed after it was signed/], [signJwt(other, "agent-case-file+jwt", claims), /cannot be checked/], [signJwt(other, "agent-receipt+jwt", claims), /not a file about a case/], ["x", /cannot be read/]]) { const r = await w.read(f); assert.match(r.problems.join(), why); assert.deepEqual([r.pieces, r.outside, r.mayUphold], [[], [], false]); }
  assert.match((await readCase([raw], { id: "https://other.example", now: w.now(), ...pub })).problems.join(), /another arbiter/); assert.match((await w.read(raw, raw)).problems.join(), /same side/);
});

test("what a side signs in its own favour is only its word, and what both sign is signed by both", async t => {
  const w = await trial(); t.after(w.close); await w.shop.send("me", "Your order is ready."); await sleep(20); const [m] = await w.store.list("task", "a", 5), proof = claimsOf(m.value.proof.jws); w.skip(1000);
  // A person of the site holds for conduct. The kit names its records; here it names a message that it signed.
  const { key, hold } = await (async () => { const v = await w.shop.field.hold(staff("marta"), { account: "me", rule: "respect", from: proof.iat * 1000 + 1000, records: ["note 7"] }); return { hold: v, key: (await w.siteStore.get("hold", v.caseId)).value }; })();
  await w.object(hold.caseId); const own = claimsOf(await w.shop.field.file(staff("marta"), hold.caseId)), piece = { kind: "message", id: proof.message_id, s256: proof.content_sha256, jws: m.value.proof.jws }, other = newKey(), pub = await w.published(), ctx = { id: ID, now: w.now(), ...pub, field: { keys: [publicPart(other), ...pub.field.keys] } };
  assert.ok(key.claims); const theirs = signJwt(other, "agent-case-file+jwt", { ...own, pieces: [...own.pieces, piece] }), r = readCase([theirs], ctx); assert.deepEqual(r.pieces.map(p => [p.kind, p.class, p.why]), [["own_record", "one_party", "word"], ["message", "one_party", "own"]]); assert.deepEqual([r.outside, r.mayUphold], [[], false], "the word of the site is not enough to uphold (section 8.2)");
  const { jws: _, ...bare } = piece, k = w.keys.current(), sign = async c => { const i = [{ typ: "agent-case-file+jwt", alg: "ES256", kid: k.kid }, c].map(v => Buffer.from(JSON.stringify(v)).toString("base64url")).join("."); return `${i}.${(await k.sign(Buffer.from(i))).toString("base64url")}`; }, side = { ...own, iss: ISSUER, pieces: [piece] }; delete side.appealed_at;
  assert.deepEqual(readCase([await sign(side)], ctx).outside.map(p => p.kind), ["message"], "given by the other side it is evidence against the site"); assert.deepEqual(readCase([theirs, await sign({ ...side, pieces: [bare] })], ctx).pieces.at(-1).class, "third_party");
});

test("a retired key: what it signed while it signed still counts, what it signed outside that time does not, and a stolen one is not listed", async t => {
  let ring = { keys: [ringKey()], endorsements: [] }, now = Date.now; const keys = new Proxy({}, { get: (_, k) => createKeyRing(ring, { now: () => now() })[k] }), w = await accused({ ring: keys }); t.after(w.close); now = w.now;
  const theirs = await w.shop.field.file(staff("marta"), w.caseId), old = ring.keys[0], classes = async () => [...new Set((await w.read(theirs)).pieces.map(p => `${p.class} ${p.why}`))]; assert.deepEqual(await classes(), ["third_party signed"]);
  ring = await rotate(ring, ISSUER, { now }); w.skip(3 * HOUR); ring = retire(ring, old.kid, { now }); const meta = w.provider.metadata(); assert.equal(meta.agent_retired_keys_url, `${ISSUER}/.well-known/agent-retired-keys.json`);
  const pub = await w.published(); assert.deepEqual([pub.provider.keys.map(k => k.kid).includes(old.kid), pub.provider.retired.map(r => r.key.kid), "d" in pub.provider.retired[0].key], [false, [old.kid], false]); assert.deepEqual(await classes(), ["third_party signed"]);
  const at = async (from, until) => readCase([theirs], { id: ID, now: now(), ...pub, provider: { keys: pub.provider.keys, retired: [{ key: publicPart(old), from, until }] } }).pieces.map(p => `${p.class} ${p.why}`)[0], s = Math.floor(now() / 1000); assert.equal(await at(1, s - 9 * 86400), "indication key"); assert.equal(await at(s, s + 10), "indication key");
  // A new call with it is not one: nobody takes a key of that list for something new (0004, 6.1).
  ring = compromise(ring, old.kid, { now }); assert.equal((await w.published()).provider.retired.length, 0); assert.deepEqual(await classes(), ["indication key"]); assert.equal((await w.read(theirs)).mayUphold, false); assert.equal(w.provider.metadata().agent_retired_keys_url, undefined); assert.throws(() => compromise(ring, old.kid), /no such key/);
});

test("two opposed decisions of the same arbiter are both kept and both shown, in any order, and the one that lifts counts", async t => {
  for (const order of [["upheld", "lifted"], ["lifted", "upheld"]]) {
    const w = await accused(); t.after(w.close); const [a, b] = order.map(o => ruling(w, o, { reason: `It is ${o}.` }));
    for (const d of [a, b]) { assert.equal((await w.toSiteOf(d))[0], 202); assert.equal((await w.toProviderOf(d))[0], 202); }
    const [h] = await w.holds(); assert.deepEqual([h.inForce, h.decision, h.opposed], [false, "lifted", true], order.join()); const { html } = await w.go("/connections/holds"); for (const s of ["There are opposed decisions", "It is upheld.", "It is lifted.", "Three in an hour."]) assert.ok(html.includes(s), s);
    const [x] = (await w.provider.exportOwner("a")).holds; assert.equal(x.opposed_decisions, true); assert.deepEqual(x.decisions.map(d => d.jws).filter(j => [a, b].includes(j)).sort(), [a, b].sort()); assert.ok(x.decisions.every(d => d.until && d.key));
    const [s] = await w.shop.field.of("me"); assert.deepEqual([s.state, s.opposed, s.rulings.map(r => r.outcome)], ["lifted", true, order]); const seen = await w.look(w.caseId, w.code); assert.match(seen, /There are opposed decisions/); assert.ok(seen.includes("It is upheld.") && seen.includes("It is lifted.")); assert.ok(!(await w.look(w.caseId, "wrong")).includes("opposed"));
    const r = await w.read(await w.mine(), await w.shop.field.file(staff("marta"), w.caseId)); assert.equal(r.opposed, true); assert.equal(r.decisions.length, 3); assert.match(r.lines.join("\n"), /OPPOSED/);
  }
});

test("a decision that does not count changes nothing, on either side, and one answer says so for every reason", async t => {
  const w = await accused(); t.after(w.close); const n = w.claims, end = caseEnd(n), bad = { "another key": ruling(w, "lifted", {}, newKey()), "the same kid": ruling(w, "lifted", {}, { ...newKey(), kid: arb.kid }), "another case": ruling(w, "lifted", { case_id: `c-${"x".repeat(24)}` }), "another person": ruling(w, "lifted", { sub: "x" }), "another provider": ruling(w, "lifted", { aud: "https://other.example" }), "another arbiter": ruling(w, "lifted", { iss: "https://other.example" }),
    "in the name of the site": ruling(w, "lifted", { iss: CLIENT }), "another type": ruling(w, "lifted", {}, arb, "agent-hold+jwt"), "decided by a model": ruling(w, "lifted", { decided_by: "model" }), "an end after that of the case": ruling(w, "lifted", { until: end + 1 }), "an end before that of the hold": ruling(w, "lifted", { until: n.until - 1 }), "before the hold": ruling(w, "lifted", { iat: n.iat - 1 }), "from tomorrow": ruling(w, "lifted", { iat: n.iat + 90_000 }), "no outcome": ruling(w, "extended"), "two lines": ruling(w, "lifted", { reason: "a\nb" }), "junk": "junk", "nothing": "", "a __proto__": ruling(w, "lifted", { case_id: "__proto__" }) };
  for (const [name, d] of Object.entries(bad)) { assert.deepEqual(await w.toSiteOf(d), [400, '{"error":"invalid_request"}'], name); assert.deepEqual(await w.toProviderOf(d), [400, '{"error":"invalid_request"}'], name); }
  assert.equal((await w.toProviderOf(ruling(w, "lifted"), "application/json"))[0], 415); assert.equal((await w.holds())[0].inForce, true); assert.equal((await w.shop.field.of("me"))[0].state, "upheld"); assert.equal((await w.provider.fetch(new Request(`${ISSUER}/decisions`))).status, 405);
  const off = await world({ provider: {}, site: {} }); t.after(off.close); assert.equal((await off.provider.fetch(new Request(`${ISSUER}/decisions`, { method: "POST" }))), null, "without the option there is nothing there"); assert.equal(off.provider.metadata().agent_decisions_url, undefined);
});

test("a decision has an end, never makes a hold longer, and counts once however often it comes", async t => {
  const events = [], w = await accused({ providerMore: { onEvent: e => { events.push(e); } } }); t.after(w.close); const up = ruling(w, "upheld"), until = (await w.holds())[0].until;
  for (let i = 0; i < 3; i++) { assert.equal((await w.toSiteOf(up))[0], 202); assert.equal((await w.toProviderOf(up))[0], 202); } assert.equal((await w.holds())[0].until, until); assert.equal((await w.shop.field.of("me"))[0].until, Date.parse(until));
  for (let i = 0; i < 3; i++) await w.provider.tick(); await sleep(20); assert.deepEqual(events.filter(e => e.decision).map(e => [e.type, e.decision, e.state]), [["hold", "upheld", "shown"]], "one event for one decision"); const [x] = (await w.provider.exportOwner("a")).holds; assert.equal(Date.parse(x.decisions.find(d => d.by === "arbiter").until), caseEnd(w.claims) * 1000);
  w.skip(Date.parse(until) - w.now() + 1000); assert.equal((await w.holds())[0].inForce, false, "it ended by itself, whatever was decided"); assert.equal(claimsOf(await w.mine()).exp, caseEnd(w.claims)); const own = claimsOf(await w.shop.field.file(staff("marta"), w.caseId)); assert.equal(claimsOf(own.decisions[0]).until, caseEnd(w.claims)); assert.equal(claimsOf(own.decisions[0]).decided_by, "person");
  const late = ruling(w, "lifted"); w.skip(29 * DAY); assert.equal((await w.toProviderOf(late))[0], 202, "it still puts the record right"); w.skip(2 * DAY); assert.equal((await w.toProviderOf(late))[0], 400); assert.equal((await w.toSiteOf(late))[0], 400);
});

test("a key of the arbiter that the site took out upholds nothing, and a site does not undo a decision by taking it out", async t => {
  const rules = file([PACE, CONDUCT], { arbiter: entry }), w = await hostile({ rules }); t.after(w.close); const caseId = w.newId(), n = await w.notice({ case_id: caseId, confirmed: true, until: w.s() + 300 * 3600 }); w.say([n]); await w.peek(); assert.equal((await w.live()).length, 1);
  w.files["/.well-known/agent-client/rules-1.json"] = rules; w.rules = file([PACE, CONDUCT], { arbiter: { ...entry, jwks: { keys: [publicPart(newKey())] } } }, { rules_version: 2, valid_from: w.at(w.now() + 8 * DAY), earlier: [{ rules_version: 1, s256: sha256(rules), url: `${SITE}/.well-known/agent-client/rules-1.json`, valid_until: w.at(w.now() + 8 * DAY) }] }); await w.read(HOUR + 5000);
  assert.deepEqual(w.errors.filter(e => /rules/.test(e)), []); w.say([n], [await w.decision(caseId, "upheld", ID, arb)]); await w.peek(); assert.equal((await w.holds())[0].decision, undefined); w.say([n], [await w.decision(caseId, "lifted", ID, arb)]); await w.peek(); assert.deepEqual([(await w.live()).length, (await w.holds())[0].decision], [0, "lifted"]); assert.match((await w.go("/connections/holds")).html, /taken the key of this decision out/);
});

test("nobody decides a case of their own: an arbiter that is the provider counts for nothing", async t => {
  const rules = file([PACE, CONDUCT], { arbiter: { ...entry, id: ISSUER } }), w = await hostile({ rules }); t.after(w.close); const caseId = w.newId(), n = await w.notice({ case_id: caseId }); w.say([n], [await w.decision(caseId, "upheld", ISSUER, arb)]); await w.peek(); const [h] = await w.holds(); assert.deepEqual([h.inForce, h.decision], [true, undefined]);
  const v = (await w.store.list("hold", "a", 5))[0].value; assert.equal((await w.go(`/connections/holds/${v.connection}.${caseId}/file`)).status, 409);
});

test("the arbiter sees hashes and the data of the case, and nothing else: the form is closed", async t => {
  const w = await accused(); t.after(w.close); const files = [await w.mine(), await w.shop.field.file(staff("marta"), w.caseId)];
  for (const f of files) { const all = JSON.stringify([claimsOf(f), claimsOf(claimsOf(f).notice), claimsOf(f).pieces.map(p => p.jws && claimsOf(p.jws)), claimsOf(f).decisions.map(claimsOf)]); for (const s of [SECRET, "Garcia", "ana@", "home.example", "order_id", "order-nr-", "instruction", '"me"', "marta"]) assert.ok(!all.includes(s), s); assert.equal(fileProblem(decodeJwt(f)), null); }
  const header = { typ: "agent-case-file+jwt", alg: "ES256", kid: "k" }, c = claimsOf(files[1]), why = change => fileProblem({ header, claims: { ...c, ...change } }), piece = p => why({ pieces: [{ ...c.pieces[0], ...p }] });
  assert.match(why({ appeal_text: "x" }), /a member that a file/); assert.match(why({ site_key: publicPart(newKey()) }), /a member that a file/); assert.match(piece({ arguments: {} }), /cannot have/); assert.match(piece({ class: "third_party" }), /cannot have/); assert.match(piece({ kind: "receipt" }), /whole receipt/); assert.match(piece({ kind: "video" }), /known kind/); assert.match(why({ checked: { state: "shown", why: "she is a liar" } }), /closed values/); assert.match(why({ pieces: [c.pieces[0], c.pieces[0]] }), /twice/); assert.match(why({ pieces: Array(21).fill(c.pieces[0]) }), /at most 20/);
  for (const f of files) assert.equal(claimsOf(f).aud, ID);
});

test("only a person decides that a side gives something, and a site only if somebody objected", async t => {
  const w = await trial(); t.after(w.close); for (let i = 0; i < 3; i++) { await w.act(); w.skip(1500); } const [h] = await w.holds(), path = await w.filePath();
  await assert.rejects(w.shop.field.file(staff("marta"), h.caseId), /Nobody objected/); await w.object(h.caseId); assert.ok(await w.shop.field.file(staff("marta"), h.caseId)); for (const q of [staff(""), { ...staff("marta"), method: "GET" }, undefined]) await assert.rejects(w.shop.field.file(q, h.caseId), { code: "not_a_person" }); await assert.rejects(w.shop.field.file(staff("marta"), "x"), { code: "no_such_case" });
  assert.equal((await w.go(path, { form: { decision: "approve" } })).status, 403); assert.equal((await w.go(path, { form: { ...w.signed((await w.go(path)).html), decision: "" } })).status, 303); assert.equal((await w.go(path, { session: "eve" })).status, 404); assert.equal((await w.go(path.replace(h.caseId, `c-${"x".repeat(24)}`))).status, 404); const before = w.toSite.length; await w.mine(); assert.equal(w.toSite.length, before, "and the site is told nothing");
});

test("a case keeps the pieces that its notice names and no other, and 30 days after its end there is nothing on either side", async t => {
  const w = await accused(); t.after(w.close); await w.act("cancel_order", "Z-9"); const site = (await w.siteStore.get("hold", w.caseId)).value, ids = w.claims.evidence.map(e => e.id).sort(), prov = async () => Object.values((await w.store.list("hold", "a", 5))[0]?.value.cases ?? {})[0];
  assert.deepEqual(site.pieces.map(p => p.id).sort(), ids); assert.ok(site.pieces.every(p => p.jws && p.key.x && !p.key.d)); assert.deepEqual((await prov()).pieces.map(p => [p.id, p.tool]).sort(), ids.map(i => [i, "hold_order"]));
  const left = async () => (await Promise.all(ids.map(async i => { if (await w.siteStore.get("piece", sha256(`${site.connection}\n${i}`))) return i; }))).filter(Boolean); assert.equal((await left()).length, 2, "the third one never ran, so no rule counts it");
  w.skip(3 * HOUR); assert.deepEqual(await left(), [], "then only the case has them"); assert.equal((await w.siteStore.get("hold", w.caseId)).value.pieces.length, 3); w.skip(30 * DAY); assert.ok(await prov(), "still within 30 days of the end"); w.skip(DAY); assert.equal(await w.siteStore.get("hold", w.caseId), null); assert.equal(await prov(), undefined); assert.equal((await w.store.list("case", "a", 5)).length, 0); assert.deepEqual((await w.provider.exportOwner("a")).holds, []);
});

test("a decision finds its case after the connection ended, and nothing after the person is erased", async t => {
  const w = await accused(); t.after(w.close); await w.provider.connections.end("a", w.id); assert.equal((await w.toProviderOf(ruling(w, "lifted")))[0], 202); assert.equal((await w.holds())[0].decision, "lifted"); assert.equal((await w.store.list("case", "a", 5)).length, 1);
  await w.provider.eraseOwner("a"); assert.equal((await w.store.list("case", "a", 5)).length, 0); assert.equal((await w.toProviderOf(ruling(w, "upheld")))[0], 400);
});

test("a false copy of the notice does not spoil the case of the other side, and without the keys of the site nothing is upheld", async t => {
  const w = await accused(); t.after(w.close); const theirs = await w.shop.field.file(staff("marta"), w.caseId), mine = claimsOf(await w.mine()), pub = await w.published(), k = w.keys.current(), sign = async c => { const i = [{ typ: "agent-case-file+jwt", alg: "ES256", kid: k.kid }, c].map(v => Buffer.from(JSON.stringify(v)).toString("base64url")).join("."); return `${i}.${(await k.sign(Buffer.from(i))).toString("base64url")}`; };
  const forged = await sign({ ...mine, notice: signJwt(newKey(), "agent-hold+jwt", { ...w.claims, facts: { ...w.claims.facts, count: 1 } }) }), r = await w.read(forged, theirs); assert.deepEqual([r.notice.state, r.notice.claims.facts.count, r.mayUphold], ["shown", 3, true]);
  const none = readCase([await w.mine()], { id: ID, now: w.now(), rules: pub.rules, field: null, provider: pub.provider }); assert.deepEqual([none.notice.state, none.notice.signed, none.outside, none.mayUphold], ["unchecked", false, [], false]); const lost = readCase([theirs], { id: ID, now: w.now(), field: pub.field, provider: pub.provider }); assert.deepEqual([lost.notice.state, lost.notice.signed, lost.mayUphold], ["unchecked", true, false]);
  await assert.rejects(w.court.take(forged), /site signed that notice/); await assert.rejects(createArbiter({ ...entry, sites: [], key: arb }).take(theirs), /did not name us/);
});
