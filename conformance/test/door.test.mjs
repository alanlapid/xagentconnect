// The side of proposal 0012 that looks for a door: the program find-door.mjs, against the vectors, against hosts that answer
// what each case says, and against the website kit with its door on. The numbers are the cases of its section 7.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { CONNECT, DOOR, findDoor, hostOf, PAP, readDoor, readPap } from "../lib/door.mjs";
import { safeFetch } from "../lib/safe-fetch.mjs";
import { main } from "../find-door.mjs";
import { SITE, world } from "../../site-kit/test/world.mjs";

const file = (host, change = {}) => ({ version: "1", domain: host, client_id: `https://${host}/.well-known/agent-client/client.json`, profile_versions: ["0.1"], ...change });
const pap = (host, change = {}) => { const { domain, ...d } = file(host); return { organization: { domain: host }, extensions: { "xagentconnect.com/door": [{ ...d, ...change }] } }; };
const json = (v, status = 200) => ({ status, type: "application/json", text: typeof v === "string" ? v : JSON.stringify(v) }), HOME = { status: 200, type: "text/html; charset=utf-8", text: "<h1>Shop</h1>" }, gone = { status: 404, type: "text/plain", text: "" };
/** pages: { "host/path": answer }. What is not there is a 404, and a host without any page does not exist. */
function hosts(pages) {
  const asked = [], sent = [];
  return { asked, sent, fetch: async (url, init) => { const u = new URL(url); asked.push(u.host + u.pathname + u.search); sent.push(init); if (!Object.keys(pages).some(k => k.startsWith(`${u.host}/`))) throw Object.assign(new Error("no such name"), { code: "ENOTFOUND" });
    const a = pages[u.host + u.pathname] ?? gone; return { status: a.status, headers: new Headers({ "content-type": a.type, ...a.headers }), text: a.text }; } };
}

test("1 to 9, 12 and 14: the program reads each answer of the vectors as they say", () => {
  const { cases } = JSON.parse(readFileSync(new URL("../../drafts/v0.2/vectors/door-cases.json", import.meta.url), "utf8")); assert.ok(cases.length >= 18);
  for (const { host, answer: a, expected, name } of cases) assert.equal(readDoor(host, { status: a.status, type: a.type, text: a.body }).state, expected, name);
});

test("4 and 5: a file that names another host, or a client_id that is not under the path of this one, opens no door", async () => {
  for (const change of [{ domain: "other.example" }, { client_id: "https://other.example/.well-known/agent-client/client.json" }, { client_id: "https://shop.example/client.json" }, { client_id: "https://shop.example/.well-known/agent-client/client.json?a=1" }, { client_id: "https://shop.example/.well-known/agent-client/../../client.json" }, { client_id: "https://shop.example/.well-known/agent-client/%2e%2e/%2e%2e/client.json" }]) {
    const w = hosts({ [`shop.example${DOOR}`]: json(file("shop.example", change)), [`shop.example${PAP}`]: json(pap("shop.example")), [`www.shop.example${DOOR}`]: json(file("www.shop.example")) }), r = await findDoor("shop.example", w);
    assert.equal(r.state, "error", JSON.stringify(change)); assert.equal(r.address, undefined); assert.deepEqual(w.asked, [`shop.example${DOOR}`], "and no other place is read");
  }
});

test("6: a redirect is no file, also to the same host, and nobody follows it", async t => {
  const seen = [], s = http.createServer((q, a) => { seen.push(q.url); a.writeHead(301, { location: "/other.json", "content-type": "application/json" }).end(); }); await new Promise(done => s.listen(0, "127.0.0.1", done)); t.after(() => { s.closeAllConnections(); s.close(); });
  const said = [], at = `http://127.0.0.1:${s.address().port}`; assert.equal(await main(["shop.example", "--map", `https://shop.example=${at}`, "--map", `https://www.shop.example=${at}`], { say: l => said.push(l) }), 1);
  assert.deepEqual(seen, [DOOR, PAP, DOOR, PAP]); assert.equal(said.join(), "No door at shop.example nor at www.shop.example.");
});

