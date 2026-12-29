// What the kit holds about a person, across the modules for 0.3: they can take all of it with them, and all of it goes when
// their account does, also when the module that wrote it was turned off since.
import test from "node:test";
import assert from "node:assert/strict";
import { createKeyRing, createMemoryStore, createProvider } from "../src/index.mjs";
import { random } from "../src/jose.mjs";
import { newKey } from "../src/keys.mjs";
import { LIST } from "../src/change.mjs";
import { passkey, unescape } from "./person.mjs";

const HOUR = 3600_000, ON = { people: true, data: true, providerChange: true }, SITE = "https://shop.example/.well-known/agent-client/client.json";
const TEXTS = { mine: "Shall we meet at the lighthouse?", theirs: "Yes, bring the red umbrella" };

/** Two providers in this process. store.rows() is everything that the store of one holds, as [kind, id, value, options]. */
function world() {
  let clock = 0; const now = () => Date.now() + clock, all = {};
  const shaped = async r => { const text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, headers: r.headers, text, json, size: Buffer.byteLength(text) }; };
  const up = async p => { await p.wait?.(); if (p.down) throw Object.assign(new Error("nobody answers"), { code: "ECONNREFUSED" }); return p; };
  const provider = (name, person) => {
    const issuer = `https://${name}.example`, rows = new Map(), s = createMemoryStore({ now }), key = passkey(), keys = createKeyRing({ keys: [newKey()], endorsements: [] }, { now }), secret = random(), p = { issuer, events: [], errors: [], id: `agent-${person}`, owner: `owner-${person}`, handle: `${person}@${name}.example` };
    p.store = { ...s, create: async (k, id, v, o) => { const done = await s.create(k, id, v, o); if (done) rows.set(`${k}\n${id}`, [k, id]); return done; } };
    p.rows = async () => { const out = []; for (const [k, id] of rows.values()) { const r = await s.get(k, id); if (r) out.push([k, id, r.value]); } return out; };
    const agent = p.agent = { id: p.id, ownerId: p.owner, handle: p.handle };
    p.make = experimental => { p.kit = createProvider({ issuer, name, store: p.store, keys, pairwiseSecret: secret, registrableDomain: h => h.split(".").slice(-2).join("."), now, development: true, experimental, domainProven: () => true, ...p.more,
      ...(experimental.people ? { people: { onEvent: e => { p.events.push(e); }, onReport() {} } } : {}), onError: e => p.errors.push(e.message),
      fetch: async (url, init) => shaped(await (await up(Object.values(all).find(x => x.issuer === new URL(url).origin))).kit.fetch(new Request(url, init)) ?? new Response("", { status: 404 })),
      agents: { byHandle: async h => p.others?.find(a => a.handle === h) ?? (p.gone || h !== agent.handle ? null : agent), byId: async id => p.gone || id !== p.id ? null : agent, ofOwner: async o => p.gone || o !== p.owner ? [] : [agent] },
      auth: { owner: async r => r.headers.get("cookie") ? { id: p.owner, session: "one" } : null, signInUrl: () => "/login", passkeys: async () => [{ id: key.id, publicKey: key.publicKey }] } }); };
    p.make(ON);
    p.go = (path, form) => p.kit.fetch(new Request(issuer + path, { method: form ? "POST" : "GET", headers: { cookie: "s=one", ...(form ? { origin: issuer, "content-type": "application/x-www-form-urlencoded" } : {}) }, ...(form ? { body: new URLSearchParams(form) } : {}) }));
    /** The download, through the page and with the passkey. */
    p.download = async () => { const html = await (await p.go("/connections/export")).text(), f = [...html.matchAll(/<form method="post".*?<\/form>/gs)].map(m => m[0]).find(x => x.includes("data-passkey")), fields = Object.fromEntries([...f.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));
      return (await p.go("/connections/export", { ...fields, decision: "approve", assertion: key.get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(f)[1])), issuer) })).json(); };
    return all[name] = p;
  };
  const w = { a: provider("alpha", "ana"), b: provider("beta", "bo") };
  w.settle = async () => { for (let quiet = 0; quiet < 2;) { let n = 0; for (const p of [w.a, w.b]) n += await p.kit.tick(); await new Promise(go => setTimeout(go, 5)); quiet = n ? 0 : quiet + 1; } };
  w.pass = async ms => { clock += ms; await w.settle(); };
  w.say = async (p, text) => { const { people } = p.kit, [{ contact }] = await people.contacts(p.id), d = await people.prepareMessage(p.id, { contact, text, aiGenerated: false }); await people.approve(p.id, d.approval, { verified: d.needs_passkey }); await w.settle(); };
  w.knock = async (from, to) => { const { people } = from.kit, d = await people.prepareKnock(from.id, { to: to.handle, reason: "work" }); await people.approve(from.id, d.approval); await w.settle(); };
  /** Ana and Bo are contacts and wrote to each other. */
  w.friends = async () => { await w.knock(w.a, w.b); const { people } = w.b.kit, [k] = await people.knocks(w.b.id); await people.accept(w.b.id, k.knock); await w.settle(); await w.say(w.a, TEXTS.mine); await w.say(w.b, TEXTS.theirs); assert.equal((await people.messages(w.b.id, k.knock)).length, 2); };
  return w;
}
/** What still says something about this person. A mark that names nobody may stay (0013, section 6). */
const about = async p => (await p.rows()).filter(([k, id, v]) => k !== "address" && [p.handle, p.id, p.owner, ...Object.values(TEXTS)].some(t => `${id} ${JSON.stringify(v)}`.includes(t)));

