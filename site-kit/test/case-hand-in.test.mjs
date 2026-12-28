// What somebody who built an arbiter from the text alone could read in two ways (proposal 0010, sections 5.1, 7, 8.2 and 8.3):
// how a file is handed in and asked for, who has the place of a side, what is enough to uphold, and that the person is heard first.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { rulesFile } from "../src/index.mjs";
import { decodeJwt, newKey, publicPart, signJwt } from "../src/jose.mjs";
import { caseEnd, readRules } from "../src/field-rules.mjs";
import { requestClaims } from "../src/hold-notice.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { readFileSync } from "node:fs";
import { startArbiter } from "../../examples/fair-field/arbiter.mjs";
import { arb, bare, claimsOf, download, entry, ID, paper, ruling, toSite, trial } from "./case-world.mjs";
import { CLIENT, HOUR, ISSUER, SITE } from "./world.mjs";
import { CONDUCT, EXIT, file, PACE, staff } from "./hostile.mjs";

const LIFT = { outcome: "lifted", reason: "It was a swap." }, UPHOLD = { outcome: "upheld", reason: "Three." }, FILES = `${ID}/files`;
/** One case on paper. no: the answer of the site to an objection, which tells the person of the arbiter. */
function scene(options) {
  const p = paper(options), pieces = [1, 2, 3].map(i => p.call(`c-${i}`)), evidence = bare(pieces), jws = p.say({ evidence }), n = { ...p.n, evidence }, no = ruling(n, "upheld", { iss: CLIENT }, p.site, p.s);
  return { p, pieces, evidence, jws, n, no, site: (more = {}, list = pieces) => p.bySite(list, { jws, decisions: [no], ...more }), person: p.byProvider(evidence, { jws, checked: { state: "shown" } }) };
}

test("an old copy of a file does not take the place of a newer one, in any order", async () => {
  const s = scene(), { p } = s, old = s.site({ iat: p.s - 10, jti: "old" }, s.evidence), now = s.site({ jti: "new" });
  for (const order of [[old, now], [now, old]]) { const court = p.court(); let k; for (const f of order) k = await court.take(f).catch(e => { assert.ok(e.counts); return k; }); assert.deepEqual([court.look(k).pieces.map(x => x.why), court.look(k).mayUphold], [Array(3).fill("signed"), true]); }
  await assert.rejects((async () => { const court = p.court(); await court.take(now); await court.take(old); })(), /a newer file of the same side/);
});

test("the answer to a file is about the file and never about the case", async () => {
  const s = scene(), { p } = s; let down = false; const court = p.court({ slow: url => { if (down && url.startsWith(ISSUER)) throw new Error("no answer"); } }), other = { ...s.n, iat: p.n.iat - 1 }, second = p.bySite(s.pieces, { claims: other, jws: p.say(other) });
  assert.deepEqual([await court.receive(s.site()), await court.receive(s.site()), await court.receive(second)], [202, 202, 202]); assert.equal(court.look(court.list()[0]).read.length, 1, "it counts by itself and does not get the place");
  await court.decide("noa", court.list()[0], LIFT); assert.equal(await court.receive(second), 202, "nor after a decision, and nobody learns it"); assert.equal(await p.court().receive(second), 202, "the same where there is no case");
  for (const bad of ["", "junk", s.site({ aud: "https://other.example" }), s.site({ exp: 5 }), `${s.site().slice(0, -4)}AAAA`, p.byProvider([], { jws: p.say({}, { ...newKey(), kid: p.site.kid }) })]) assert.equal(await court.receive(bad), 400);
  assert.equal(await court.receive("x".repeat(96 * 1024 + 1)), 413); down = true; assert.equal(await court.receive(s.person), 503); down = false; assert.equal(await court.receive(s.person), 202, "the same file, later"); assert.equal(court.look(court.list()[0]).read.length, 2);
});