test("7: where the home page answers for any address there is no file, and the PAP file may be read", async () => {
  const w = hosts({ [`shop.example${DOOR}`]: HOME, [`shop.example${PAP}`]: json(pap("shop.example")) }), r = await findDoor("shop.example", w);
  assert.deepEqual([r.state, r.host, r.address], ["door", "shop.example", `https://shop.example${CONNECT}`]); assert.deepEqual(w.asked, [`shop.example${DOOR}`, `shop.example${PAP}`]);
  for (const [bad, state] of [[pap("other.example"), "error"], [pap("shop.example", { client_id: "https://other.example/.well-known/agent-client/client.json" }), "error"], [pap("shop.example", { version: "2" }), "error"], [{ extensions: { "xagentconnect.com/door": {} } }, "error"], [{ organization: { domain: "shop.example" } }, "none"], [{ extensions: { "other.example/door": [] } }, "none"]]) assert.equal(readPap("shop.example", json(bad)).state, state, JSON.stringify(bad));
});

test("8: a file that is JSON and wrong is an error, also with a right PAP file and a right file at the other host", async () => {
  for (const text of ["{", "[]", "null", JSON.stringify(file("shop.example", { version: 1 })), JSON.stringify(file("shop.example", { profile_versions: [] })), JSON.stringify(file("shop.example")).replace("{", '{"domain":"other.example",'), JSON.stringify(file("shop.example", { more: "x".repeat(5000) }))]) {
    const w = hosts({ [`shop.example${DOOR}`]: json(text), [`shop.example${PAP}`]: json(pap("shop.example")), [`www.shop.example${DOOR}`]: json(file("www.shop.example")) });
    assert.equal((await findDoor("shop.example", w)).state, "error", text.slice(0, 40)); assert.equal(w.asked.length, 1);
  }
  for (const status of [401, 403, 429, 500, 503]) assert.equal((await findDoor("shop.example", hosts({ [`shop.example${DOOR}`]: json(file("shop.example"), status) }))).state, "error", String(status));
});

test("9: what else the file says is ignored, and nothing of it is given back or shown", async () => {
  const more = { message: "PAY-NOW", connect_url: "https://evil.example/PAY-NOW", price: "PAY-NOW" }, w = hosts({ [`shop.example${DOOR}`]: json(file("shop.example", more)) }), r = await findDoor("shop.example", w);
  assert.deepEqual(r, { state: "door", host: "shop.example", address: `https://shop.example${CONNECT}`, versions: ["0.1"], speaks: true, tried: [`https://shop.example${DOOR}`] });
  const wrong = await findDoor("shop.example", hosts({ [`shop.example${DOOR}`]: json(file("shop.example", { ...more, version: "PAY-NOW", domain: "PAY-NOW" })) })); assert.equal(wrong.state, "error"); assert.ok(!JSON.stringify(wrong).includes("PAY-NOW"), JSON.stringify(wrong));
});

test("10: a host that resolves to a private address is refused before any request", async () => {
  for (const address of ["10.0.0.5", "127.0.0.1", "169.254.169.254", "::1"]) {
    let requests = 0; const looked = [], r = await findDoor("inside.example", { fetch: (url, init) => safeFetch(url, { ...init, lookup: async host => { looked.push(host); return [{ address: "93.184.216.34", family: 4 }, { address, family: address.includes(":") ? 6 : 4 }]; }, request: () => { requests++; throw new Error("a request left"); } }) });
    assert.equal(r.state, "error", address); assert.match(r.why, /public addresses/); assert.equal(requests, 0); assert.deepEqual(looked, ["inside.example"]);
  }
  for (const said of ["127.0.0.1", "[::1]", "localhost:80"]) assert.equal((await findDoor(said, { fetch: (u, init) => safeFetch(u, { ...init, request: () => assert.fail("a request left") }) })).state, "error", said);
});