test("the download of the page has the people, and is the same object that exportOwner gives", async () => {
  const w = world(); await w.friends(); const page = await w.a.download(), call = await w.a.kit.exportOwner(w.a.owner); assert.equal(page.format, "xagentconnect-export-1");
  assert.deepEqual(page.people?.[0].contacts.map(c => [c.address, c.messages.map(m => m.text).sort()]), [[w.b.handle, Object.values(TEXTS).sort()]]); assert.deepEqual({ ...page, made_at: 0 }, { ...call, made_at: 0 });
});

test("the export has who knocked and whom the person asked, before anybody accepts", async () => {
  const w = world(); await w.knock(w.a, w.b); const [mine] = (await w.a.kit.exportOwner(w.a.owner)).people, [theirs] = (await w.b.kit.exportOwner(w.b.owner)).people;
  assert.deepEqual(mine.knocks_sent?.map(k => [k.address, k.issuer, k.reason]), [[w.b.handle, w.b.issuer, "work"]]); assert.deepEqual(theirs.knocks_received?.map(k => [k.address, k.issuer, k.reason]), [[w.a.handle, w.a.issuer, "work"]]);
});

test("the export has the list that a person brought from another provider (0017), and the erasure takes it", async () => {
  const w = world(); await w.a.kit.change.take(w.a.owner, JSON.stringify({ format: LIST, provider: "https://old.example", to: w.a.handle, connections: [{ client_id: SITE }] }));
  assert.deepEqual((await w.a.kit.exportOwner(w.a.owner)).list_from_before?.sites, [SITE]); await w.a.kit.eraseOwner(w.a.owner); assert.deepEqual((await about(w.a)).map(r => r[0]), []);
});

test("people was turned off since: the export still has them, and the erasure deletes all of it", async () => {
  const w = world(); await w.friends(); const { people } = w.a.kit, [{ contact }] = await people.contacts(w.a.id), draft = await people.prepareMessage(w.a.id, { contact, text: TEXTS.mine, aiGenerated: false }); assert.ok(draft.approval);
  w.a.make({}); assert.equal(w.a.kit.people, undefined); assert.equal((await w.a.kit.exportOwner(w.a.owner)).people?.[0].contacts[0].messages.length, 2); assert.equal((await w.a.download()).people?.length, 1);
  await w.a.kit.eraseOwner(w.a.owner); assert.deepEqual((await about(w.a)).map(r => r[0]), []); assert.equal((await w.a.kit.exportOwner(w.a.owner)).people, undefined);
  // The account is gone, and the module comes back: nothing of the person does, and the peer learns nothing.
  w.a.gone = true; w.a.make(ON); w.a.events.length = 0; await w.say(w.b, "Are you there?"); await w.pass(HOUR); assert.deepEqual(w.a.events, []); assert.deepEqual((await about(w.a)).map(r => r[0]), []);
});

test("with people on, the peer hears that it ended, and no text stays, not even one that waited for the tap", async () => {
  const w = world(); await w.friends(); const { people } = w.a.kit, [{ contact }] = await people.contacts(w.a.id); await people.prepareMessage(w.a.id, { contact, text: TEXTS.mine, aiGenerated: false });
  await w.a.kit.eraseOwner(w.a.owner); w.a.gone = true; await w.settle(); assert.equal(w.b.events.filter(e => e.what !== "sending").at(-1).what, "ended"); assert.ok(!JSON.stringify(await w.a.rows()).includes(TEXTS.mine)); assert.ok(!JSON.stringify(await w.a.rows()).includes(TEXTS.theirs));
  await w.pass(41 * 24 * HOUR); assert.deepEqual((await about(w.a)).map(r => r[0]), []);
});

