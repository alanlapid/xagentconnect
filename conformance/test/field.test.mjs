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
import { checkSite } from "../xac-check.mjs";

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
  for (const c of v.cases) { const r = readCase(c.files, { id: v.arbiter, rules: v.rules_file, field: side(v.site), provider: side(v.provider), now: v.now * 1000 }); assert.deepEqual({ files_read: c.files.length - r.problems.filter(p => !p.startsWith("A decision")).length, classes: r.pieces.map(p => p.class), may_uphold: r.mayUphold, decisions: r.decisions.map(d => d.outcome), opposed: r.opposed }, c.expected, `${c.id}: ${c.name}`); assert.ok(r.outside.every(p => p.class === "third_party")); }
});