test("nobody upholds before the person was heard or had 72 hours, and silence makes nothing longer", async () => {
  const s = scene(), { p } = s, clock = { ms: 0 }, court = p.court({ clock }), k = await court.take(s.site()), text = () => court.look(k).lines.join("\n");
  assert.equal(court.look(k).mayUphold, true, "what there is would carry it"); assert.equal(court.mayUphold(k), false); assert.match(text(), /THE PERSON HAS NOT BEEN HEARD\. They can still give their side until/); await assert.rejects(court.decide("noa", k, UPHOLD), /has not been heard/);
  // The same file again, or a later one, neither starts the time again nor makes it shorter.
  clock.ms = 71 * HOUR; await court.take(s.site({ iat: p.s + 60 })); assert.equal(court.mayUphold(k), false); clock.ms = 72 * HOUR + 1000; assert.equal(court.mayUphold(k), true); const { jws } = await court.decide("noa", k, UPHOLD); assert.equal(claimsOf(jws).until, caseEnd(p.n), "the case ends when it would have");
  await court.take(s.person); await court.decide("noa", k, LIFT); assert.equal(court.decided(k).length, 2, "and the person can still come");
  // Without an answer of the site nobody told the person, so the time does not begin. Lifting waits for nothing.
  const dumb = p.court({ clock }); clock.ms = 0; const j = await dumb.take(s.site({ decisions: [] })); clock.ms = 100 * HOUR; await assert.rejects(dumb.decide("noa", j, UPHOLD), /has not been heard/); assert.match(dumb.look(j).lines.join("\n"), /nobody told them/); await dumb.take(s.site({ iat: p.s + 60 })); await assert.rejects(dumb.decide("noa", j, UPHOLD), /has not been heard/); clock.ms += 72 * HOUR + 1000; assert.equal(dumb.mayUphold(j), true);
  const both = p.court(); await both.take(s.site({ decisions: [] })); const l = await both.take(s.person); assert.equal(both.mayUphold(l), true, "heard"); const quick = p.court(); await quick.decide("noa", await quick.take(s.site()), LIFT);
});

test("the word of one side is not enough for any kind of rule", () => {
  const OPEN = { id: "open", kind: "quantity", tools: ["hold_order"], limit: 2, per: "connection", text: "Two open.", then: "hold", max_hold_hours: 24 }, FORM = { ...CONDUCT, id: "form", kind: "form" }, rec = { kind: "own_record", id: "r-1" };
  const may = (rule, facts, pieces) => { const p = paper({ rule, facts, notice: { decided_by: rule.kind === "conduct" ? "person" : "rule", until: Math.floor(Date.now() / 1000) + 3600 } }), list = pieces(p), r = p.read(p.bySite(list, { jws: p.say({ evidence: bare(list) }) })); assert.deepEqual([r.problems, r.notice.state], [[], "shown"]); return [r.mayUphold, /DOES NOT CARRY/.test(r.lines.join())]; };
  const count = { limit: 2, count: 3 }, calls = n => p => Array.from({ length: n }, (_, i) => p.call(`c-${i}`));
  for (const [rule, facts, pieces, want] of [[OPEN, count, calls(3), true], [OPEN, count, calls(2), false], [OPEN, count, () => [rec], false], [CONDUCT, {}, calls(1), true], [CONDUCT, {}, () => [rec], false], [CONDUCT, {}, p => bare(calls(1)(p)), false], [FORM, { problem: "schema" }, calls(1), true], [FORM, { problem: "schema" }, () => [rec], false]]) assert.deepEqual(may(rule, facts, pieces), [want, !want], `${rule.kind}, ${want}`);
});

test("a hold for how many are open counts the call that was refused", async t => {
  const open = [], rule = { id: "open", kind: "quantity", tools: ["hold_order"], limit: 2, per: "connection", text: "Two open orders.", then: "hold", max_hold_hours: 24 }, w = await trial({ fieldMore: { rules: [rulesFile({ origin: SITE, draft: { rules: [rule], exit_tools: ["cancel_order"], exit_url: EXIT, arbiter: entry } })], open: { open: () => open } } }); t.after(w.close);
  open.push(w.now() - 5000, w.now() - 4000); await w.act(); const [h] = await w.provider.holds.list("a"); assert.equal(h.inForce, true); const { claims } = await w.record(h.caseId); assert.deepEqual([claims.facts.limit, claims.facts.count, w.runs.length], [2, 3, 0]);
});

