import { test } from "node:test";
import assert from "node:assert/strict";
import { createLookupService, LIMITS, pinned, siteOf } from "../lib/service.mjs";

const origin = "https://xagentconnect.com";
const ask = (domain, { ip = "203.0.113.5", headers = {}, body } = {}) => new Request(`${origin}/api/lookup`, { method: "POST",
  headers: { origin, "content-type": "application/json", "x-real-ip": ip, ...headers }, body: body ?? JSON.stringify({ domain }) });
function service() {
  let t = 0; const ran = [];
  const handle = createLookupService({ origin, now: () => t, run: async (d) => { ran.push(d); return { domain: d, sources: [] }; } });
  return { handle, ran, wait: (ms) => { t += ms; } };
}

test("another origin, another method and what is not a domain run nothing", async () => {
  const s = service();
  assert.equal((await s.handle(ask("a.example", { headers: { origin: "https://evil.example" } }))).status, 400);
  assert.equal((await s.handle(ask("a.example", { headers: { "content-type": "text/plain" } }))).status, 400);
  assert.equal((await s.handle(new Request(`${origin}/api/lookup`, { headers: { origin } }))).status, 400);
  for (const body of ["{", "null", '{"domain":"127.0.0.1"}', '{"domain":7}', `{"domain":"a.example","x":"${"y".repeat(2000)}"}`]) assert.equal((await s.handle(ask("", { body }))).status, 400, body.slice(0, 40));
  assert.equal(s.ran.length, 0);
});

test("one answer is kept for ten minutes", async () => {
  const s = service();
  await s.handle(ask("a.example")); await s.handle(ask("A.example"));
  assert.equal(s.ran.length, 1);
  s.wait(10 * 60 * 1000);
  await s.handle(ask("a.example"));
  assert.equal(s.ran.length, 2);
});

test("a caller, and many names under one site, are limited", async () => {
  const s = service();
  for (let i = 0; i < LIMITS.caller; i++) await s.handle(ask("a.example"));
  assert.equal((await s.handle(ask("a.example"))).status, 429);
  const other = service();
  for (let i = 0; i < LIMITS.site; i++) assert.equal((await other.handle(ask(`n${i}.victim.example`, { ip: `203.0.113.${i}` }))).status, 200);
  assert.equal((await other.handle(ask("more.victim.example", { ip: "198.51.100.1" }))).status, 429);
  assert.equal(other.ran.length, LIMITS.site);
});

test("sites under a shared suffix are counted apart", () => {
  assert.equal(siteOf("a.b.shop.com.ar"), "shop.com.ar");
  assert.equal(siteOf("alice.github.io"), "alice.github.io");
  assert.equal(siteOf("a.shop.example"), "shop.example");
});

test("a name is resolved once per lookup, and a name with no address is not found", async () => {
  let asked = 0;
  const resolver = { resolve4: async (h) => { asked++; if (h === "no.example") throw new Error("x"); return ["93.184.216.34"]; }, resolve6: async () => { throw new Error("none"); } };
  const get = pinned({ resolver, fetch: async (url, o) => o.lookup(new URL(url).hostname) });
  const [a, b] = await Promise.all([get("https://a.example/1"), get("https://a.example/2")]);
  assert.equal(asked, 1);
  assert.deepEqual(a, b);
  await assert.rejects(get("https://no.example/"), { code: "ENOTFOUND" });
});

test("only a few lookups run at once, and a finished one frees its place", async () => {
  const waiting = [];
  const handle = createLookupService({ origin, run: () => new Promise((done) => waiting.push(done)) });
  const open = Array.from({ length: LIMITS.running }, (_, i) => handle(ask(`s${i}.example${i}.com`, { ip: `203.0.113.${i}` })));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await handle(ask("late.example", { ip: "198.51.100.9" }))).status, 429);
  waiting.forEach((done) => done({ sources: [] }));
  await Promise.all(open);
  const next = handle(ask("late.example", { ip: "198.51.100.9" }));
  await new Promise((r) => setTimeout(r, 20));
  waiting.at(-1)({ sources: [] });
  assert.equal((await next).status, 200);
});
