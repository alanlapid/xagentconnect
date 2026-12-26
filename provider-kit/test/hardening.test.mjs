// The self-hosted program: what it refuses, what its check finds, and that a repeated request runs nothing twice,
// also across a restart on the same database.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createStandalone } from "../standalone/server.mjs";
import { exposureProblems, fileProblems, settingProblems } from "../standalone/safety.mjs";
import { newKey } from "../src/keys.mjs";
import { createSite, SITE } from "../../conformance/approval/site.mjs";
import { browser } from "./person.mjs";

const GOOD = { XAC_ISSUER: "https://agent.alan.example", XAC_HANDLE: "alan@alan.example" };
const SERVER = fileURLToPath(new URL("../standalone/server.mjs", import.meta.url));
const temp = () => mkdtempSync(join(tmpdir(), "xac-safe-"));

test("unsafe settings are refused, each with its reason", () => {
  assert.deepEqual(settingProblems(GOOD), []);
  for (const fine of [{ XAC_LISTEN: "::1" }, { XAC_LISTEN: "0.0.0.0", XAC_PRIVATE_PORT: "1" }, { XAC_TRUST_PROXY: "1" }, { XAC_NOTIFY_URL: "http://127.0.0.1:9000/n" }, { XAC_DRAFT_URL: "https://model.example/draft" }, { XAC_DRAFT_URL: "http://model:8080", XAC_ADAPTER_PLAIN_HTTP: "1" }])
    assert.deepEqual(settingProblems({ ...GOOD, ...fine }), [], JSON.stringify(fine));
  for (const [bad, about] of [[{ XAC_ISSUER: "http://agent.alan.example" }, /XAC_ISSUER/], [{ XAC_ISSUER: "https://203.0.113.7" }, /XAC_ISSUER/], [{ XAC_ISSUER: "https://localhost" }, /XAC_ISSUER/], [{ XAC_ISSUER: "https://a.example/path" }, /XAC_ISSUER/],
    [{ XAC_HANDLE: "alan" }, /XAC_HANDLE/], [{ PORT: "http" }, /PORT/], [{ XAC_TRUST_PROXY: "true" }, /XAC_TRUST_PROXY/], [{ XAC_LISTEN: "0.0.0.0" }, /XAC_LISTEN/], [{ XAC_LISTEN: "192.168.1.5" }, /XAC_LISTEN/],
    [{ XAC_NOTIFY_URL: "http://agent.example/n" }, /XAC_NOTIFY_URL/], [{ XAC_DRAFT_URL: "file:///tmp/x" }, /XAC_DRAFT_URL/], [{ NODE_TLS_REJECT_UNAUTHORIZED: "0" }, /certificates/]]) {
    const list = settingProblems({ ...GOOD, ...bad });
    assert.equal(list.length, 1, JSON.stringify(bad)); assert.match(list[0], about);
  }
});

test("data that other users can reach is refused", { skip: process.platform === "win32" }, () => {
  const dir = temp();
  try {
    writeFileSync(join(dir, "secrets.json"), "{}", { mode: 0o600 });
    assert.deepEqual(fileProblems(dir), []);
    chmodSync(join(dir, "secrets.json"), 0o640); assert.match(fileProblems(dir)[0], /secrets\.json: .*chmod 600/);
    chmodSync(join(dir, "secrets.json"), 0o600); chmodSync(dir, 0o755); assert.match(fileProblems(dir)[0], /chmod 700/);
    assert.deepEqual(fileProblems(join(dir, "not-there-yet")), []);
  } finally { rmSync(dir, { recursive: true }); }
});

test("the program does not start unsafely, and makes no secrets then", () => {
  const dir = temp(), data = join(dir, "data");
  try {
    const r = spawnSync(process.execPath, [SERVER], { env: { PATH: process.env.PATH, ...GOOD, XAC_DATA: data, XAC_LISTEN: "0.0.0.0" }, encoding: "utf8", timeout: 20_000 });
    assert.equal(r.status, 1); assert.match(r.stderr, /Not starting.*[\s\S]*XAC_LISTEN/); assert.equal(existsSync(data), false);
    execFileSync("mkdir", ["-m", "755", data]); chmodSync(data, 0o755);
    const s = spawnSync(process.execPath, [SERVER], { env: { PATH: process.env.PATH, ...GOOD, XAC_DATA: data }, encoding: "utf8", timeout: 20_000 });
    assert.equal(s.status, 1); assert.match(s.stderr, /chmod 700/); assert.equal(existsSync(join(data, "secrets.json")), false);
  } finally { rmSync(dir, { recursive: true }); }
});

test("the exposure check finds an open port, plain http, served secrets and an account nobody has made", async () => {
  const dir = temp(), meta = { status: 200, text: JSON.stringify({ issuer: GOOD.XAC_ISSUER }) };
  const world = answers => ({ addresses: ["192.0.2.10"], get: async url => answers[url] ?? null });
  const good = { "http://127.0.0.1:4000/.well-known/openid-configuration": meta, "https://agent.alan.example/.well-known/openid-configuration": meta };
  const levels = async answers => (await exposureProblems(GOOD, dir, world(answers))).filter(f => f.level !== "ok");
  try {
    assert.deepEqual(await levels(good), []);
    for (const [url, answer, level, about] of [
      ["http://192.0.2.10:4000/.well-known/openid-configuration", meta, "fail", /without TLS at/],
      ["http://agent.alan.example/.well-known/openid-configuration", meta, "fail", /close port 80/],
      ["http://agent.alan.example:4000/.well-known/openid-configuration", meta, "fail", /Port 4000/],
      ["https://alan.example/data/secrets.json", { status: 200, text: '{"pairwiseSecret":"x"}' }, "fail", /hands out your data/],
      ["https://agent.alan.example/account/setup", { status: 200, text: "<h1>Create your account</h1>" }, "warn", /No account is made yet/]]) {
      const found = await levels({ ...good, [url]: answer });
      assert.equal(found.length, 1, url); assert.equal(found[0].level, level); assert.match(found[0].text, about);
    }
    const off = await levels({});
    assert.deepEqual(off.map(f => f.level), ["warn", "fail"], "not running, and not reachable");
  } finally { rmSync(dir, { recursive: true }); }
});

