import { test } from "node:test";
import assert from "node:assert/strict";
import { line, lookup } from "../lib/lookup.mjs";

const reply = (status, json) => ({ status, json });
const world = (routes) => { const asked = []; return { asked, get: async (url) => { asked.push(url); const k = Object.keys(routes).find((r) => url.includes(r)); const v = k ? routes[k] : reply(404); if (v instanceof Error) throw v; return v; } }; };
const by = (result) => Object.fromEntries(result.sources.map((s) => [s.id, s]));
const empty = { "registry.modelcontextprotocol.io": reply(200, { servers: [] }), "directory/index.json": reply(200, { providers: [] }) };

test("nothing anywhere is none, and only the known addresses are asked", async () => {
  const w = world(empty), r = await lookup("Shop.Example", w);
  assert.equal(r.domain, "shop.example");
  assert.deepEqual(r.sources.map((s) => s.status), Array(7).fill("none"));
  assert.ok(w.asked.every((u) => /^https:\/\/(shop\.example\/\.well-known\/|registry\.modelcontextprotocol\.io\/|xagentconnect\.com\/directory\/)/.test(u)));
});

test("what is not a public domain is refused before any request", async () => {
  for (const bad of ["127.0.0.1", "localhost", "a.example:8080", "user@a.example", "a.example/path", ""]) {
    const w = world(empty);
    await assert.rejects(lookup(bad, w), /not a public domain/, bad);
    assert.equal(w.asked.length, 0);
  }
});

test("a failure is unknown, never none", async () => {
  const w = world({ "shop.example": Object.assign(new Error("x"), { code: "timeout" }), "registry.modelcontextprotocol.io": reply(503), "directory/": reply(404) });
  const r = await lookup("shop.example", w);
  assert.deepEqual(r.sources.map((s) => s.status), Array(7).fill("unknown"));
});

test("a page that is not the file, or somebody else's file, is not found", async () => {
  const w = world({ ...empty, "poppy.json": reply(200, undefined), "xagentconnect-provider": reply(200, { domain: "other.example", name: "X" }),
    "client.json": reply(200, { client_id: "https://other.example/.well-known/agent-client/client.json", client_name: "X" }) });
  const s = by(await lookup("shop.example", w));
  for (const id of ["pap", "xac-provider", "xac-site"]) assert.equal(s[id].status, "unknown", id);
});

test("MCP servers count only in the domain's own namespace", async () => {
  const server = (name) => ({ server: { name, version: "1.0.0" }, _meta: { "io.modelcontextprotocol.registry/official": { status: "active" } } });
  const w = world({ ...empty, "registry.modelcontextprotocol.io": reply(200, { servers: [server("example.shop/a"), server("example.shopping/b"), server("evil.example.shop/c"), server("example.shop.sub/d")] }) });
  const m = by(await lookup("shop.example", w))["mcp-registry"];
  assert.deepEqual(m.facts.servers, [{ name: "example.shop/a", version: "1.0.0", status: "active" }]);
});

test("a stranger's text cannot move the cursor, hide or reverse", async () => {
  assert.equal(line("a\u001b[2Jb\u202Ec\u200Bd\ne\u2028f"), "a[2Jbcdef");
  const w = world({ ...empty, "agent-card": reply(200, { name: "\u001b]0;x\u0007" + "n".repeat(500), skills: [] }) });
  const a = by(await lookup("shop.example", w)).a2a;
  assert.ok(a.facts.name.length <= 120 && !/\p{C}/u.test(a.facts.name));
  assert.equal(a.facts.skills, 0);
});

test("a hostile registry answer does not break the run", async () => {
  const w = world({ ...empty, "registry.modelcontextprotocol.io": reply(200, { servers: [null, 1, {}, { server: { name: 7 } }] }), "directory/index.json": reply(200, { providers: [null, 3] }) });
  const s = by(await lookup("shop.example", w));
  assert.equal(s["mcp-registry"].status, "unknown");
  assert.equal(s["xac-directory"].status, "unknown");
});

test("a listing covers subdomains, and says which domain is listed and how it is doing", async () => {
  const w = world({ ...empty, "directory/index.json": reply(200, { providers: [{ domain: "prov.example", name: "Prov", status: "attention", failing_since: "2026-12-01" }] }) });
  const d = by(await lookup("alan.prov.example", w))["xac-directory"];
  assert.equal(d.facts.listed_as, "prov.example");
  assert.equal(d.facts.status, "attention");
  assert.equal(by(await lookup("evilprov.example", w))["xac-directory"].status, "none");
});

test("an answer to every path is not a protocol file, and an opt-out is not a broken file", async () => {
  const any = reply(200, { error: "not found", name: "Shop API", keys: [null, 1] });
  const s = by(await lookup("shop.example", world({ ...empty, "shop.example/.well-known/": any })));
  for (const id of ["pap", "a2a", "web-bot-auth", "xac-provider", "xac-site"]) assert.equal(s[id].status, "unknown", id);
  const out = by(await lookup("shop.example", world({ ...empty, "xagentconnect-provider": reply(200, { domain: "shop.example", name: "N", listed: false }) })));
  assert.equal(out["xac-provider"].facts.asksNotToBeListed, true);
});

test("a github.io namespace is proof of an account, and text is cut between characters", async () => {
  assert.match(by(await lookup("alice.github.io", world(empty)))["mcp-registry"].terms, /GitHub account/);
  assert.equal(line("a".repeat(119) + "\u{1F600}b"), "a".repeat(119) + "\u{1F600}");
});
