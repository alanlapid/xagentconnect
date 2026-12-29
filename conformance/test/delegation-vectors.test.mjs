// The vectors and schemas of proposal 0014, and those of 0019, which adds one number to it. The reader here follows the text of sections 5.1, 5.4 and 7.2. It exists to check the
// vectors, not to be used: it keeps nothing and runs nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { validate } from "../lib/validate.mjs";
import { problemWith, same } from "../../provider-kit/src/schema.mjs";
import { BODY, bytes, eventSize, exactly, examples, fits, jwkKey, passkeySigned, PREFIX, read, s256, schemas as all, statement, thumbprint } from "./v03-reader.mjs";

const schemas = Object.fromEntries(Object.entries(all).filter(([, s]) => s.$comment.startsWith("Proposal 0014")));
const MEMBER = "com.xagentconnect/delegated-approval", CREATED = "urn:agent-handle:event:delegation-created", vectors = JSON.parse(read("drafts/v0.3/vectors/delegation-cases.json"));

// --- section 5.1 ---
function delegationOf(raw) {
  const d = statement(raw, 32 * 1024); if (!d || !fits("delegation", d)) return null; const names = d.actions.map(a => a.tool.name);
  return d.exp > d.iat && d.exp - d.iat <= 7_776_000 && new Set(names).size === names.length && jwkKey(d.delegate.cnf.jwk) ? d : null;
}
const ofThis = (d, { provider, site, connection }) => d.iss === provider.issuer && d.aud === site.client_id && d.sub === connection.sub && d.connection === connection.connection &&
  d.delegate.cnf.rp_id === connection.approval_key.rp_id && d.delegate.cnf.origin === connection.approval_key.origin;

/** 0019, section 4. */
const mostOf = client => fits("team-client-members", { agent_delegates: ["delegation-1"], ...client }) ? client.agent_delegates_max : 3;

// --- section 5.4: what the site answers to delegation-created ---
function recorded(given, { event, connection_version: version, state, served_tools: tools = given.site.tools, now, ...client }) {
  const { site, provider, connection } = given; if (version !== "0.3" || !fits("delegation-created", { header: { typ: "secevent+jwt", alg: "ES256", kid: "p-1" }, claims: { iss: provider.issuer, aud: site.client_id, sub: connection.sub, iat: now, jti: "j", events: { [CREATED]: event } } })) return "400";
  const raw = bytes(event.delegation.statement), d = delegationOf(raw); if (!d || d.iat > now + 30 || d.exp <= now) return "400"; // 1
  if (event.connection !== connection.connection || !passkeySigned(event.delegation, raw, connection.approval_key, PREFIX.delegation) || !ofThis(d, given)) return "400"; // 2
  if (state.ended) return "400"; if (state.known) return "202";
  if ([connection.approval_key.jwk, ...site.keys, ...provider.keys].map(thumbprint).concat(state.other_keys).includes(thumbprint(d.delegate.cnf.jwk))) return "400"; // 3
  return !d.actions.every(a => tools.some(t => same(t, a.tool))) || state.refuses_all || state.others >= mostOf(client) || !state.room ? "400" : "202"; // 4 to 6
}