// --- repeated requests --------------------------------------------------------------------------------

/** The standalone provider on a SQLite file, its owner, and the site of the approval battery, which runs each approval_id once. */
async function standalone(t) {
  let createSqliteStore; try { ({ createSqliteStore } = await import("../standalone/sqlite-store.mjs")); } catch { t.skip("node:sqlite needs Node 22.13 or later"); return null; }
  const dir = temp(), file = join(dir, "provider.db"), site = await createSite({ port: 0 });
  let clock = 0, made, store, lastRpc; const now = () => Date.now() + clock;
  const server = http.createServer((req, res) => {
    if (req.url.startsWith("/agents/") && req.method === "POST") { // keep the site's request, to send it once more
      const chunks = []; lastRpc = { path: req.url, headers: req.headers, chunks };
      const read = req.iterator.bind(req); req.iterator = o => (async function* () { for await (const c of read(o)) { chunks.push(c); yield c; } })();
    }
    made.listener(req, res);
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const origin = `http://localhost:${server.address().port}`, secrets = { pairwiseSecret: "test only ".repeat(5), keyRing: { keys: [newKey()], endorsements: [] } };
  const start = () => { store = createSqliteStore(file, { now }); made = createStandalone({ issuer: "https://provider.test", handle: "you@provider.test", store, secrets, now, inboxOnly: false, development: true, onError: () => {},
    local: { browserOrigin: origin, origins: { [SITE]: site.local } }, registrableDomain: h => h.split(".").slice(-2).join(".") }); };
  start();
  const person = browser();
  await person.submit(await person.go(`${origin}/account/setup`), { change: { code: await made.account.setupCode() } });
  await site.meet({ issuer: "https://provider.test", handle: "you@provider.test", origin });
  await site.connect(async url => (await person.submit(await person.go(url), { headers: { stay: "1" } })).headers.location);
  const work = async ms => { clock += ms; site.shift = clock; for (let n = 0; n < 20 && await made.provider.tick(); n++); };
  await work(1100);
  return {
    site, person, origin, work, get provider() { return made.provider; }, get lastRpc() { return lastRpc; },
    restart() { store.close(); start(); },
    async proposal() { const [c] = await made.provider.connections.list("owner"); const { id } = await made.provider.actions.propose({ ownerId: "owner", connectionId: c.id, tool: "save_note", args: { text: "blue" }, instruction: "Save a note: blue" }); return person.go(`${origin}/connections/proposals/${id}`); },
    status: async () => (await made.provider.actions.list("owner"))[0].status,
    async close() { server.closeAllConnections(); await new Promise(done => server.close(done)); await site.close(); store.close(); rmSync(dir, { recursive: true }); },
  };
}
const approvalIds = site => new Set(site.calls.map(c => c.approval));

test("a lost response and a restart: the repeat keeps its approval_id, and the action runs once", async t => {
  const w = await standalone(t); if (!w) return;
  try {
    w.site.answer = n => n === 1 ? "lost" : "result"; // the site runs it, and the answer never arrives
    const page = await w.proposal(); await w.person.submit(page);
    assert.equal(w.site.calls.length, 1); assert.equal(await w.status(), "approved");
    w.restart();
    await w.work(5000);
    assert.equal(w.site.calls.length, 2); assert.equal(approvalIds(w.site).size, 1); assert.equal(w.site.runs.length, 1); assert.equal(await w.status(), "sent");
    await w.person.submit(page); await w.work(60_000); // the same approval once more
    assert.equal(w.site.calls.length, 2); assert.equal(w.site.runs.length, 1);
  } finally { await w.close(); }
});

test("every response lost: the repeats stop after 15 minutes, the outcome is unknown, and it ran once", async t => {
  const w = await standalone(t); if (!w) return;
  try {
    w.site.answer = () => "lost"; await w.person.submit(await w.proposal());
    for (let i = 0; i < 40; i++) { await w.work(30_000); if (i % 10 === 0) w.restart(); }
    assert.ok(w.site.calls.length > 5); assert.equal(approvalIds(w.site).size, 1); assert.equal(w.site.runs.length, 1); assert.equal(await w.status(), "unknown");
    const sent = w.site.calls.length; await w.work(60 * 60_000); assert.equal(w.site.calls.length, sent);
  } finally { await w.close(); }
});

test("a site's message sent again after a restart is the same message", async t => {
  const w = await standalone(t); if (!w) return;
  try {
    const task = await w.site.write("Is Monday fine?");
    const { path, headers, chunks } = w.lastRpc, body = Buffer.concat(chunks).toString();
    w.restart();
    const again = await new Promise((done, failed) => http.request(w.origin + path, { method: "POST", headers }, r => { let text = ""; r.on("data", c => text += c); r.on("end", () => done({ status: r.statusCode, text })); }).on("error", failed).end(body));
    assert.equal(again.status, 200); assert.equal(JSON.parse(again.text).result.task.id, task);
    assert.equal((await w.provider.messages.list("owner")).length, 1);
  } finally { await w.close(); }
});
