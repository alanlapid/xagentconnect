// Proposal 0015, people: the schemas, the examples of the text, the vectors with a small reader, and three providers of that
// reader that only have what they send each other.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createPerson, fits, PEOPLE, readers } from "./people-reader.mjs";
import { validate } from "../lib/validate.mjs";

const root = new URL("../../", import.meta.url), read = p => readFileSync(new URL(p, root), "utf8"), v = JSON.parse(read("drafts/v0.3/vectors/people-cases.json")), text = read("proposals/0015-people.md");
const DAY = 24 * 3600;

test("each case: the reader agrees, and every kind has good and bad ones", () => {
  assert.equal(v.module, "0015"); assert.equal(new Set(v.cases.map(c => c.id)).size, v.cases.length);
  for (const c of v.cases) assert.deepEqual(readers[c.kind](v.given, c.input), c.expected, `${c.id} ${c.kind}: ${c.name}`);
  for (const kind of Object.keys(readers)) assert.ok(new Set(v.cases.filter(c => c.kind === kind).map(c => JSON.stringify(c.expected))).size > 1, kind);
  for (let n = 1; n <= 24; n++) if (n !== 15) assert.ok(v.cases.some(c => c.of === n), `case ${n} of the text has a vector`);
  assert.ok(!JSON.stringify(v).includes('"d":'), "no private key");
});

test("the vectors run from the command line", () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("conformance/module-vectors.mjs", root)), "--module", "0015", "--kind", "send", "--", process.execPath, fileURLToPath(new URL("people-reader.mjs", import.meta.url))], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("the examples of the text have the shape of the schemas, and the card is also one of v0.1", () => {
  const [host, card, request, answer, ...more] = [...text.matchAll(/```json\n(.*?)```/gs)].map(m => JSON.parse(m[1])); assert.equal(more.length, 0);
  assert.ok(fits("people-host", host)); assert.ok(fits("people-card", card)); assert.ok(fits("people-request", request)); assert.ok(fits("people-answer", answer));
  assert.deepEqual(validate(JSON.parse(read("schemas/agent-card.schema.json")), card), []); assert.equal(answer.result.message.parts[0].data.received, request.params.message.messageId);
  assert.deepEqual(readdirSync(new URL("drafts/v0.3/schemas/", root)).map(f => f.replace(".schema.json", "")).filter(f => /^(people|contacts)-/.test(f)).sort(), ["contacts-export", "people-answer", "people-card", "people-host", "people-inbox", "people-provider-members", "people-request", "people-token"]);
  assert.ok(fits("contacts-export", v.cases.flatMap(c => c.input.events ?? []).find(e => e.file).file));
  assert.ok(!fits("people-answer", { ...answer, error: { code: -32602, message: "x" } })); assert.ok(fits("people-answer", { jsonrpc: "2.0", id: null, error: { code: -32700, message: "x" } }));
});

test("the answer to a good request never depends on the recipient", () => {
  // Nothing about people is among what the reader of a request is given, so it could not say more if it wanted to.
  assert.deepEqual(Object.keys(v.given).sort(), ["hosts", "provider", "senders"]); assert.deepEqual([...new Set(v.cases.filter(c => c.kind === "request").flatMap(c => Object.keys(c.input)))].sort(), ["body", "body_base64", "bound_issuers", "fresh_hosts", "headers", "limited_domains", "limited_issuers", "no_fetch_left", "now", "refused_issuers", "used_jti", "used_messages"]);
});

/** Several providers and nothing between them: what one sends is what another gets, with the shape of the wire. */
function field() {
  const people = new Map(); let at = 1798700000, n = 0;
  const add = (address, issuer) => { const p = createPerson({ address, issuer }); people.set(address, { p, read: 0 }); return p; };
  function carry() {
    for (let moved = true; moved;) { moved = false;
      for (const q of people.values()) while (q.read < q.p.sent.length) { const { contact, to, text: words, ...rest } = q.p.sent[q.read++], from = q.p.address, id = `message-number-${String(++n).padStart(8, "0")}`; moved = true;
        const message = { messageId: id, contextId: contact, role: "ROLE_USER", parts: [words === undefined ? { data: {} } : { text: words }], extensions: [PEOPLE], metadata: { [PEOPLE]: { ...rest, from, to } } };
        assert.ok(fits("people-request", { jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message } }), JSON.stringify(message));
        people.get(to)?.p.event({ at, contact, in: { ...rest, from, to, iss: q.p.issuer, ...(words === undefined ? {} : { text: words }) } }); }
    }
  }
  return { add, carry, tap(p, person, x) { at += 60; p.event({ person, at, ...x }); carry(); }, pass(s) { at += s; } };
}
const A = "https://alpha.example", B = "https://beta.example", G = "https://gamma.example", last = p => p.shown.at(-1);