// --- section 7.2, checks 1 to 15: the answer, and the check that gave it ---
function decide(given, { call: { typ, approval_id: id, act, params }, connection_version: version, state, served_tools: tools = given.site.tools, now }) {
  const { site, provider, connection } = given, meta = params._meta, member = meta[MEMBER], mine = typ === "agent-delegated-call+jwt";
  if (mine && version !== "0.3") return ["401", 1];
  if (mine !== (member !== undefined) || mine !== (act !== undefined) || (mine && ["approval-proof", "mandate-use"].some(k => meta[`com.xagentconnect/${k}`] !== undefined))) return ["403", 2];
  const text = bytes(String(member?.delegation?.statement)), raw = bytes(String(member?.approval?.statement));
  if (state.record) return [state.record.typ === typ && state.record.approval_sha256 === s256(raw) && state.record.delegation_sha256 === s256(text) ? "stored" : "approval_conflict", 3];
  if (!fits("delegation-call-members", meta) || ![...Object.values(member.delegation), ...Object.values(member.approval)].every(exactly)) return ["403", 4];
  const d = delegationOf(text), a = statement(raw, 32 * 1024); if (!d || !a || !fits("delegated-approval", a) || Buffer.byteLength(JSON.stringify(a.arguments)) > 8 * 1024) return ["403", 4];
  if (!passkeySigned(member.delegation, text, connection.approval_key, PREFIX.delegation)) return ["403", 5];
  if (!ofThis(d, given) || a.iss !== provider.issuer || a.aud !== site.client_id || a.sub !== connection.sub) return ["403", 6];
  if (!passkeySigned(member.approval, raw, d.delegate.cnf, PREFIX.delegated)) return ["403", 7];
  if (a.delegation !== s256(text) || a.approval_id !== id || !same(act, { sub: d.delegate.id }) || a.tool.name !== params.name || !same(a.arguments, params.arguments)) return ["403", 8];
  if (a.exp <= a.iat || a.exp - a.iat > 900 || a.iat > now + 30 || a.exp < now - 30 || a.iat < d.iat || a.exp > d.exp || d.iat > now + 30) return ["403", 9];
  if (!state.can_sign) return ["503", 10]; if (state.ended) return ["ended", 11]; if (!state.known) return ["403", 12];
  return !d.actions.some(x => same(x.tool, a.tool)) || !tools.some(t => same(t, a.tool)) || problemWith(a.tool.inputSchema, a.arguments) ? ["not_covered", 13] : ["runs", null];
}

test("0014: each case, and every answer is seen", () => {
  for (const c of vectors.cases) {
    const say = `${c.id}: ${c.name}`;
    if (c.kind === "delegation") assert.equal(!!delegationOf(Buffer.from(c.input.statement)), c.expected.accepted, say);
    else if (c.kind === "created") assert.equal(recorded(vectors.given, c.input), c.expected.answer, say);
    else { const [answer, check] = decide(vectors.given, c.input); assert.deepEqual({ answer, check }, c.expected, say); }
  }
  assert.deepEqual([...new Set(vectors.cases.map(c => c.expected.answer).filter(Boolean))].sort(), ["202", "400", "401", "403", "503", "approval_conflict", "ended", "not_covered", "runs", "stored"]);
  assert.equal(new Set(vectors.cases.map(c => c.id)).size, vectors.cases.length);
});