test("13: shop.example leads to www.shop.example, which has the file: its door, and that host is the one shown", async () => {
  const away = { status: 301, type: "text/plain", text: "", headers: { location: "https://www.shop.example/" } }, pages = { [`shop.example${DOOR}`]: away, [`shop.example${PAP}`]: away, [`www.shop.example${DOOR}`]: json(file("www.shop.example")) };
  const r = await findDoor("shop.example", hosts(pages)); assert.deepEqual([r.state, r.host, r.address], ["door", "www.shop.example", `https://www.shop.example${CONNECT}`]);
  // And the other way round, also where the host that was said does not exist.
  const back = await findDoor("www.shop.example", hosts({ [`shop.example${DOOR}`]: json(file("shop.example")) })); assert.deepEqual([back.state, back.host], ["door", "shop.example"]);
});

test("14: the same, and the file at www.shop.example names shop.example: no door", async () => {
  const r = await findDoor("shop.example", hosts({ [`www.shop.example${DOOR}`]: json(file("shop.example")), [`www.shop.example${PAP}`]: json(pap("www.shop.example")) })); assert.deepEqual([r.state, r.host, r.address], ["error", "www.shop.example", undefined]);
});

test("15: only the host that was said and the same with or without www. are asked", async () => {
  const pages = { [`shop.example/`]: HOME, [`book.shop.example${DOOR}`]: json(file("book.shop.example")), [`example${DOOR}`]: json(file("example")) }, w = hosts(pages), r = await findDoor("shop.example", w);
  assert.equal(r.state, "none"); assert.deepEqual([...new Set(w.asked.map(a => a.split("/")[0]))], ["shop.example", "www.shop.example"]);
  for (const said of ["", "shop.example/x", "https://shop.example", "ana@shop.example", "shop.example?x", "a b"]) assert.throws(() => hostOf(said), said); assert.equal(hostOf(" Shop.Example "), "shop.example");
});

test("rule 4: looking sends nothing about the person: a GET of two fixed addresses, with no cookie and no reason", async () => {
  const w = hosts({ "shop.example/": HOME }); await findDoor("shop.example", w); assert.deepEqual([...new Set(w.asked)].sort(), [DOOR, PAP].flatMap(p => [`shop.example${p}`, `www.shop.example${p}`]).sort());
  for (const init of w.sent) { assert.deepEqual(init.headers, { accept: "application/json" }); assert.equal(init.method, undefined); assert.equal(init.body, undefined); }
});

// --- with the website kit ------------------------------------------------------------------------------------------
/** The website kit with its door, and a provider that counts what it is asked. */
async function shop(t, options) { const w = await world({ provider: {}, site: { door: true }, ...options }); t.after(w.close); w.find = (more = {}) => findDoor("shop.example", { fetch: async (url, init) => { const u = new URL(url); if (u.origin !== SITE) throw Object.assign(new Error("no"), { code: "ENOTFOUND" }); const r = await fetch(w.siteAt + u.pathname, { ...init, headers: init.headers, redirect: "manual" }); return { status: r.status, headers: r.headers, text: await r.text() }; }, ...more }); return w; }

test("1: the website kit gives the same bytes with and without a cookie", async t => {
  const w = await shop(t), get = async headers => { const r = await fetch(w.siteAt + DOOR, { headers }); return [r.status, r.headers.get("content-type"), r.headers.get("set-cookie"), await r.text()]; }, bare = await get({});
  assert.deepEqual(bare.slice(0, 3), [200, "application/json", null]); assert.deepEqual(await get({ cookie: "session=ana; xac=1", "x-account": "me" }), bare); await w.connect(); assert.deepEqual(await get({ "x-account": "me" }), bare, "nor does a connection change it");
});