test("a person without anything of people: the erasure and the export work, and a provider that never had it says nothing of it", async () => {
  const w = world(); w.a.make({}); assert.ok(!("people" in await w.a.kit.exportOwner(w.a.owner))); assert.ok(!("details" in await w.a.kit.exportOwner(w.a.owner))); await w.a.kit.eraseOwner(w.a.owner);
  w.b.make(ON); assert.deepEqual((await w.b.kit.exportOwner(w.b.owner)).people.length, 1); await w.b.kit.eraseOwner(w.b.owner); assert.deepEqual((await about(w.b)).map(r => r[0]), []);
});

test("off: the metadata has no member of these modules, and their addresses do not exist", async () => {
  const w = world(), before = w.a.kit.metadata(); w.a.make({}); const m = w.a.kit.metadata(), added = Object.keys(before).filter(k => !(k in m)).sort();
  assert.deepEqual(added, ["agent_people_card_url", "agent_provider_change_supported", "authorization_details_types_supported", "pushed_authorization_request_endpoint"]); assert.deepEqual(Object.fromEntries(Object.entries(before).filter(([k]) => !added.includes(k))), m);
  for (const p of ["/par", "/people/inbox", "/people/agent-card.json", "/.well-known/agent-client/people.json"]) assert.equal(await w.a.go(p), null, p);
  assert.deepEqual([(await w.a.go("/connections/data")).status, (await w.a.go("/connections/leave")).status], [404, 404]);
});

test("a knock that nobody answered is taken back with the account: accepted later, it opens nothing and no text is kept", async () => {
  const w = world(); await w.knock(w.a, w.b); const [k] = await w.b.kit.people.knocks(w.b.id); await w.a.kit.eraseOwner(w.a.owner); w.a.gone = true;
  await w.b.kit.people.accept(w.b.id, k.knock).catch(() => {}); await w.settle(); await w.say(w.b, TEXTS.theirs).catch(() => {}); await w.pass(HOUR);
  assert.ok(!JSON.stringify(await w.a.rows()).includes(TEXTS.theirs)); await w.pass(41 * 24 * HOUR); assert.deepEqual((await about(w.a)).map(r => r[0]), []);
});

test("what was approved and did not go out yet does not go after the erasure, and its text goes at once", async () => {
  const w = world(); await w.friends(); w.b.down = true; await w.say(w.a, "Bring the blue one"); await w.a.kit.eraseOwner(w.a.owner); assert.ok(!JSON.stringify(await w.a.rows()).includes("Bring the blue one"));
  const v = world(); await v.a.kit.people.contacts(v.a.id); const { people } = v.a.kit, d = await people.prepareKnock(v.a.id, { to: v.b.handle, reason: "work" }); v.b.down = true; await people.approve(v.a.id, d.approval); await v.settle();
  await v.a.kit.eraseOwner(v.a.owner); v.a.gone = true; v.b.down = false; await v.pass(HOUR); assert.deepEqual(await v.b.kit.people.knocks(v.b.id), []);
});

test("a first knock that waited for the tap is deleted too, although there is no list of contacts yet", async () => {
  const w = world(), d = await w.a.kit.people.prepareKnock(w.a.id, { to: w.b.handle, reason: "work" }); assert.ok(d.approval); await w.a.kit.eraseOwner(w.a.owner); assert.deepEqual((await about(w.a)).map(r => r[0]), []);
});

test("whoever gets the agent id later sees nothing of the person before, and cannot act for them", async () => {
  const w = world(); await w.friends(); const { people } = w.a.kit, [{ contact }] = await people.contacts(w.a.id); await people.block(w.a.id, { address: "eve@gamma.example" }); await w.a.kit.eraseOwner(w.a.owner);
  w.a.owner = w.a.agent.ownerId = "owner-zoe"; w.a.agent.handle = "zoe@alpha.example"; const [mine] = (await w.a.kit.exportOwner("owner-zoe")).people;
  assert.deepEqual([mine.contacts, mine.blocked, mine.knocks_sent, mine.knocks_received], [[], [], [], []]); assert.ok(!JSON.stringify(mine).includes(w.b.handle));
  assert.deepEqual([await people.contacts(w.a.id), await people.knocks(w.a.id), await people.messages(w.a.id, contact)], [[], [], []]);
  await assert.rejects(people.leave(w.a.id, { newAddress: "zoe@gamma.example", newIssuer: "https://gamma.example", verified: true }), { status: 409 }); await assert.rejects(people.end(w.a.id, contact), { status: 404 });
});

