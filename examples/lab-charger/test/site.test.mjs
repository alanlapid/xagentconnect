// The site as it is deployed, on the store it is deployed with, against the provider kit. Only the bucket is in memory.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { newKey } from "../../../site-kit/src/jose.mjs";
import { browser } from "../../../provider-kit/test/person.mjs";
import { ACTIONS, served } from "../../mandates/charger.mjs";
import { ORIGIN, startWorld, TOOL } from "../../mandates/world.mjs";
import { createBlobStore } from "../blob-store.mjs";
import { createLab } from "../site.mjs";
import { memoryBucket } from "./bucket.mjs";

const SECRET = "a cron secret that only this test knows";
/** Listens like the charger of examples/mandates, so that the people and the car of its world can use it. */
async function startLab({ port = 0, providers = {}, now = Date.now, bucket = memoryBucket({ now }), store = createBlobStore(bucket, { now }), keys = [newKey()], onError, wrap = x => x, limits, cronSecret = SECRET }) {
  let listener; const server = http.createServer((req, res) => listener(req, res)); await new Promise(done => server.listen(port, "127.0.0.1", done)); const browserOrigin = `http://localhost:${server.address().port}`;
  const lab = createLab({ origin: ORIGIN, keys, store, now, cronSecret, limits, onError, local: { browserOrigin, origins: providers } }); listener = wrap(lab.listener);
  return { ...lab, bucket, browserOrigin, close: () => { server.closeAllConnections(); return new Promise(done => server.close(done)); } };
}
const cookieOf = r => r.headers.get("set-cookie").split(";")[0];
const alone = async (options, fn) => { const s = await startLab({ onError() {}, ...options }); try { await fn(s, s.browserOrigin); } finally { await s.close(); } };

test("a mandate, a use, another person, and the end of it all, on the store of the deployment", async () => {
  const w = await startWorld({ start: startLab, site: { store: undefined, limits: { pagesAMinute: 1e6, connectsAMinute: 1e6, serverCallsAMinute: 1e6 } } });
  try {
    const ana = await w.person("ana"), bo = await w.person("bo"), car = w.car(), page = async () => (await ana.go(`${w.S}/`)).text; await ana.connect();
    assert.match(await page(), /Connected: <b translate="no">ana@provider\.example<\/b>, under version 0\.3/); const account = /<code>(visitor-[\w-]{22})<\/code>/.exec(await page())[1];
    const { id } = await ana.mandate(car); assert.equal((await w.drive(car)).state, "answered"); assert.match(await page(), /R-1: MAD-014/); const call = w.lastCall(); assert.equal((await w.drive(car)).error, "limit"); assert.equal(await w.straight(w.around(call, await w.makeUse(car))), "limit"); assert.doesNotMatch(await page(), /R-2: /);
    const [m] = await w.site.agents.mandates.list(account); assert.equal(m.id, id); assert.deepEqual(m.calls.map(c => c.unit), [false, true]); assert.ok((await page()).includes(m.short));
    const { id: d } = await ana.delegate(bo, [TOOL, "cancel_charger"]); assert.equal((await bo.actFor(d, "cancel_charger", { reservation: "R-1" })).status, "sent"); assert.doesNotMatch(await page(), /R-1: /);
    // Two calls at once, from two people, on one account: each has its number.
    await Promise.all([bo.actFor(d, TOOL, { station: "MAD-022", minutes: 20, start: w.start() }), ana.act(TOOL, { station: "BCN-001", minutes: 20, start: w.start() })]); assert.match(await page(), /R-2: /); assert.match(await page(), /R-3: /);
    // Words where a time goes are not kept.
    await ana.act(TOOL, { station: "MAD-014", minutes: 20, start: "after lunch" }); assert.doesNotMatch(await page(), /lunch/);
    await ana.go(`${w.S}/agent/mandates`, { form: { id } }); assert.equal((await w.site.agents.mandates.list(account))[0].ended.by, "person"); assert.equal(await w.straight(w.around(call, await w.makeUse(car))), "ended");
    await ana.go(`${w.S}/lab/forget`, { form: {} }); assert.equal(await w.site.agents.connection(account), null); assert.equal(await w.site.agents.mandates.file(account, id), null); assert.equal(await w.site.store.get("lab-account", account), null);
    assert.ok([...w.site.bucket.files.keys()].some(p => p.startsWith("r/"))); assert.deepEqual(w.errors.filter(e => !/^site, (mandate|delegation) of /.test(e)), []);
  } finally { await w.close(); }
});

