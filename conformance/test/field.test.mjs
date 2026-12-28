// What the checker says about the rules file of a site (proposal 0010) and about signed messages (0011): the site kit as it
// is, and the same documents with one fault each.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createMemoryStore, createSiteKit, rulesFile } from "../../site-kit/src/index.mjs";
import { newKey } from "../../site-kit/src/jose.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readRules } from "../../provider-kit/src/field-rules.mjs";
import { readCase } from "../../provider-kit/src/case.mjs";
import { readDecision, readNotice } from "../../provider-kit/src/hold-notice.mjs";
import { decodeJwt, signingKeys } from "../../provider-kit/src/jose.mjs";
import { ISSUER, startDev } from "../../provider-kit/dev/server.mjs";
import { publicPart } from "../../provider-kit/src/keys.mjs";
import { checkProvider, checkSite } from "../xac-check.mjs";

const origin = "https://shop.test", RULE = { id: "pace", kind: "rate", tools: ["book"], limit: 10, per: "connection", window_seconds: 3600, text: "At most ten an hour.", then: "hold", max_hold_hours: 24 };
const draft = { rules: [RULE], exit_tools: ["cancel"], exit_url: `${origin}/bookings` }, one = rulesFile({ origin, draft }), two = rulesFile({ origin, earlier: [one], draft: { ...draft, rules: [{ ...RULE, limit: 5 }] } });
/** change(path, text): what is served in place of it. Answers the results of 0010 and 0011 as "STATUS name". */
async function check(rules, change = () => undefined) {
  const kit = createSiteKit({ origin, name: "Shop", keys: { keys: [newKey()] }, store: createMemoryStore(), development: true, account: () => null, experimental: { field: true, messageProofs: "promise" }, field: { rules, staff: () => null },
    actions: ["book", "cancel"].map(name => ({ name, description: "d", inputSchema: { type: "object", additionalProperties: false }, run: () => "" })) });
  const server = http.createServer((q, a) => {
    const end = a.end.bind(a), head = a.writeHead.bind(a); let status, headers; a.writeHead = (s, h) => { status = s; headers = h; return a; };
    a.end = b => { const other = change(q.url, String(b ?? "")); head(other?.status ?? status, headers); return end(other?.text ?? b); };
    kit.node(q, a, () => { const ok = q.url === "/bookings"; a.writeHead(ok ? 200 : 404, {}); a.end(""); });
  });
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  try { return (await checkSite(kit.clientId, { map: { [origin]: `http://127.0.0.1:${server.address().port}` } })).filter(x => ["0010", "0011"].includes(x.section)).map(x => `${x.status} ${x.name}`); }
  finally { server.closeAllConnections(); server.close(); }
}
const FILE = "/.well-known/agent-client/rules.json", but = change => (path, text) => path === FILE ? { text: JSON.stringify({ ...JSON.parse(text), ...change }) } : undefined, bad = r => r.filter(x => !x.startsWith("PASS"));

test("the site kit passes, with one version of its rules and with two", async () => {
  const a = await check([one]), b = await check([one, two]); assert.deepEqual([bad(a), bad(b)], [[], []]); assert.ok(a.length >= 14, String(a.length)); assert.equal(b.length, a.length + 2); assert.equal(a.filter(x => /agent_message_proofs|signs its messages/.test(x)).length, 2);
});

test("each fault of a rules file has its name", async () => {
  const cases = [[{ client_id: "https://other.test/.well-known/agent-client/client.json" }, /client_id equals/], [{ exit_tools: ["book"] }, /no rule is about an action for leaving/], [{ rules: [RULE, RULE] }, /an id of its own/], [{ exit_url: "https://other.test/x" }, /exit_url and appeal_url/],
    [{ allowed_providers: ["https://agents.test"] }, /tells providers apart/], [{ appeal_url: undefined }, /can hold has an appeal_url/], [{ rules: [{ ...RULE, max_hold_hours: 400 }] }, /shape of the draft/], [{ rules_version: 2 }, /earlier version is listed/]];
  for (const [change, name] of cases) { const r = bad(await check([one], but(change))); assert.equal(r.length, 1, `${name}: ${r.join("; ")}`); assert.match(r[0], name); }
  assert.match(bad(await check([one, two], (p, t) => p.endsWith("rules-1.json") ? { text: `${t} ` } : undefined))[0], /still served, with the bytes of its hash/);
  assert.match(bad(await check([one], p => p === "/agent/appeals" ? { status: 401 } : undefined))[0], /FAIL appeal_url answers without a connection/);
  assert.match(bad(await check([one], p => p === FILE ? { text: JSON.stringify({ x: "y".repeat(40_000) }) } : undefined))[0], /no larger than 32 KB/);
});

