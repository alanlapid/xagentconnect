// Every vector of proposals 0016 and 0014 (drafts/v0.3/vectors), against the code of this kit and over HTTP. The reader in
// conformance/ checks the vectors; this checks the kit.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sha256, thumbprint } from "../src/jose.mjs";
import { MANDATE } from "../src/mandate.mjs";
import { DELEGATION } from "../src/delegation.mjs";
import { allows } from "../src/versions.mjs";
import { site03 } from "./v03-world.mjs";

const read = name => JSON.parse(readFileSync(new URL(`../../drafts/v0.3/vectors/${name}-cases.json`, import.meta.url), "utf8"));
const raw = v => Buffer.from(String(v), "base64url"), MARK = "com.xagentconnect/mandate";
const asActions = tools => tools.map(({ _meta, ...t }) => ({ ...t, ...(_meta?.[MARK] ? { mandate: _meta[MARK] } : {}) }));
/** So that a site that took the opt-in out of the one tool of the vectors has another, as the option mandates asks. */
const OTHER = { name: "other_tool", description: "Another.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, mandate: { undo: "cancel_charger" } };

/** The kit of the site of these vectors, in the state that the case describes. */
async function siteOf(on, given, input) {
  const { state, now } = input, tools = asActions(input.served_tools ?? given.site.tools), { connection } = given, mandates = on === MANDATE;
  if (mandates && !tools.some(t => t.mandate)) tools.push(OTHER);
  const { type, rp_id, origin, credential_id, jwk } = connection.approval_key, key = { type, rp_id, origin, credential_id, jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y } };
  const w = await site03({ mandates, delegates: !mandates, tools, exits: input.exit_tools ?? given.site.exit_tools ?? [tools.at(-1).name], origin: new URL(given.site.client_id).origin, provider: given.provider.keys, retired: given.site.keys, start: now, connection: { sub: connection.sub, ref: connection.connection, approvalKey: key, version: input.connection_version }, ...(input.agent_delegates_max ? { more: { maxDelegates: input.agent_delegates_max } } : {}) });
  const statement = input.event?.[on.statement]?.statement ?? input.call.params._meta[on.member]?.[on.statement]?.statement ?? "", id = sha256(raw(statement)), gid = w.gid, one = sha256(JSON.stringify([gid, id])), items = {}, strange = {};
  // The date is asked of the mandate itself only where it can be read. Here it is far, so that nothing of the store ends first.
  const exp = now + 90 * 86400; if (state.known) items[id] = { exp, at: 1, ...(state.ended ? { ended: now * 1000, by: "provider" } : {}) }; else if (state.ended) strange[id] = exp * 1000;
  for (let i = 0; i < (state.others ?? 0); i++) items[`other-${i}`] = { exp, at: 1 }; if (state.room === false) for (let i = 0; i < 100; i++) strange[`s-${i}`] = exp * 1000;
  await w.inner.create(`${on.kind}s`, gid, { items, strange, ...(state.refuses_all ? { refuses: true } : {}) });
  if (state.known) await w.inner.create(on.kind, one, { account: "ann", issuer: given.provider.issuer, parts: input.event?.[on.statement] ?? input.call.params._meta[on.member]?.[on.statement], key, exp, at: 1, last: state.last_seq ?? 0, calls: (state.units ?? []).map((iat, i) => ({ id: `u${i}`, key: `k${i}`, hash: "h", iat, at: 1, unit: true, open: false })), ...(state.ended ? { ended: now * 1000, by: "provider" } : {}) });
  for (const t of state.other_keys ?? []) await w.inner.create("signer", t, { of: "another" });
  if (state.record) { const r = state.record, what = sha256(JSON.stringify([r.typ, r[`${on.kind}_sha256`] ?? null, (r.use_sha256 ?? r.approval_sha256) ?? null])); await w.inner.create("approval", sha256(JSON.stringify([given.provider.issuer, connection.sub, input.call.approval_id])), { what, result: { content: [{ type: "text", text: "Answered before." }] }, effect: "done", grant: "g1" }); }
  if (state.can_sign === false) delete w.keys.keys[0].d;
  w.taken = async () => (await w.inner.get(on.kind, one))?.value.calls.filter(c => c.unit).length ?? 0; return w;
}

/** What the options refuse at the start: this kit never serves such a site, so the same function is asked directly. */
const cannotStart = (on, input) => on === MANDATE && (input.served_tools && !input.served_tools.some(t => t.name === "cancel_charger") || input.exit_tools && !input.exit_tools.includes("cancel_charger"));

