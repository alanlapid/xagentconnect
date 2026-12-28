// The parts on their own: stores, keys, fetching, patterns, schemas, handles, passkeys and the self-hosted account.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { EventEmitter } from "node:events";
import { generateKeyPairSync } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkStore, createMemoryStore, createPostgresStore, isStorable, POSTGRES_SCHEMA, storable } from "../src/store.mjs";
import { ADVANCE, compromise, createKeyRing, newKey, retire, rotate } from "../src/keys.mjs";
import { decodeJwt, verifiedBy } from "../src/jose.mjs";
import { isPublicAddress, safeFetch } from "../src/safe-fetch.mjs";
import { compile } from "../src/regex.mjs";
import { sseReader, sseResponse } from "../src/sse.mjs";
import { network } from "../src/network.mjs";
import { createPages, linksTo } from "../src/pages.mjs";
import { commonSchemaProblem, commonToolProblems, patternSize } from "../../conformance/lib/common-schema.mjs";
import { elements } from "../../conformance/test/module-readers.mjs";
import { isMultiple, parseStrict, prepare, problemWith, usableTools } from "../src/schema.mjs";
import { normalizeHandle } from "../src/handle.mjs";
import { publicKey, startOf, verifyAssertion } from "../src/passkey.mjs";
import { loadSecrets } from "../standalone/server.mjs";
import { startDev } from "../dev/server.mjs";
import { browser, passkey, unescape } from "./person.mjs";

const at = p => new URL(p, import.meta.url);

test("the memory store keeps its promises", async () => assert.deepEqual(await checkStore(createMemoryStore()), []));
test("the SQLite store keeps its promises", async t => {
  let make; try { ({ createSqliteStore: make } = await import("../standalone/sqlite-store.mjs")); } catch { return t.skip("node:sqlite needs Node 22.13 or later"); }
  const dir = mkdtempSync(join(tmpdir(), "xac-db-")), store = make(join(dir, "a.db"));
  try { assert.deepEqual(await checkStore(store), []); await store.prune(); } finally { store.close(); rmSync(dir, { recursive: true }); }
});
// PSQL_TEST is the address of an empty test database, and PSQL_DRIVER the path of a driver such as pg.
test("the Postgres store keeps its promises", { skip: !process.env.PSQL_TEST && "set PSQL_TEST and PSQL_DRIVER to run it" }, async () => {
  const { default: pg } = await import(process.env.PSQL_DRIVER ?? "pg"), pool = new pg.Pool({ connectionString: process.env.PSQL_TEST });
  try { await pool.query(POSTGRES_SCHEMA); const store = createPostgresStore((text, params) => pool.query(text, params)); assert.deepEqual(await checkStore(store), []); await store.prune(); } finally { await pool.end(); }
});
test("checkStore finds a store whose create is not atomic", async () => {
  const s = createMemoryStore(), bad = { ...s, create: async (k, id, v, o) => { const had = await s.get(k, id); await new Promise(d => setImmediate(d)); if (had) return false; await s.take(k, id); return s.create(k, id, v, o); } };
  assert.match((await checkStore(bad)).join(), /create: exactly one/);
});

