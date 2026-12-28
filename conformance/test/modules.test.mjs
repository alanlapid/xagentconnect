// What the checker sees of the modules of 0.2 from outside: the members that a side publishes, and what a site answers to
// an event that nobody known signed. The starter kits as they are, and the same with one fault each.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createMemoryStore, createSiteKit } from "../../site-kit/src/index.mjs";
import { newKey } from "../../site-kit/src/jose.mjs";
import { ISSUER, startDev } from "../../provider-kit/dev/server.mjs";
import { checkProvider, checkSite } from "../xac-check.mjs";

const SITE = "https://shop.test", CLIENT = "/.well-known/agent-client/client.json", RING = "urn:agent-handle:event:task-updated", ENDED = "urn:agent-handle:event:connection-revoked", MODULES = ["0001", "0002", "0003", "0004", "0007", "0009", "0013"];
const bad = r => r.filter(x => !x.startsWith("PASS")), listen = async handler => { const s = http.createServer(handler); await new Promise(done => s.listen(0, "127.0.0.1", done)); return { map: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections(); s.close(); } }; };
/** members: added to the site's document. answer: { status, body } in place of the kit's to an event. Answers "STATUS section name". */
async function site({ members = {}, answer, seen = [] } = {}) {
  const kit = createSiteKit({ origin: SITE, name: "Shop", keys: { keys: [newKey()] }, store: createMemoryStore(), development: true, account: () => null, experimental: { bell: true }, onUpdate: () => {} });
  const s = await listen((q, a) => {
    if (q.method === "POST") { seen.push(q.url); if (answer) { q.resume(); return void a.writeHead(answer.status, { "content-type": "application/json", ...answer.headers }).end(JSON.stringify(answer.body ?? {})); } }
    const end = a.end.bind(a); if (q.url === CLIENT) { const head = a.writeHead.bind(a); let h; a.writeHead = (status, headers) => { h = [status, headers]; return a; }; a.end = b => { const { "content-length": _, ...headers } = h[1] ?? {}; head(h[0], headers); return end(JSON.stringify({ ...JSON.parse(String(b)), ...members })); }; }
    kit.node(q, a, () => a.writeHead(404).end());
  });
  try { return (await checkSite(SITE + CLIENT, { map: { [SITE]: s.map } })).filter(x => MODULES.includes(x.section)).map(x => `${x.status} ${x.section} ${x.name}`); } finally { s.close(); }
}

test("the website kit with the bell on refuses an event that nobody known signed", async () => {
  const seen = [], r = await site({ seen }); assert.deepEqual(bad(r), []); assert.deepEqual(seen, Array(5).fill("/agent/events"), "the event, and four things that are no event for it"); assert.ok(r.includes("PASS 0009 agent_events_url answers an event that nobody known signed with 400 and invalid_request"), r.join("\n"));
});

test("a site that takes it, or that says why it does not, fails; one that cannot tell now is a warning", async () => {
  const one = async (status, body) => bad(await site({ answer: { status, body } })).join(); const NAME = /0009 agent_events_url answers an event that nobody known signed/;
  for (const [status, body] of [[202, {}], [200, {}], [401, { err: "invalid_request" }], [400, { err: "access_denied" }], [400, {}], [404, {}], [500, {}]]) { const r = await one(status, body); assert.match(r, /^FAIL/, `${status}`); assert.match(r, NAME); }
  for (const status of [429, 503]) assert.match(await one(status, {}), /^WARN 0009/);
});

test("the event that is sent is one that the site takes, and each address gets its own", async () => {
  const E = `${SITE}/agent/events`, OLD = `${SITE}/agent/ended`, seen = [], ok = { status: 400, body: { err: "authentication_failed" } };
  let r = await site({ answer: ok, seen, members: { agent_events_url: E, agent_events_accepted: [ENDED], agent_revocation_url: OLD } }); assert.deepEqual(bad(r), []); assert.deepEqual(seen, ["/agent/ended", "/agent/events"]); assert.equal(r.filter(x => /^PASS 0003 .*nobody known/.test(x)).length, 2);
  r = await site({ answer: ok, members: { agent_events_url: E, agent_events_accepted: undefined } }); assert.ok(r.some(x => /^PASS 0002 .*nobody known/.test(x)), "without a list: what proposal 0002 gave the address");
  const none = []; r = await site({ answer: ok, seen: none, members: { agent_events_url: "https://other.test/e", agent_revocation_url: `${OLD}?x` } }); assert.deepEqual(none, [], "nothing goes to an address that breaks the rules"); assert.equal(bad(r).length, 2);
  r = await site({ answer: ok, members: { agent_events_url: E, agent_events_accepted: ["urn:other"] } }); assert.deepEqual(r.filter(x => /nobody known/.test(x)), []);
});

test("the members of the drafts in the document of a site", async () => {
  assert.deepEqual(bad(await site({ members: { agent_standing_replies: "accepted", agent_approval_proof: "requested", agent_execution_receipts: ["execution-1"] } })), []);
  for (const [member, value] of [["agent_standing_replies", true], ["agent_approval_proof", "always"], ["agent_execution_receipts", "execution-1"]]) assert.deepEqual(bad(await site({ members: { [member]: value } })), ["FAIL 0013 the members that 0.2 adds to the metadata have the form of the draft"]);
});

test("the members of the drafts in the metadata of a provider, and a module that needs 0.2 without 0.2", async () => {
  const dev = await startDev({ port: 0, inboxOnly: true }); let members = {};
  const s = await listen(async (q, a) => { const r = await fetch(dev.browserOrigin + q.url, { method: q.method, redirect: "manual", headers: { accept: "application/json" } }).catch(() => null), text = r ? await r.text() : ""; if (q.url === "/.well-known/openid-configuration") return void a.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ...JSON.parse(text), ...members })); a.writeHead(r?.status ?? 502, { "content-type": r?.headers.get("content-type") ?? "text/plain" }).end(text); });
  const of = async m => { members = m; return bad((await checkProvider(undefined, { provider: ISSUER, retired: `gone@${new URL(ISSUER).host}`, map: { [ISSUER]: s.map } })).filter(x => MODULES.includes(x.section)).map(x => `${x.status} ${x.section} ${x.name}`)); }, TWO = { agent_profile_versions_supported: ["0.1", "0.2"] };
  try {
    const all = { agent_approval_proofs_supported: ["webauthn-1"], agent_standing_replies_supported: true, agent_revocation_notices_supported: true, agent_execution_receipts_supported: ["execution-1"], agent_playbook_versions_supported: ["1"], agent_bell_supported: true };
    assert.deepEqual(await of({ ...TWO, ...all }), []); assert.deepEqual(await of({}), []); assert.deepEqual(await of({ agent_revocation_notices_supported: true, agent_bell_supported: false }), [], "neither needs 0.2");
    for (const m of ["agent_standing_replies_supported", "agent_playbook_versions_supported", "agent_bell_supported"]) assert.deepEqual(await of({ [m]: all[m] }), ["WARN 0013 a provider that names a module that needs 0.2 lists 0.2"], m);
    for (const [member, value] of [["agent_approval_proofs_supported", "webauthn-1"], ["agent_standing_replies_supported", "true"], ["agent_revocation_notices_supported", 1], ["agent_execution_receipts_supported", []], ["agent_playbook_versions_supported", ["2"]], ["agent_bell_supported", "yes"]]) assert.deepEqual(await of({ ...TWO, [member]: value }), ["FAIL 0013 the members that 0.2 adds to the metadata have the form of the draft"]);
  } finally { s.close(); await dev.close(); }
});
