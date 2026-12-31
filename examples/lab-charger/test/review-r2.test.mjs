// What a review of the test site found: what outlives its hour, switches that did not turn off, and records that a deletion left.
// The site as it is deployed, against the provider kit, over HTTP.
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
const FORM = { "parcel-name": "Robin Example", "parcel-postcode": "ZZ1", "delivery-time": "Morning" };
const heldIn = b => [...b.files.values()].filter(f => f.text.includes("Robin")).length;
const lab = () => { const x = { clock: 0, jobs: [], keys: [newKey()] }; x.now = () => Date.now() + x.clock; x.bucket = memoryBucket({ now: x.now, slow: 0 }); x.background = p => { x.jobs.push(p); }; x.o = { now: x.now, bucket: x.bucket, keys: x.keys, background: x.background }; return x; };

test("R1 after 26 h without visits, the first visit erases the delivery (privacy: 'erased with a later visit... within another hour')", async () => {
  const x = lab(); let hours = 0;
  await alone(x.o, async (s, at, me) => { await me.go(`${at}/delivery/form`); await me.go(`${at}/delivery/form`, { form: FORM }); await Promise.all(x.jobs);
    for (let i = 0; i < 1500; i++) await s.store.create("connection-x", `c${i}`, { i });
    x.clock += 26 * HOUR; for (; hours < 24 && heldIn(x.bucket); hours++) { await fetch(`${at}/`); await Promise.all(x.jobs); if (heldIn(x.bucket)) x.clock += HOUR + 1000; } });
  console.log("# R1: hourly visits until erased after 26 h of silence:", hours, "still held:", heldIn(x.bucket)); assert.ok(hours <= 1);
});
test("R2 after 26 h, 'Delete my test account' and 'Delete it now' erase the delivery", async () => {
  const x = lab(); await alone({ ...x.o, background: undefined }, async (s, at, me) => { await me.go(`${at}/delivery/form`); await me.go(`${at}/delivery/form`, { form: FORM }); x.clock += 26 * HOUR;
    await me.go(`${at}/delivery/delete`, { form: {} }); const a = heldIn(x.bucket); const r = await me.go(`${at}/lab/forget`, { form: {} }); assert.match(r.text, /is gone/); console.log("# R2 held after Delete it now:", a, "after Delete my test account:", heldIn(x.bucket)); assert.deepEqual([a, heldIn(x.bucket)], [0, 0]); });
});
test("R3 the hourly work erases deliveries even if the kit's tick does not come back in the 60 s of the function", async () => {
  const x = lab(); await alone(x.o, async (s, at, me) => { await me.go(`${at}/delivery/form`); await me.go(`${at}/delivery/form`, { form: FORM }); await Promise.all(x.jobs); x.clock += 3 * HOUR; s.agents.tick = () => new Promise(() => {}); await fetch(`${at}/`); await new Promise(d => setTimeout(d, 500)); assert.equal(heldIn(x.bucket), 0); });
});
test("R3b how long one connection of a provider that hangs keeps tick busy", async () => {
  const w = await world(); const net = http.createServer(() => {}); try {
    const ana = await w.person("ana"); await ana.connect(); w.skip(8 * 24 * HOUR); const port = Number(new URL(w.provider.browserOrigin).port); await w.provider.close(); await new Promise(d => net.listen(port, "127.0.0.1", d));
    const t = Date.now(); await w.site.agents.tick(50); console.log("# R3b seconds for 1 connection:", (Date.now() - t) / 1000);
  } finally { net.closeAllConnections(); net.close(); await w.site.close(); }
});
test("R4 a switch written as people write it turns the module off", () => {
  const on = ["off\n", "OFF", "Off", " off", "false", "0", "no"].filter(v => modulesOf({ LAB_MANDATES: v }).mandates); console.log("# R4 still ON with:", JSON.stringify(on)); assert.deepEqual(on, []);
});
test("R6 the sweep never deletes a delivery that was just given", async () => {
  const { createDeliveries } = await import("../delivery.mjs"); let clock = 0; const now = () => Date.now() + clock, store = createBlobStore(memoryBucket({ now, slow: 0 }), { now }); let hook; const slow = { ...store, get: async (...a) => { const r = await store.get(...a); const h = hook; hook = undefined; await h?.(); return r; } };
  const d = createDeliveries({ store, now }), other = createDeliveries({ store: slow, now, onError() {} }); await d.keep("a", "form", { old: 1 }); clock += KEPT + 1; hook = () => d.keep("a", "form", { fresh: 1 }); await other.sweep(); assert.ok(await d.of("a"), "the new one was deleted");
});
test("R7 300 forms in an hour (the daily limit) are all erased by one hourly work; operations", async () => {
  const x = lab(), { createDeliveries } = await import("../delivery.mjs"); const { counting } = await import("./bucket.mjs"); const c = counting(x.bucket), store = createBlobStore(c, { now: x.now }), d = createDeliveries({ store, now: x.now, onError() {} });
  for (let i = 0; i < 300; i++) await d.keep(`v${i}`, "form", FORM); x.clock += 2 * HOUR; const b = c.all(); await d.sweep(); console.log("# R7 left after one run:", heldIn(x.bucket), "sequential operations in it:", c.all() - b); assert.equal(heldIn(x.bucket), 0);
});
test("R8 with mandates off, the front page and the deletion say the truth about those signed before", async () => {
  const w = await world(DRAFTS, { bucket: memoryBucket({ slow: 0 }), modules: ON }); try { const ana = await w.person("ana"), car = w.car(); await ana.connect(); await ana.mandate(car); const b = w.site.bucket;
    await w.restart({ modules: modulesOf({ LAB_MANDATES: "off" }) }); const text = (await ana.go(`${w.S}/`)).text; const none = /<h2>Machines and agents<\/h2><p>None\.<\/p>/.test(text);
    await ana.go(`${w.S}/lab/forget`, { form: {} }); const left = [...b.files.keys()].filter(p => /^r\/mandate/.test(p)); console.log("# R8 says None:", none, "left after deletion:", left.map(p => p.split("/")[1])); assert.ok(!none); assert.match(text, /turned this off, so it does not work now/);
    // What stays is what stays with the module on too: the numbers of those that ended, without a name, so that none comes back (0016, 9).
    assert.deepEqual(left.map(p => p.split("/")[1]), ["mandates"]); const l = JSON.parse(b.files.get(left[0]).text).value; assert.ok(l.closed && Object.values(l.items).every(x => x.ended)); assert.doesNotMatch(JSON.stringify(l), /ana|visitor-/);
  } finally { await w.close(); }
});
test("R9 after 'Delete my test account' (all on), what still names the person", async () => {
  const w = await world(DRAFTS, { bucket: memoryBucket({ slow: 0 }) }); try { const ana = await w.person("ana"), car = w.car(); await ana.connect(); await ana.mandate(car); await w.drive(car); assert.match((await ana.go(`${w.S}/lab/forget`, { form: {} })).text, /stays for 50 hours, with the address of the agent/);
    const b = w.site.bucket, left = [...b.files].filter(([p, f]) => p.startsWith("r/") && /ana@|visitor-/.test(f.text)); console.log("# R9 records left that name the address or the account:", left.map(([p, f]) => `${p.split("/")[1]} expires ${JSON.parse(f.text).expiresAt ? Math.round((JSON.parse(f.text).expiresAt - w.now()) / HOUR) + "h" : "never"}`), "all left:", [...b.files.keys()].filter(p => p.startsWith("r/")).map(p => p.split("/")[1]));
    assert.deepEqual(left.map(([p]) => p.split("/")[1]), ["grant"]);
  } finally { await w.close(); }
});
test("R10 each switch alone: the site starts, connects and works", async () => {
  for (const env of [{ LAB_MANDATES: "off" }, { LAB_DELEGATES: "off" }, { LAB_DATA: "on" }, { LAB_PROVIDER_CHANGE: "on" }, { LAB_MANDATES: "off", LAB_DELEGATES: "off", LAB_DATA: "on", LAB_PROVIDER_CHANGE: "on" }]) {
    const w = await world(DRAFTS, { modules: modulesOf(env) }); try { const ana = await w.person("ana"); await ana.connect(); assert.equal((await ana.act("reserve_charger", { station: "MAD-014", minutes: 30, start: w.start() })).status, "sent", JSON.stringify(env)); assert.match((await ana.go(`${w.S}/`)).text, /R-1: /); } finally { await w.close(); } }
});
test("R11 HTML in every value, from the agent and from the form, comes out as text", () => alone({}, async (s, at, me) => {
  await me.go(`${at}/delivery/form`); const r = await me.go(`${at}/delivery/form`, { form: { ...FORM, "parcel-name": `"><script>alert(1)</script>`, "parcel-postcode": "<b>'\"", "delivery-note": "<img src=x onerror=a()>" } }); assert.doesNotMatch(r.text, /<script>alert|<img|<b>'/); assert.match(r.text, /&lt;img/);
  for (const o of ["null", "http://localhost.evil.example", undefined]) { const c = await fetch(`${at}/delivery/form`, { method: "POST", redirect: "manual", headers: { "content-type": "application/x-www-form-urlencoded", ...(o ? { origin: o } : {}) }, body: "x=1" }); assert.equal(c.status, 403); }
}));
test("R12 the day's storage budget is used up by somebody: the delivery is still erased within two hours, as /privacy says", async () => {
  const { createBudget, gated } = await import("../budget.mjs"), x = lab(); x.clock = Math.ceil(Date.now() / 86400000) * 86400000 + 600_000 - Date.now(); const budget = createBudget(x.bucket, { most: 300, part: 100, now: x.now }), store = createBlobStore(budget.metered(x.bucket, ["read", "write", "mark", "remove", "list"]), { now: x.now });
  await alone({ ...x.o, store, wrap: l => gated(budget, l) }, async (s, at, me) => { await me.go(`${at}/delivery/form`); await me.go(`${at}/delivery/form`, { form: FORM }); await Promise.all(x.jobs); let n = 0, r; const other = browser(); do { r = await other.go(`${at}/`); n++; } while (r.status === 200 && n < 500);
    x.clock += 3 * HOUR; const v = await me.go(`${at}/`), d = await me.go(`${at}/delivery/delete`, { form: {} }); await Promise.all(x.jobs); console.log("# R12 pages that used it up:", n, "page:", v.status, "Delete it now:", d.status, "held:", heldIn(x.bucket)); assert.equal(heldIn(x.bucket), 0); });
});
test("with a module off, the person can still end one from before, and disconnecting ends the rest", async () => {
  const w = await world(DRAFTS, { bucket: memoryBucket({ slow: 0 }), modules: ON }); try { const ana = await w.person("ana"), a = w.car(), b = w.car(); await ana.connect(); await ana.mandate(a); await ana.mandate(b);
    await w.restart({ modules: modulesOf({ LAB_MANDATES: "off\n" }) }); const page = await ana.go(`${w.S}/`), ends = page.forms.filter(f => f.action.endsWith("/agent/mandates")); assert.equal(ends.length, 2);
    const states = () => [...w.site.bucket.files].filter(([p]) => p.startsWith("r/mandates/")).flatMap(([, f]) => Object.values(JSON.parse(f.text).value.items).map(x => x.by ?? "on")).sort();
    assert.equal((await fetch(ends[0].action.replace(/^\//, `${w.S}/`), { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" }, body: "all=refuse" })).ok, false); assert.deepEqual(states(), ["on", "on"]);
    await ana.go(ends[0].action, { form: ends[0].fields }); assert.deepEqual(states(), ["on", "person"]); await ana.go(`${w.S}/agent/disconnect`, { form: {} }); assert.deepEqual(states(), ["connection", "person"]);
  } finally { await w.close(); }
});
test("the part of the budget for erasing: it has an end of its own, for all instances together, and nothing else can use it", async () => {
  const { createBudget } = await import("../budget.mjs"), { counting } = await import("./bucket.mjs"); let t = Date.parse("2027-01-10T10:00:00Z"); const now = () => t, b = counting(memoryBucket({ now, slow: 0 })), all = [1, 2].map(() => { const x = createBudget(b, { most: 200, spare: 60, now }); return { ...x, m: x.metered(b, ["read"]) }; });
  const use = async (x, fn = f => f()) => { let n = 0; await fn(async () => { try { for (;; n++) await x.m.read("x"); } catch (e) { assert.match(e.message, /used up/); } }); return n; };
  for (const x of all) await use(x); assert.ok(b.all() <= 200, `${b.all()}`); assert.equal(await all[0].open(), false); assert.equal(await use(all[0]), 0);
  assert.ok(await use(all[0], all[0].erasing) > 40); assert.equal(await use(all[1], all[1].erasing), 0); assert.ok(b.all() <= 262, `${b.all()}`); assert.equal(await use(all[0]), 0);
  t += 14 * HOUR; assert.equal(await all[0].open(), true);
});
test("a delivery is kept once and found once: a hint of an older one, or a storage that fails, deletes nothing and hides nothing", async () => {
  const { createDeliveries } = await import("../delivery.mjs"); let clock = 0; const now = () => Date.now() + clock, b = memoryBucket({ now, slow: 0 }), errors = [], store = createBlobStore(b, { now }), d = createDeliveries({ store, now, onError: e => errors.push(e.message) });
  await d.keep("a", "form", { v: "Robin 1" }); clock += KEPT / 2; await d.keep("a", "form", { v: "Robin 2" }); clock += KEPT / 2 + 1; await d.sweep(); assert.equal((await d.of("a")).data.v, "Robin 2");
  clock += KEPT; const remove = b.remove; b.remove = async () => { throw new Error("down"); }; await d.sweep(); assert.deepEqual(errors, ["down"]); b.remove = remove; await d.sweep(); assert.equal(heldIn(b), 0); assert.equal([...b.files.keys()].length, 0);
});
test("a long text without spaces breaks where it has to, on a narrow screen", () => alone({}, async (s, at, me) => {
  await me.go(`${at}/delivery/form`); const r = await me.go(`${at}/delivery/form`, { form: { ...FORM, "parcel-name": "W".repeat(40), "delivery-note": "W".repeat(60) } }); assert.match(r.text, new RegExp(`<li>[^<]*<b>W{60}</b>`)); assert.match(r.text, /<style>[^<]*li,b\{overflow-wrap:anywhere\}/);
}));
