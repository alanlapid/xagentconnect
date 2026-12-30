// The site as it is deployed, on the store it is deployed with, against the provider kit. Only the bucket is in memory.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { newKey } from "../../../site-kit/src/jose.mjs";
import { browser } from "../../../provider-kit/test/person.mjs";
import { ACTIONS, served } from "../../mandates/charger.mjs";
import { ORIGIN, startWorld, TOOL } from "../../mandates/world.mjs";
import { createBudget, gated } from "../budget.mjs";
import { createBlobStore } from "../blob-store.mjs";
import { createLab } from "../site.mjs";
import { KEY_PATH, siteKeys, whenReady } from "../signing-key.mjs";
import { counting, memoryBucket } from "./bucket.mjs";

/** Listens like the charger of examples/mandates, so that the people and the car of its world can use it. */
async function startLab({ port = 0, providers = {}, now = Date.now, bucket = memoryBucket({ now }), store = createBlobStore(bucket, { now }), keys = [newKey()], onError, wrap = x => x, limits, background }) {
  let listener; const server = http.createServer((req, res) => listener(req, res)); await new Promise(done => server.listen(port, "127.0.0.1", done)); const browserOrigin = `http://localhost:${server.address().port}`;
  const lab = createLab({ origin: ORIGIN, keys, store, now, background, limits, onError, local: { browserOrigin, origins: providers } }); listener = wrap(lab.listener);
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
  const a = await fetch(`${at}/`), text = await a.text(), b = await fetch(`${at}/`); assert.notEqual(cookieOf(a), cookieOf(b)); assert.match(cookieOf(a), /^lab-visitor=[\w-]{32}\.[\w-]{43}$/); assert.equal(s.bucket.writes, 0); // looking writes nothing
  assert.match(text, /This is a test site\. Nothing real is reserved\./); assert.match(text, /<connect-agent action="\/agent\/connect" color="amber"><\/connect-agent>/); assert.match(text, /<button translate="no">Connect Agent<\/button>/); assert.doesNotMatch(text, /#(fff|000)(fff|000)?\b/i);
  const again = await (await fetch(`${at}/`, { headers: { cookie: cookieOf(a) } })).text(); assert.ok(!again.includes(cookieOf(a).split("=")[1].split(".")[0])); assert.match(a.headers.get("x-robots-tag"), /noindex/); assert.equal((await fetch(`${at}/agent/connect`, { redirect: "manual" })).headers.get("location"), "/");
  const own = await fetch(`${at}/agent/callback`, { headers: { cookie: cookieOf(a) } }); assert.match(await own.text(), /<style>/); assert.match(own.headers.get("content-security-policy"), /default-src 'none'.*style-src 'sha256-/); assert.equal((await fetch(`${at}/nothing`)).status, 404);
}));

test("an address under /.well-known/ that does not exist is answered at once", () => alone({}, async (s, at) => {
  for (const method of ["GET", "HEAD", "POST"]) for (const path of ["/.well-known/nothing", "/.well-known/oauth-protected-resource", "/.well-known/agent-client/nothing"]) assert.equal((await fetch(`${at}${path}`, { method, signal: AbortSignal.timeout(2000) })).status, 404, `${method} ${path}`);
}));