test("the arbiter asks the site for its file: only that arbiter, about a case that is there, and a person gives it", async t => {
  const asked = [], w = await trial({ fieldMore: { onFileRequest: c => { asked.push(c.caseId); } } }); t.after(w.close); const h = await w.held(), s = () => Math.floor(w.now() / 1000), ask = (more = {}, key = arb, typ = "agent-case-request+jwt") => signJwt(key, typ, { iss: ID, aud: CLIENT, iat: s(), jti: "q-1", case_id: h.caseId, ...more });
  await assert.rejects(w.shop.field.file(staff("marta"), h.caseId), /Nobody objected/);
  const bad = { "another key": ask({}, newKey()), "the same kid": ask({}, { ...newKey(), kid: arb.kid }), "a case that is not there": ask({ case_id: `c-${"x".repeat(24)}` }), "6 minutes old": ask({ iat: s() - 361 }), "from later": ask({ iat: s() + 90 }), "a member more": ask({ note: "Ana" }), "words in a jti": ask({ jti: "Ana Garcia" }), "another site": ask({ aud: "https://other.example/.well-known/agent-client/client.json" }), "another arbiter": ask({ iss: "https://other.example" }), "the type of a decision": ask({}, arb, "agent-hold-decision+jwt") };
  for (const [name, jws] of Object.entries(bad)) assert.equal(await toSite(w, jws), 400, name); await assert.rejects(w.shop.field.file(staff("marta"), h.caseId), /Nobody objected/);
  const before = w.toSite.length; assert.deepEqual([await toSite(w, ask()), await toSite(w, ask({ jti: "q-2" }))], [202, 202]); await w.until(() => asked.length); assert.deepEqual(asked, [h.caseId], "told once"); assert.equal(w.toSite.length, before);
  const theirs = await w.shop.field.file(staff("marta"), h.caseId); assert.equal(claimsOf(theirs).appealed_at, undefined); await assert.rejects(w.shop.field.file(staff(""), h.caseId), { code: "not_a_person" }); const [c] = await w.shop.field.of("me"); assert.deepEqual([c.state, typeof c.fileAskedAt], ["open", "number"], "it is no objection");
  // The form of the text, and the schema.
  const schema = JSON.parse(readFileSync(new URL("../../drafts/v0.2/schemas/case-request.schema.json", import.meta.url))), shape = j => { const { header, claims } = decodeJwt(j); return validate(schema, { header, claims }).length === 0; }; assert.equal(shape(ask()), true); assert.equal(shape(bad["a member more"]), false); assert.ok(requestClaims(ask(), { clientId: CLIENT, now: w.now() }));
  const example = [...readFileSync(new URL("../../proposals/0010-field-rules-and-holds.md", import.meta.url), "utf8").matchAll(/```json\n(.*?)```/gs)].map(m => JSON.parse(m[1])).find(b => Object.keys(b).join() === "iss,aud,iat,jti,case_id"); assert.deepEqual(validate(schema, { header: { typ: "agent-case-request+jwt", alg: "ES256", kid: "k" }, claims: example }), []);
  await w.shop.field.erase("me"); assert.equal(await toSite(w, ask()), 400, "erased");
});