test("the actions are those of examples/mandates, word for word, and the kit's document announces what is on", () => alone({}, async (s, at) => {
  assert.deepEqual(ACTIONS.slice(0, 2).map(served), [
    { name: "reserve_charger", description: "Reserves a charger, free of charge.", inputSchema: { type: "object", properties: { station: { type: "string", enum: ["MAD-014", "MAD-022", "BCN-001"] }, minutes: { type: "integer", minimum: 5, maximum: 120 }, start: { type: "string", maxLength: 20 } }, required: ["station", "minutes", "start"], additionalProperties: false }, _meta: { "com.xagentconnect/mandate": { undo: "cancel_charger" } } },
    { name: "cancel_charger", description: "Cancels one of your reservations.", inputSchema: { type: "object", properties: { reservation: { type: "string", pattern: "^R-[0-9]{1,6}$" } }, required: ["reservation"], additionalProperties: false } }]);
  const c = await (await fetch(`${at}/.well-known/agent-client/client.json`)).json(); assert.deepEqual(c.agent_mandates, ["mandate-1"]); assert.deepEqual(c.agent_delegates, ["delegation-1"]); assert.equal(c.agent_delegates_max, 12); assert.equal(c.agent_approval_proof, "required");
  assert.equal((await (await fetch(c.agent_rules_url.replace(ORIGIN, at))).json()).valid_from, "2026-12-30T00:00:00.000Z");
}));

test("the page: a random account, a plain word that it is a test, one name on the button, and no pure black or white", () => alone({}, async (s, at) => {
  const a = await fetch(`${at}/`), text = await a.text(), b = await fetch(`${at}/`); assert.notEqual(cookieOf(a), cookieOf(b)); assert.match(cookieOf(a), /^lab-visitor=[\w-]{32}$/); assert.equal(s.bucket.writes, 0); // looking writes nothing
  assert.match(text, /This is a test site\. Nothing real is reserved\./); assert.match(text, /<connect-agent action="\/agent\/connect" color="amber"><\/connect-agent>/); assert.match(text, /<button translate="no">Connect Agent<\/button>/); assert.doesNotMatch(text, /#(fff|000)(fff|000)?\b/i);
  const again = await (await fetch(`${at}/`, { headers: { cookie: cookieOf(a) } })).text(); assert.ok(!again.includes(cookieOf(a).split("=")[1])); assert.match(a.headers.get("x-robots-tag"), /noindex/); assert.equal((await fetch(`${at}/agent/connect`, { redirect: "manual" })).headers.get("location"), "/");
  const own = await fetch(`${at}/agent/callback`, { headers: { cookie: cookieOf(a) } }); assert.match(await own.text(), /<style>/); assert.match(own.headers.get("content-security-policy"), /default-src 'none'.*style-src 'sha256-/); assert.equal((await fetch(`${at}/nothing`)).status, 404);
}));

test("limits: connections of a day and of the whole site, one address, and nothing from another site", () => alone({ limits: { connectionsADay: 2, connectsAMinute: 4, connections: 0 } }, async (s, at) => {
  const cookie = cookieOf(await fetch(`${at}/`)), send = (path, origin = at) => fetch(at + path, { method: "POST", redirect: "manual", headers: { cookie, origin, "content-type": "application/x-www-form-urlencoded" }, body: "handle=a@nobody.invalid" });
  assert.equal((await send("/agent/connect", "https://evil.example")).status, 403); assert.equal((await send("/lab/forget", "https://evil.example")).status, 403);
  for (let n = 0; n < 2; n++) assert.notEqual((await send("/agent/connect")).status, 429); assert.match(await (await send("/agent/connect")).text(), /in a day/);
  assert.equal((await fetch(`${at}/lab/cron`)).status, 401); const r = await (await fetch(`${at}/lab/cron`, { headers: { authorization: `Bearer ${SECRET}` } })).json(); assert.deepEqual(r, { looked: 0, connections: 0, deleted: 0 });
  assert.match(await (await send("/agent/connect")).text(), /as many connections as it takes/); assert.match(await (await send("/agent/connect")).text(), /Wait a minute/);
}));

test("limits: the actions of an account, and the calls of a day", async () => {
  const w = await startWorld({ start: startLab, site: { store: undefined, limits: { actionsADay: 2, reservations: 1, callsADay: 1000, pagesAMinute: 1e6 } } });
  try {
    const ana = await w.person("ana"), go = () => ana.act(TOOL, { station: "MAD-014", minutes: 20, start: w.start() }), page = async () => (await ana.go(`${w.S}/`)).text; await ana.connect();
    await go(); await go(); assert.match(await page(), /R-1: /); assert.doesNotMatch(await page(), /R-2: /); await ana.act("cancel_charger", { reservation: "R-1" }); await go(); assert.doesNotMatch(await page(), /R-2: /); // the third of today
    const day = new Date(w.now()).toISOString().slice(0, 10), held = await w.site.store.get("lab-day", `${day} calls`); assert.ok(held.value.n >= 4); await w.site.store.replace("lab-day", `${day} calls`, held.version, { n: 1000 });
    assert.equal(await w.straight(w.lastCall()), "503");
  } finally { await w.close(); }
});

test("it does not start half configured", () => { assert.throws(() => createLab({ origin: ORIGIN, keys: [newKey()], store: createBlobStore(memoryBucket()) }), /cronSecret/); assert.throws(() => createLab({ origin: ORIGIN, keys: [], store: createBlobStore(memoryBucket()), cronSecret: SECRET }), /keys/); });
