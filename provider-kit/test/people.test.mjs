// Proposal 0015, people: the vectors over the kit's own code, and independent providers that talk over HTTP on this
// machine: each has its own store, keys, domain and server, and knows of the others only what they publish and send.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { validate } from "../../conformance/lib/validate.mjs";
import { createKeyRing, createMemoryStore, createProvider } from "../src/index.mjs";
import { decodeJwt, random, sha256, verifiedBy } from "../src/jose.mjs";
import { newKey, rotate } from "../src/keys.mjs";
import { readAnswer, writeBody, writeToken, HEADERS } from "../src/people-token.mjs";
import { createCard, readInbox } from "../src/people-find.mjs";
import { newBook, openContacts, step } from "../src/people-contacts.mjs";

const root = new URL("../../", import.meta.url), HOUR = 3600, DAY = 24 * HOUR;
const fits = (name, v) => assert.deepEqual(validate(JSON.parse(readFileSync(new URL(`drafts/v0.3/schemas/${name}.schema.json`, root), "utf8")), v), [], name);

test("the kit agrees with every vector of 0015, through the runner that anybody uses", () => {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL("conformance/module-vectors.mjs", root)), "--module", "0015", "--", process.execPath, fileURLToPath(new URL("people-adapter.mjs", import.meta.url))], { encoding: "utf8", maxBuffer: 1 << 26 });
  assert.equal(run.status, 0, run.stdout.split("\n").filter(l => !l.startsWith("PASS")).join("\n") + run.stderr); assert.match(run.stdout, /(\d+) of \1 cases agree/);
});

/** Several providers, each on a port of its own. The clock is shared, because it is the world's. */
async function world(t, names) {
  let clock = 0; const now = () => Date.now() + clock, origins = {}, hosts = {}, all = {}, own = {};
  for (const n of names) {
    const issuer = `https://${n}.example`, server = createServer(), log = []; await new Promise(go => server.listen(0, "127.0.0.1", go)); origins[issuer] = `http://127.0.0.1:${server.address().port}`;
    Object.assign(all, { [n]: { issuer, server, log, down: false, people: {}, events: [], reports: [], errors: [], ring: { keys: [newKey()], endorsements: [] } } });
  }
  /** A host that belongs to a person: a small file and nothing else. */
  const ownDomain = async (host, issuer) => { own[host] = issuer; if (hosts[host]) return; const s = createServer((q, r) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ issuer: own[host] })); }); await new Promise(go => s.listen(0, "127.0.0.1", go)); hosts[host] = s; origins[`https://${host}`] = `http://127.0.0.1:${s.address().port}`; };
  for (const p of Object.values(all)) {
    const agents = [], store = createMemoryStore({ now }); p.store = store; p.agents = agents;
    p.make = () => { p.kit = createProvider({ issuer: p.issuer, name: p.issuer, store, keys: createKeyRing(p.ring, { now }), pairwiseSecret: random(), registrableDomain: h => h.split(".").slice(-2).join("."), now, development: true, local: { origins }, experimental: { people: true },
      people: { onEvent: e => { p.events.push(e); }, onReport: r => { p.reports.push(r); }, limits: p.limits, refused: iss => p.refuses === iss }, domainProven: () => true, onError: e => p.errors.push(e.message),
      agents: { byHandle: async h => agents.find(a => a.handle === h) ?? null, byId: async id => agents.find(a => a.id === id) ?? null, ofOwner: async o => agents.filter(a => a.ownerId === o) },
      auth: { owner: async () => null, signInUrl: () => "/login", passkeys: async () => [] } }); };
    p.make();
    p.server.on("request", (q, r) => { if (p.down) return q.socket.destroy(); const end = r.end.bind(r); r.end = (...a) => { p.log.push({ method: q.method, url: q.url, status: r.statusCode, headers: q.headers, answer: a[0]?.toString() }); return end(...a); }; p.kit.node(q, r, () => r.writeHead(404).end()); });
    /** Somebody with an account here. What they tap is what is called. */
    p.join = (handle, id = handle) => { agents.push({ id, ownerId: `owner-${id}`, handle }); const me = { id, handle, at: p, get api() { return p.kit.people; }, heard: () => p.events.filter(e => e.person === id), last: () => me.heard().filter(e => e.what !== "sending").at(-1),
      async knock(to, reason = "work") { const d = await me.api.prepareKnock(id, { to, reason }); await me.api.approve(id, d.approval); await settle(); return d; },
      async say(text, contact) { contact ??= (await me.open())[0]?.contact; const d = await me.api.prepareMessage(id, { contact, text, aiGenerated: false }); await me.api.approve(id, d.approval, { verified: d.needs_passkey }); await settle(); return d; },
      async accept(i = 0) { const k = (await me.api.knocks(id))[i]; await me.api.accept(id, k.knock); await settle(); return k; }, open: async () => (await me.api.contacts(id)).filter(c => c.state === "open") }; return me; };
  }
  /** Time does not pass; what is due is done until nothing is. */
  async function settle() { for (let quiet = 0; quiet < 2;) { let n = 0; for (const p of Object.values(all)) if (!p.down) n += await p.kit.people.tick(); await new Promise(go => setTimeout(go, 5)); quiet = n ? 0 : quiet + 1; } }
  const pass = async s => { clock += s * 1000; await settle(); };
  t.after(() => { for (const s of [...Object.values(all).map(p => p.server), ...Object.values(hosts)]) { s.closeAllConnections(); s.close(); } });
  return { ...all, settle, pass, now: () => Math.floor(now() / 1000), ownDomain, origins, sent: p => p.log.filter(l => l.url === "/people/inbox") };
}