test("11: through the door to the page, and the person does not press: no connection, and no provider hears of it", async t => {
  const w = await shop(t), r = await w.find(); assert.deepEqual([r.state, r.host, r.speaks], ["door", "shop.example", true]);
  const at = path => fetch(w.siteAt + path, { redirect: "manual", headers: { "x-account": "me" } }), step = await at(`${new URL(r.address).pathname}?handle=eve@evil.example`); assert.equal(step.status, 303); assert.equal(step.headers.get("location"), "/agent/connect");
  const page = await at(step.headers.get("location")), html = await page.text(); assert.equal(page.status, 200); assert.match(html, /<h1>Connect your agent</); assert.ok(!html.includes("eve@evil.example")); assert.equal(page.headers.get("set-cookie"), null, "nothing begins");
  assert.deepEqual(w.toProvider, []); assert.equal(await w.shop.connection("me"), null); assert.equal((await w.provider.connections.list("a")).length, 0);
  await w.connect(); assert.equal((await w.shop.connection("me")).version, "0.1", "it is the press that connects");
});

test("12: no version in common: there is a door and the page opens, and the connection does not start", async t => {
  const w = await shop(t), r = await w.find({ versions: ["9.0"] }); assert.deepEqual([r.state, r.versions, r.speaks], ["door", ["0.1"], false]);
  const page = await fetch(w.siteAt + "/agent/connect", { headers: { "x-account": "me" } }); assert.equal(page.status, 200); await page.text();
  w.siteFetch = async (u, init) => { if (u.pathname !== "/.well-known/openid-configuration") return; const m = { ...w.provider.metadata(), agent_profile_versions_supported: ["9.0"] }, text = JSON.stringify(m); return { status: 200, headers: new Headers({ "content-type": "application/json" }), text, json: m, size: text.length }; };
  const start = await w.start(); assert.ok(start.status >= 400, `status ${start.status}`); assert.ok(!w.toProvider.some(x => /authorize/.test(x.path))); assert.equal(await w.shop.connection("me"), null);
});

test("the program says the host and the address, and never that the site is safe", async t => {
  const w = await shop(t), said = [], wrong = []; assert.equal(await main(["shop.example", "--map", `${SITE}=${w.siteAt}`], { say: l => said.push(l) }), 0);
  assert.match(said[0], /^shop\.example\nOpen this page to connect your agent: https:\/\/shop\.example\/\.well-known\/agent-client\/connect\n/); assert.match(said[0], /does not say that the site is safe/);
  assert.equal(await main([], { complain: l => wrong.push(l) }), 2); assert.equal(await main(["https://shop.example/x"], { complain: l => wrong.push(l) }), 2); assert.equal(wrong.length, 2);
});
test("a large page where the file was asked for is no file, over the real fetch (0012, 5)", async () => {
  const { safeFetch } = await import("../lib/safe-fetch.mjs"), { EventEmitter } = await import("node:events");
  for (const [status, type] of [[404, "text/html"], [200, "text/html; charset=utf-8"], [404, "text/plain"]]) {
    const net = { lookup: async () => [{ address: "93.184.215.14", family: 4 }], request: (_u, _o, answered) => {
      const req = new EventEmitter(); let gone = false; req.destroy = e => { gone = true; if (e) req.emit("error", e); };
      req.end = () => queueMicrotask(() => { const res = new EventEmitter(); res.statusCode = status; res.rawHeaders = ["content-type", type]; answered(res); for (let n = 0; n < 3 && !gone; n++) res.emit("data", Buffer.alloc(20 * 1024, "a")); if (!gone) res.emit("end"); });
      return req;
    } };
    const out = await findDoor("shop.example", { fetch: (url, init) => safeFetch(url, { ...init, ...net }) });
    assert.equal(out.state, "none", `${status} ${type}: ${out.why}`); assert.ok(out.tried.some(u => u.includes("www.shop.example")), "the other host is tried too");
  }
});