test("the code of the provider kit gives what the vectors of 0010 say", () => {
  const v = JSON.parse(readFileSync(new URL("../../drafts/v0.2/vectors/hold-cases.json", import.meta.url), "utf8")), { iss: clientId, aud: issuer, sub } = v.connection, keys = signingKeys(v.site_keys), { doc } = readRules(v.rules_file, clientId);
  assert.ok(doc && v.cases.length >= 30 && v.decisions.cases.length >= 7);
  for (const b of v.bad_rules_files) assert.ok(readRules(b.file, clientId).problem, b.name);
  for (const c of v.cases) {
    let named; try { named = decodeJwt(c.notice).claims.rule?.s256; } catch { /* not a JWS at all */ }
    assert.equal(readNotice(c.notice, { clientId, issuer, sub, keys, rules: named === v.rules_s256 ? { doc } : undefined, now: c.now * 1000 }).state, c.expected, `${c.id}: ${c.name}`);
  }
  const notice = decodeJwt(v.cases.find(c => c.expected === "shown").notice).claims; assert.equal(notice.case_id, v.decisions.of_case);
  for (const d of v.decisions.cases) assert.equal(!!readDecision(d.decision, { clientId, issuer, notice, keys, arbiter: doc.arbiter, now: (notice.until - 1) * 1000 }), d.expected.holds, d.name);
});

test("the program that writes the next version of the rules never changes one that is there", () => {
  const folder = mkdtempSync(join(tmpdir(), "xac-rules-")), bin = fileURLToPath(new URL("../../site-kit/bin/rules.mjs", import.meta.url)), read = n => readFileSync(join(folder, `rules-${n}.json`), "utf8");
  try {
    const from = join(folder, "draft.json"), run = () => execFileSync(process.execPath, [bin, origin, from, folder], { encoding: "utf8", stdio: "pipe" }); writeFileSync(from, JSON.stringify(draft));
    run(); const first = read(1); run(); assert.equal(read(1), first);
    const second = JSON.parse(read(2)); assert.equal(second.earlier[0].rules_version, 1); assert.ok(Date.parse(second.valid_from) > Date.now() + 7 * 86400_000);
    writeFileSync(from, JSON.stringify({ ...draft, exit_tools: ["book"] })); assert.throws(run); assert.throws(() => read(3), { code: "ENOENT" });
  } finally { rmSync(folder, { recursive: true }); }
});

test("the reader of the provider kit gives each case of the vectors its expected result", () => {
  const v = JSON.parse(readFileSync(new URL("../../drafts/v0.2/vectors/case-cases.json", import.meta.url), "utf8")), side = ({ keys, retired_keys: retired }) => ({ keys, retired });
  for (const c of v.cases) { const r = readCase(c.files, { id: v.arbiter, rules: c.rules_file ?? v.rules_file, ...(c.rules_valid_until ? { validUntil: c.rules_valid_until * 1000 } : {}), field: side(v.site), provider: side(v.provider), now: v.now * 1000 }); assert.deepEqual({ files_read: c.files.length - r.problems.filter(p => !p.startsWith("A decision")).length, classes: r.pieces.map(p => p.class), may_uphold: r.mayUphold, decisions: r.decisions.map(d => d.outcome), opposed: r.opposed }, c.expected, `${c.id}: ${c.name}`); assert.equal(r.read.length, c.expected.files_read); assert.ok(r.outside.every(p => p.class === "third_party")); }
});

test("what can be seen of a case from outside: the address for decisions, the retired keys, and an arbiter that is somebody else", async () => {
  const arbiter = k => ({ id: "https://arbiter.example", name: "Chamber", url: "https://arbiter.example/shop", jwks: { keys: [publicPart(k)] } }), other = rulesFile({ origin, draft: { ...draft, arbiter: arbiter(newKey()) } }), good = await check([other]); assert.deepEqual(bad(good), []); for (const x of [/^PASS appeal_url answers a decision that nobody knows/, /^PASS the arbiter has no key of the site/]) assert.ok(good.some(r => x.test(r)), String(x));
  let own; const same = bad(await check([other], (p, t) => { if (p === "/agent/jwks.json") own = JSON.parse(t).keys[0]; return p === FILE && own ? { text: JSON.stringify({ ...JSON.parse(t), arbiter: { ...JSON.parse(t).arbiter, jwks: { keys: [own] } } }) } : undefined; })); assert.equal(same.length, 1); assert.match(same[0], /FAIL the arbiter has no key of the site/);
  let posts = 0; const lax = bad(await check([other], (p, t) => p === "/agent/appeals" && t.startsWith("{") ? (posts++, { status: 202, text: "" }) : undefined)); assert.equal(posts, 1); assert.match(lax.join(), /FAIL appeal_url answers a decision that nobody knows/);
});

test("an arbiter of the house without a word of its interest is a warning, and an address for files elsewhere is a fault", async () => {
  const jwks = { keys: [publicPart(newKey())] }, with_ = more => but({ arbiter: { id: "https://arbiter.example", name: "Chamber", url: "https://arbiter.example/shop", jwks, ...more } }), house = { id: "https://arbiter.shop.test", url: "https://arbiter.shop.test/" };
  assert.deepEqual(bad(await check([one], with_({ files_url: "https://arbiter.example/files" }))), []); assert.deepEqual(bad(await check([one], with_({ ...house, interest: "We are the same company." }))), []);
  assert.deepEqual(bad(await check([one], with_(house))), ["WARN an arbiter on the domain of the site says what its interest is"]); assert.deepEqual(bad(await check([one], with_({ files_url: "https://other.example/files" }))), ["FAIL the arbiter's files_url has the origin of its id, without query, fragment or credentials"]);
});