test("limits: connections of a day and of the whole site, one address, and nothing from another site", () => alone({ limits: { connectionsADay: 2, connectsAMinute: 4 } }, async (s, at) => {
  const cookie = cookieOf(await fetch(`${at}/`)), send = (path, origin = at) => fetch(at + path, { method: "POST", redirect: "manual", headers: { cookie, origin, "content-type": "application/x-www-form-urlencoded" }, body: "handle=a@nobody.invalid" });
  assert.equal((await send("/agent/connect", "https://evil.example")).status, 403); assert.equal((await send("/lab/forget", "https://evil.example")).status, 403);
  for (let n = 0; n < 2; n++) assert.notEqual((await send("/agent/connect")).status, 429); assert.match(await (await send("/agent/connect")).text(), /in a day/);
  assert.equal((await fetch(`${at}/lab/cron`)).status, 404); await s.store.create("lab-day", "full", { full: true });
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

const LOOSE = { pagesAMinute: 1e6, connectsAMinute: 1e6, serverCallsAMinute: 1e6, pagesOfOne: 1e6, serverCallsOfOne: 1e6 };
test("limits: what they refuse writes nothing, and reads nothing once the instance knows; a made-up cookie costs nothing", async () => {
  const bucket = counting(memoryBucket()), cost = async fn => { const before = bucket.all(); await fn(); await new Promise(done => setTimeout(done, 50)); return bucket.all() - before; };
  await alone({ bucket, limits: { ...LOOSE, connectionsADay: 3, connectionsOfOne: 2 } }, async (s, at) => {
    const cookie = cookieOf(await fetch(`${at}/`)), send = from => fetch(`${at}/agent/connect`, { method: "POST", redirect: "manual", headers: { cookie, origin: at, "x-vercel-forwarded-for": from, "content-type": "application/x-www-form-urlencoded" }, body: "handle=a@nobody.invalid" });
    // One address has a part of the day, and so has the /64 of an IPv6 one. The last of the day is for whoever comes.
    for (let n = 0; n < 2; n++) assert.notEqual((await send(`2001:db8::${n}`)).status, 429); const wrote = bucket.n.write; assert.equal((await send("2001:db8:0:0:9::1")).status, 429); assert.equal(bucket.n.write, wrote); assert.equal(await cost(() => send("2001:db8::7")), 0);
    assert.notEqual((await send("192.0.2.1")).status, 429); await send("192.0.2.2"); assert.equal(bucket.n.write, wrote + 1); assert.equal(await cost(async () => { for (let n = 0; n < 20; n++) assert.equal((await send(`192.0.2.${n}`)).status, 429); }), 0);
    assert.ok(![...bucket.files.values()].some(f => /2001:db8|192\.0\.2/.test(f.text)));
    const other = cookie.replace(/.$/, c => c === "A" ? "E" : "A"); assert.equal(await cost(async () => { for (const c of [other, `lab-visitor=${"x".repeat(32)}`, `lab-visitor=${"x".repeat(32)}.${"x".repeat(43)}`]) for (const path of ["/", "/agent/callback?state=x"]) await fetch(at + path, { headers: { cookie: `${c}; agent-connect=${"y".repeat(43)}` }, redirect: "manual" }); }), 0); assert.ok(await cost(() => fetch(`${at}/`, { headers: { cookie } })) > 0);
  });
});

test("limits: signed calls and events over those of a day write nothing, and then cost nothing", async () => {
  const bucket = counting(memoryBucket()), w = await startWorld({ start: startLab, site: { store: undefined, bucket, limits: { ...LOOSE, eventsADay: 1 } } });
  try {
    const ana = await w.person("ana"), bo = await w.person("bo"), car = w.car(), day = new Date(w.now()).toISOString().slice(0, 10), quiet = () => new Promise(done => setTimeout(done, 100)); await ana.connect(); await ana.mandate(car); await w.drive(car);
    const call = w.lastCall(), { value, version } = await w.site.store.get("lab-day", `${day} calls`); await w.site.store.replace("lab-day", `${day} calls`, version, { ...value, n: 1e6 }); await quiet();
    const writes = () => bucket.n.write + bucket.n.mark; let before = writes(); assert.equal(await w.straight(call), "503"); assert.equal(writes(), before); before = bucket.all(); for (let n = 0; n < 5; n++) assert.equal(await w.straight(call), "503"); assert.equal(bucket.all(), before);
    // The mandate was the one event of today.
    assert.equal((await w.site.store.get("lab-day", `${day} events`)).value.n, 1); before = writes(); await ana.delegate(bo, [TOOL]).catch(() => {}); await quiet(); assert.equal(writes(), before);
    before = bucket.all(); assert.equal((await fetch(`${w.S}/agent/events`, { method: "POST", body: "x" })).status, 503); assert.equal(bucket.all(), before);
  } finally { await w.close(); }
});

test("the budget: all instances together stay under it, and then the site is closed at no cost until the next day", async () => {
  let t = Date.parse("2027-01-10T10:00:00Z"); const now = () => t, bucket = counting(memoryBucket({ now })), keys = [newKey()], names = ["read", "write", "mark", "remove", "list"];
  const instance = () => { const budget = createBudget(bucket, { most: 1000, now }), metered = budget.metered(bucket, names); return { bucket: metered, now, keys, limits: LOOSE, wrap: l => gated(budget, l), store: createBlobStore(metered, { now }) }; };
  await alone(instance(), (a, atA) => alone(instance(), async (b, atB) => {
    const cookie = cookieOf(await fetch(`${atA}/`)), many = async (n, ...at) => { const all = []; for (let i = 0; i < n; i += 20) all.push(...await Promise.all(Array.from({ length: 20 }, (_, k) => fetch(`${at[k % at.length]}/`, { headers: { cookie } }).then(r => r.status)))); return all; };
    const got = await many(600, atA, atB); assert.ok(got.includes(200)); assert.equal(got.at(-1), 503); assert.ok(bucket.all() <= 1000, `${bucket.all()}`); assert.ok(bucket.all() > 700, `${bucket.all()}`);
    const spent = bucket.all(); await many(40, atA, atB); assert.equal(bucket.all(), spent); const r = await fetch(atA); assert.equal(r.headers.get("retry-after"), String(14 * 3600));
    // One that starts now looks once, and not even its key is read.
    await alone(instance(), async (_, atC) => { await many(40, atC); assert.equal(bucket.all(), spent + 1); });
    t += 14 * 3600_000; assert.equal((await fetch(atA, { headers: { cookie } })).status, 200); assert.equal((await fetch(atB, { headers: { cookie } })).status, 200);
  }));
});

test("the budget: if the storage fails it is asked again after a while, and nothing runs meanwhile", async () => {
  let t = 1e12, asked = 0; const down = { read: async () => { asked++; throw new Error("down"); } }, budget = createBudget(down, { now: () => t }); assert.deepEqual(await Promise.all([budget.open(), budget.open()]), [false, false]); await budget.open(); assert.equal(asked, 1); assert.equal(budget.retryAfter(), 30); await assert.rejects(budget.metered({ x: async () => 1 }, ["x"]).x(), /used up/); t += 30_000; await budget.open(); assert.equal(asked, 2);
});

test("it does not start half configured", () => { assert.throws(() => createLab({ origin: ORIGIN, keys: [newKey()], store: createBlobStore(memoryBucket()) }), /background/); assert.throws(() => createLab({ origin: ORIGIN, keys: [], store: createBlobStore(memoryBucket()), background() {} }), /keys/); });

test("the periodic work goes with the requests: once an hour for all instances, and a failure does not touch the answer", async () => {
  let t = Date.parse("2027-01-10T10:00:00Z"); const now = () => t, bucket = memoryBucket({ now }), works = [], errors = [], keys = [newKey()], one = { now, bucket, keys, limits: { connections: 1 }, background: p => works.push(p), onError: (e, where) => errors.push(where) }, done = () => Promise.all(works.splice(0)), full = async s => (await s.store.get("lab-day", "full"))?.value.full;
  await alone(one, (a, atA) => alone(one, async (b, atB) => {
    let ticks = 0; const { list } = bucket; bucket.list = (start, cursor) => { if (start === "due/connection/" && !cursor) ticks++; return list(start, cursor); };
    await a.store.create("jti", "old", {}, { expiresAt: t + 1000 }); t += 2 * 86400_000; const old = [...bucket.files.keys()][0];
    assert.ok((await Promise.all(Array.from({ length: 12 }, (_, n) => fetch(n % 2 ? atA : atB)))).every(r => r.status === 200)); await done(); assert.equal(ticks, 1); assert.equal(await full(a), false); assert.equal(bucket.files.has(old), false);
    await a.store.create("connection", "x", { account: "nobody" }); t += 3599_000; await fetch(atA); await fetch(atB); await done(); assert.equal(ticks, 1); t += 2000; await fetch(atB); await fetch(atA); await done(); assert.equal(ticks, 2); assert.equal(await full(b), true); assert.deepEqual(errors, []);
    t += 3600_000; const { write } = bucket; bucket.write = async () => { throw new Error("down"); }; assert.equal((await fetch(atA)).status, 200); await fetch(atA); await done(); assert.deepEqual(errors, ["work"]);
    bucket.write = write; t += 61_000; await fetch(atA); await done(); assert.equal(ticks, 3);
  }));
});

test("the signing key: many first starts at once end with one, also if answers are lost, and the next start finds it", async () => {
  for (const lose of [null, () => true]) for (let n = 0; n < 10; n++) {
    const bucket = Object.assign(memoryBucket(), { lose }), all = await Promise.all(Array.from({ length: 16 }, () => siteKeys(bucket)));
    assert.equal(new Set(all.map(k => JSON.stringify(k))).size, 1); assert.equal(bucket.writes, 1); assert.deepEqual(await siteKeys(bucket), all[0]); assert.deepEqual([...bucket.files.keys()], [KEY_PATH]);
  }
  // Deleting what is old never comes across it.
  let t = 1e12; const bucket = memoryBucket({ now: () => t }), key = await siteKeys(bucket); t += 1000 * 86400_000; await createBlobStore(bucket, { now: () => t }).sweep(); assert.deepEqual(await siteKeys(bucket), key);
});

test("the signing key: one that cannot be used is an error that quotes nothing, and is not replaced; nothing starts without a store", async () => {
  const k = newKey();
  for (const text of [`{"keys":[{"d":"${k.d}"`, k.d, "null", "{}", '{"keys":[]}', '{"keys":{"length":0}}', JSON.stringify({ keys: [{ ...k, d: undefined }] }), JSON.stringify({ keys: [{ ...k, x: newKey().x }] })]) {
    const bucket = memoryBucket(); await bucket.write(KEY_PATH, text); await assert.rejects(siteKeys(bucket), e => e.message === "the signing key in the store cannot be used" && !e.cause); assert.equal((await bucket.read(KEY_PATH)).text, text); assert.equal(bucket.writes, 1);
  }
  const down = memoryBucket(); down.write = async () => { throw new Error("down"); }; await assert.rejects(siteKeys(down), /down/);
});

test("the function starts with the first request, once; the private part of the key is in no answer and no log", async () => {
  const bucket = memoryBucket(), read = bucket.read, logged = [], shown = []; let made = 0, down = true; bucket.read = path => down ? Promise.reject(new Error("down")) : read(path);
  const make = async () => { const keys = await siteKeys(bucket); made++; return createLab({ origin: ORIGIN, keys, store: createBlobStore(bucket), background() {} }).listener; }, listener = whenReady(make, e => logged.push(e.message));
  const server = http.createServer(listener); await new Promise(done => server.listen(0, "127.0.0.1", done)); const at = `http://127.0.0.1:${server.address().port}`, saved = {}; for (const m of ["log", "info", "warn", "error"]) { saved[m] = console[m]; console[m] = (...a) => logged.push(a.join(" ")); }
  try {
    assert.equal((await fetch(at)).status, 503); assert.deepEqual(logged, ["down"]); down = false; assert.ok((await Promise.all(Array.from({ length: 8 }, () => fetch(at)))).every(r => r.status === 200)); assert.equal(made, 1);
    const [key] = await siteKeys(bucket), set = await (await fetch(`${at}/agent/jwks.json`)).json(); assert.deepEqual(set.keys.map(k => [k.kid, k.d]), [[key.kid, undefined]]);
    for (const path of ["/", "/agent/jwks.json", "/.well-known/agent-client/client.json", `/${KEY_PATH}`, `/production/${KEY_PATH}`, "/lab/cron", "/mcp"]) shown.push(await (await fetch(at + path)).text()); assert.ok(![...shown, ...logged].some(x => x.includes(key.d)));
  } finally { Object.assign(console, saved); server.closeAllConnections(); server.close(); }
});