test("two people at two providers: knock, accept, write both ways, block, unblock, end", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example");
  await assert.rejects(ana.api.prepareMessage(ana.id, { contact: "x", text: "Hi", aiGenerated: false }), /no such contact/);
  const d = await ana.knock("@Bo@Beta.example"); assert.deepEqual(d.show, { to: "bo@beta.example", provider: "beta.example", reason: "work" });
  // Bo sees who asks and nothing that Ana wrote. Nothing goes back, and a day later nothing did.
  const k = bo.last(); assert.deepEqual([k.what, k.from, k.provider, k.reason, k.known_contact], ["knock", "ana@alpha.example", "alpha.example", "work", false]);
  await w.pass(DAY); assert.equal(w.sent(w.alpha).length, 0); assert.deepEqual([await ana.open(), await bo.open()], [[], []]);
  await bo.accept(); assert.equal(ana.last().what, "contact"); assert.deepEqual((await ana.open()).map(c => c.address), ["bo@beta.example"]);
  await ana.say("Are you coming on Friday?"); assert.equal(bo.last().text, "Are you coming on Friday?"); assert.equal(bo.last().ai_generated, false);
  const [there] = await bo.open(), first = bo.last().message, r = await bo.api.prepareMessage(bo.id, { contact: there.contact, text: "Yes, at eight", aiGenerated: true, inReplyTo: first });
  await bo.api.approve(bo.id, r.approval); await w.settle(); const got = ana.last(); assert.deepEqual([got.text, got.ai_generated], ["Yes, at eight", true]);
  const mine = await ana.api.messages(ana.id, got.contact); assert.equal(got.in_reply_to, mine.find(m => m.mine).message); assert.equal(mine.find(m => m.mine).status, "received");
  // What the peer chose as an identifier is seen by nobody here.
  const wire = JSON.stringify(w.sent(w.beta).map(l => l.answer)), local = JSON.stringify([bo.heard(), await bo.open(), await bo.api.messages(bo.id, there.contact)]); for (const [, id] of wire.matchAll(/"received\\+":\\+"([\w-]+)/g)) assert.ok(!local.includes(id));
  // The proof can be checked by a third party, and the documents have the shape of the schemas.
  const proof = await bo.api.proof(bo.id, first, there.contact), claims = decodeJwt(proof.token).claims; assert.ok(verifiedBy(proof.token, [proof.key])); assert.equal(claims.body_sha256, sha256(proof.body)); fits("people-token", { header: decodeJwt(proof.token).header, claims }); fits("people-request", JSON.parse(proof.body));
  const at = w.origins[w.beta.issuer], card = await (await fetch(`${at}/people/agent-card.json`)).json(), jwt = decodeJwt(card.capabilities.extensions[0].params.inbox_proof); fits("people-card", card); fits("people-inbox", { header: jwt.header, claims: jwt.claims });
  fits("people-host", await (await fetch(`${at}/.well-known/agent-client/people.json`)).json()); fits("people-answer", JSON.parse(w.sent(w.beta).at(-1).answer));
  // Bo blocks: Ana's side gets the same answer as always, and Bo hears nothing.
  await bo.api.block(bo.id, { contact: there.contact }); const before = bo.heard().length, answers = w.sent(w.beta).length; await ana.say("Hello?"); assert.equal(bo.heard().length, before); assert.equal(w.sent(w.beta).length, answers + 1); assert.equal(ana.heard().at(-1).outcome, "received");
  await assert.rejects(bo.say("no", there.contact), /changed/);
  await bo.api.unblock(bo.id, { address: "ana.alpha.example" }); await ana.say("And now?"); assert.equal(bo.last().text, "And now?");
  await bo.api.end(bo.id, there.contact); await w.settle(); assert.equal(ana.last().what, "ended"); await assert.rejects(ana.say("Hey", got.contact), /no such contact/);
  await assert.rejects(ana.knock("bo@beta.example"), /last 30 days/); assert.deepEqual([w.alpha.errors, w.beta.errors], [[], []]);
});

test("Ana goes to a third provider and keeps her contact; only one side saying it moves nothing", async t => {
  const w = await world(t, ["alpha", "beta", "gamma"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"), next = w.gamma.join("ana@gamma.example"), eve = w.alpha.join("eve@alpha.example"), eva = w.gamma.join("eva@gamma.example");
  await ana.knock(bo.handle); await bo.accept(); await eve.knock(ana.handle); await ana.accept(); await ana.api.block(ana.id, { address: eve.handle });
  await assert.rejects(ana.api.leave(ana.id, { newAddress: next.handle, newIssuer: w.gamma.issuer }), /passkey/);
  const { files: [file] } = await ana.api.leave(ana.id, { newAddress: next.handle, newIssuer: w.gamma.issuer, verified: true }); fits("contacts-export", decodeJwt(file).claims); assert.deepEqual(decodeJwt(file).claims.blocked, [eve.handle]); assert.equal(decodeJwt(file).claims.contacts.length, 1);
  await w.settle(); await bo.say("Still there?"); assert.equal(ana.last().text, "Still there?"); // only the old provider has spoken
  await assert.rejects(eva.api.arrive(eva.id, file), /not from your old provider/); await next.api.arrive(next.id, file); assert.equal((await next.api.contacts(next.id))[0].state, "waiting"); await assert.rejects(next.say("Hi", (await next.api.contacts(next.id))[0].contact), /no such contact/);
  await w.settle(); assert.deepEqual([bo.last().what, bo.last().address], ["moved", next.handle]); assert.deepEqual((await bo.open()).map(c => [c.address, c.provider]), [[next.handle, "gamma.example"]]); assert.equal(next.last().what, "contact");
  await bo.say("Welcome"); assert.equal(next.last().text, "Welcome"); await next.say("Thanks"); assert.equal(bo.last().text, "Thanks"); assert.equal(bo.last().from, next.handle);
  assert.ok(!JSON.stringify([eve.heard(), w.alpha.log]).includes("ana@gamma.example"), "whom she blocked is not told where she went");
  assert.deepEqual([w.alpha.errors, w.beta.errors, w.gamma.errors], [[], [], []]);
});

test("an own domain changes provider, and a new owner of it alone gets nothing", async t => {
  const w = await world(t, ["alpha", "beta", "gamma"]); await w.ownDomain("ana.test", w.alpha.issuer); await w.ownDomain("cy.test", w.alpha.issuer);
  const ana = w.alpha.join("me@ana.test"), bo = w.beta.join("bo@beta.example"), cy = w.alpha.join("me@cy.test"), thief = w.gamma.join("me@cy.test", "thief"), next = w.gamma.join("me@ana.test", "ana2");
  await ana.knock(bo.handle); await bo.accept(); const { files: [file] } = await ana.api.leave(ana.id, { newAddress: ana.handle, newIssuer: w.gamma.issuer, verified: true }); await w.settle(); assert.equal(ana.last().what, "change_domain");
  await next.api.arrive(next.id, file); await w.settle(); assert.equal((await next.open()).length, 0, "the domain does not name the new provider yet");
  await w.ownDomain("ana.test", w.gamma.issuer); await w.pass(HOUR + 60); assert.equal((await next.open()).length, 1); await bo.say("Hi"); assert.equal(next.last().text, "Hi");
  await cy.knock(bo.handle); await bo.accept(); const contact = (await bo.open()).find(c => c.address === cy.handle).contact; await w.ownDomain("cy.test", w.gamma.issuer); await w.pass(HOUR);
  await bo.say("For Cy only", contact); assert.equal(thief.heard().length, 0); assert.equal(cy.last().what, "contact"); assert.equal((await bo.api.contacts(bo.id)).find(c => c.contact === contact).state, "suspended"); assert.equal(bo.heard().at(-1).outcome, "not_sent"); assert.ok(bo.heard().some(e => e.what === "suspended"));
  await w.ownDomain("cy.test", w.alpha.issuer); await w.pass(2 * HOUR); assert.equal((await bo.open()).length, 2, "it goes on when all checks are good again"); assert.equal(cy.last().what, "contact", "and what was approved before is not sent");
});

test("a provider that is down for a day: the same bytes again, once for the person; new keys are followed, others are not", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"); w.origins["https://bo.beta.example"] = w.origins[w.beta.issuer]; await ana.knock("bo.beta.example"); await bo.accept(); assert.equal((await ana.open())[0].address, "bo.beta.example");
  w.beta.down = true; await ana.say("One"); await w.pass(20 * HOUR); assert.notEqual(bo.last().what, "message"); w.beta.down = false; await w.pass(8 * HOUR); assert.equal(bo.last().text, "One"); assert.equal(bo.heard().filter(e => e.what === "message").length, 1);
  w.alpha.ring = await rotate(w.alpha.ring, w.alpha.issuer, { now: () => w.now() * 1000 }); w.alpha.make(); await w.pass(3 * HOUR); await ana.say("Two"); assert.equal(bo.last().text, "Two"); await bo.say("Three"); assert.equal(ana.last().text, "Three");
  // Somebody has the domain now, and none of the old keys.
  w.alpha.ring = { keys: [newKey()], endorsements: [] }; w.alpha.make(); await w.pass(2 * HOUR); await ana.say("Trust me"); assert.equal(bo.last().what, "suspended"); await assert.rejects(bo.say("x"), /no such contact/); assert.ok(!JSON.stringify(bo.heard()).includes("Trust me"));
});

test("a hostile provider: who does not exist, whose address, what was used, and what is no request", async t => {
  const w = await world(t, ["alpha", "beta", "gamma"]), bo = w.beta.join("bo@beta.example"), signer = createKeyRing(w.alpha.ring).current(), url = w.origins[w.beta.issuer] + "/people/inbox", inbox = `${w.beta.issuer}/people/inbox`;
  const post = async (x, { token, headers = {}, ...claims } = {}) => { const body = typeof x === "string" ? x : writeBody({ messageId: random(18), contact: random(16), kind: "knock", from: "ana@alpha.example", to: "bo@beta.example", reason: "work", ...x }); token ??= await writeToken(signer, { issuer: w.alpha.issuer, to: w.beta.issuer, inbox, body, now: w.now(), ...claims });
    const r = await fetch(url, { method: "POST", headers: { ...HEADERS, authorization: `Bearer ${token}`, ...headers }, body }), text = await r.text(); await w.settle(); return { status: r.status, body: text ? JSON.parse(text) : null, sent: body, token }; };
  const shape = r => { const b = structuredClone(r.body); b.result.message.messageId = b.result.message.contextId = b.result.message.parts[0].data.received = "x"; return [r.status, b]; }, code = r => [r.status, r.body.error.code, r.body.error.data?.[0].reason];
  const good = await post({}); assert.equal(good.status, 200); assert.equal(bo.heard().length, 1); assert.deepEqual(shape(await post({ to: "nobody@beta.example" })), shape(good)); assert.deepEqual(shape(await post({ to: "x@other.example" })), shape(good));
  assert.equal((await post(good.sent, { token: good.token })).status, 401); assert.deepEqual((await post(good.sent)).body, good.body); assert.equal(bo.heard().length, 1);
  assert.deepEqual(code(await post(good.sent.replace("work", "other"))), [200, -32602, "MESSAGE_ID_REUSED"]); assert.deepEqual(code(await post({ from: "eva@gamma.example" })), [200, -32602, "SENDER_NOT_YOURS"]); assert.deepEqual(code(await post({ from: "bo2@beta.example" })), [200, -32602, "SENDER_NOT_YOURS"]);
  assert.deepEqual(code(await post("{")), [200, -32700, undefined]); assert.equal((await post({}, { inbox: `${inbox}2` })).status, 401); assert.equal((await post({}, { headers: { "content-type": "text/plain" } })).status, 415); assert.equal((await post(" ".repeat(70_000))).status, 413);
  assert.equal((await post({}, { issuer: "https://nowhere.example" })).status, 503); w.beta.refuses = w.alpha.issuer; assert.equal((await post({})).status, 403); w.beta.refuses = undefined;
  assert.equal((await post({ kind: "message", contact: random(16), reason: undefined, text: "No contact", ai_generated: false })).status, 200); assert.equal(bo.heard().length, 1); assert.deepEqual(await bo.open(), []);
});

test("an approval works once, for its person, for exactly what was shown; money and codes need the passkey", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), al = w.alpha.join("al@alpha.example"), bo = w.beta.join("bo@beta.example"), d = await ana.api.prepareKnock(ana.id, { to: bo.handle, reason: "introduced" });
  await w.settle(); assert.equal(bo.heard().length, 0, "an agent may prepare a knock; nothing is sent"); await assert.rejects(al.api.approve(al.id, d.approval), /too old/);
  const twice = await Promise.allSettled([ana.api.approve(ana.id, d.approval), ana.api.approve(ana.id, d.approval)]); assert.equal(twice.filter(x => x.status === "fulfilled").length, 1); await w.settle(); assert.equal(bo.heard().length, 1); await bo.accept();
  const [{ contact }] = await ana.open(), m = await ana.api.prepareMessage(ana.id, { contact, text: "The code is 445566", aiGenerated: false }); assert.equal(m.needs_passkey, true); await assert.rejects(ana.api.approve(ana.id, m.approval), /passkey/); await ana.api.approve(ana.id, m.approval, { verified: true }); await w.settle(); assert.equal(bo.last().care, true);
  // A report says what the other provider will learn, and goes to a person there.
  const p = await bo.api.prepareReport(bo.id, { contact: bo.last().contact, category: "fraud", messages: [bo.last().message] }); assert.deepEqual(p.show, { to_provider: "alpha.example", reported: ana.handle, your_address: bo.handle, category: "fraud", messages: 1 }); await bo.api.approve(bo.id, p.approval); await w.settle();
  assert.equal(w.alpha.reports.length, 1); assert.deepEqual([w.alpha.reports[0].about, w.alpha.reports[0].by, w.alpha.reports[0].messages.length], [ana.id, bo.handle, 1]); assert.ok(!ana.heard().some(e => JSON.stringify(e).includes("fraud")));
  // The account is closed: the other side hears that it ended, and the texts are gone here.
  await w.alpha.kit.eraseOwner("owner-ana@alpha.example"); await w.settle(); assert.equal(bo.last().what, "ended"); assert.ok(!(await w.alpha.store.list("people-thread", ana.id)).length);
});