test("the same of a provider", async () => {
  const run = async (change = () => undefined) => {
    const dev = await startDev({ port: 0, experimental: { field: true } }), proxy = http.createServer(async (q, a) => { let b = ""; for await (const c of q) b += c; const r = await fetch(dev.browserOrigin + q.url, { method: q.method, headers: { "content-type": q.headers["content-type"] ?? "text/plain" }, redirect: "manual", ...(q.method === "POST" ? { body: b } : {}) }), text = await r.text(), x = change(q.url, text); a.writeHead(x?.status ?? r.status, Object.fromEntries([...r.headers].filter(([k]) => !["content-length", "transfer-encoding", "connection"].includes(k)))); a.end(x?.text ?? text); });
    await new Promise(done => proxy.listen(0, "127.0.0.1", done)); try { return (await checkProvider(undefined, { provider: ISSUER, map: { [ISSUER]: `http://127.0.0.1:${proxy.address().port}` } })).filter(x => x.section === "0010").map(x => `${x.status} ${x.name}`); } finally { proxy.closeAllConnections(); proxy.close(); await dev.close(); }
  };
  const good = await run(); assert.deepEqual(bad(good), []); assert.ok(good.some(x => /agent_decisions_url answers a decision/.test(x)), good.join());
  assert.match(bad(await run(p => p === "/decisions" ? { status: 202, text: "" } : undefined)).join(), /agent_decisions_url answers a decision/);
  const at = "/.well-known/agent-retired-keys.json", old = newKey(); let live;
  const listing = (issuer, key) => (p, t) => { if (p === "/jwks.json") live = JSON.parse(t).keys[0]; return p === "/.well-known/openid-configuration" ? { text: JSON.stringify({ ...JSON.parse(t), agent_retired_keys_url: `${ISSUER}${at}` }) } : p === at ? { status: 200, text: JSON.stringify({ issuer, retired_keys: [{ key: key(), from: 1, until: 2 }] }) } : undefined; };
  assert.deepEqual(bad(await run(listing(ISSUER, () => publicPart(old)))), []); assert.match(bad(await run(listing(ISSUER, () => old))).join(), /no retired key has a private member/); assert.match(bad(await run(listing(ISSUER, () => live))).join(), /among those that sign now/); assert.match(bad(await run(listing("https://other.example", () => publicPart(old)))).join(), /names whose they are/);
  // The private half beside the key, or beside the list, is as public as inside it.
  const beside = spread => async () => bad(await run((p, t) => { const x = listing(ISSUER, () => publicPart(old))(p, t); if (p !== at) return x; const v = JSON.parse(x.text), { d } = old; return { ...x, text: JSON.stringify(spread === "entry" ? { ...v, retired_keys: [{ ...v.retired_keys[0], d }] } : { ...v, d }) }; })).join();
  for (const where of ["entry", "document"]) assert.match(await beside(where)(), /no retired key has a private member/, where);
  for (const status of [503, 429]) assert.match((await run(p => p === "/decisions" ? { status, text: "" } : undefined)).join("\n"), new RegExp(`WARN agent_decisions_url answers a decision`), String(status));
});

test("a program in any language runs the vectors of a case: one that agrees, and one that does not", () => {
  const folder = mkdtempSync(join(tmpdir(), "xac-reader-")), bin = fileURLToPath(new URL("../case-vectors.mjs", import.meta.url)), src = new URL("../../provider-kit/src/case.mjs", import.meta.url).href, mine = join(folder, "reader.mjs");
  const reader = change => writeFileSync(mine, `import { readCase } from ${JSON.stringify(src)}; let t = ""; for await (const c of process.stdin) t += c; const v = JSON.parse(t), side = ({ keys, retired_keys: retired }) => ({ keys, retired }), r = readCase(v.files, { id: v.arbiter, rules: v.rules_file, validUntil: v.rules_valid_until === null ? undefined : v.rules_valid_until * 1000, field: side(v.site), provider: side(v.provider), now: v.now * 1000 }); console.log(JSON.stringify({ files_read: r.read.length, classes: r.pieces.map(p => p.class), may_uphold: ${change}, decisions: r.decisions.map(d => d.outcome), opposed: r.opposed }));`);
  const run = () => { try { return { code: 0, out: execFileSync(process.execPath, [bin, "--", process.execPath, mine], { encoding: "utf8", stdio: "pipe" }) }; } catch (e) { return { code: e.status, out: e.stdout }; } };
  try { reader("r.mayUphold"); const a = run(); assert.equal(a.code, 0, a.out); assert.match(a.out, /73 of 73 cases agree/); reader("true"); const b = run(); assert.equal(b.code, 1); assert.match(b.out, /FAIL 1 .*\n     may_uphold is true, expected false/); assert.throws(() => execFileSync(process.execPath, [bin], { stdio: "pipe" }), e => e.status === 2); }
  finally { rmSync(folder, { recursive: true }); }
});