test("a test arbiter over HTTP: files_url takes both files, and it asks the site before anybody lifts what nobody can check", async t => {
  const w = await trial(); t.after(w.close); const h = await w.held(), mine = await download(w, h.caseId); let gone = false;
  const wire = http.createServer(async (q, a) => { let b = ""; for await (const c of q) b += c; const r = await w.provider.fetch(new Request(ISSUER + q.url, { method: q.method, headers: { "content-type": q.headers["content-type"] ?? "text/plain" }, ...(q.method === "POST" ? { body: b } : {}) }), { ip: "192.0.2.8" }); a.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "text/plain" }); a.end(await r.text()); });
  const front = http.createServer(async (q, a) => { let b = ""; for await (const c of q) b += c; const r = await fetch(w.siteAt + q.url, { method: q.method, headers: { "content-type": q.headers["content-type"] ?? "text/plain" }, ...(q.method === "POST" ? { body: b } : {}) }), text = await r.text(); a.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "text/plain" }); a.end(gone && q.url === "/agent/jwks.json" ? JSON.stringify({ keys: [publicPart(newKey())] }) : text); });
  for (const s of [wire, front]) { await new Promise(done => s.listen(0, "127.0.0.1", done)); t.after(() => { s.closeAllConnections(); s.close(); }); }
  const court = await startArbiter({ port: 0, id: ID, key: arb, now: w.now, sites: [CLIENT], origins: { [SITE]: `http://127.0.0.1:${front.address().port}`, [ISSUER]: `http://127.0.0.1:${wire.address().port}` } }); t.after(court.close); assert.equal(court.arbiter.entry.files_url, FILES);
  const give = async (body, type = "application/jwt", method = "POST") => { const r = await fetch(`${court.browserOrigin}/files`, { method, headers: { "content-type": type }, ...(method === "POST" ? { body } : {}) }); return [r.status, await r.text()]; };
  assert.deepEqual([await give("junk"), (await give(mine, "text/plain"))[0], (await give("", "application/jwt", "GET"))[0], (await give("x".repeat(97 * 1024)))[0]], [[400, '{"error":"invalid_request"}'], 415, 405, 413]);
  gone = true; assert.deepEqual(await give(mine), [202, ""]); const [k] = court.arbiter.list(), text = () => court.arbiter.look(k).lines.join("\n"); assert.match(text(), /BEFORE YOU LIFT IT.*Nobody asked yet/); assert.equal(await court.arbiter.ask(k), "taken"); assert.match(text(), /: taken\. Wait for it until/);
  gone = false; const theirs = await w.shop.field.file(staff("marta"), h.caseId); assert.deepEqual(await give(theirs), [202, ""]); assert.deepEqual([...court.arbiter.look(k).read].sort(), ["field", "provider"]); assert.doesNotMatch(text(), /BEFORE YOU LIFT IT/);
});

test("an arbiter of the house says so, the rules say where it takes files, and both are shown", async t => {
  const base = JSON.parse(file([PACE], { arbiter: entry })), rules = more => JSON.stringify({ ...base, arbiter: { ...entry, interest: undefined, ...more } }), host = new URL(SITE).host, kin = { id: `https://arbiter.${host}` };
  assert.match(readRules(rules(kin), CLIENT).doubt, /interest has to say/); assert.equal(readRules(rules({ ...kin, interest: "We are the same company." }), CLIENT).doubt, undefined); assert.equal(readRules(rules({ id: ID }), CLIENT).doubt, undefined); assert.ok(readRules(rules(kin), CLIENT).doc, "it is a doubt for its author, and is read all the same");
  assert.throws(() => rulesFile({ origin: SITE, draft: { rules: [PACE], exit_tools: ["cancel_order"], exit_url: EXIT, arbiter: { ...entry, interest: undefined, ...kin } } }), /interest has to say/);
  assert.ok(readRules(rules({ id: ID, files_url: FILES }), CLIENT).doc); for (const files_url of ["https://other.example/files", `${FILES}?a=1`, "http://arbiter.example/files", 5]) assert.match(readRules(rules({ id: ID, files_url }), CLIENT).problem, /files_url/);
  const own = "We are the same company.", w = await trial({ fieldMore: { rules: [rulesFile({ origin: SITE, draft: { rules: [PACE], exit_tools: ["cancel_order"], exit_url: EXIT, arbiter: { ...entry, interest: own, files_url: FILES } } })] } }); t.after(w.close); const h = await w.held(), code = await w.object(h.caseId); await w.shop.field.answer(staff("marta"), h.caseId, { outcome: "upheld", reason: "Three." }); await w.act("cancel_order");
  const page = await (await fetch(`${w.siteAt}/agent/appeals`, { method: "POST", headers: { origin: SITE, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ do: "look", case_id: h.caseId, code }) })).text(); for (const s of [own, "72 hours", "costs you nothing"]) assert.ok(page.includes(s), s);
  assert.ok((await w.go("/connections/holds")).html.includes(own));
});
