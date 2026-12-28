// What the checker says about the rules file of a site (proposal 0010) and about signed messages (0011): the site kit as it
// is, and the same documents with one fault each.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createMemoryStore, createSiteKit, rulesFile } from "../../site-kit/src/index.mjs";
import { newKey } from "../../site-kit/src/jose.mjs";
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