/** The agent id of Ana goes to Zoe, against the rule of the README. */
const passOn = w => { w.a.owner = w.a.agent.ownerId = "owner-zoe"; w.a.agent.handle = "zoe@alpha.example"; };

test("whoever gets the agent id later and closes their account does not keep the person before for another 40 days", async () => {
  const w = world(); await w.friends(); await w.a.kit.eraseOwner(w.a.owner); await w.settle(); passOn(w); await w.pass(39 * 24 * HOUR);
  await w.a.kit.eraseOwner("owner-zoe"); w.a.gone = true; await w.pass(2 * 24 * HOUR); assert.ok(!JSON.stringify(await w.a.rows()).includes("ana@alpha.example"));
});

test("whoever gets the agent id later hears nothing of what the person before still had to send", async () => {
  const w = world(); await w.knock(w.b, w.a); const [k] = await w.a.kit.people.knocks(w.a.id); w.b.down = true; await w.a.kit.people.accept(w.a.id, k.knock); await w.settle();
  await w.a.kit.eraseOwner(w.a.owner); passOn(w); w.a.events.length = 0; for (let n = 0; n < 16; n++) await w.pass(6 * HOUR); assert.deepEqual(w.a.events, []);
});

test("whoever gets the agent id later is told that a block or a switch was not kept", async () => {
  const w = world(); await w.friends(); await w.a.kit.eraseOwner(w.a.owner); passOn(w); const { people } = w.a.kit;
  await assert.rejects(people.block(w.a.id, { address: "eve@gamma.example" }), { status: 409 }); await assert.rejects(people.setKnocks(w.a.id, false), { status: 409 });
});

test("somebody who left and closes the account while a message is on its way: its text goes with the rest", async () => {
  const w = world(); await w.friends(); const { people } = w.a.kit, [{ contact }] = await people.contacts(w.a.id), d = await people.prepareMessage(w.a.id, { contact, text: "Bring the blue one", aiGenerated: false }); await people.approve(w.a.id, d.approval);
  let go, there; const held = new Promise(x => { go = x; }), came = new Promise(x => { there = x; }); w.b.wait = () => { there(); return held; };
  const sending = w.a.kit.tick(); await came; await people.leave(w.a.id, { newAddress: "ana@gamma.example", newIssuer: "https://gamma.example", verified: true }); await w.a.kit.eraseOwner(w.a.owner); w.a.gone = true;
  w.b.wait = undefined; go(); await sending; await w.settle(); await w.pass(41 * 24 * HOUR); assert.ok(!JSON.stringify(await w.a.rows()).includes("Bring the blue one"));
});

test("a message that arrives while the account is being closed leaves no text behind", async () => {
  const w = world(); await w.friends(); const { store } = w.a, { create } = store; let go, there, first = false; const held = new Promise(x => { go = x; }), came = new Promise(x => { there = x; });
  store.create = async (k, id, v, o) => { if (!first && k === "people-message" && v.text === "Late words") { first = true; there(); await held; } return create(k, id, v, o); };
  w.a.make(ON); const saying = w.say(w.b, "Late words"); await came; await w.a.kit.eraseOwner(w.a.owner); w.a.gone = true; go(); await saying; await w.settle();
  assert.ok(!JSON.stringify(await w.a.rows()).includes("Late words"));
});

test("a message that the product could not be told of before the account was closed leaves no text behind", async () => {
  const w = world(); await w.friends(); const { events } = w.a; events.push = () => { throw new Error("the product is down"); }; await w.say(w.b, "Late words");
  await w.a.kit.eraseOwner(w.a.owner); w.a.gone = true; delete events.push; await w.pass(HOUR); assert.ok(events.some(e => e.text === "Late words")); assert.ok(!JSON.stringify(await w.a.rows()).includes("Late words"));
});

test("somebody who left and closes the account just as a sending ends: its text goes with the rest", async () => {
  const w = world(); await w.friends(); const { people } = w.a.kit, [{ contact }] = await people.contacts(w.a.id), { store } = w.a, { replace, list } = store; let go, there, wrote, state = 0; const held = new Promise(x => { go = x; }), came = new Promise(x => { there = x; }), written = new Promise(x => { wrote = x; });
  store.replace = async (k, id, n, v, o) => { if (state || k !== "people-message" || v.status !== "received" || v.text !== "Bring the blue one") return replace(k, id, n, v, o); state = 1; there(); await held; const done = await replace(k, id, n, v, o); wrote(); return done; };
  store.list = async (k, ...a) => { const rows = await list(k, ...a); if (state === 1 && k === "people-message" && rows.some(r => r.value.text === "Bring the blue one")) { state = 2; go(); await written; } return rows; };
  const d = await people.prepareMessage(w.a.id, { contact, text: "Bring the blue one", aiGenerated: false }); await people.approve(w.a.id, d.approval); const sending = w.a.kit.tick(); await came;
  await people.leave(w.a.id, { newAddress: "ana@gamma.example", newIssuer: "https://gamma.example", verified: true }); await w.a.kit.eraseOwner(w.a.owner); w.a.gone = true; await sending; assert.equal(state, 2);
  await w.pass(41 * 24 * HOUR); assert.ok(!JSON.stringify(await w.a.rows()).includes("Bring the blue one"));
});

