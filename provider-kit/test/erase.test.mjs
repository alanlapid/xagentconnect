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
  const provider = (name, person) => {
    const issuer = `https://${name}.example`, rows = new Map(), s = createMemoryStore({ now }), key = passkey(), keys = createKeyRing({ keys: [newKey()], endorsements: [] }, { now }), secret = random(), p = { issuer, events: [], errors: [], id: `agent-${person}`, owner: `owner-${person}`, handle: `${person}@${name}.example` };
    p.store = { ...s, create: async (k, id, v, o) => { const done = await s.create(k, id, v, o); if (done) rows.set(`${k}\n${id}`, [k, id]); return done; } };
    p.rows = async () => { const out = []; for (const [k, id] of rows.values()) { const r = await s.get(k, id); if (r) out.push([k, id, r.value]); } return out; };
    const agent = { id: p.id, ownerId: p.owner, handle: p.handle };
    p.make = experimental => { p.kit = createProvider({ issuer, name, store: p.store, keys, pairwiseSecret: secret, registrableDomain: h => h.split(".").slice(-2).join("."), now, development: true, experimental, domainProven: () => true,
      ...(experimental.people ? { people: { onEvent: e => { p.events.push(e); }, onReport() {} } } : {}), onError: e => p.errors.push(e.message),
      fetch: async (url, init) => shaped(await Object.values(all).find(x => x.issuer === new URL(url).origin).kit.fetch(new Request(url, init)) ?? new Response("", { status: 404 })),
      agents: { byHandle: async h => p.gone || h !== p.handle ? null : agent, byId: async id => p.gone || id !== p.id ? null : agent, ofOwner: async o => p.gone || o !== p.owner ? [] : [agent] },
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
