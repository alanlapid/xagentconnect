// The command line that a directory or a build system calls: --provider, --json, the report and the exit status.
import test from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, runProvider } from "../xac-check.mjs";
import { validate } from "../lib/validate.mjs";
import { notChecked, retryAfter } from "../lib/context.mjs";
import { report } from "../lib/report.mjs";
import { createProvider } from "../../examples/provider.mjs";

const schema = JSON.parse(readFileSync(new URL("../report.schema.json", import.meta.url), "utf8"));
async function run(...args) {
  const out = [], err = [], { log, error } = console; console.log = l => out.push(l); console.error = l => err.push(l);
  try { return { code: await main(args), out: out.join("\n"), err: err.join("\n") }; } finally { Object.assign(console, { log, error }); }
}
async function serving(server, fn) { await new Promise(ok => server.listen(0, "127.0.0.1", ok)); try { return await fn(`https://provider.test=http://127.0.0.1:${server.address().port}`); } finally { server.closeAllConnections(); server.close(); } }

test("--provider with --json: only the report on standard output, incomplete without a connection", () => serving(createProvider({ broken: [] }), async map => {
  const dir = mkdtempSync(join(tmpdir(), "xac-cli-")), file = join(dir, "r.json");
  try {
    const { code, out, err } = await run("--provider", "provider.test", "--handle", "alan@provider.test", "--map", map, "--json", "--report", file), r = JSON.parse(out);
    assert.deepEqual(validate(schema, r), []); assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), r); assert.equal(err, "");
    assert.deepEqual([code, r.verdict, r.missing, r.provider, r.target, r.environment], [3, "incomplete", ["connection"], "https://provider.test", "alan@provider.test", "local"]);
    assert.match(r.notChecked[0], /Authorization and tokens/); assert.match(r.statement, /not a pass/);
  } finally { rmSync(dir, { recursive: true }); }
}));
test("only a domain: what it publishes is checked, and the handle is missing", () => serving(createProvider({ broken: [] }), async map => {
  const { code, out } = await run("--provider", "provider.test", "--map", map, "--json"), r = JSON.parse(out); assert.equal(code, 3); assert.deepEqual([r.missing, r.target], [["handle", "connection"], "provider.test"]); assert.ok(r.results.some(x => x.id === "4.2/provider-metadata-is-served" && x.status === "PASS"));
}));
test("a fault is a FAIL with exit status 1, and so is a handle of another provider", () => serving(createProvider({ broken: ["acao"] }), async map => {
  const one = await run("--provider", "provider.test", "--handle", "alan@provider.test", "--map", map, "--json"); assert.equal(one.code, 1); assert.deepEqual(JSON.parse(one.out).results.filter(x => x.status === "FAIL").map(x => x.id), ["4.1/access-control-allow-origin-is-sent"]);
  const two = await run("--provider", "other.example", "--handle", "alan@provider.test", "--map", map, "--json"); assert.equal(two.code, 1); assert.ok(JSON.parse(two.out).results.some(x => x.status === "FAIL" && /belongs-to-the-provider/.test(x.id)));
}));
test("--retired-handle: an address that was deleted has no agent again, a FAIL under 0.2 and a warning under 0.1 (0013)", async () => {
  const look = async (map, handle) => { const { code, out } = await run("--provider", "provider.test", "--retired-handle", handle, "--map", map, "--json"), r = JSON.parse(out); assert.deepEqual(validate(schema, r), []); return [code, r.results.find(x => x.id === "0013/a-deleted-address-is-answered-as-one-that-never-was").status]; };
  await serving(createProvider({ broken: [] }), async map => { assert.deepEqual(await look(map, "gone@provider.test"), [3, "PASS"]); assert.deepEqual(await look(map, "alan@provider.test"), [3, "WARN"]); });
  const next = said => http.createServer((q, s) => { s.setHeader("content-type", "application/json"); s.setHeader("access-control-allow-origin", "*"); if (q.url.includes("openid-configuration")) return s.end(JSON.stringify({ issuer: "https://provider.test", agent_profile_versions_supported: ["0.1", "0.2"] })); return /gone/.test(q.url) ? said(s) : s.writeHead(404).end(); });
  for (const said of [s => s.end(JSON.stringify({ subject: "acct:gone@provider.test" })), s => s.writeHead(404).end('{"error":"retired"}'), s => s.writeHead(410).end()]) await serving(next(said), async map => assert.equal((await look(map, "gone@provider.test"))[1], "FAIL"));
  await serving(next(s => s.writeHead(404).end()), async map => assert.equal((await look(map, "gone@provider.test"))[1], "PASS")); assert.equal((await run("--site", "https://a.example/x", "--retired-handle", "a@b.example")).code, 2);
});
test("without --retired-handle a deleted address is not checked, and the report says so; with it, it is no longer listed (0013)", () => serving(createProvider({ broken: [] }), async map => {
  const id = "0013/a-deleted-address-is-answered-as-one-that-never-was", args = ["--provider", "provider.test", "--handle", "alan@provider.test", "--map", map], look = async (...more) => { const r = JSON.parse((await run(...args, "--json", ...more)).out); assert.deepEqual(validate(schema, r), []); return [r.results.filter(x => x.id === id).map(x => x.status), r.notChecked.filter(n => /--retired-handle/.test(n)).length, r]; };
  const [status, listed, r] = await look(); assert.deepEqual([status, listed], [["SKIP"], 1]); assert.match(r.results.find(x => x.id === id).detail, /^not checked: pass --retired-handle/); assert.deepEqual(r.missing, ["connection"]);
  assert.deepEqual((await look("--retired-handle", "gone@provider.test")).slice(0, 2), [["PASS"], 0]);
  const { out } = await run(...args); assert.match(out, /^SKIP  0013 a deleted address .*: not checked/m); assert.doesNotMatch(out, /^PASS  0013 a deleted address/m); assert.match(out.split("NOT CHECKED by this run")[1], /never given out again/);
  const site = report({ kind: "site", target: "x", results: [], missing: [], notChecked: notChecked("site", []), map: {}, startedAt: 0 }); assert.ok(!site.notChecked.some(n => /--retired-handle/.test(n)));
}));
test("--retired-handle with a whole domain asks about no other domain (0013)", async () => {
  const asked = []; await serving(http.createServer((q, s) => { asked.push(new URL(q.url, "https://x.test").searchParams.get("resource")); s.writeHead(404).end(); }), async map => {
    const { out } = await run("--provider", "provider.test", "--retired-handle", "ana.example", "--map", map, "--map", map.replace("provider.test", "ana.example"), "--json");
    assert.equal(JSON.parse(out).results.find(x => x.id === "0013/a-deleted-address-is-answered-as-one-that-never-was").status, "PASS"); });
  const other = asked.filter(r => r?.startsWith("https://") && r !== "https://ana.example"); assert.equal(other.length, 1); assert.match(other[0], /^https:\/\/[a-z0-9-]+\.ana\.example$/);
});
test("Retry-After is read as seconds or as a date, and nothing else", () => {
  const now = Date.parse("2027-01-01T00:00:00Z"); for (const [value, ms] of [["7", 7000], ["0", 0], ["Fri, 01 Jan 2027 00:01:00 GMT", 60_000], ["Thu, 31 Dec 2026 00:00:00 GMT", 0], ["soon", undefined], ["-3", undefined], ["", undefined], [null, undefined]]) assert.equal(retryAfter(value, now), ms, String(value));
});
test("out of reach is its own verdict", async () => {
  let map; await serving(http.createServer(), async m => { map = m; }); // a port where nobody listens any more
  const { code, out } = await run("--provider", "provider.test", "--handle", "alan@provider.test", "--map", map, "--json"), r = JSON.parse(out); assert.deepEqual(validate(schema, r), []); assert.deepEqual([code, r.verdict], [4, "unreachable"]);
});
test("bad usage is 2", async () => {
  for (const args of [["--provider", "http://a.example"], ["--provider", "127.0.0.1"], ["--provider", "a.example", "--handle", "nope"], ["--provider", "a.example", "--connect"], ["--provider", "a.example", "--handle", "x@a.example", "--connect"], ["--provider"], ["--what"], ["--listen", "0"], ["--provider", "a.example", "--inbox-only"], ["--site", "https://a.example/.well-known/agent-client/c.json", "--inbox-only", "--call", "x"]]) assert.equal((await run(...args)).code, 2, args.join(" "));
});
test("a private address is never contacted, whatever the name says", async () => {
  let asked = 0; const net = { lookup: async () => [{ address: "169.254.169.254", family: 4 }], request: () => { asked++; throw new Error("contacted"); } };
  const { results } = await runProvider("alan@rebind.example", { net }); assert.equal(asked, 0); assert.match(results[0].detail, /not resolve to public addresses/); assert.equal(results[0].error, "unreachable");
});
test("a provider that names private or broken addresses still gets a report", () => {
  const doc = v => JSON.stringify(v), server = http.createServer((q, s) => { const p = new URL(q.url, "http://x").pathname; s.setHeader("content-type", "application/json"); s.setHeader("access-control-allow-origin", "*");
    if (p === "/.well-known/webfinger") return /alan/.test(q.url) ? s.end(doc({ subject: "acct:alan@provider.test", links: [{ rel: "http://openid.net/specs/connect/1.0/issuer", href: "https://provider.test" }, { rel: "urn:agent-handle:rel:agent-card", href: "https://provider.test/card" }] })) : s.writeHead(404).end();
    if (p === "/card") return s.end(doc({ supportedInterfaces: [null, { protocolBinding: "JSONRPC", protocolVersion: "1.0", url: "not a url" }] }));
    if (p === "/.well-known/openid-configuration") return s.end(doc({ issuer: "https://provider.test", jwks_uri: "https://127.0.0.1/keys", token_endpoint: "https://[::1]/t", authorization_endpoint: "file:///etc/passwd", revocation_endpoint: 5 }));
    return s.writeHead(404).end(); });
  return serving(server, async map => { const { code, out } = await run("--provider", "provider.test", "--handle", "alan@provider.test", "--map", map, "--json"), r = JSON.parse(out); assert.equal(code, 1); assert.deepEqual(validate(schema, r), []); assert.ok(r.results.some(x => /127\.0\.0\.1 does not resolve/.test(x.detail))); assert.ok(r.missing.includes("published")); });
});
test("a pass needs results, no failure and nothing missing", () => {
  const make = (results, missing) => report({ kind: "provider", target: "x", results, missing, notChecked: [], map: {}, startedAt: 0 }).verdict, ok = { status: "PASS" }, bad = { status: "FAIL" }, away = { status: "FAIL", error: "unreachable" };
  assert.deepEqual([make([ok], []), make([ok], ["connection"]), make([], []), make([ok, bad], []), make([away], ["connection"]), make([away, bad], [])], ["pass", "incomplete", "incomplete", "fail", "unreachable", "fail"]);
});