/** Refuses what jsonb of Postgres refuses. */
const picky = s => { const no = v => { if (!isStorable(JSON.stringify(v))) throw new Error("unsupported Unicode escape sequence"); }; return { ...s, create: async (k, i, v, o) => { no(v); return s.create(k, i, v, o); }, replace: async (k, i, n, v, o) => { no(v); return s.replace(k, i, n, v, o); } }; };
test("a store that refuses some characters is found, and storable() makes them safe", async () => {
  assert.match((await checkStore(picky(createMemoryStore()))).join(), /create: accepts U\+0000.*replace: accepts U\+0000/s);
  assert.deepEqual(storable({ "a\0": ["b\0\ud800c", 1, null, undefined], ok: "😀" }), { "a\ufffd": ["b\ufffd\ufffdc", 1, null, undefined], ok: "😀" });
  const same = { a: "\\u0000 is only written about", b: "\\\\ud800 too" }; assert.equal(isStorable(JSON.stringify(same)), true); assert.equal(storable(same), same); assert.equal(isStorable(JSON.stringify("\\\0")), false);
  const written = []; await createPostgresStore((text, params) => { written.push(...params); return []; }).create("a", "b", { t: "x\0" }); assert.ok(written.includes('{"t":"x\ufffd"}'));
});
test("both copies of the fetch rules and of the event stream reader are the same files", () => { for (const f of ["safe-fetch", "sse"]) assert.equal(readFileSync(at(`../src/${f}.mjs`), "utf8"), readFileSync(at(`../../conformance/lib/${f}.mjs`), "utf8"), f); });
/** How long something takes, in ms. The limits below are far above a linear run and far below a quadratic one. */
const timed = fn => { const start = performance.now(); fn(); return performance.now() - start; };
test("an event stream is read once, however it is cut", async () => {
  const good = { jsonrpc: "2.0", id: 1, result: { a: "é\u2028" } }, text = `\uFEFF: hi\r\n\r\ndata: {"id":1,"method":"x"}\r\rdata: {"jsonrpc":"2.0",\r\ndata:"id":1,"result":{"a":"é\u2028"}}\r\n\r\ndata: {"id":1,"result":2}\n\n`;
  for (const size of [1, 2, 3, 7, 1000]) { const read = sseReader(1); let got; for (let i = 0; i < text.length && !got; i += size) got = read(text.slice(i, i + size)); assert.deepEqual(got, good, String(size)); }
  assert.equal(sseResponse('data: {"id":1,"result":1}\n', 1), undefined);
  assert.ok(timed(() => { for (const junk of ["a\r\n", "data: x\n", "\n", "x"]) { const read = sseReader(1); for (let i = 0; i < 256 * 1024 / junk.length; i++) for (const c of junk) read(c); } }) < 2000);
  // Through the fetch: each byte in a piece of its own.
  const bytes = Buffer.from("a\r\n".repeat(80_000)), request = (u, o, cb) => { const req = new EventEmitter(); req.destroy = () => {}; req.end = () => setImmediate(() => { const res = new EventEmitter(); Object.assign(res, { statusCode: 200, rawHeaders: ["content-type", "text/event-stream"] }); cb(res); for (let i = 0; i < bytes.length; i++) res.emit("data", bytes.subarray(i, i + 1)); res.emit("end"); }); return req; };
  const read = sseReader(1), start = performance.now(); let n = 0; await safeFetch("https://a.example/", { lookup: async () => [{ address: "8.8.8.8", family: 4 }], request, onText: piece => { n += piece.length; return !!read(piece); } }); assert.equal(n, bytes.length); assert.ok(performance.now() - start < 3000);
});
test("links in a hostile text take linear time, and a very long one is left out", () => {
  for (const s of ["https://" + ")".repeat(256 * 1024) + "a", "https://".repeat(32_000), "https://a ".repeat(26_000)]) assert.ok(timed(() => assert.deepEqual(linksTo(s, "https://a.example"), [])) < 1500);
  assert.deepEqual(linksTo(`https://a.example/${"x".repeat(3000)} (https://a.example/y).`, "https://a.example"), ["https://a.example/y"]);
});
test("only public addresses", () => {
  for (const a of ["127.0.0.1", "10.1.2.3", "172.31.0.1", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "192.0.2.1", "::1", "::", "fe80::1", "fc00::1", "ff02::1", "::ffff:10.0.0.1", "::ffff:8.8.8.8", "64:ff9b::a00:1", "2002:a00:1::", "2001:0:1::", "2001:db8::1", "x"]) assert.equal(isPublicAddress(a), false, a);
  for (const a of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111", "2a00:1450:4003::1"]) assert.equal(isPublicAddress(a), true, a);
});
test("fetching: private and mixed answers refused, the checked address used, size, time and redirects bounded", async () => {
  const fake = (status, chunks, { headers = [], end = true } = {}) => (u, o, cb) => { const req = new EventEmitter(); fake.options = o; fake.count = (fake.count ?? 0) + 1;
    req.destroy = e => { if (e) req.emit("error", e); }; req.end = () => setImmediate(() => { const res = new EventEmitter(); Object.assign(res, { statusCode: status, rawHeaders: headers }); cb(res); for (const c of chunks) res.emit("data", Buffer.from(c)); if (end) res.emit("end"); }); return req; };
  const names = list => async () => list.map(address => ({ address, family: address.includes(":") ? 6 : 4 })), go = (o, url = "https://a.example/x") => safeFetch(url, { lookup: names(["8.8.8.8"]), request: fake(200, ["{}"]), ...o });
  for (const list of [["127.0.0.1"], ["8.8.8.8", "10.0.0.1"], []]) await assert.rejects(go({ lookup: names(list) }), { code: "not_public" });
  for (const url of ["https://127.0.0.1/", "https://[::1]/", "https://169.254.169.254/latest", "https://2130706433/", "https://0x7f.1/"]) await assert.rejects(go({}, url), { code: "not_public" }, url);
  for (const url of ["http://a.example/", "file:///etc/passwd", "https://u:p@a.example/"]) await assert.rejects(go({}, url), { code: "not_https" }, url);
  assert.deepEqual((await go({})).json, {}); await new Promise(done => fake.options.lookup("a.example", { all: true }, (e, list) => { assert.deepEqual(list, [{ address: "8.8.8.8", family: 4 }]); done(); }));
  await assert.rejects(go({ request: fake(200, ["x".repeat(20)]), limit: 10 }), { code: "too_large" }); await assert.rejects(go({ request: fake(200, ["x"], { end: false }), timeout: 30 }), { code: "timeout" }); await assert.rejects(go({ lookup: () => new Promise(() => {}), timeout: 30 }), { code: "timeout" });
  fake.count = 0; assert.equal((await go({ request: fake(302, [""], { headers: ["Location", "https://127.0.0.1/"] }) })).status, 302); assert.equal(fake.count, 1);
  assert.equal((await go({ request: fake(200, ["data: a\n\n"], { end: false, headers: ["Content-Type", "text/event-stream"] }), onText: t => t.includes("a") })).text, "data: a\n\n");
});

test("keys: rotation is endorsed, waits, and survives a retirement; a compromise forgets the chain", async () => {
  let clock = 1e12; const now = () => clock, iss = "https://p.example", first = { keys: [newKey()], endorsements: [] }, old = first.keys[0].kid;
  const ring = await rotate(first, iss, { now }), next = ring.keys[1].kid; assert.equal(createKeyRing(ring, { now }).current().kid, old); assert.equal(createKeyRing(ring, { now }).jwks().length, 2); await assert.rejects(rotate(ring, iss, { now }), /under way/); assert.throws(() => retire(ring, old, { now }), /signs now/);
  assert.ok(ADVANCE >= 3600_000); clock += ADVANCE; const live = createKeyRing(ring, { now }); assert.equal(live.current().kid, next);
  const e = decodeJwt(ring.endorsements[0]); assert.deepEqual([e.header.typ, e.claims.iss, e.claims.jwk.kid, "d" in e.claims.jwk], ["agent-key+jwt", iss, next, false]); assert.ok(verifiedBy(ring.endorsements[0], createKeyRing(first).jwks()));
  const retired = retire(ring, old, { now }); assert.equal(retired.keys.length, 1); assert.equal(retired.endorsements.length, 1);
  const lost = compromise(ring, old, { now }); assert.equal(lost.endorsements.length, 0); assert.deepEqual(lost.keys.map(k => k.kid), [next]); const alone = compromise(first, old, { now }); assert.equal(alone.keys.length, 1); assert.notEqual(alone.keys[0].kid, old);
  assert.throws(() => createKeyRing({ keys: [] }), /at least one/);
});

test("patterns: the same answers as the usual engine, in linear time, and a clear no to the rest", () => {
  const texts = ["", "a", "ab", "aab", "abc", "A-100", "x A-1", "2026-12-23", "a.b", "a\nb", "é", "😀", "aaaa", "_x9", " ", "-", "]", "foo@bar.example"];
  for (const p of ["", "a", "^a", "b$", "^$", "a|b", "^(a|b)+$", "^a{2}$", "^a{2,}$", "^a{1,3}b?$", "[a-c]+", "[^a-c]", "^[A-Z]-[0-9]{1,6}$", "^\\d{4}-\\d{2}-\\d{2}$", "a.b", "a\\.b", "^\\w+$", "\\W", "\\s", "\\S", "^(?:ab)*$", "(a*)*", "(a|)*b", "^.$", "[\\]a]", "[-a]", "[a-]", "\\u0061", "\\x61b", "^\\u{1F600}$", "a+?b", "^[^@\\s]+@[^@\\s]+\\.[a-z]{2,}$"])
    for (const t of texts) assert.equal(compile(p)(t), new RegExp(p, "u").test(t), `${p} on ${JSON.stringify(t)}`);
  const start = Date.now(); assert.equal(compile("^(a+)+$")("a".repeat(8000) + "b"), false); assert.equal(compile("(x+x+)+y")("x".repeat(8000)), false); assert.ok(Date.now() - start < 3000);
  for (const p of ["(?=a)", "(?<n>a)", "\\1", "\\bword", "\\p{L}", "(", "[", "a**", "[z-a]", "(a{100}){100}", "a{2,1}"]) assert.throws(() => compile(p), undefined, p);
});

test("patterns: building one is bounded too, alone and for a whole list of tools", () => {
  for (const d of [2, 3, 8, 20]) assert.ok(timed(() => assert.throws(() => compile("(".repeat(d) + "){9999}".repeat(d)))) < 500, String(d));
  for (const p of ["(){9999}", "(()|()){9999}", "((){999}){999}", "(){0,9999}", "(^){9999}"]) assert.ok(timed(() => { try { compile(p); } catch { /* refused is fine */ } }) < 500, p);
  const tool = (name, pattern) => ({ name, inputSchema: { type: "object", properties: { t: { type: "string", pattern } } } }), many = n => ({ name: "many", inputSchema: { type: "object", properties: Object.fromEntries(Array.from({ length: n }, (_, i) => [`p${i}`, { pattern: `${i}(a{9}){99}` }])) } });
  assert.ok(timed(() => assert.deepEqual(usableTools([tool("good", "^[A-Z]-\\d{1,6}$"), tool("evil", "((){9999}){9999}"), { ...many(300) }, tool("late", "a")]).map(t => t.name), ["good", "late"])) < 1000, "a bad one takes nothing from the others");
  assert.equal(usableTools(Array.from({ length: 50 }, (_, i) => tool(`t${i}`, "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"))).length, 50);
  // A class of many separate characters, tried at every place of a long text.
  const wide = `[${Array.from({ length: 480 }, (_, i) => String.fromCodePoint(0x4e00 + 2 * i)).join("")}a]{490}b`; assert.ok(timed(() => assert.notEqual(problemWith({ type: "object", properties: { t: { pattern: wide } } }, { t: "a".repeat(8000) }), null)) < 4000);
});

test("schemas: the arguments of a tool, with nothing undeclared, and definitions that cannot be checked are dropped", () => {
  const o = (properties, more = {}) => ({ type: "object", properties, ...more }), bad = (s, v) => assert.notEqual(problemWith(s, v), null, JSON.stringify([s, v])), good = (s, v) => assert.equal(problemWith(s, v), null, JSON.stringify([s, v]));
  good(o({ a: { type: "integer", minimum: 1 } }, { required: ["a"] }), { a: 1 }); bad(o({ a: { type: "integer" } }), { a: 1.5 }); bad(o({ a: {} }), { b: 1 }); bad(o({}, { additionalProperties: true }), { b: 1 }); good(o({}, { additionalProperties: { type: "string" } }), { b: "x" });
  bad(o({ a: o({ b: {} }) }), { a: { c: 1 } }); bad(o({ a: { type: "array", items: o({ b: {} }) } }), { a: [{ c: 1 }] }); bad(o({ a: {} }), { a: { hidden: 1 } }); good(o({ a: { enum: ["x", null] } }), { a: null }); bad(o({ a: { const: { k: [1] } } }), { a: { k: [2] } });
  const split = { type: "object", oneOf: [o({ k: { const: 1 }, one: {} }), o({ k: { const: 2 }, two: {} })] }; good(split, { k: 1, one: 1 }); bad(split, { k: 1, two: 1 }); good({ ...o({ a: { $ref: "#/$defs/n" } }), $defs: { n: { type: "number" } } }, { a: 1 }); bad(JSON.parse('{"type":"object","properties":{}}'), JSON.parse('{"__proto__":1}')); bad(o({ t: { pattern: "^a$" } }), { t: "b" });
  for (const s of [{ $ref: "https://x.example/s" }, { $dynamicRef: "#a" }, { patternProperties: {} }, { if: {} }, o({ a: { $ref: "#" } }), { pattern: "(?=a)" }, { type: "text" }, { properties: [] }]) assert.throws(() => prepare(s), undefined, JSON.stringify(s));
  const tool = (name, inputSchema = o({})) => ({ name, inputSchema }); let deep = {}; for (let i = 0; i < 20; i++) deep = o({ a: deep });
  assert.deepEqual(usableTools([tool("a"), tool("b"), tool("b"), tool("c d"), tool("d", deep), tool("e", o({ x: { "x-mcp-header": "X" } })), tool("f", o({ x: { description: "y".repeat(17_000) } })), tool("g", null), null, tool("h", { $ref: "#/x" })]).map(t => t.name), ["a"]);
  assert.equal(usableTools(Array.from({ length: 80 }, (_, i) => tool(`t${i}`))).length, 50); for (const t of ['{"a":1,"a":2}', '{"x":[{"k":1,"\\u006b":2}]}']) assert.throws(() => parseStrict(t), /same key/); assert.deepEqual(parseStrict('{"a":{"a":"{\\"a\\":1,"},"b":[1,{"a":2}]}'), { a: { a: '{"a":1,' }, b: [1, { a: 2 }] });
});

test("tools: every part has a limit, one connection has one too, and only the known parts are kept", () => {
  const good = { name: "a", title: "A", description: "Does a.", inputSchema: { type: "object" }, outputSchema: { type: "object" }, annotations: { readOnlyHint: true } }, names = list => usableTools(list).map(t => t.name);
  assert.deepEqual(usableTools([{ ...good, _meta: { x: "y".repeat(90_000) }, icons: [1] }]), [good]); assert.deepEqual(names([{ ...good, title: null, annotations: null }]), ["a"]);
  let deep = {}; for (let i = 0; i < 20_000; i++) deep = { a: deep };
  for (const change of [{ title: "x".repeat(301) }, { title: 1 }, { description: "x".repeat(8193) }, { description: "ñ".repeat(5000) }, { description: ["x"] }, { outputSchema: { x: "y".repeat(16_400) } }, { outputSchema: deep }, { outputSchema: [] }, { annotations: { x: "y".repeat(2100) } }, { annotations: deep }, { inputSchema: deep }, { description: "a\0b" }, { title: "\ud800" }]) assert.deepEqual(names([{ ...good, ...change }]), [], Object.keys(change)[0]);
  const large = i => ({ ...good, name: `t${i}`, description: "x".repeat(8000), outputSchema: { x: "y".repeat(16_000) }, inputSchema: { type: "object", description: "z".repeat(16_000) } });
  const kept = usableTools(Array.from({ length: 50 }, (_, i) => large(i))); assert.ok(kept.length > 20 && JSON.stringify(kept).length < 1100 * 1024, String(kept.length));
  assert.equal(names(Array.from({ length: 50 }, (_, i) => ({ name: `t${i}`, description: "Does it.", inputSchema: { type: "object", description: "z".repeat(16_000) } }))).length, 50, "what the specification allows fits");
});

test("the mark on a host is right with a port", () => {
  const pages = createPages({ name: "x", path: "/c", registrableDomain: h => /^\d|localhost/.test(h) ? null : h.split(":")[0].split(".").slice(-2).join(".") }), shown = siteHost => /<section><p><span class="host" translate="no">(.*?)<\/span>/.exec(pages.consent({ siteHost, claimedName: "", handle: "a@b.c", fields: {}, options: {} }))[1];
  assert.equal(shown("shop.example:8443"), "<mark>shop.example</mark>:8443"); assert.equal(shown("paypal.example.evil.test:44444"), "paypal.example.<mark>evil.test</mark>:44444"); assert.equal(shown("a.b.example"), "a.<mark>b.example</mark>"); assert.equal(shown("localhost:80"), "<mark>localhost</mark>:80");
});

test("a passkey that waits cannot approve, however its date was stored", () => {
  const k = passkey(), later = Date.now() + 72 * 3600_000, use = usableFrom => verifyAssertion(k.get({ challenge: "abc", rpId: "p.test" }, "https://p.test"), { challenge: "abc", origin: "https://p.test", rpId: "p.test", credentials: [{ id: k.id, publicKey: k.publicKey, usableFrom }] });
  for (const v of [undefined, null, 0, Date.now() - 1000, new Date(0), new Date(Date.now() - 1000).toISOString(), "2020-01-01T00:00:00+02:00"]) assert.doesNotThrow(() => use(v), String(v));
  for (const v of [later, new Date(later), new Date(later).toISOString()]) assert.throws(() => use(v), /cannot approve yet/, String(v));
  for (const v of [String(later), String(Date.now() - 1000), BigInt(later), Math.floor(later / 1000), "", "soon", "2020-01-01", NaN, Infinity, new Date(NaN), true, false, {}, [1]]) assert.throws(() => use(v), /cannot be read/, String(v));
  assert.equal(startOf("2020-01-01T00:00:00Z"), Date.UTC(2020, 0, 1));
});

test("handles follow the test vectors", () => {
  const v = JSON.parse(readFileSync(at("../../conformance/vectors/handles.json"), "utf8")); for (const x of v.valid) { const h = normalizeHandle(x.input); assert.equal(h.handle, x.handle); if (x.resource) assert.equal(h.resource, x.resource); } for (const x of v.invalid) assert.throws(() => normalizeHandle(x.input), undefined, x.why);
});

test("public keys in every form that passkey libraries store", () => {
  const { publicKey: k } = generateKeyPairSync("ec", { namedCurve: "P-256" }), j = k.export({ format: "jwk" }), same = v => assert.deepEqual(publicKey(v).export({ format: "jwk" }), j), spki = k.export({ format: "der", type: "spki" });
  const cose = Buffer.concat([Buffer.from("a5010203262001215820", "hex"), Buffer.from(j.x, "base64url"), Buffer.from("225820", "hex"), Buffer.from(j.y, "base64url")]); for (const v of [k, j, spki, spki.toString("base64url"), k.export({ format: "pem", type: "spki" }), cose, new Uint8Array(cose), cose.toString("base64url")]) same(v);
  assert.throws(() => publicKey(cose.subarray(0, 40)));
});

test("the secrets of a self-hosted provider are made once", () => { const dir = mkdtempSync(join(tmpdir(), "xac-s-")); try { const a = loadSecrets(dir); assert.deepEqual(loadSecrets(dir), a); assert.ok(a.pairwiseSecret.length >= 48); } finally { rmSync(dir, { recursive: true }); } });

test("visitors by network", () => {
  for (const [a, b] of [["192.0.2.1", "192.0.2.1"], ["::ffff:192.0.2.1", "192.0.2.1"], ["::ffff:c000:201", "192.0.2.1"], ["2001:DB8::1", "2001:db8:0:0::/64"], ["2001:db8:0:0:9::", "2001:db8:0:0::/64"], ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"], ["fe80::1%eth0", "fe80:0:0:0::/64"], ["::1", "0:0:0:0::/64"], ["[2001:db8::1]", "2001:db8:0:0::/64"], [undefined, "unknown"], ["x, y", "unknown"]]) assert.equal(network(a), b, String(a));
  assert.equal(network("2001:db8:1:2::", 48), "2001:db8:1::/48");
});

test("the self-hosted account: strangers cannot lock the owner out or fill the store, and a notice that fails hides nothing", async () => {
  let clock = 0, broken = false; const heard = [], now = () => Date.now() + clock, dev = await startDev({ port: 0, now, clientIp: req => req.headers["x-test-ip"] ?? "192.0.2.1", adapter: { notify: async e => { if (broken) throw new Error("webhook down"); heard.push(e.type); } }, onError: () => {} }), base = dev.browserOrigin, me = browser();
  const signIn = async () => (await me.submit(await me.go(`${base}/account/signin`))), stranger = browser(), bad = (path, form, ip) => stranger.go(base + path, { form, headers: { "x-test-ip": ip } });
  try {
    assert.match((await me.submit(await me.go(`${base}/account/setup`), { change: { code: dev.code } })).text, /Passkeys/);
    for (let i = 0; i < 40; i++) await bad("/account/signin", { assertion: "x" }, "198.51.100.9"); assert.match((await bad("/account/signin", { assertion: "x" }, "198.51.100.9")).text, /too many tries/); assert.match((await signIn()).text, /Your agent/);
    for (let i = 0; i < 40; i++) assert.match((await signIn()).text, /Your agent/, "success does not count");
    for (let i = 0; i < 12; i++) await bad("/account/setup", { code: "x" }, `2001:db8::${i}`); assert.match((await bad("/account/setup", { code: "x" }, "2001:db8::99")).text, /too many tries/);
    const writes = []; for (const k of ["create", "replace"]) { const f = dev.store[k]; dev.store[k] = (...a) => { writes.push(a[0]); return f(...a); }; }
    for (let i = 0; i < 50; i++) await stranger.go(`${base}/account/signin`); assert.deepEqual(writes, [], "opening pages writes nothing");
    // an answer works once, and only for its own purpose
    const page = await stranger.go(`${base}/account/signin`), assertion = me.key.get(JSON.parse(unescape(page.forms[0].passkey)), base); assert.equal((await bad("/account/confirm", { assertion }, "192.0.2.5")).url.endsWith("/account/signin"), true); assert.equal((await browser().go(`${base}/account/signin`, { form: { assertion } })).status, 200); assert.match((await browser().go(`${base}/account/signin`, { form: { assertion } })).text, /used already/);
    const old = await stranger.go(`${base}/account/signin`); clock += 6 * 60_000; assert.match((await stranger.submit(old, { by: me.key })).text, /too old/);
    broken = true; const lost = browser(), p = await lost.submit(await lost.go(`${base}/account/setup`), { change: { code: await dev.account.recoveryCode() } }); assert.equal(p.status, 200); assert.match(p.text, /Recovery under way/); assert.equal(heard.includes("recovery_started"), false);
    broken = false; clock += 60_000; for (let i = 0; i < 100 && !heard.includes("recovery_started"); i++) await new Promise(done => setTimeout(done, 20)); assert.ok(heard.includes("recovery_started"), "it is told as soon as that works again");
  } finally { await dev.close(); }
});

test("the self-hosted account: a code creates it once, a recovered passkey waits and can be cancelled", async () => {
  let clock = 0; const events = [], dev = await startDev({ port: 0, now: () => Date.now() + clock, adapter: { notify: async e => { events.push(e); } }, onError: () => {} }), base = dev.browserOrigin, me = browser(), setup = (who, code) => who.go(`${base}/account/setup`).then(p => who.submit(p, { change: { code } }));
  try {
    assert.equal((await setup(me, "wrong")).status, 403); assert.match((await setup(me, dev.code)).text, /Passkeys/); assert.equal((await setup(browser(), dev.code)).status, 403, "the code worked once"); assert.equal(await dev.account.setupCode(), null);
    const stranger = browser(); let p = await stranger.go(`${base}/connections/`); assert.match(p.text, /Sign in/); assert.equal((await stranger.submit(p)).status, 403); assert.match((await stranger.submit(await stranger.go(`${base}/account/signin`), { by: me.key })).text, /Your agent/);
    // adding needs a passkey that is there already
    const second = passkey(); p = await me.submit(await me.go(`${base}/account`), { form: "confirm" }); p = await me.submit(p, { form: "add", by: second }); assert.equal((p.text.match(/Added /g)).length, 2); assert.equal(events.at(-1).type, "passkey_added");
    // recovery: signs in, cannot approve or add, and any session can cancel it
    const lost = browser(); p = await setup(lost, await dev.account.recoveryCode()); assert.match(p.text, /Recovery under way/); assert.equal(events.at(-1).type, "recovery_started");
    assert.equal((await lost.submit(p, { form: "confirm" })).status, 403); assert.match((await me.go(`${base}/account`)).text, /Cancel this passkey/);
    const mine = await me.go(`${base}/account`), reader = browser(), cancel = mine.forms.find(f => f.action.endsWith("/account/cancel"));
    p = await reader.go(cancel.action, { form: cancel.fields }); assert.match(p.text, /Sign in/, "without a session nothing is cancelled (8.2, rule 5)"); assert.match((await reader.go(cancel.action)).text, /Sign in/); assert.match((await me.go(`${base}/account`)).text, /Recovery under way/);
    p = await me.submit(await me.go(`${base}/account`), { form: "cancel" }); assert.doesNotMatch(p.text, /Recovery under way/); assert.match((await lost.go(`${base}/account`)).text, /Sign in/, "its session ended with it");
    const again = browser(); p = await setup(again, await dev.account.recoveryCode()); clock += 73 * 3600_000; p = await again.submit(await again.go(`${base}/account/signin`)); p = await again.submit(await again.go(`${base}/account`), { form: "confirm" }); assert.match(p.text, /Create the new passkey/, "after 72 hours it can");
    p = await again.submit(await again.go(`${base}/account`), { form: "discovery" }); assert.match(p.text, /cannot<\/|Sites cannot find/); assert.equal((await again.submit(p, { form: "discovery", origin: "https://evil.example" })).status, 403);
  } finally { await dev.close(); }
});

test("bin/keys.mjs works on a key file and on the secrets of standalone/, whose other parts stay", () => {
  const dir = mkdtempSync(join(tmpdir(), "xac-keys-")), run = (...a) => execFileSync(process.execPath, [fileURLToPath(new URL("../bin/keys.mjs", import.meta.url)), ...a], { encoding: "utf8" });
  try {
    const plain = join(dir, "keys.json"); run("create", plain); assert.match(run("rotate", plain, "https://agents.example"), /signs now\n.*signs from/);
    const file = join(dir, "secrets.json"), before = { pairwiseSecret: "p".repeat(40), keyRing: { keys: [newKey()], endorsements: [] } }; writeFileSync(file, JSON.stringify(before));
    run("rotate", file, "https://agents.example"); const after = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(after.pairwiseSecret, before.pairwiseSecret); assert.equal(after.keyRing.keys.length, 2); assert.equal(after.keyRing.endorsements.length, 1); assert.deepEqual(Object.keys(after), ["pairwiseSecret", "keyRing"]);
  } finally { rmSync(dir, { recursive: true }); }
});

const typed = (t, more) => ({ type: "object", properties: { t }, additionalProperties: false, ...more }), takesIt = s => usableTools([{ name: "a", inputSchema: s }]).length === 1;
test("the common set of 0013, section 9: what is in it, this kit takes, up to every limit", () => {
  for (const [p, n] of [["^[a-z]{2,4}$", 8], ["a+", 3], ["a*", 2], ["a?", 2], ["a{3}", 3], ["a{2,}", 4], ["a|b", 4], ["(?:ab){2}", 4], ["[a-z]{0,200}", 400], ["(((((a{1}){1}){1}){1}){1}){400}", 400]]) { assert.equal(patternSize(p), n, p); assert.ok(takesIt(typed({ type: "string", pattern: p })), p); }
  // Made at random from the parts of the set and from others: whatever the reader calls common is taken here, and read as JavaScript reads it.
  const parts = ["a", "B", "-", "\\d", "\\W", "\\s", "[a-z]", "[^\\d.]", "[\\-x]", "[^]", "(", "(?:", ")", "|", "^", "$", "*", "+", "?", "{2}", "{2,}", "{1,3}", "*?", "\\.", "\\/", "\\-", "\\u0041", "\\u{1F600}", "😀", "\\b", "(?=", "\\p{L}", ".", "{", "]", "\\0"], texts = ["", "a", "B-", "aa1", "😀", " a", "A.", "x\ny"]; let seed = 7, common = 0; const next = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 30_000; i++) {
    const p = Array.from({ length: 1 + next(8) }, () => parts[next(parts.length)]).join(""); try { patternSize(p); } catch { continue; }
    common++; const s = typed({ type: "string", pattern: p }), re = new RegExp(p, "u"); assert.ok(takesIt(s), p); for (const t of texts) assert.equal(problemWith(s, { t }) === null, re.test(t), `${p} on ${JSON.stringify(t)}`);
  }
  assert.ok(common > 3000);
  const full = Array.from({ length: 10 }, (_, i) => ({ name: `t${i}`, title: "x".repeat(300), description: "d".repeat(8192), annotations: { a: "x".repeat(2000) }, inputSchema: typed({ type: "string", pattern: `(((((a{1}){1}){1}){1}){1}){${391 + i}}` }) })); assert.deepEqual(commonToolProblems(full), []); assert.equal(usableTools(full).length, 10);
  assert.match(commonToolProblems([...full, full[0]]).at(-1).problem, /4000 elements together/);
});

test("outside the common set of 0013: said by the reader, applied in full or dropped here, and the others stay", () => {
  const outside = [typed({ type: "string", pattern: "^(?!all$)" }), typed({ type: "string", pattern: "(a)\\1" }), typed({ type: "string", pattern: "a{401}" }), typed({ type: "string", pattern: "\\bword" }), typed({ type: "string", pattern: "(".repeat(6) + "a" + ")".repeat(6) }), typed({}, { patternProperties: { "^a": true } }), typed({}, { if: true, then: false }), typed({}, { dependentRequired: { t: ["u"] } }), typed({ type: "array", contains: { type: "string" } }), typed({ $ref: "#t" }), typed({ $dynamicRef: "#t" }), typed({ $ref: "#/$defs/none" }), typed({ type: "text" }), typed({ type: "string", minLength: -1 }), typed({ type: "array", items: [{}] }), { type: "string" }, { properties: {} }, typed({}, { $schema: "http://json-schema.org/draft-07/schema#" }), typed({}, { definitions: {} }), typed({ description: "\0" }), null, typed({ $ref: "#" })];
  for (const s of outside) assert.equal(typeof commonSchemaProblem(s), "string", JSON.stringify(s));
  const good = { name: "good", inputSchema: typed({ type: "string", pattern: "^a" }) }, list = usableTools([good, ...outside.map((inputSchema, i) => ({ name: `t${i}`, inputSchema }))]).map(t => t.name); assert.equal(list[0], "good");
  for (const i of [0, 1, 3, 5, 6, 7, 8, 9, 10, 11]) assert.ok(!list.includes(`t${i}`), JSON.stringify(outside[i]));
  // One that is taken all the same is applied in full: here a longer pattern than the set has.
  assert.ok(list.includes("t2")); assert.equal(problemWith(outside[2], { t: "a".repeat(400) }) === null, false); assert.equal(problemWith(outside[2], { t: "a".repeat(401) }), null);
  // `true` lets JSON Schema take anything, and declares nothing inside (v0.1, 8.2, rule 6).
  assert.match(problemWith({ type: "object", properties: { a: true } }, { a: { b: 1 } }), /not declared/); assert.equal(problemWith({ type: "object", properties: { a: true } }, { a: 1 }), null);
});

test("the common set of 0013: repeats of nothing count, and two readers count the same", () => {
  for (const [p, n] of [["a{0}", 1], ["a{0,0}", 1], ["(?:a{0}){50}", 50], ["(?:ab{0}){3}", 6], ["(?:abc){0}", 3], ["(a{0}|b)", 4]]) { assert.equal(patternSize(p), n, p); assert.equal(elements(p), n, p); }
  for (const p of ["(?:(?:(?:a{0}){9999}){9999}){9999}", "(?:(?:(?:a{9999}){9999}){9999}){0}", "(?:a{0}){401}", "(?:(?:a{0,0}){99}){99}"]) {
    assert.throws(() => patternSize(p), /repeats written out/, p); assert.ok(timed(() => usableTools([{ name: "a", inputSchema: typed({ type: "string", pattern: p }) }])) < 500, p);
  }
  // The largest patterns of the set, with every way to repeat nothing: this kit takes them all, and answers as JavaScript does.
  for (const p of ["(((((a{0}){1}){1}){1}){1}){400}", "(?:(?:(?:(?:a{0}b?){1}){1}){1}){133}", "(?:a{0}){0,200}", "(((((a{0,0}|){1}){1}){1}){1}){133}", "^(?:a{0}b?){132}[cd]{2}$"]) {
    assert.ok(patternSize(p) >= 396, p); assert.equal(elements(p), patternSize(p), p); assert.ok(takesIt(typed({ type: "string", pattern: p })), p);
    for (const t of ["", "a", "bbcd", "cd"]) assert.equal(problemWith(typed({ type: "string", pattern: p }), { t }) === null, new RegExp(p, "u").test(t), `${p} on ${t}`);
  }
  const parts = ["a", "[(|]", "\\d", "\\{", "\\u{61}", "\\x61", "(", "(?:", ")", "|", "^", "*", "+?", "?", "{0}", "{0,0}", "{0,2}", "{2,}", "{3}"]; let seed = 11, read = 0; const next = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 30_000; i++) { const p = Array.from({ length: 1 + next(9) }, () => parts[next(parts.length)]).join(""); let n; try { n = patternSize(p); } catch { continue; } read++; assert.equal(elements(p), n, p); assert.ok(p === "" || n >= 1, p); assert.ok(takesIt(typed({ pattern: p })), p); }
  assert.ok(read > 3000);
});

const fan = (deep, wide, last = { type: "string" }) => typed({ $ref: "#/$defs/d0" }, { $defs: Object.fromEntries(Array.from({ length: deep }, (_, i) => [`d${i}`, i === deep - 1 ? last : { allOf: Array(wide).fill({ $ref: `#/$defs/d${i + 1}` }) }])) });
test("the common set of 0013: schemas are counted with each $ref written out, without writing them out", () => {
  const list = n => typed({ allOf: Array(n).fill(true) }); assert.equal(commonSchemaProblem(list(997)), null); assert.ok(takesIt(list(997))); assert.match(commonSchemaProblem(list(998)), /more than 1000 schemas/); assert.ok(!takesIt(list(998)));
  assert.equal(commonSchemaProblem(fan(3, 9)), null); assert.ok(takesIt(fan(3, 9))); assert.equal(problemWith(fan(3, 9), { t: "a" }), null);
  const huge = fan(14, 30); assert.ok(JSON.stringify(huge).length < 16 * 1024);
  assert.ok(timed(() => { assert.match(commonSchemaProblem(huge), /more than 1000 schemas/); assert.ok(!takesIt(huge)); assert.notEqual(problemWith(huge, { t: "a" }), null); }) < 500);
  // One that nothing refers to is counted too: whoever reads the definition may go into it.
  const { t, ...unused } = huge.properties; assert.equal(typeof commonSchemaProblem({ ...huge, properties: unused }), "string");
});

test("a list of tools: the bad patterns of some take nothing from the good ones, wherever they are, and the time stays bounded", () => {
  const costly = k => ({ name: `bad${k}`, inputSchema: { type: "object", properties: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`p${i}`, { pattern: `${k}x${i}(a{9}){99}` }])) } });
  const good = Array.from({ length: 10 }, (_, i) => ({ name: `good${i}`, inputSchema: typed({ type: "string", pattern: `(((((a{1}){1}){1}){1}){1}){${391 + i}}` }) }));
  assert.ok(timed(() => assert.deepEqual(usableTools([...Array.from({ length: 40 }, (_, k) => costly(k)), ...good]).map(t => t.name), good.map(t => t.name))) < 5000);
});