test("0019: each case, the schema, and the text names the same cases", () => {
  const team = JSON.parse(read("drafts/v0.3/vectors/team-cases.json")), text = read("proposals/0019-teams.md");
  for (const c of team.cases) assert.deepEqual(c.kind === "most" ? { most: mostOf(c.input) } : c.kind === "created" ? { answer: recorded(team.given, c.input) } : (([answer, check]) => ({ answer, check }))(decide(team.given, c.input)), c.expected, `${c.id}: ${c.name}`);
  assert.deepEqual([...new Set(team.cases.map(c => c.of))], [...text.matchAll(/^\| (\d+) \| V \|/gm)].map(m => Number(m[1]))); assert.equal(new Set(team.cases.map(c => c.id)).size, team.cases.length); JSON.stringify(team, (k, v) => { assert.ok(k !== "d", "a private key"); return v; });
  assert.deepEqual(examples(text).map(b => validate(all["team-client-members"], b)), [[]]); assert.match(text, /^## 4\. /m);
});

test("0014: a case fails for its own reason, and not for a fault of the vector", () => {
  const good = vectors.cases.find(c => c.expected.answer === "runs").input, told = vectors.cases.find(c => c.expected.answer === "202").input;
  for (const c of vectors.cases.filter(c => c.kind === "call" && ["ended", "401", "503", "approval_conflict"].includes(c.expected.answer))) assert.equal(decide(vectors.given, { ...c.input, connection_version: "0.3", state: good.state })[0], "runs", c.id);
  for (const c of vectors.cases.filter(c => c.kind === "created" && c.input.event.delegation.statement === told.event.delegation.statement && !/signed/.test(c.name))) assert.equal(recorded(vectors.given, { ...told, event: { ...c.input.event, connection: told.event.connection } }), "202", c.id);
});

test("0014: what is of the largest size fits the bodies that a site has to take", () => {
  const big = vectors.cases.filter(c => c.of === 15 && c.kind !== "delegation"); assert.equal(big.length, 2);
  for (const { input } of big) assert.equal(bytes((input.event ?? input.call.params._meta[MEMBER]).delegation.statement).length, 32 * 1024);
  const passkey = { statement: "A".repeat(43691), authenticatorData: "A".repeat(1366), clientDataJSON: "A".repeat(1366), signature: "A".repeat(107) }, uri = "a".repeat(1000), id = "a".repeat(255);
  assert.ok(eventSize({ iss: uri, aud: uri, sub: id, iat: 1799083800, jti: id, events: { [CREATED]: { connection: id, delegation: passkey } } }) <= BODY);
  assert.ok(Buffer.byteLength(JSON.stringify({ params: { arguments: "a".repeat(8192), _meta: { [MEMBER]: { delegation: passkey, approval: passkey } } } })) + 4096 <= BODY);
});

test("0014: the text and the files name the same cases, and no private key is in them", () => {
  const text = read("proposals/0014-delegated-approvers.md"), marked = [...text.matchAll(/^\| (\d+) \| V \|/gm)].map(m => Number(m[1])); assert.deepEqual([...new Set(vectors.cases.map(c => c.of))].sort((a, b) => a - b), marked);
  // The one "d" that is there is in a statement that has to be refused, inside a text.
  JSON.stringify(vectors, (k, v) => { assert.ok(k !== "d", "a private key"); return v; });
  assert.equal(Object.keys(schemas).length, 10); for (const [name, s] of Object.entries(schemas)) { const n = /section ([\d.]+)\./.exec(s.$comment)[1]; assert.match(text, new RegExp(`^#+ ${n.replace(".", "\\.")}\\.? `, "m"), name); }
});

test("0014: the examples of the text have the shape of the schemas", () => {
  const text = read("proposals/0014-delegated-approvers.md"), H = "A".repeat(43), blocks = examples(text), at = f => { const b = blocks.find(f); assert.ok(b, String(f)); return structuredClone(b); }, filled = o => Object.fromEntries(Object.keys(o).map(k => [k, H]));
  const d = at(b => b.type === "urn:agent-handle:delegation:1"), key = d.delegate.cnf; Object.assign(key.jwk, { x: H, y: H }); assert.deepEqual(validate(schemas.delegation, { ...d, nonce: H, delegate: { id: H, cnf: key } }), []);
  assert.deepEqual(validate(schemas["delegated-approval"], { ...at(b => b.type === "urn:agent-handle:delegated-approval:1"), delegation: H, nonce: H }), []);
  const { _meta: meta } = at(b => b._meta?.[MEMBER]), member = meta[MEMBER]; member.delegation = filled(member.delegation); member.approval = filled(member.approval); assert.deepEqual(validate(schemas["delegation-call-members"], { ...meta, "com.xagentconnect/nonce": H }), []);
  assert.deepEqual(validate(schemas["delegation-refused"], at(b => b.isError)), []);
  const token = events => ({ header: { typ: "secevent+jwt", alg: "ES256", kid: "p-1" }, claims: { iss: d.iss, aud: d.aud, sub: d.sub, iat: 1, jti: "j", events } });
  const { events: made } = at(b => b.events?.[CREATED]); made[CREATED].delegation = filled(made[CREATED].delegation); assert.deepEqual(validate(schemas["delegation-created"], token(made)), []);
  const ENDED = "urn:agent-handle:event:delegation-ended", { events: over } = at(b => b.events?.[ENDED]); over[ENDED].delegation = H; assert.deepEqual(validate(schemas["delegation-ended"], token(over)), []);
  assert.deepEqual(validate(schemas["delegation-ack"], { header: { typ: "agent-delegation-ack+jwt", alg: "ES256", kid: "s-1" }, claims: { ...at(b => b.notice), delegation: H } }), []);
  assert.deepEqual(validate(schemas["delegation-receipt-approved"], { ...at(b => b.approved).approved, statement_sha256: H, delegation_sha256: H, key_sha256: H }), []);
});