test("both move at the same time: whatever the order in which it arrives, the new addresses have the contact, once", () => {
  const contact = "K".repeat(22), is = (n, address, issuer) => ({ n, book: newBook(address, issuer), address, issuer });
  for (let seed = 1; seed <= 500; seed++) {
    let r = seed; const roll = most => (r = (r * 48271) % 2147483647) % most; let at = 1798700000; const A = "https://a.example", B = "https://b.example", C = "https://c.example", D = "https://d.example";
    const all = [is(0, "ana@a.example", A), is(1, "bo@b.example", B), is(2, "ana@c.example", C), is(3, "bo@d.example", D)], [ana, bo, ana2, bo2] = all, way = [];
    const act = (p, e) => { for (const { wire, contact: c, to, ...x } of step(p.book, { at, ...e }).sent) way.push({ contact: c, in: { ...x, from: wire.from, to, iss: p.issuer } }); }, carry = i => { at += 60; const [e] = way.splice(i, 1); act(all.find(p => p.address === e.in.to), e); };
    act(ana, { person: "knock", contact, to: bo.address, to_issuer: B, reason: "work" }); carry(0); act(bo, { person: "accept", contact }); carry(0);
    const plan = (old, next) => { let file; return [() => { file = { old_address: old.address, new_address: next.address, new_issuer: next.issuer, contacts: openContacts(old.book) }; act(old, { person: "leave", new_address: next.address, new_issuer: next.issuer }); }, () => act(next, { person: "arrive", file })]; };
    const taps = [plan(ana, ana2), plan(bo, bo2)];
    while (way.length || taps.some(x => x.length)) { const ready = taps.filter(x => x.length); if (ready.length && (!way.length || !roll(3))) { at += roll(2 * DAY); ready[roll(ready.length)].shift()(); } else carry(roll(way.length)); }
    // What was said to nobody yet is said again the day after.
    for (let d = 0; d < 3; d++) { at += DAY + 1; for (const p of [ana2, bo2]) act(p, {}); while (way.length) carry(0); }
    assert.deepEqual([openContacts(ana2.book), openContacts(bo2.book)], [[{ contact, address: bo2.address, issuer: D }], [{ contact, address: ana2.address, issuer: C }]], `seed ${seed}`);
  }
});