test("two people at two providers write to each other, one changes provider, and the other ends it", () => {
  const f = field(), ana = f.add("ana@alpha.example", A), bo = f.add("bo@beta.example", B), contact = "K".repeat(22), say = (p, text) => f.tap(p, "write", { contact, text, ai_generated: false });
  say(ana, "too early"); assert.equal(bo.shown.length, 0);
  f.tap(ana, "knock", { to: bo.address, to_issuer: B, contact, reason: "work" }); assert.equal(last(bo).what, "knock"); assert.equal(ana.shown.length, 0);
  f.tap(bo, "accept", { contact }); assert.equal(last(ana).what, "contact"); say(ana, "Friday?"); assert.equal(last(bo).text, "Friday?"); say(bo, "Yes"); assert.equal(last(ana).text, "Yes");
  // Ana goes to gamma.example with her file. While only one side has spoken, Bo's words still reach her at the old address.
  const next = f.add("ana@gamma.example", G), file = { old_address: ana.address, new_address: next.address, new_issuer: G, contacts: ana.open() };
  f.tap(ana, "leave", { new_address: next.address, new_issuer: G }); say(bo, "Still there?"); assert.equal(last(ana).text, "Still there?");
  f.tap(next, "arrive", { file }); assert.deepEqual(bo.open(), [{ contact, address: next.address, issuer: G }]); assert.deepEqual(next.open(), [{ contact, address: bo.address, issuer: B }]);
  say(bo, "Welcome"); assert.equal(last(next).text, "Welcome"); say(next, "Thanks"); assert.equal(last(bo).from, next.address);
  f.tap(bo, "end", { contact }); assert.equal(last(next).what, "ended"); const seen = bo.shown.length; say(next, "Hello?"); assert.equal(bo.shown.length, seen); assert.deepEqual([bo.open(), next.open()], [[], []]);
});

test("two knocks that cross and are accepted at the same moment leave one contact, whichever identifier is lower", () => {
  for (const [x, y] of [["A", "B"], ["B", "A"]]) {
    const f = field(), ana = f.add("ana@alpha.example", A), bo = f.add("bo@beta.example", B), c1 = x.repeat(22), c2 = y.repeat(22), at = 1798700000;
    // Neither hears the other until both have acted.
    ana.event({ person: "knock", at, to: bo.address, to_issuer: B, contact: c1, reason: "work" }); bo.event({ person: "knock", at, to: ana.address, to_issuer: A, contact: c2, reason: "work" }); f.carry();
    ana.event({ person: "accept", at, contact: c2 }); bo.event({ person: "accept", at, contact: c1 }); f.carry();
    const low = [c1, c2].sort()[0]; assert.deepEqual([ana.open().map(c => c.contact), bo.open().map(c => c.contact)], [[low], [low]]);
  }
});

test("somebody who took over an address gets nothing without the old provider", () => {
  const f = field(), ana = f.add("ana@alpha.example", A), bo = f.add("bo@beta.example", B), thief = f.add("eve@gamma.example", G), contact = "K".repeat(22);
  f.tap(ana, "knock", { to: bo.address, to_issuer: B, contact, reason: "work" }); f.tap(bo, "accept", { contact });
  f.tap(thief, "arrive", { file: { old_address: ana.address, new_address: thief.address, new_issuer: G, contacts: ana.open() } }); f.pass(40 * DAY); f.tap(bo, "write", { contact, text: "Hi", ai_generated: false });
  assert.equal(last(ana).text, "Hi"); assert.deepEqual([thief.shown, thief.open()], [[], []]); assert.equal(bo.open()[0].address, ana.address);
});

test("both people move at the same time, whatever the order in which the statements arrive", () => {
  const Z = "https://delta.example", contact = "K".repeat(22), DAYS = 24 * 3600;
  for (let seed = 1; seed <= 400; seed++) {
    let n = seed; const roll = most => (n = (n * 48271) % 2147483647) % most; let at = 1798700000;
    const make = (address, issuer) => ({ p: createPerson({ address, issuer }), read: 0 }), people = [make("ana@alpha.example", A), make("bo@beta.example", B), make("ana@gamma.example", G), make("bo@delta.example", Z)], [ana, bo, ana2, bo2] = people.map(x => x.p), way = [];
    const collect = () => { for (const q of people) while (q.read < q.p.sent.length) { const { contact: c, to, ...rest } = q.p.sent[q.read++]; way.push({ contact: c, in: { ...rest, to, from: q.p.address, iss: q.p.issuer } }); } };
    const arrive = one => { at += 60; const [e] = way.splice(one ? roll(way.length) : 0, 1); people.find(q => q.p.address === e.in.to)?.p.event({ at, ...e }); collect(); };
    ana.event({ person: "knock", at, to: bo.address, to_issuer: B, contact, reason: "work" }); collect(); arrive(); bo.event({ person: "accept", at, contact }); collect(); arrive();
    // Each file is as old as its person's leaving; everything else comes in any order.
    const plan = (old, next) => { let file; return [() => { file = { old_address: old.address, new_address: next.address, new_issuer: next.issuer, contacts: old.open() }; old.event({ person: "leave", at, new_address: next.address, new_issuer: next.issuer }); }, () => next.event({ person: "arrive", at, file })]; };
    const taps = [plan(ana, ana2), plan(bo, bo2)];
    while (way.length || taps.some(t => t.length)) { const ready = taps.filter(t => t.length); if (ready.length && (!way.length || roll(3) === 0)) { at += 1 + roll(3 * DAYS); ready[roll(ready.length)].shift()(); collect(); } else arrive(true); }
    assert.deepEqual([ana2.open(), bo2.open()], [[{ contact, address: bo2.address, issuer: Z }], [{ contact, address: ana2.address, issuer: G }]], `seed ${seed}`);
  }
});