for (const [name, on] of [["mandate", MANDATE], ["delegation", DELEGATION]]) {
  const vectors = read(name), { given, cases } = vectors, seen = new Set();

  test(`${name}: may this text be one? Each vector of the form`, () => {
    const mine = cases.filter(c => c.kind === name); assert.ok(mine.length >= 10);
    for (const c of mine) { seen.add(c.id); let ok; try { ok = on.admits(on.read(Buffer.from(c.input.statement))); } catch { ok = false; } assert.equal(ok, c.expected.accepted, `${c.id}: ${c.name}`); }
  });

  test(`${name}: what the site answers when it is told of one, each vector`, async () => {
    const mine = cases.filter(c => c.kind === "created"); assert.ok(mine.length >= 20);
    for (const c of mine) {
      seen.add(c.id); if (cannotStart(on, c.input)) { await refusedAtTheStart(on, given, c); continue; }
      const w = await siteOf(on, given, c.input); try {
        const r = await w.event(on.created, c.input.event); assert.equal(String(r.status), c.expected.answer, `${c.id}: ${c.name}: ${w.errors}`); assert.equal(r.text, r.status === 202 ? "" : '{"err":"invalid_request"}');
        assert.equal((await w.kit[on === MANDATE ? "mandates" : "delegates"].list("ann")).some(x => x.id === sha256(raw(c.input.event[on.statement].statement))), c.expected.answer === "202" || !!c.input.state.known, c.id);
      } finally { w.close(); }
    }
  });

  test(`${name}: what the site answers to a call, each vector`, async () => {
    const mine = cases.filter(c => c.kind === "call"); assert.ok(mine.length >= 35);
    for (const c of mine) {
      seen.add(c.id); if (cannotStart(on, c.input)) { await refusedAtTheStart(on, given, c); continue; }
      const { call } = c.input, w = await siteOf(on, given, c.input), say = `${c.id}: ${c.name}`; try {
        const units = await w.taken(), r = await w.rpc("tools/call", call.params, { typ: call.typ, claims: { approval_id: call.approval_id, ...(call.act === undefined ? {} : { act: call.act }) } }), want = c.expected.answer;
        const answer = r.json?.result?.content?.[0].text === "Answered before." ? "stored" : r.answer; assert.equal(answer, want, `${say}: ${w.errors}`);
        assert.equal(w.runs.length, want === "runs" ? 1 : 0, say); if (c.expected.takes_unit !== undefined) assert.equal(await w.taken() - units, c.expected.takes_unit ? 1 : 0, say);
        // The log says which check it was. The answer does not: every 403 is the same.
        if (want === "403") { assert.match(w.errors.at(-1), new RegExp(`: ${c.expected.check}: `), say); assert.equal(r.json.error.data.reason, r.json.error.code === 40302 ? "mandate" : "delegation"); assert.equal(JSON.stringify(r.json).includes(w.errors.at(-1).split(": ").at(-1)), false, say); assert.equal(await w.inner.get("approval", sha256(JSON.stringify([given.provider.issuer, given.connection.sub, call.approval_id]))), null, say); }
        if (["ended", "limit", "not_covered", "needs_person", "runs"].includes(want)) { assert.equal(r.receipt.approved.evidence, on === MANDATE ? "mandate-1" : "delegated-webauthn-1", say); assert.equal(r.receipt.executed.status, want === "runs" ? "done" : "not_done", say); assert.equal(r.receipt.approved.key_sha256, thumbprint(given.connection.approval_key.jwk)); }
      } finally { w.close(); }
    }
  });

  test(`${name}: no vector was left out`, () => { assert.deepEqual(cases.map(c => c.id).filter(id => !seen.has(id)), []); });
}

async function refusedAtTheStart(on, given, { id, input, expected }) {
  assert.ok(["ended", "400"].includes(expected.answer), id);
  const tools = input.served_tools ?? given.site.tools, statement = (input.event ?? input.call.params._meta[on.member]).mandate.statement; assert.equal(on.servedAs(on.read(raw(statement)), tools, input.exit_tools ?? given.site.exit_tools), false, id);
  await assert.rejects(site03({ delegates: false, tools: asActions(tools), exits: input.exit_tools ?? given.site.exit_tools, connect: false }), /undoes it/, id);
}

test("which module works on a connection of which version", () => {
  const NAME = { "0007": "playbook", "0009": "bell", "0014": "delegates", "0016": "mandates" }; let n = 0; // 0002 and 0005 are of the provider, and the others relax no rule
  for (const { id, name, input: { module, version }, expected } of read("version").cases) if (NAME[module]) { n++; assert.equal(allows({ version: version ?? undefined }, NAME[module]), expected.works, `${id}: ${name}`); }
  assert.ok(n >= 12);
});

test("a team (0017): how many one connection may have, and two people with different permissions, each vector", async () => {
  const { given, cases } = read("team");
  for (const c of cases.filter(c => c.kind !== "most")) {
    const w = await siteOf(DELEGATION, given, c.input), say = `${c.id}: ${c.name}`; try {
      if (c.kind === "created") { assert.equal(String((await w.event(DELEGATION.created, c.input.event)).status), c.expected.answer, `${say}: ${w.errors}`); continue; }
      const { call } = c.input, r = await w.rpc("tools/call", call.params, { typ: call.typ, claims: { approval_id: call.approval_id, act: call.act } }); assert.equal(r.answer, c.expected.answer, `${say}: ${w.errors}`); assert.equal(w.runs.length, r.answer === "runs" ? 1 : 0, say);
    } finally { w.close(); }
  }
  // What this site publishes is what it counts. A number that says nothing to a provider is refused at the start.
  for (const c of cases.filter(c => c.kind === "most" && c.input.agent_delegates_max !== undefined)) { const n = c.input.agent_delegates_max, start = () => site03({ more: { maxDelegates: n } }); if (c.expected.most !== n || n === 3) { await assert.rejects(start(), /maxDelegates/, c.id); continue; } const w = await start(); try { const m = await (await fetch(`${w.at}/.well-known/agent-client/client.json`)).json(); assert.equal(m.agent_delegates_max, n); assert.deepEqual(m.agent_delegates, ["delegation-1"]); } finally { w.close(); } }
  await assert.rejects(site03({ delegates: false, more: { maxDelegates: 12 } }), /maxDelegates/); const w = await site03(); try { assert.equal("agent_delegates_max" in await (await fetch(`${w.at}/.well-known/agent-client/client.json`)).json(), false); } finally { w.close(); }
});