test("a flood of strangers gets 429, fills no more than its share, and does not cut an open contact", async t => {
  const w = await world(t, ["alpha", "beta", "gamma"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"); w.beta.limits = { freshKnocks: 14, fresh: 5, allFresh: 25 }; w.beta.make(); await ana.knock(bo.handle); await bo.accept();
  const signer = createKeyRing(w.gamma.ring).current(), inbox = `${w.beta.issuer}/people/inbox`, statuses = [];
  for (let i = 0; i < 22; i++) { const body = writeBody({ messageId: random(18), contact: random(16), kind: "knock", from: `n${i}@gamma.example`, to: bo.handle, reason: "other" }); statuses.push((await fetch(w.origins[w.beta.issuer] + "/people/inbox", { method: "POST", headers: { ...HEADERS, authorization: `Bearer ${await writeToken(signer, { issuer: w.gamma.issuer, to: w.beta.issuer, inbox, body, now: w.now() })}` }, body })).status); }
  await w.settle(); assert.deepEqual([...new Set(statuses)], [200, 429]); assert.equal(statuses.filter(x => x === 200).length, 14); assert.equal((await bo.api.knocks(bo.id)).length, 10); assert.equal(bo.heard().filter(e => e.what === "knocks_dropped").length, 1);
  await ana.say("Still here"); assert.equal(bo.last().text, "Still here"); await ana.say("<b>x</b> https://evil.example"); const file = await w.beta.kit.exportOwner("owner-bo@beta.example"); assert.equal(file.people[0].contacts[0].messages.length, 2);
});

test("without the option nothing of it exists", async () => {
  const options = { issuer: "https://alpha.example", name: "A", store: createMemoryStore(), keys: createKeyRing({ keys: [newKey()] }), pairwiseSecret: random(), registrableDomain: h => h, development: true, agents: { byHandle: async () => null, byId: async () => null, ofOwner: async () => [] }, auth: { owner: async () => null, signInUrl: () => "/", passkeys: async () => [] } }, kit = createProvider(options);
  assert.equal(kit.people, undefined); assert.equal(kit.metadata().agent_people_card_url, undefined); for (const p of ["/.well-known/agent-client/people.json", "/people/agent-card.json", "/people/inbox"]) assert.equal(await kit.fetch(new Request(options.issuer + p)), null, p);
  assert.throws(() => createProvider({ ...options, people: {} }), /only with experimental.people/); assert.throws(() => createProvider({ ...options, experimental: { people: true } }), /onReport/)
});

/** A provider that says whatever it likes: requests by hand, signed with the real keys of `from`. */
const hostile = (w, by, to) => async (x, { signer = createKeyRing(by.ring).current(), at = w.now(), issuer = by.issuer } = {}) => {
  const inbox = `${to.issuer}/people/inbox`, body = writeBody({ messageId: random(18), contact: random(16), ...x });
  const r = await fetch(w.origins[to.issuer] + "/people/inbox", { method: "POST", headers: { ...HEADERS, authorization: `Bearer ${await writeToken(signer, { issuer, to: to.issuer, inbox, body, now: at })}` }, body }), text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null }; };
const wireId = (w, p) => JSON.parse(w.sent(p).findLast(l => l.answer).answer).result.message.contextId;

test("a peer that takes an identifier of ours for its message: the text is kept, with its proof, and can be reported", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"); await ana.knock(bo.handle); await bo.accept(); await ana.say("Hi");
  const contact = wireId(w, w.beta), mine = JSON.parse(w.sent(w.beta).at(-1).answer).result.message.parts[0].data.received, post = hostile(w, w.beta, w.alpha);
  assert.equal((await post({ messageId: mine, contact, kind: "message", from: bo.handle, to: ana.handle, text: "I will hurt you", ai_generated: false })).status, 200); await w.settle();
  const got = ana.last(); assert.equal(got.text, "I will hurt you"); const rows = await ana.api.messages(ana.id, got.contact); assert.ok(rows.some(m => m.text === "I will hurt you" && !m.mine), "it is kept"); assert.ok(await ana.api.proof(ana.id, got.message, got.contact), "with its proof");
  assert.equal((await ana.api.prepareReport(ana.id, { contact: got.contact, category: "threat", messages: [got.message] })).show.messages, 1);
});
test("an identifier that is used again after 8 days: nobody is shown a text that differs from the one kept", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"); await ana.knock(bo.handle); await bo.accept();
  const contact = wireId(w, w.alpha), post = hostile(w, w.beta, w.alpha), m = { messageId: random(18), contact, kind: "message", from: bo.handle, to: ana.handle, ai_generated: false };
  await post({ ...m, text: "Nice weather" }); await w.settle(); await w.pass(9 * DAY); const n = ana.heard().length; await post({ ...m, text: "Give me money or else" }); await w.settle();
  const shown = ana.heard().slice(n).filter(e => e.what === "message"); for (const e of shown) assert.equal(JSON.parse((await ana.api.proof(ana.id, e.message, e.contact)).body).params.message.parts[0].text, e.text);
});
test("knocks that are taken back at once do not fill the book", async t => {
  const w = await world(t, ["alpha", "beta"]), bo = w.beta.join("bo@beta.example"), post = hostile(w, w.alpha, w.beta);
  for (let i = 0; i < 400; i++) { const contact = random(16), k = { contact, from: `n${i}@alpha.example`, to: bo.handle }; const r = await post({ ...k, kind: "knock", reason: "work" }); if (r.status !== 200) { await w.pass(DAY + HOUR); continue; } await post({ ...k, kind: "end" }); if (i % 50 === 0) await w.settle(); } await w.settle();
  const { book } = (await w.beta.store.get("people-book", bo.id)).value; assert.ok(Object.keys(book.knocks).length <= 200);
});
test("a new owner of a domain knocks: the person hears that the keys changed", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"); await ana.knock(bo.handle); await bo.accept();
  w.alpha.ring = { keys: [newKey()], endorsements: [] }; w.alpha.make(); await w.pass(27 * DAY); const r = await hostile(w, w.alpha, w.beta)({ kind: "knock", reason: "we_know_each_other", from: ana.handle, to: bo.handle }); assert.equal(r.status, 200); await w.settle();
 assert.equal(bo.last().what, "knock"); assert.equal(bo.last().new_keys, true);
});
test("keys on the host of somebody else count for that host", async t => {
  const w = await world(t, ["beta"]); let hits = 0; const serve = async f => { const s = createServer((q, r) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(f(q))); }); await new Promise(g => s.listen(0, "127.0.0.1", g)); t.after(() => { s.closeAllConnections(); s.close(); }); return `http://127.0.0.1:${s.address().port}`; };
  w.origins["https://victim.test"] = await serve(() => { hits++; return { keys: [] }; }); const key = createKeyRing({ keys: [newKey()] }).current(), post = hostile(w, w.beta, w.beta);
  for (let i = 0; i < 45; i++) { const issuer = `https://e${i}.test`; w.origins[issuer] = await serve(() => ({ issuer, jwks_uri: `https://victim.test/${i}` })); }
  for (let i = 0; i < 45; i++) await post({ kind: "knock", reason: "work", from: `x@e${i}.test`, to: "bo@beta.example" }, { signer: key, issuer: `https://e${i}.test` });
  assert.ok(hits > 0); assert.ok(hits <= 30, `${hits} requests in an hour to a host that has nothing to do with it`);
});
test("forged tokens with invented issuers leave no record each once the total is used up", async t => {
  const w = await world(t, ["beta"]), names = new Set(), c = w.beta.store.count; w.beta.store.count = (n, ms) => { names.add(n); return c(n, ms); }; w.beta.limits = { inTotal: 50 }; w.beta.make(); const key = createKeyRing({ keys: [newKey()] }).current(), post = hostile(w, w.beta, w.beta);
  for (let i = 0; i < 300; i++) await post({ kind: "knock", reason: "work", from: `x@e${i}.test`, to: "bo@beta.example" }, { signer: key, issuer: `https://e${i}.test` });
 assert.ok(names.size < 120);
});
test("invented ports do not use up the counter of the domain itself", async t => {
  const w = await world(t, ["alpha", "beta"]), key = createKeyRing({ keys: [newKey()] }).current(), post = hostile(w, w.alpha, w.beta), k = { kind: "knock", reason: "work", from: "ana@alpha.example", to: "bo@beta.example" };
  for (let i = 0; i < 40; i++) await post(k, { signer: key, issuer: `https://alpha.example:${2000 + i}` });
  assert.equal((await post(k)).status, 200);
});
test("a peer that repeats its move without end uses up neither the moves of the day nor the book", async t => {
  const id = "K".repeat(22), other = "L".repeat(22), A = "https://a.example", B = "https://b.example", C = "https://c.example", D = "https://d.example", book = newBook("ana@a.example", A); let at = 1798700000;
  for (const [i, address] of [[id, "eve@b.example"], [other, "bo@b.example"]]) { step(book, { at, person: "knock", contact: i, to: address, to_issuer: B, reason: "work" }); step(book, { at, contact: i, in: { kind: "accept", from: address, to: book.address, iss: B } }); }
  at += 60; step(book, { at, person: "leave", new_address: "ana@c.example", new_issuer: C }); const m = { kind: "moved", to: book.address, old_address: "eve@b.example", new_address: "eve@d.example", new_issuer: D }; let sent = 0;
  for (let i = 0; i < 3000; i++) { at++; sent += step(book, { at, contact: id, in: { ...m, from: "eve@b.example", iss: B } }).sent.length; sent += step(book, { at, contact: id, in: { ...m, from: "eve@d.example", iss: D } }).sent.length; }
 assert.ok(sent < 20 && (book.moves?.length ?? 0) < 20);
});
test("a block also stops the move that waits for the place where the peer went", async t => {
  const w = await world(t, ["alpha", "beta", "gamma", "delta"]), ana = w.alpha.join("ana@alpha.example"), eve = w.beta.join("eve@beta.example"); await ana.knock(eve.handle); await eve.accept(); const contact = wireId(w, w.beta); w.delta.down = true;
  await ana.api.leave(ana.id, { newAddress: "ana@gamma.example", newIssuer: w.gamma.issuer, verified: true });
  await hostile(w, w.beta, w.alpha)({ contact, kind: "moved", from: eve.handle, to: ana.handle, old_address: eve.handle, new_address: "eve@delta.example", new_issuer: w.delta.issuer }); await w.settle();
  await ana.api.block(ana.id, { address: eve.handle }); w.delta.down = false; await w.pass(HOUR); assert.equal(w.sent(w.delta).length, 0);
});
test("an accept of the address before does not pin the keys of the provider before", () => {
  const id = "K".repeat(22), book = newBook("ana@c.example", "https://c.example"), at = 1798700000, B = "https://b.example", D = "https://d.example", to = book.address;
  step(book, { at, person: "arrive", file: { old_address: "ana@a.example", new_address: to, new_issuer: "https://c.example", contacts: [{ contact: id, address: "bo@b.example", issuer: B }] } });
  const m = { kind: "moved", to, old_address: "bo@b.example", new_address: "bo@d.example", new_issuer: D }; step(book, { at, contact: id, in: { ...m, from: "bo@b.example", iss: B, keys: ["kB"] } }); step(book, { at, contact: id, in: { ...m, from: "bo@d.example", iss: D, keys: ["kD"] } });
  step(book, { at, contact: id, in: { kind: "accept", from: "bo@b.example", to, iss: B, keys: ["kB"] } }); assert.equal(book.contacts[id].state, "open"); assert.deepEqual(book.contacts[id].keys, ["kD"]);
});
test("more than 500 waiting for one person are taken in their order", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"), d = await ana.api.prepareKnock(ana.id, { to: bo.handle, reason: "work" }); await ana.api.approve(ana.id, d.approval); await w.settle();
  const contact = wireId(w, w.beta), post = hostile(w, w.beta, w.alpha), k = { contact, from: bo.handle, to: ana.handle }; await w.alpha.store.create("people-lane", ana.handle, {}, { expiresAt: w.now() * 1000 + 100_000 });
  await post({ ...k, kind: "accept" }); for (let i = 0; i < 510; i++) await post({ kind: "end", from: bo.handle, to: ana.handle }); await post({ ...k, kind: "message", text: "First words", ai_generated: false });
  await w.pass(200); assert.ok(ana.heard().some(e => e.text === "First words"));
});
test("races: approve, accept, and the same request many times at once", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"), ds = await Promise.all(Array.from({ length: 6 }, () => ana.api.prepareKnock(ana.id, { to: bo.handle, reason: "work" })));
  const r = await Promise.allSettled(ds.flatMap(d => [ana.api.approve(ana.id, d.approval), ana.api.approve(ana.id, d.approval)])); assert.equal(r.filter(x => x.status === "fulfilled").length, 1); await w.settle(); assert.equal(bo.heard().length, 1);
  const [k] = await bo.api.knocks(bo.id), a = await Promise.allSettled(Array.from({ length: 8 }, () => bo.api.accept(bo.id, k.knock))); assert.equal(a.filter(x => x.status === "fulfilled").length, 1); await w.settle(); assert.equal((await ana.open()).length, 1);
  const contact = wireId(w, w.alpha), post = hostile(w, w.beta, w.alpha), messageId = random(18), many = await Promise.all(Array.from({ length: 30 }, () => post({ messageId, contact, kind: "message", from: bo.handle, to: ana.handle, text: "Once", ai_generated: false }))); await w.settle();
  assert.equal(new Set(many.map(x => JSON.stringify(x.body))).size, 1); assert.equal(ana.heard().filter(e => e.text === "Once").length, 1);
  const c = (await ana.open())[0].contact, m = await ana.api.prepareMessage(ana.id, { contact: c, text: "Bye", aiGenerated: false }); await bo.api.end(bo.id, (await bo.open())[0].contact); await w.settle(); await assert.rejects(ana.api.approve(ana.id, m.approval));
});
test("a stranger cannot make the kit fetch private addresses", async t => {
  const { createPeople } = await import(new URL("provider-kit/src/people.mjs", root)); const store = createMemoryStore(), ring = createKeyRing({ keys: [newKey()] }), errors = []; let hits = 0; const s = createServer((q, r) => { hits++; r.end("{}"); }); await new Promise(g => s.listen(0, "127.0.0.1", g)); t.after(() => s.close()); const port = s.address().port;
  const p = createPeople({ issuer: "https://beta.example", name: "B", store, keys: ring, agents: { byHandle: async () => null, byId: async () => ({ id: "a", handle: "a@beta.example" }) }, registrableDomain: h => h, onEvent() {}, onReport() {}, onError: e => errors.push(e.message) });
  for (const iss of [`https://127.0.0.1:${port}`, `https://localhost:${port}`, `https://[::1]:${port}`, `https://[::ffff:7f00:1]:${port}`, "https://169.254.169.254", `https://2130706433:${port}`, `http://127.0.0.1:${port}`, "file:///etc/passwd"]) { const body = writeBody({ messageId: random(18), contact: random(16), kind: "knock", reason: "work", from: "a@b.test", to: "a@beta.example" }); const r = await p.fetch(new Request("https://beta.example/people/inbox", { method: "POST", headers: { ...HEADERS, authorization: `Bearer ${await writeToken(ring.current(), { issuer: iss, to: "https://beta.example", inbox: "https://beta.example/people/inbox", body, now: Math.floor(Date.now() / 1000) })}` }, body })); assert.ok([401, 503].includes(r.status), iss + r.status); }
  assert.equal(hits, 0); assert.deepEqual(errors, []);
});
// Found in the test against a second implementation, 29 December 2026.
test("bytes that are not UTF-8 are no JSON: nothing is shown of which the proof kept would not be the proof", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"); await ana.knock(bo.handle); await bo.accept();
  const inbox = `${w.beta.issuer}/people/inbox`, body = Buffer.from(writeBody({ messageId: random(18), contact: wireId(w, w.alpha), kind: "message", from: ana.handle, to: bo.handle, text: "caf#", ai_generated: false })); body[body.indexOf("caf#") + 3] = 0xe9;
  const r = await fetch(w.origins[w.beta.issuer] + "/people/inbox", { method: "POST", headers: { ...HEADERS, authorization: `Bearer ${await writeToken(createKeyRing(w.alpha.ring).current(), { issuer: w.alpha.issuer, to: w.beta.issuer, inbox, body, now: w.now() })}` }, body }); await w.settle();
  assert.equal((await r.json()).error?.code, -32700); assert.ok(!bo.heard().some(e => e.what === "message"));
});
test("an error that section 12 does not list says nothing: the sender repeats", () => {
  const does = code => readAnswer({ messageId: "x", status: 200, contentType: "application/json", body: JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code, message: "" } }) }).does;
  assert.deepEqual([-32603, -32050, 1].map(does), ["repeat", "repeat", "repeat"]); assert.deepEqual([-32700, -32600, -32601, -32602, -32001, -32003, -32004, -32008, -32009].map(does), Array(9).fill("stop"));
});
test("a card with a tenant at its top is no card", async () => {
  const now = Date.now(), issuer = "https://a.example", card = await createCard({ issuer, name: "A", keys: createKeyRing({ keys: [newKey()] }), now: () => now })(); assert.ok(readInbox(card, issuer, Math.floor(now / 1000))); assert.equal(readInbox({ ...card, tenant: "bo" }, issuer, Math.floor(now / 1000)), null);
});
test("a knock that still waits to go is void once its person accepts the one of the other side", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"), d = await bo.api.prepareKnock(bo.id, { to: ana.handle, reason: "work" });
  w.alpha.down = true; await bo.api.approve(bo.id, d.approval); await w.settle(); w.alpha.down = false; await ana.knock(bo.handle); await bo.accept(); await w.pass(HOUR);
  assert.ok(!ana.heard().some(e => e.what === "knock")); await bo.say("Hi"); assert.equal(ana.last().text, "Hi"); await ana.say("Hello"); assert.equal(bo.last().text, "Hello");
});
// Second round of that test.
test("a knock is not sent if its person accepts the one of the other side while its address is being looked up", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"), d = await bo.api.prepareKnock(bo.id, { to: ana.handle, reason: "work" });
  w.alpha.down = true; await bo.api.approve(bo.id, d.approval); await w.settle(); w.alpha.down = false; await ana.knock(bo.handle); const [k] = await bo.api.knocks(bo.id), before = w.sent(w.alpha).length, { store } = w.beta, get = store.get; let done = false;
  store.get = async (kind, id) => { if (kind === "people-doc" && !done) { done = true; await bo.api.accept(bo.id, k.knock); } return get(kind, id); };
  await w.pass(HOUR); store.get = get; assert.ok(done); const kinds = w.sent(w.alpha).length - before; assert.equal(kinds, 1, "only the accept"); assert.ok(!ana.heard().some(e => e.what === "knock"));
});
test("a void knock that comes after the accept, and was signed before it, is dropped; one signed later is shown", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"), post = hostile(w, w.alpha, w.beta), late = { kind: "knock", from: ana.handle, to: bo.handle, reason: "work" };
  await bo.knock(ana.handle); await ana.accept(); assert.equal(bo.last().what, "contact"); assert.equal((await post(late, { at: w.now() - 20 })).status, 200); await w.settle(); assert.equal(bo.last().what, "contact"); assert.deepEqual(await bo.api.knocks(bo.id), []);
  await w.pass(HOUR); await post(late); await w.settle(); assert.equal(bo.last().what, "knock"); assert.equal(bo.last().known_contact, true);
});
test("the keys of a contact change between its new knock and the tap: nothing is accepted until the screen said so", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"); await ana.knock(bo.handle); await bo.accept(); await w.pass(31 * DAY);
  await ana.knock(bo.handle); const [k] = await bo.api.knocks(bo.id); assert.deepEqual([k.known_contact, k.new_keys], [true, false]); const old = (await bo.open())[0].contact;
  w.alpha.ring = { keys: [newKey()], endorsements: [] }; w.alpha.make(); await w.pass(2 * HOUR); await assert.rejects(bo.api.accept(bo.id, k.knock), /keys/); assert.notEqual((await bo.api.contacts(bo.id)).find(c => c.contact === old)?.state, undefined, "the contact was not replaced");
  const [again] = await bo.api.knocks(bo.id); assert.equal(again.new_keys, true); await bo.api.accept(bo.id, again.knock); assert.equal((await bo.open()).length, 1);
});
test("U+0000 is taken out before the person sees the text, and is a sign when it arrives; the proof keeps what was signed", async t => {
  const w = await world(t, ["alpha", "beta"]), ana = w.alpha.join("ana@alpha.example"), bo = w.beta.join("bo@beta.example"); await ana.knock(bo.handle); await bo.accept(); const [{ contact }] = await ana.open();
  const d = await ana.api.prepareMessage(ana.id, { contact, text: "One\0 two\n\tthree", aiGenerated: false }); assert.equal(d.show.text, "One two\n\tthree"); await ana.api.approve(ana.id, d.approval); await w.settle(); assert.equal(bo.last().text, "One two\n\tthree"); await assert.rejects(ana.api.prepareMessage(ana.id, { contact, text: "\0", aiGenerated: false }), /1 to 4,000/);
  await hostile(w, w.alpha, w.beta)({ contact: wireId(w, w.alpha), kind: "message", from: ana.handle, to: bo.handle, text: "a\0b\u0007", ai_generated: false }); await w.settle(); assert.equal(bo.last().text, "a\ufffdb\u0007"); assert.equal(JSON.parse((await bo.api.proof(bo.id, bo.last().message, bo.last().contact)).body).params.message.parts[0].text, "a\0b\u0007");
});
