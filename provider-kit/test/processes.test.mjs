// Several processes of a provider and of a site, each side on one durable store, over HTTP. What has to happen once is asked of
// all of them at the same time, and any of them is killed (SIGKILL) after each write it makes. On SQLite; and on Postgres
// too with STARTS_PSQL, the address of a test database, and PSQL_DRIVER, the path of a driver such as pg.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { fork } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createKeyRing } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { random, sha256 } from "../src/jose.mjs";
import { passkey } from "./person.mjs";
import { openStore } from "./process.mjs";
import { agree as says, TEAM } from "../../examples/teams/run.mjs";
import { startWorld, CLIENT, ISSUER, ORIGIN, TOOL } from "../../examples/mandates/world.mjs";

const sqlite = await import("node:sqlite").then(() => true, () => false), SECOND = 1000, LEASE = 181 * SECOND, PROGRAM = fileURLToPath(new URL("process.mjs", import.meta.url));
const FREE = { max_uses: 50, total: 100, stations: ["0"] }; let worlds = 0;

async function processes(where, fn, { providers = 3, sites = 2, team = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "xac-processes-")), effects = join(dir, "effects"), key = newKey(), siteKey = newKey(), secret = random(48), errors = []; writeFileSync(effects, "");
  const at = side => where === "sqlite" ? { file: join(dir, `${side}.db`) } : { url: process.env.STARTS_PSQL, driver: process.env.PSQL_DRIVER, schema: `p${process.pid}_${++worlds}_${side}`, make: true };
  let clock = 0; const now = () => Date.now() + clock, since = now(), stores = { provider: at("provider"), site: at("site") }, pools = { provider: [], site: [] }, turn = { provider: 0, site: 0 };
  const own = { provider: await openStore(stores.provider, now), site: await openStore(stores.site, now) }; for (const s of Object.values(stores)) delete s.make;
  /** What is in front of the processes of one side: the next one that lives gets the request. A connection that breaks stays broken. */
  const front = side => () => (req, res) => {
    const live = pools[side].filter(p => p.port), p = pools[side].find(p => p.first) ?? live[turn[side]++ % live.length]; if (!p) return void res.writeHead(503).end();
    const out = http.request({ host: "127.0.0.1", port: p.port, path: req.url, method: req.method, headers: req.headers, agent: false }, r => { res.writeHead(r.statusCode, r.headers); r.on("error", () => res.destroy()); r.pipe(res); }); out.on("error", () => res.destroy()); req.pipe(out);
  };
  const more = team ? TEAM : {}, w = await startWorld({ ...more, provider: { ...more.provider, store: own.provider, keys: createKeyRing({ keys: [key], endorsements: [] }, { now }), pairwiseSecret: secret, now, wrap: front("provider") }, site: { ...more.site, store: own.site, keys: [siteKey], now, wrap: front("site") } });
  const people = Object.fromEntries(Object.entries(w.people).map(([id, p]) => [id, { handle: p.handle, passkeys: p.passkeys.map(k => ({ id: k.id, publicKey: k.publicKey.export({ format: "jwk" }) })) }]));
  const providerAt = w.provider.browserOrigin, siteAt = w.site.browserOrigin;
  async function start(side) {
    const o = side === "provider" ? { role: side, people, sites: { [ORIGIN]: siteAt }, key, secret, browserOrigin: providerAt } : { role: side, providers: { [ISSUER]: providerAt }, key: siteKey, browserOrigin: siteAt, effects, origin: ORIGIN, since }, child = fork(PROGRAM, { env: { ...process.env, XAC_PROCESS: JSON.stringify({ ...o, team, where: stores[side], clock }) }, execArgv: ["--no-warnings"] }), p = { child, waits: new Map() }; let n = 0;
    p.gone = new Promise(done => child.once("exit", (code, signal) => { p.port = undefined; pools[side] = pools[side].filter(x => x !== p); for (const f of p.waits.values()) f(); done(signal); }));
    p.tell = m => new Promise(done => { if (!child.connected) return done(); const id = ++n; p.waits.set(id, done); child.send({ ...m, id }, () => {}); });
    await new Promise((done, failed) => { child.on("message", m => { if (m.port) { p.port = m.port; done(); } if (m.error) errors.push(`${side}, ${m.error}`); p.waits.get(m.done)?.(); p.waits.delete(m.done); }); p.gone.then(() => failed(new Error(`a process of the ${side} did not start`))); });
    pools[side].push(p); return p;
  }
  Object.assign(w, { pools, own, all: errors,
    /** The time goes on for everybody. */
    later: async ms => { clock += ms; w.skip(ms); await Promise.all(Object.values(pools).flat().map(p => p.tell({ clock }))); },
    /** The copy of the site that the provider holds, as it is an hour after it was read. */
    old: async () => { const id = sha256(CLIENT), { version, value } = await own.provider.get("site", id); await own.provider.replace("site", id, version, { ...value, fetchedAt: now() - 12 * 3600 * SECOND, keysAt: now() - 12 * 3600 * SECOND }); },
    ran: () => readFileSync(effects, "utf8").split("\n").filter(Boolean),
    /** A new process of this side gets every request until it is killed after its write number n. Answers whether it was. */
    doomed: async (side, n, act) => { const p = await start(side); p.first = true; await p.tell({ dieAfter: n }); const out = await act().catch(() => null), died = await Promise.race([p.gone.then(() => true), new Promise(done => setTimeout(done, 400, false))]); p.first = false; if (!died) { p.child.kill("SIGKILL"); await p.gone; } return { died, out }; } });
  try { await Promise.all([...Array(providers).fill("provider"), ...Array(sites).fill("site")].map(start)); await fn(w); }
  finally { for (const p of Object.values(pools).flat()) p.child.kill("SIGKILL"); await w.close(); await Promise.all(Object.values(own).map(s => s.close())); rmSync(dir, { recursive: true, force: true }); }
}
const units = async (w, id) => [(await w.state(id)).uses, (await w.listed(id)).calls.filter(c => c.unit).length];
/** No request of one of these is answered with a fault of the program. */
const calm = w => assert.deepEqual(w.all.filter(e => !/another time|fetch failed|ECONNRE|socket hang up|other side closed|answered 503|mandate of|delegation of/.test(e)), []);