test("a tap that is still at work when the account is closed begins no contact and sends no knock", async () => {
  for (const what of ["accept", "knock"]) {
    const w = world(), { people } = w.a.kit; let act;
    if (what === "accept") { await w.knock(w.b, w.a); const [k] = await people.knocks(w.a.id); act = () => people.accept(w.a.id, k.knock); }
    else { const d = await people.prepareKnock(w.a.id, { to: w.b.handle, reason: "work" }); act = () => people.approve(w.a.id, d.approval); await people.setKnocks(w.a.id, true); }
    const { store } = w.a, { take } = store; let go, there, first = false; const held = new Promise(x => { go = x; }), came = new Promise(x => { there = x; }), stop = async () => { first = true; there(); await held; };
    if (what === "accept") w.b.wait = () => first ? undefined : stop(); else store.take = async (k, id) => { const row = await take(k, id); if (!first && k === "people-draft") await stop(); return row; };
    const done = act().then(() => "done", e => e.status); await came; await w.a.kit.eraseOwner(w.a.owner); w.a.gone = true; go(); assert.equal(await done, what === "accept" ? 404 : 409); await w.settle();
    assert.deepEqual(await w.b.kit.people.contacts(w.b.id), []); assert.deepEqual(await w.b.kit.people.knocks(w.b.id), []);
  }
});

test("people is off: what waits for the person who has the address now is not deleted with the one who had it before", async () => {
  const w = world(); w.a.more = { reuseAddresses: true }; w.a.make(ON); await w.friends(); const lane = w.a.handle, zoe = { id: "agent-zoe", ownerId: "owner-zoe", handle: lane };
  w.a.agent.handle = "ana2@alpha.example"; w.a.others = [zoe]; await w.a.store.create("people-in", "for zoe", { x: { to: lane }, lane }, { group: lane, at: Date.now() + HOUR });
  w.a.make({}); await w.a.kit.eraseOwner(w.a.owner); assert.ok(await w.a.store.get("people-in", "for zoe")); assert.equal(await w.a.store.get("people-book", w.a.id), null);
});

test("data was turned off since: the export still has what was given, and the erasure of one person leaves the rows of another", async () => {
  const w = world(), { store } = w.a, given = host => ({ host, at: Date.now(), items: [{ name: "email", label: "Your email", form: "full" }] }), KINDS = ["request", "code", "datum", "mandate", "mandate-line", "delegation", "delegate-ask", "delegate-of", "delegation-line"], PARTS = { mandate: "mandate-use", delegation: "delegated" };
  // Off, the kit still ends what delegates made, so those rows have the members it reads.
  const row = (k, o) => ({ ownerId: o, ...(k === "delegation" ? { state: "active", connection: "none", grantId: "none", to: "owner-kim", toHandle: "kim@alpha.example", host: "shop.example", calls: [], gone: [], signedAt: Date.now(), exp: Math.floor(Date.now() / 1000) + 3600 } : k === "delegate-of" ? { delegation: "none" } : {}) });
  for (const o of [w.a.owner, "owner-zoe"]) { await store.create("data-given", `given ${o}`, given(`${o}.example`), { group: o }); for (const k of KINDS) await store.create(k, `${k} ${o}`, row(k, o), { group: o }); for (const [k, part] of Object.entries(PARTS)) await store.create(part, `${part} ${o}`, {}, { group: `${k} ${o}` }); }
  w.a.make({}); await store.take("datum", `datum ${w.a.owner}`); const mine = (await w.a.kit.exportOwner(w.a.owner)).details; assert.deepEqual(mine.given.map(g => g.site_host), [`${w.a.owner}.example`]);
  await w.a.kit.eraseOwner(w.a.owner); const left = async o => { const out = []; for (const k of [...KINDS, "data-given", ...Object.values(PARTS)]) if (await store.get(k, `${k === "data-given" ? "given" : k} ${o}`)) out.push(k); return out; };
  assert.deepEqual(await left(w.a.owner), []); assert.deepEqual(await left("owner-zoe"), [...KINDS, "data-given", ...Object.values(PARTS)]);
});
