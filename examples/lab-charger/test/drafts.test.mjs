// What is newer on the test site, off unless the environment turns it on: the data for one task (0008) and a change of provider
// (0017). The site as it is deployed, against the provider kit, over HTTP.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { definitionHash } from "../../../provider-kit/src/index.mjs";
import { browser, freePort, passkey, unescape } from "../../../provider-kit/test/person.mjs";
import { newKey } from "../../../site-kit/src/jose.mjs";
import { requestProblem } from "../../../site-kit/src/data-rules.mjs";
import { requestOf } from "../../../site-kit/src/data.mjs";
import { ACTIONS, served } from "../../mandates/charger.mjs";
import { startProvider } from "../../mandates/provider.mjs";
import { ISSUER, ORIGIN, startWorld } from "../../mandates/world.mjs";
import { createBlobStore } from "../blob-store.mjs";
import { complete, ITEMS, KEPT, REQUEST } from "../delivery.mjs";
import { createLab, modulesOf } from "../site.mjs";
import { memoryBucket } from "./bucket.mjs";

const LOOSE = { pagesAMinute: 1e6, connectsAMinute: 1e6, serverCallsAMinute: 1e6 }, ON = modulesOf({ LAB_DATA: "on", LAB_PROVIDER_CHANGE: "on" }), HOUR = 3600_000;
async function startLab({ port = 0, providers = {}, now = Date.now, bucket = memoryBucket({ now }), store = createBlobStore(bucket, { now }), keys = [newKey()], onError = () => {}, wrap = x => x, limits = LOOSE, background, modules = ON }) {
  let listener; const server = http.createServer((req, res) => listener(req, res)); await new Promise(done => server.listen(port, "127.0.0.1", done)); const browserOrigin = `http://localhost:${server.address().port}`;
  const lab = createLab({ origin: ORIGIN, keys, store, now, background, modules, limits, onError, local: { browserOrigin, origins: providers } }); listener = wrap(lab.listener);
  return { ...lab, bucket, browserOrigin, close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
const alone = async (options, fn) => { const s = await startLab(options); try { await fn(s, s.browserOrigin, browser()); } finally { await s.close(); } };
const DRAFTS = { approvalProofs: true, receipts: true, revocationNotices: true, bell: true, field: true, data: true, providerChange: true };
const world = (experimental = DRAFTS, site = {}) => startWorld({ start: startLab, provider: { experimental }, site: { store: undefined, ...site } });
const VALUES = { f0: "full", v0: "Robin Example", f1: "less", l1: "ZZ1", f2: "full", v2: "Evening", f3: "", v3: "" };
/** Presses the button for the delivery, and answers what the person sees at the provider. */
const ask = async (w, me) => { await me.go(`${w.S}/delivery`); return me.go(`${w.S}/agent/connect`, { form: { handle: w.people[me.id].handle, data: "delivery" } }); };
const fill = (w, me, page, values = VALUES) => me.go(`${w.P}/consent/data`, { form: { request: unescape(/name="request" value="([^"]*)"/.exec(page.text)[1]), ...values } });
/** Approves, makes the passkey for this site if it is the first time, and comes back. */
const approve = async (me, page) => { const next = await me.sign(page); if (!next.text.includes("data-site-passkey")) return next; me.siteKey ??= passkey(); return me.make(next, me.siteKey); };
const files = w => [...w.site.bucket.files].filter(([p]) => p.startsWith("r/")).map(([, f]) => f.text);

test("0008: with an agent, one approval, and the site gets those things and nothing else", async () => {
  const w = await world(); try {
    const ana = await w.person("ana"), consent = await ask(w, ana); assert.equal(consent.status, 200, consent.text);
    for (const i of ITEMS) { assert.ok(consent.text.includes(i.label)); assert.match(i.purpose, /deletes it after 1 hour\.$/); assert.ok(consent.text.includes(i.purpose)); }
    const review = await fill(w, ana, consent); assert.match(review.text, /Robin Example/); const back = await approve(ana, review);
    assert.equal(back.url, `${w.S}/delivery`); assert.match(back.text, /This is all that arrived/); for (const v of ["<b>Robin Example</b>", "<b>ZZ1</b> (only a part of it", "<b>Evening</b>", "A word for the courier: not given"]) assert.ok(back.text.includes(v), v);
    // The values are in one record of the site and nowhere else, not in an address either.
    assert.equal(files(w).filter(t => t.includes("Robin Example")).length, 1); assert.ok(!w.errors.some(e => e.includes("Robin"))); assert.doesNotMatch(back.url, /Robin/);
    // Another browser sees nothing of it.
    assert.doesNotMatch((await browser().go(`${w.S}/delivery`)).text, /Robin/);
    assert.match((await ana.go(`${w.S}/`)).text, /Connected: <b translate="no">ana@provider\.example/);
    await ana.go(`${w.S}/delivery/delete`, { form: {} }); assert.ok(!files(w).some(t => t.includes("Robin"))); assert.doesNotMatch((await ana.go(`${w.S}/delivery`)).text, /What this site got/);
  } finally { await w.close(); }
});

test("0008: whoever is connected already gives them with one more approval, and is told what ends", async () => {
  const w = await world(); try {
    const ana = await w.person("ana"), car = w.car(); await ana.connect(); let page = await ana.go(`${w.S}/delivery`); assert.match(page.text, /<button>Use my agent<\/button>/); assert.doesNotMatch(page.text, /that you allowed here end/);
    await ana.mandate(car); assert.equal((await w.drive(car)).state, "answered"); page = await ana.go(`${w.S}/delivery`); assert.match(page.text, /that you allowed here end with the connection/);
    const f = page.forms.find(x => x.inner.includes("Use my agent")); assert.deepEqual(f.fields, { data: "delivery", handle: "ana@provider.example" });
    const back = await approve(ana, await fill(w, ana, await ana.go(f.action, { form: f.fields }))); assert.match(back.text, /Robin Example/);
    // What the page said is true: the mandate does not go on.
    await assert.rejects(w.drive(car), /the mandate is ended/); assert.match((await ana.go(`${w.S}/`)).text, /R-1: MAD-014/);
  } finally { await w.close(); }
});

test("0008: something needed is left out, or the provider does not know it: the form, and nothing was kept", async () => {
  let w = await world(); try {
    const ana = await w.person("ana"), back = await approve(ana, await fill(w, ana, await ask(w, ana), { ...VALUES, f2: "", v2: "" })); assert.equal(back.url, `${w.S}/delivery/form`); assert.ok(!files(w).some(t => t.includes("Robin Example")));
  } finally { await w.close(); }
  w = await world({ ...DRAFTS, data: false, providerChange: false }); try {
    const ana = await w.person("ana"), consent = await ask(w, ana); assert.ok(!consent.text.includes("Name on the parcel")); const back = await approve(ana, consent); assert.equal(back.url, `${w.S}/delivery/form`);
    const done = await ana.go(`${w.S}/delivery/form`, { form: back.forms[0].fields["delivery-time"] ? back.forms[0].fields : { ...back.forms[0].fields, "delivery-time": "Morning" } }); assert.equal(done.url, `${w.S}/delivery`); assert.match(done.text, /From the form on this site/); assert.match(done.text, /<b>Robin Example<\/b>/);
  } finally { await w.close(); }
});

test("0008: without any agent the form does the same, and refuses what does not fit or comes from another site", () => alone({ limits: { ...LOOSE, formsOfOne: 3 } }, async (s, at, me) => {
  const first = await me.go(`${at}/delivery`); assert.match(first.text, /<a href="\/delivery\/form">Fill in the form<\/a>/); assert.match(first.text, /<connect-agent action="\/agent\/connect" color="amber"><input type="hidden" name="data" value="delivery"><\/connect-agent>/);
  const good = { "parcel-name": "Robin <b>Example", "parcel-postcode": "ZZ1 1ZZ", "delivery-time": "Morning", "delivery-note": "", more: "x" }, send = (change, more) => me.go(`${at}/delivery/form`, { form: { ...good, ...change }, ...more });
  for (const bad of [{ "parcel-name": "" }, { "parcel-name": "x".repeat(41) }, { "delivery-time": "Midnight" }, { "parcel-postcode": "a\u202eb" }, { "parcel-name": "y".repeat(9000) }]) { const r = await send(bad); assert.equal(r.status, 400); assert.match(r.text, /Nothing was kept/); }
  assert.equal((await send({}, { origin: "https://evil.example" })).status, 403); assert.equal((await me.go(`${at}/delivery/delete`, { form: {}, origin: "https://evil.example" })).status, 403); assert.equal(s.bucket.writes, 0);
  const r = await send({}); assert.match(r.text, /Robin &lt;b&gt;Example/); assert.doesNotMatch([...s.bucket.files.values()].map(f => f.text).join(), /"more"/);
  await send({}); await send({}); assert.equal((await send({})).status, 429);
  assert.match((await me.go(`${at}/lab/forget`, { form: {} })).text, /gone/); assert.ok(![...s.bucket.files.values()].some(f => f.text.includes("Robin")));
}));

test("0008: after an hour nobody is shown it, and it is erased: by its own page, or by the work of the site, also with the module off", async () => {
  let clock = 0; const now = () => Date.now() + clock, bucket = memoryBucket({ now }), jobs = [], background = p => { jobs.push(p); }, form = { "parcel-name": "Robin Example", "parcel-postcode": "ZZ1", "delivery-time": "Morning" }, held = () => [...bucket.files.values()].some(f => f.text.includes("Robin")), keys = [newKey()];
  assert.equal(KEPT, HOUR);
  await alone({ now, bucket, keys, background }, async (s, at, me) => {
    await me.go(`${at}/delivery/form`); await me.go(`${at}/delivery/form`, { form }); clock += KEPT - 5000; assert.match((await me.go(`${at}/delivery`)).text, /Robin Example/); clock += 6000;
    assert.doesNotMatch((await me.go(`${at}/delivery`)).text, /Robin/); assert.ok(!held());
    await me.go(`${at}/delivery/form`, { form }); assert.ok(held()); await Promise.all(jobs);
  });
  clock += 2 * HOUR; await alone({ now, bucket, keys, background, modules: modulesOf({}) }, async (s, at) => { await fetch(`${at}/`); await Promise.all(jobs); assert.ok(!held()); assert.ok(![...bucket.files.keys()].some(p => p.startsWith("due/lab-delivery"))); });
});

test("the switches: without them the site is the one of before, and each thing goes off by itself", async () => {
  assert.deepEqual(modulesOf({}), { mandates: true, delegates: true, data: false, providerChange: false }); assert.deepEqual(modulesOf({ LAB_MANDATES: "off", LAB_DELEGATES: "off", LAB_DATA: "1", LAB_PROVIDER_CHANGE: "true" }), { mandates: false, delegates: false, data: false, providerChange: false });
  const doc = async at => (await fetch(`${at}/.well-known/agent-client/client.json`)).json(), rules = async at => (await fetch(`${at}/.well-known/agent-client/rules.json`)).text(); let same;
  await alone({ modules: modulesOf({}) }, async (s, at) => { const c = await doc(at); same = await rules(at); assert.equal(c.policy_uri, undefined); assert.equal(c.agent_provider_change, undefined); for (const p of ["/delivery", "/delivery/form", "/privacy"]) assert.equal((await fetch(at + p)).status, 404); assert.doesNotMatch(await (await fetch(at)).text(), /pretend delivery/); });
  await alone({}, async (s, at) => { const c = await doc(at); assert.equal(c.policy_uri, `${ORIGIN}/privacy`); assert.equal((await fetch(`${at}/privacy`)).status, 200); assert.deepEqual(c.agent_provider_change, ["change-1"]); assert.equal(await rules(at), same); });
  await alone({ modules: modulesOf({ LAB_MANDATES: "off", LAB_DELEGATES: "off" }) }, async (s, at, me) => { const c = await doc(at); assert.equal(c.agent_mandates, undefined); assert.equal(c.agent_delegates, undefined); assert.equal((await me.go(`${at}/`)).status, 200); assert.equal((await me.go(`${at}/`)).status, 200); assert.equal((await me.go(`${at}/lab/forget`, { form: {} })).status, 200); });
});

test("a connection made before the switches goes on after them, with its mandate", async () => {
  const bucket = memoryBucket(), w = await world(DRAFTS, { bucket, modules: modulesOf({}) }); try {
    const ana = await w.person("ana"), car = w.car(); await ana.connect(); const { id } = await ana.mandate(car, { max_uses: 3 }); assert.equal((await w.drive(car)).state, "answered");
    await w.restart({ modules: ON }); assert.equal((await w.drive(car)).state, "answered"); await ana.act("cancel_charger", { reservation: "R-1" }); const text = (await ana.go(`${w.S}/`)).text; assert.doesNotMatch(text, /R-1: /); assert.match(text, /R-2: /); assert.ok(text.includes(id.slice(0, 8)));
    // Off: the machine cannot, and the person still can, on the same connection. The provider sees that the site takes no mandates any more, and ends it for good.
    // reserve_charger has another definition meanwhile (it says nothing of mandates), so a provider that read the one before reads the list again first.
    await w.drive(car); const call = w.lastCall(), use = async () => w.straight(w.around(call, await w.makeUse(car)));
    await w.restart({ modules: modulesOf({ LAB_MANDATES: "off", LAB_DELEGATES: "off" }) }); assert.notEqual(await use(), "runs"); assert.equal((await ana.act("cancel_charger", { reservation: "R-2" })).status, "sent"); assert.doesNotMatch((await ana.go(`${w.S}/`)).text, /R-2: /);
    await w.until("the end at the provider", async () => (await w.state(id)).state === "ended"); await w.restart({ modules: ON }); assert.equal((await ana.act("cancel_charger", { reservation: "R-3" })).status, "sent");
  } finally { await w.close(); }
});

test("0017: a person who moves their agent to another provider: the site says from where, and takes the place of the old connection", async () => {
  const B = "https://other.example", ports = { b: await freePort(), site: await freePort(), a: await freePort() }, sites = { [ORIGIN]: `http://localhost:${ports.site}` };
  const w = await startWorld({ start: startLab, provider: { port: ports.a, sites, experimental: DRAFTS }, site: { store: undefined, port: ports.site, providers: { [ISSUER]: `http://localhost:${ports.a}`, [B]: `http://localhost:${ports.b}` } } }), key = passkey();
  const b = await startProvider({ port: ports.b, issuer: B, sites, now: w.now, people: { ana: { handle: "ana@other.example", passkeys: [{ id: key.id, publicKey: key.publicKey }] } }, experimental: DRAFTS, mandates: undefined, delegates: undefined, onError: (e, where) => w.errors.push(`b, ${where}: ${e.message}`) });
  try {
    const ana = await w.person("ana"); await ana.connect(); const account = /<code>(visitor-[\w-]{22})<\/code>/.exec((await ana.go(`${w.S}/`)).text)[1]; assert.equal((await w.site.agents.connection(account)).changedFrom, undefined);
    w.skip(2000); const leave = await ana.go(`${w.P}/leave`), review = await ana.post(leave, "leave/review", { address: "ana@provider.example", to: "ana@other.example" }), file = await ana.sign(review); assert.equal(file.status, 200, file.text.slice(0, 400));
    const Q = `${b.browserOrigin}/connections`; await ana.go(`${b.browserOrigin}/enter?as=ana`); const arrive = await ana.go(`${Q}/arrive`), csrf = unescape(/name="csrf" value="([^"]*)"/.exec(arrive.text)[1]);
    assert.equal((await ana.go(`${Q}/arrive`, { form: { csrf, list: file.text } })).status, 200);
    // The site starts the connection, as always, from its own page.
    const consent = await ana.go(`${w.S}/agent/connect`, { form: { handle: "ana@other.example" } }), fields = Object.fromEntries([...consent.text.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));
    const next = await ana.go(`${Q}/consent`, { form: { ...fields, decision: "approve", assertion: key.get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(consent.text)[1])), b.browserOrigin) } });
    if (next.text.includes("data-site-passkey")) await ana.submit(next, { by: passkey() });
    const c = await w.site.agents.connection(account); assert.equal(c.handle, "ana@other.example", w.errors.join("; ")); assert.equal(c.changedFrom, ISSUER, w.errors.join("; ")); assert.match((await ana.go(`${w.S}/`)).text, /moved here from <b translate="no">provider\.example<\/b>/);
  } finally { await b.close(); await w.close(); }
});

test("what the site asks for is a good request, and what it takes is only that", () => {
  assert.equal(requestProblem([requestOf(REQUEST)]), null); assert.ok(!ITEMS.some(i => ["tel", "email"].includes(i.type) || /address|street|birth/.test(i.name)));
  assert.equal(complete({}), null); assert.equal(complete({ "parcel-name": { form: "less", value: "R" }, "parcel-postcode": { form: "full", value: "1" }, "delivery-time": { form: "full", value: "Morning" } }), null);
});

test("the reviewed actions: the README has the definitions that are served and their hashes", () => {
  const text = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  for (const a of ACTIONS.slice(0, 2)) { assert.ok(text.includes(JSON.stringify(served(a))), a.name); assert.ok(text.includes(Buffer.from(definitionHash(served(a)), "base64url").toString("hex")), a.name); assert.ok(text.includes(definitionHash(served(a))), a.name); }
});