test("multipleOf: one meaning for decimals, large and small numbers", () => {
  for (const [v, of] of [[19.99, 0.01], [0.07, 0.01], [-0.3, 0.1], [4.35, 0.05], [111848.18, 0.01], [1234567.89, 0.01], [0, 0.1], [-0, 3], [1e15, 1], [2 ** 53 - 1, 1], [1e300, 1e299], [7.5, 2.5]]) assert.ok(isMultiple(v, of), `${v} of ${of}`);
  for (const [v, of] of [[0.015, 0.01], [1.0000000001, 1], [1e-20, 1], [99999999999999.9, 1], [2 ** 53 - 1, 2], [1e308, 0.1], [1e308, 1e-10], [5e-324, 1e308], [1234567.895, 0.01], [7, 2.5]]) assert.ok(!isMultiple(v, of), `${v} of ${of}`);
  let seed = 5; const next = n => (seed = (seed * 48271) % 2147483647) % n;
  for (let i = 0; i < 100_000; i++) { const cents = next(2 ** 31 - 1) * 400 + next(400), mills = cents * 10 + 1 + next(9); assert.ok(isMultiple(Number(`${cents}e-2`), 0.01), String(cents)); if (mills < 1e12) assert.ok(!isMultiple(Number(`${mills}e-3`), 0.01), String(mills)); }
  assert.match(problemWith(typed({ multipleOf: 0.01 }), { t: 0.015 }), /not a multiple/); assert.throws(() => prepare({ multipleOf: Infinity })); assert.throws(() => prepare({ maximum: Infinity }));
});