for (const [where, skip] of [["sqlite", !sqlite && "node:sqlite is needed"], ["postgres", !process.env.STARTS_PSQL && "set STARTS_PSQL and PSQL_DRIVER to run it"]]) {
  test(`${where}: several processes at the same time: one use runs once, the limits hold, and three mandates at most`, { skip }, () => processes(where, async w => {
    const ana = await w.person("ana"); await ana.connect(); const car = w.car(), { id } = await ana.mandate(car, { ...FREE, max_uses: 3, total: 5 });
    const one = await w.makeUse(car, {}, { mandate: id }), got = await Promise.all(Array.from({ length: 30 }, () => w.sendUse(one))); assert.ok(got.every(g => g.status === 200), JSON.stringify(got)); assert.equal(w.ran().length, 1); await w.until("both count one", async () => (await units(w, id)).join() === "1,1");
    // Different ones, on their way together, and more than fit. One with a lower number that comes late pauses it (8.3): the owner resumes.
    for (let n = 0; n < 6; n++) {
      await w.later(61 * SECOND); // thirty in a minute are heard
      const many = await Promise.all(Array.from({ length: 12 }, () => null)); for (const i of many.keys()) many[i] = await w.makeUse(car, {}, { mandate: id }); await Promise.all(many.map((u, i) => new Promise(done => setTimeout(done, i * 40)).then(() => w.sendUse(u))));
      await w.until("nothing on its way", async () => !(await w.own.provider.get("mandate", id)).value.pending); if ((await w.state(id)).state === "paused") await ana.sign(await ana.go(`${w.P}/mandates/${id}/resume`), ana.siteKey);
    }
    assert.equal(w.ran().length, 3, "three in a day, however many ask"); assert.deepEqual(await units(w, id), [3, 3]); assert.equal(new Set(w.ran()).size, 3);
    // Four are signed at once beside the one that is on: two more fit.
    const drafts = []; for (let n = 0; n < 4; n++) { const list = await ana.go(`${w.P}/mandates`), code = await ana.post(list, "mandates/new", { connection: ana.connection.id, kind: "machine", name: `Car ${n}` }), draft = /mandates\/([\w-]+)">Type them/.exec(code.text)[1], { check } = await w.car().register({ issuer: ISSUER, code: />\s*([A-Z2-9]{8})<\/pre>/.exec(code.text)[1] }); drafts.push(await ana.post(await ana.post(await ana.go(`${w.P}/mandates/${draft}`), `mandates/${draft}/check`, { check }), `mandates/${draft}/review`, { a0: "1", "v0.0": "0", "v0.1.a": 15, "v0.1.b": 45, "v0.2": 24, max_uses: 1, hours: 24, total: 5, days: 30 })); }
    const signed = await Promise.all(drafts.map(d => ana.sign(d, ana.siteKey))); assert.deepEqual(signed.map(s => s.status).sort(), [200, 200, 409, 409]); assert.equal((await w.provider.provider.mandates.list("ana")).filter(m => m.state !== "ended").length, 3);
    // The end, pressed while uses arrive: nothing begins after it answered.
    await w.later(61 * SECOND); const next = signed.find(s => s.status === 200).url.split("/").pop(); await Promise.all([ana.post(await ana.go(`${w.P}/mandates/${next}`), `mandates/${next}/end`), ana.post(await ana.go(`${w.P}/mandates/${id}`), `mandates/${id}/end`), ...Array.from({ length: 8 }, async () => w.sendUse(await w.makeUse(car, {}, { mandate: id })))]);
    const after = w.ran().length; for (let n = 0; n < 8; n++) assert.equal((await w.sendUse(await w.makeUse(car, {}, { mandate: id }))).error, "ended"); assert.equal(w.ran().length, after); calm(w);
  }));

  test(`${where}: the copy of a site is old, and every process needs it at once: nobody gets an error`, { skip }, () => processes(where, async w => {
    const ana = await w.person("ana"); await ana.connect(); const codes = []; await w.later(2 * 3600 * SECOND);
    for (let n = 0; n < 8; n++) codes.push(/>\s*([A-Z2-9]{8})<\/pre>/.exec((await ana.post(await ana.go(`${w.P}/mandates`), "mandates/new", { connection: ana.connection.id, kind: "machine", name: `Car ${n}` })).text)[1]);
    await w.old(); const got = await Promise.allSettled(codes.map(code => w.car().register({ issuer: ISSUER, code }))); assert.deepEqual(got.filter(g => g.status === "rejected").map(g => g.reason.code), []);
  }, { providers: 5 }));

  for (const side of ["provider", "site"]) test(`${where}: a process of the ${side} is killed after each write of a use: it runs once at most, both count the same, and the next one goes on`, { skip }, () => processes(where, async w => {
    const ana = await w.person("ana"); await ana.connect(); const car = w.car(), { id } = await ana.mandate(car, FREE); let deaths = 0;
    for (let n = 1, whole = 0; whole < 1; n++) {
      assert.ok(n < 80); const before = w.ran().length, made = await w.makeUse(car, {}, { mandate: id }), { died } = await w.doomed(side, n, async () => w.sendUse(made)); if (died) deaths++; else whole++;
      // The device repeats the same bytes, as its program does, and somebody else has the work once the lease is over.
      const ask = () => w.sendUse(made).catch(() => ({})); let last = await ask(); if (last.state === "pending" || last.status >= 429 || !last.status) { await w.later(LEASE); let asked = 0; last = await w.until(`write ${n}: a last answer`, async () => { if (++asked % 20 === 0) await w.later(30 * SECOND); const a = await ask(); return a.status === 200 && a.state !== "pending" || (a.status >= 400 && ![429, 503].includes(a.status)) ? a : null; }); }
      const ran = w.ran().length - before; assert.ok(ran <= 1, `write ${n}: ran ${ran} times`); assert.equal(new Set(w.ran()).size, w.ran().length);
      if (last.state === "answered") assert.equal(ran, 1, `write ${n}`); if (["not_run", "answered_with_error"].includes(last.state) || last.status !== 200) assert.equal(ran, 0, `write ${n}: ${JSON.stringify(last)}`);
      if (side === "provider") { assert.deepEqual([last.state, ran], ["answered", 1], `write ${n}: ${JSON.stringify(last)}`); }
      await w.until(`write ${n}: both count the same`, async () => { const [a, b] = await units(w, id); return a === b || (last.state === "unknown" && a >= b); });
      if ((await w.state(id)).state === "paused") await ana.sign(await ana.go(`${w.P}/mandates/${id}/resume`), ana.siteKey); assert.equal((await w.state(id)).state, "active", `write ${n}`);
    }
    assert.ok(deaths > 3, `it was killed ${deaths} times`); calm(w);
  }));

  test(`${where}: a process is killed after each write while the owner signs, and while they end it: both sides agree afterwards`, { skip }, () => processes(where, async w => {
    const ana = await w.person("ana"); await ana.connect(); const live = async () => (await w.provider.provider.mandates.list("ana")).filter(m => m.state !== "ended"), press = async m => { await ana.post(await ana.go(`${w.P}/mandates/${m}`), `mandates/${m}/end`); }, agree = async what => w.until(what, async () => { const here = (await live()).map(m => `${m.id} ${m.state}`).sort(), there = (await w.site.agents.mandates.list("ana")).filter(m => !m.ended).map(m => `${m.id} active`).sort(); return here.join() === there.join(); }); let signs = 0, ends = 0;
    const review = async car => { const list = await ana.go(`${w.P}/mandates`), code = await ana.post(list, "mandates/new", { connection: ana.connection.id, kind: "machine", name: "My car" }), draft = /mandates\/([\w-]+)">Type them/.exec(code.text)[1], { check } = await car.register({ issuer: ISSUER, code: />\s*([A-Z2-9]{8})<\/pre>/.exec(code.text)[1] }); return ana.post(await ana.post(await ana.go(`${w.P}/mandates/${draft}`), `mandates/${draft}/check`, { check }), `mandates/${draft}/review`, { a0: "1", "v0.0": "0", "v0.1.a": 15, "v0.1.b": 45, "v0.2": 24, max_uses: 5, hours: 24, total: 5, days: 30 }); };
    for (let n = 1, whole = 0; whole < 1; n++) { assert.ok(n < 60); const page = await review(w.car()), { died } = await w.doomed("provider", n, () => ana.sign(page, ana.siteKey)); if (died) signs++; else whole++; await w.later(LEASE); await agree(`signing, write ${n}`); for (const m of await live()) await press(m.id); await agree(`signing, write ${n}, ended`); }
    for (let n = 1, whole = 0; whole < 1; n++) {
      assert.ok(n < 60); const { id } = await ana.mandate(w.car(), FREE), page = await ana.go(`${w.P}/mandates/${id}`), { died } = await w.doomed("provider", n, () => ana.post(page, `mandates/${id}/end`)); if (died) ends++; else whole++;
      await w.later(LEASE); await agree(`ending, write ${n}`); for (const m of await live()) await press(m.id); await agree(`ending, write ${n}, again`);
    }
    assert.ok(signs > 3 && ends > 1, `${signs} and ${ends}`); const car = w.car(), { id } = await ana.mandate(car, FREE); assert.equal((await w.drive(car)).state, "answered"); assert.equal((await w.state(id)).state, "active"); calm(w);
  }));

  test(`${where}: a process is killed after each write while the owner signs for another person, and while they end it: all agree afterwards`, { skip }, () => processes(where, async w => {
    const ana = await w.person("ana"), bo = await w.person("bo"); await ana.connect(); const P = w.provider.provider.delegations, live = async who => (await P.list(who)).filter(d => d.state !== "ended"); let signs = 0, ends = 0;
    const agree = async what => w.until(what, async () => { const [a, b] = await Promise.all(["ana", "bo"].map(live)), there = (await w.site.agents.delegates.list("ana")).filter(d => !d.ended).map(d => `${d.id} active`).sort().join(); return [a, b].every(l => l.map(d => `${d.id} ${d.state}`).sort().join() === there); });
    const press = async d => { await ana.post(await ana.go(`${w.P}/delegations/${d}`), `delegations/${d}/end`); };
    const review = async () => { await w.later(24 * 3600 * SECOND / 8); const ask = (await ana.post(await ana.go(`${w.P}/delegations`), "delegations/ask", { connection: ana.connection.id, handle: w.people.bo.handle, tool: [TOOL] })).url.split("/").pop(), made = await bo.make(await bo.sign(await bo.go(`${w.P}/delegations/${ask}`)), passkey()); return ana.post(await ana.go(`${w.P}/delegations/${ask}`), `delegations/${ask}/review`, { code: />\s*([A-Z2-9]{8})<\/pre>/.exec(made.text)[1], days: 90 }); };
    for (let n = 1, whole = 0; whole < 1; n++) { assert.ok(n < 60); const page = await review(), { died } = await w.doomed("provider", n, () => ana.sign(page, ana.siteKey)); if (died) signs++; else whole++; await w.later(LEASE); await agree(`signing, write ${n}`); for (const d of await live("ana")) await press(d.id); await agree(`signing, write ${n}, ended`); }
    for (let n = 1, whole = 0; whole < 1; n++) { assert.ok(n < 60); const id = (await ana.sign(await review(), ana.siteKey)).url.split("/").pop(), page = await ana.go(`${w.P}/delegations/${id}`), { died } = await w.doomed("provider", n, () => ana.post(page, `delegations/${id}/end`)); if (died) ends++; else whole++; await w.later(LEASE); await agree(`ending, write ${n}`); for (const d of await live("ana")) await press(d.id); await agree(`ending, write ${n}, again`); }
    assert.ok(signs > 3 && ends > 1, `${signs} and ${ends}`); calm(w);
  }));

  test(`${where}: another person approves: pressed on several processes at once it runs once, and a process that is killed after each write loses and repeats nothing`, { skip }, () => processes(where, async w => {
    const ana = await w.person("ana"), bo = await w.person("bo"); await ana.connect(); const d = await ana.delegate(bo, [TOOL]), P = w.provider.provider.delegations; let deaths = 0;
    const open = async () => { const { id } = await P.propose("bo", d.id, { tool: TOOL, args: { station: "MAD-014", minutes: 30, start: w.start() }, instruction: "Reserve it" }); return { id, page: await bo.go(`${w.P}/delegated/${id}`) }; }, ended = id => w.until("an end", async () => { const c = (await P.calls("bo", d.id)).find(c => c.id === id); return c.status === "approved" ? null : c; });
    { const { id, page } = await open(), other = await bo.go(`${w.P}/delegated/${id}`); await Promise.all([page, page, page, other, other, other].map(p => bo.sign(p, d.key))); assert.equal((await ended(id)).status, "sent"); assert.equal(w.ran().length, 1); }
    for (let n = 1, whole = 0; whole < 1; n++) {
      assert.ok(n < 60); const before = w.ran().length, { id, page } = await open(), { died } = await w.doomed("provider", n, () => bo.sign(page, d.key)); if (died) deaths++; else whole++;
      await w.later(LEASE); const c = await ended(id), ran = w.ran().length - before; assert.equal(ran, c.status === "sent" ? 1 : 0, `write ${n}: ${c.status}, ran ${ran}`); assert.ok(["sent", "open"].includes(c.status), `write ${n}: ${c.status}`);
      if (c.status === "sent") await w.until(`write ${n}: the owner sees it`, async () => (await P.calls("ana", d.id)).some(x => x.id === id && x.status === "sent")); else await bo.post(await bo.go(`${w.P}/delegated/${id}`), `delegated/${id}`, { decision: "", answer: "refuse" });
    }
    assert.ok(deaths > 3, `it was killed ${deaths} times`); calm(w);
  }));

  test(`${where}: a small team (0019): one yes and one run however many press, and a process that is killed while somebody is taken out leaves nothing of them, their yes neither`, { skip }, () => processes(where, async w => {
    const [ana, bo, cleo, dan] = await Promise.all(["ana", "bo", "cleo", "dan"].map(id => w.person(id))); await ana.connect(); const forBo = await ana.delegate(bo, [TOOL], { second: [TOOL] }), forCleo = await ana.delegate(cleo, [TOOL]), P = w.provider.provider.delegations; let outs = 0, signs = 0;
    const propose = async (who = "bo", d = forBo) => (await P.propose(who, d.id, { tool: TOOL, args: { station: "MAD-014", minutes: 30, start: w.start() }, instruction: "Reserve it" })).id, page = (me, id) => me.go(`${w.P}/delegated/${id}`), is = async id => (await P.calls("bo", forBo.id)).find(c => c.id === id), ended = id => w.until("an end", async () => { const c = await is(id); return c.status === "approved" ? null : c; });
    const calls = async () => (await w.own.provider.get("delegation", forBo.id)).value.calls.map(c => c.id), out = async d => ana.post(await ana.go(`${w.P}/delegations/team`), `delegations/${d.id}/remove`), known = (d, what) => w.until(`${what}: the site hears of it`, async () => { if ((await w.listed(d.id, "delegates"))?.ended) return true; await w.later(30 * SECOND); return false; });
    { // Two people say yes on several processes, and then the first one signs on all of them.
      const id = await propose(); assert.ok(!(await page(bo, id)).text.includes("data-passkey")); const yes = await Promise.all([ana, cleo, ana, cleo].map(async me => [me, await page(me, id)])), said = await Promise.all(yes.map(([me, p]) => me.sign(p))); assert.equal(said.filter(r => r.status === 200).length, 1, said.map(r => r.status).join()); assert.equal(w.ran().length, 0);
      const mine = await Promise.all([page(bo, id), page(bo, id)]); await Promise.all([...mine, ...mine, ...mine].map(p => bo.sign(p, forBo.key))); assert.equal((await ended(id)).status, "sent"); assert.equal(w.ran().length, 1);
    }
    // Taking Dan out is killed after each write. From the first one on, nothing that he prepared or agreed to leaves, on any process.
    for (let n = 1, whole = 0; whole < 1; n++) {
      assert.ok(n < 60); await w.later(6 * 3600 * SECOND); const forDan = await ana.delegate(dan, [TOOL]), before = w.ran().length, id = await propose(), own = await propose("dan", forDan); await says(w, dan, id); const mine = await page(bo, id), his = await page(dan, own);
      const { died } = await w.doomed("provider", n, () => out(forDan)); if (died) outs++; else whole++; await Promise.all([bo.sign(mine, forBo.key), dan.sign(his, forDan.key)]); await w.later(LEASE); await known(forDan, `out, write ${n}`);
      assert.equal(w.ran().length, before, `out, write ${n}`); const c = await is(id); assert.deepEqual([c.status, c.second], ["open", undefined], `out, write ${n}`); await cleo.sign(await page(cleo, id), undefined, { decision: "refuse" }); assert.equal((await is(id)).status, "cancelled");
    }
    // Bo's signature is killed after each write, and then Dan is taken out. What was noted for the holder before that goes on, once. The rest never leaves.
    for (let n = 1, whole = 0; whole < 1; n++) {
      assert.ok(n < 60); await w.later(6 * 3600 * SECOND); const forDan = await ana.delegate(dan, [TOOL]), before = w.ran().length, id = await propose(); await says(w, dan, id); const mine = await page(bo, id), { died } = await w.doomed("provider", n, () => bo.sign(mine, forBo.key)); if (died) signs++; else whole++;
      const noted = (await calls()).includes(id); await out(forDan); await w.later(LEASE); const c = await ended(id), ran = w.ran().length - before; assert.equal(ran, noted ? 1 : 0, `signing, write ${n}: ${c.status}, ran ${ran}`); assert.ok((noted ? ["sent"] : ["open", "not_sent"]).includes(c.status), `signing, write ${n}: ${c.status}`);
      await known(forDan, `signing, write ${n}`); if (c.status === "open") { await bo.sign(await page(bo, id), forBo.key).catch(() => {}); assert.equal(w.ran().length, before); await cleo.sign(await page(cleo, id), undefined, { decision: "refuse" }).catch(() => {}); }
    }
    assert.ok(outs > 1 && signs > 3, `${outs} and ${signs}`); assert.equal((await P.list("ana")).find(d => d.id === forCleo.id).state, "active"); assert.equal((await cleo.actFor(forCleo.id, TOOL, { station: "MAD-014", minutes: 30, start: w.start() })).status, "sent");
    w.all = w.all.filter(e => e !== "provider, delegation: the site answered 400"); calm(w); // the clock jumped while a notice was on its way, so its token was old: it is sent again, and known() saw it arrive
  }, { team: true }));
}