test("arguments: what is only undeclared never makes not or oneOf accept more", () => {
  const o = (properties, more = {}) => ({ type: "object", properties, ...more }), a = { properties: { t: o({ a: {} }, { required: ["a"] }) } }, b = { properties: { t: o({ b: {} }, { required: ["b"] }) } }, all = { properties: { t: o({ a: {}, b: {} }) } }, v = { t: { a: 1, b: 2 } };
  const is = (more, value, answer) => { const p = problemWith(o(all.properties, more), value); if (answer) assert.match(p, answer); else assert.equal(p, null); };
  is({ not: a }, v, /not allowed/); is({ not: { allOf: [a, b] } }, v, /not allowed/); is({ not: { not: a } }, v); is({ not: a }, { t: { b: 2 } });
  is({ oneOf: [a, all] }, v, /more than one/); is({ oneOf: [a, b] }, v, /more than one/); is({ oneOf: [a, false] }, v, /"b" is not declared/); is({ oneOf: [all, false] }, v); is({ anyOf: [a, all] }, v); is({ anyOf: [a, b] }, v, /none/);
});

test("arguments: what the 10,000 steps of 0013 allow is checked, and what costs more is refused in time", () => {
  const long = "a".repeat(8000), quick = (s, v, answer, why) => assert.ok(timed(() => answer === null ? assert.equal(problemWith(s, v), null, why) : assert.match(problemWith(s, v), answer, why)) < 1500, why);
  // Within: the steps of the text, counted by hand.
  quick(typed({ allOf: Array(120).fill({ minLength: 1 }) }), { t: long }, null, "122 looks at 8,000 characters: 9,900 steps");
  const wide = `[${Array.from({ length: 480 }, (_, i) => String.fromCodePoint(0x4e00 + 2 * i)).join("")}a]{399}`; assert.equal(patternSize(wide), 399); quick(typed({ pattern: wide }), { t: "a".repeat(398) }, /expected format/, "a wide class");
  quick(typed({ pattern: `${wide.slice(0, -5)}{398}b` }), { t: "a".repeat(2450) }, /expected format/, "399 elements over 2,450 characters: 9,776 steps");
  quick(typed({ type: "array", items: { enum: Array.from({ length: 1000 }, (_, i) => i) } }), { t: Array.from({ length: 1000 }, (_, i) => i) }, null, "each of 1,000 values, among 1,000");
  quick(typed({ type: "array", uniqueItems: true, items: { type: "integer" } }), { t: Array.from({ length: 1600 }, (_, i) => i) }, null, "1,600 different values");
  // Past them: each look at a long text or a large value has its price.
  quick(typed({ allOf: Array(900).fill({ minLength: 1 }) }), { t: long }, /too much to check/, "a long text looked at 900 times");
  const object = Object.fromEntries(Array.from({ length: 700 }, (_, i) => [`k${i}`, i])); quick(typed({ allOf: Array(900).fill({ not: { const: { ...object, k699: 0 } } }).slice(0, 1).concat(Array(900).fill({ minProperties: 1 })) }), { t: object }, /too much to check/, "a large value looked at 900 times");
  // A part of oneOf is read twice, and both passes have their price: one inside another, the steps grow with the square.
  const chain = n => n ? { oneOf: [chain(n - 1)] } : { minLength: 1 }, defs = n => ({ ...typed({ $ref: "#/$defs/d0" }), $defs: Object.fromEntries(Array.from({ length: n + 1 }, (_, i) => [`d${i}`, i < n ? { oneOf: [{ $ref: `#/$defs/d${i + 1}` }] } : { minLength: 1 }])) });
  quick(typed(chain(6)), { t: long }, null, "six oneOf, one inside another: 28 looks at 8,000 characters"); quick(defs(15), { t: long }, /too much to check/, "fifteen, through $ref: 272 looks");
  // The same value is the same whatever the order of its members, and nothing else is.
  assert.equal(problemWith(typed({ const: { a: 1, b: [null] } }), { t: { b: [null], a: 1 } }) === null, problemWith(typed({ const: { a: 1 } }), { t: { a: 1 } }) === null);
  assert.match(problemWith(typed({ type: "array", uniqueItems: true, items: { properties: { a: {}, b: {} } } }), { t: [{ a: 1, b: 2 }, { b: 2, a: 1 }] }), /repeated/); assert.match(problemWith(typed({ enum: ["1", null] }), { t: 1 }), /allowed values/); assert.notEqual(problemWith(typed({ enum: [null] }), { t: Infinity }), null);
});

test("a tool nested too deep to be written as JSON is one problem of its own, and never an exception", () => {
  let deep = {}; for (let i = 0; i < 20_000; i++) deep = { a: deep };
  const fine = typed({ type: "string" }), tools = [{ name: "schema", inputSchema: { type: "object", properties: deep } }, { name: "output", inputSchema: fine, outputSchema: deep }, { name: "notes", inputSchema: fine, annotations: deep }, { name: "other", inputSchema: fine, _meta: deep }, { name: "text", inputSchema: fine, description: deep }, { name: "fine", inputSchema: fine }];
  assert.deepEqual(commonToolProblems(tools).map(x => x.name), ["schema", "output", "notes", "other", "text"]); assert.match(commonSchemaProblem(tools[0].inputSchema), /16 levels/); assert.equal(commonSchemaProblem({ type: "object", enum: Array(200_000).fill(1) }), "it is larger than 16 KB");
  assert.deepEqual(usableTools(tools).map(t => t.name), ["other", "fine"]);
});
