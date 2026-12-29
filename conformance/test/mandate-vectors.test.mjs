// The vectors and schemas of proposal 0016. The reader here follows the text of sections 6, 6.4 and 8.2. It exists to check the
// vectors, not to be used: it keeps nothing and runs nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { verify } from "node:crypto";
import { validate } from "../lib/validate.mjs";
import { problemWith, same } from "../../provider-kit/src/schema.mjs";
import { canonical } from "../../provider-kit/src/i-json.mjs";
import { BODY, bytes, eventSize, exactly, examples, fits, jwkKey, passkeySigned, PREFIX, read, s256, schemas as all, statement, thumbprint } from "./v03-reader.mjs";

const schemas = Object.fromEntries(Object.entries(all).filter(([, s]) => s.$comment.startsWith("Proposal 0016")));
const MEMBER = "com.xagentconnect/mandate-use", vectors = JSON.parse(read("drafts/v0.3/vectors/mandate-cases.json"));

// --- section 6 ---
const isValue = v => typeof v === "boolean" || Number.isSafeInteger(v) || (typeof v === "string" && [...v].length >= 1 && [...v].length <= 200 && !/[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/u.test(v));
function isConstraint(c) {
  if (!fits("constraint", c)) return false; const [[kind, v]] = Object.entries(c);
  return kind === "equals" ? isValue(v) : kind === "one_of" ? v.every(isValue) && new Set(v).size === v.length : kind === "integer_between" ? v[0] <= v[1] : true;
}
/** Every value that a constraint allows passes the schema of its argument, which the tool declares. */
function admitted({ inputSchema: { properties = {}, $defs = {} } }, name, c, iat) {
  if (!Object.hasOwn(properties, name)) return false; const [[kind, v]] = Object.entries(c), schema = typeof properties[name] === "object" ? { $defs, ...properties[name] } : properties[name];
  return (kind === "equals" ? [v] : kind === "time_within_seconds" ? [`${new Date(iat * 1000).toISOString().slice(0, 19)}Z`] : v).every(x => !problemWith(schema, x));
}
function mandateOf(raw) {
  const m = statement(raw, 32 * 1024); if (!m || !fits("mandate", m)) return null;
  const names = m.actions.map(a => a.tool.name), good = m.exp > m.iat && m.exp - m.iat <= 8_640_000 && m.limits.total >= m.limits.max_uses && m.limits.window_seconds <= m.exp - m.iat && new Set(names).size === names.length && jwkKey(m.holder.cnf.jwk) &&
    m.actions.every(a => Object.entries(a.arguments).every(([k, c]) => isConstraint(c) && admitted(a.tool, k, c, m.iat)) && (a.tool.inputSchema.required ?? []).every(k => Object.hasOwn(a.arguments, k)));
  return good ? m : null;
}
function timeOf(v) {
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)) return null;
  const t = Date.parse(v); return Number.isNaN(t) || new Date(t).toISOString().slice(0, 19) !== v.slice(0, 19) ? null : t / 1000;
}
function within(c, v, use, mandate) {
  const [[kind, x]] = Object.entries(c);
  if (kind === "equals") return v === x; if (kind === "one_of") return x.includes(v); if (kind === "integer_between") return Number.isInteger(v) && v >= x[0] && v <= x[1];
  const t = timeOf(v); return t !== null && t >= use.iat && t <= use.iat + x && t <= mandate.exp;
}

const ofThis = (m, { provider, site, connection }) => m.iss === provider.issuer && m.aud === site.client_id && m.sub === connection.sub && m.connection === connection.connection;
const servedAs = (m, tools, exits) => m.actions.every(({ tool }) => { const { undo } = tool._meta["com.xagentconnect/mandate"]; return tools.some(t => same(t, tool)) && exits.includes(undo) && tools.some(t => t.name === undo); });

// --- section 6.4: what the site answers to mandate-created ---
function recorded(given, { event, connection_version: version, state, served_tools: tools = given.site.tools, exit_tools: exits = given.site.exit_tools, now }) {
  const { site, provider, connection } = given; if (version !== "0.3" || !fits("mandate-created", { header: { typ: "secevent+jwt", alg: "ES256", kid: "p-1" }, claims: { iss: provider.issuer, aud: site.client_id, sub: connection.sub, iat: now, jti: "j", events: { "urn:agent-handle:event:mandate-created": event } } })) return "400";
  const raw = bytes(event.mandate.statement), m = mandateOf(raw); if (!m || m.iat > now + 30 || m.exp <= now) return "400"; // 1
  if (event.connection !== connection.connection || !passkeySigned(event.mandate, raw, connection.approval_key, PREFIX.mandate) || !ofThis(m, given)) return "400"; // 2
  if (state.ended) return "400"; if (state.known) return "202";
  if ([connection.approval_key.jwk, ...site.keys, ...provider.keys].map(thumbprint).concat(state.other_keys).includes(thumbprint(m.holder.cnf.jwk))) return "400"; // 3
  return !servedAs(m, tools, exits) || state.refuses_all || state.others >= 3 || !state.room ? "400" : "202"; // 4 to 6
}

// --- section 8.2, checks 1 to 16: the answer, and the check that gave it ---
function decide(given, { call: { typ, approval_id: id, act, params }, connection_version: version, state, served_tools: tools = given.site.tools, exit_tools: exits = given.site.exit_tools, now }) {
  const { site, connection } = given, meta = params._meta, member = meta[MEMBER], mine = typ === "agent-mandate-call+jwt";
  if (mine && version !== "0.3") return ["401", 1];
  if (mine !== (member !== undefined) || (mine && (act !== undefined || ["approval-proof", "delegated-approval"].some(k => meta[`com.xagentconnect/${k}`] !== undefined)))) return ["403", 2];
  const raw = bytes(String(member?.use?.statement)), text = bytes(String(member?.mandate?.statement));
  if (state.record) return [state.record.typ === typ && state.record.use_sha256 === s256(raw) && state.record.mandate_sha256 === s256(text) ? "stored" : "approval_conflict", 3];
  if (!fits("mandate-call-members", meta) || ![...Object.values(member.mandate), ...Object.values(member.use)].every(exactly)) return ["403", 4];
  const m = mandateOf(text), u = statement(raw, 4 * 1024); if (!m || !u || !fits("mandate-use", u)) return ["403", 4];
  if (!passkeySigned(member.mandate, text, connection.approval_key, PREFIX.mandate)) return ["403", 5];
  if (!ofThis(m, given)) return ["403", 6];
  if (!verify("sha256", Buffer.concat([Buffer.from(`${PREFIX.use}\0`), raw]), { key: jwkKey(m.holder.cnf.jwk), dsaEncoding: "ieee-p1363" }, bytes(member.use.signature))) return ["403", 7];
  if (u.mandate !== s256(text) || u.aud !== site.client_id || u.use_id !== id || u.tool !== params.name || !same(u.arguments, params.arguments)) return ["403", 8];
  if (u.exp <= u.iat || u.exp - u.iat > 900 || u.iat > now + 30 || u.exp < now - 30 || u.iat < m.iat || u.exp > m.exp || m.iat > now + 30) return ["403", 9];
  if (!state.can_sign) return ["503", 10]; if (state.ended) return ["ended", 11]; if (!state.known) return ["403", 12];
  if (!servedAs(m, tools, exits)) return ["ended", 13];
  const action = m.actions.find(a => a.tool.name === u.tool), names = Object.keys(action?.arguments ?? {});
  if (!action || Object.keys(u.arguments).length !== names.length || !names.every(k => Object.hasOwn(u.arguments, k) && within(action.arguments[k], u.arguments[k], u, m)) || problemWith(action.tool.inputSchema, u.arguments)) return ["not_covered", 14];
  if (state.units.length >= m.limits.total) return ["ended", 16];
  if (u.seq <= state.last_seq) return ["needs_person", 16];
  return state.units.filter(t => Math.abs(u.iat - t) < m.limits.window_seconds).length >= m.limits.max_uses ? ["limit", 16] : ["runs", null];
}

test("0016: each case, and every answer is seen", () => {
  for (const c of vectors.cases) {
    if (c.kind === "mandate") { assert.equal(!!mandateOf(Buffer.from(c.input.statement)), c.expected.accepted, `${c.id}: ${c.name}`); continue; }
    if (c.kind === "created") { assert.equal(recorded(vectors.given, c.input), c.expected.answer, `${c.id}: ${c.name}`); continue; }
    const [answer, check] = decide(vectors.given, c.input); assert.deepEqual({ answer, takes_unit: answer === "runs", check }, c.expected, `${c.id}: ${c.name}`);
  }
  assert.deepEqual([...new Set(vectors.cases.map(c => c.expected.answer).filter(Boolean))].sort(), ["202", "400", "401", "403", "503", "approval_conflict", "ended", "limit", "needs_person", "not_covered", "runs", "stored"]);
  assert.equal(new Set(vectors.cases.map(c => c.id)).size, vectors.cases.length);
});

test("0016: a case fails for its own reason, and not for a fault of the vector", () => {
  // With the cause put right, each of these is the good one.
  const good = vectors.cases.find(c => c.expected.answer === "runs").input, told = vectors.cases.find(c => c.expected.answer === "202").input;
  for (const c of vectors.cases.filter(c => c.kind === "call" && ["ended", "needs_person", "limit", "401", "503", "approval_conflict"].includes(c.expected.answer) && !/total/.test(c.name))) assert.equal(decide(vectors.given, { ...c.input, connection_version: "0.3", served_tools: undefined, exit_tools: undefined, state: good.state })[0], "runs", c.id);
  for (const c of vectors.cases.filter(c => c.kind === "created" && c.input.event.mandate.statement === told.event.mandate.statement && !/signed/.test(c.name))) assert.equal(recorded(vectors.given, { ...told, event: { ...c.input.event, connection: told.event.connection } }), "202", c.id);
});

test("0016: what is of the largest size fits the bodies that a site has to take", () => {
  const big = vectors.cases.filter(c => c.of === 32); assert.equal(big.length, 2);
  for (const { input } of big) { const raw = bytes((input.event ?? input.call.params._meta[MEMBER]).mandate.statement); assert.equal(raw.length, 32 * 1024); }
  // Every part at its limit, whatever these cases have: the passkey's parts too.
  const passkey = { statement: "A".repeat(43691), authenticatorData: "A".repeat(1366), clientDataJSON: "A".repeat(1366), signature: "A".repeat(107) }, uri = "a".repeat(1000), id = "a".repeat(255);
  assert.ok(eventSize({ iss: uri, aud: uri, sub: id, iat: 1799083800, jti: id, events: { "urn:agent-handle:event:mandate-created": { connection: id, mandate: passkey } } }) <= BODY);
  assert.ok(Buffer.byteLength(JSON.stringify({ params: { arguments: "a".repeat(4096), _meta: { [MEMBER]: { mandate: passkey, use: { statement: "A".repeat(5462), signature: "A".repeat(86) } } } } })) + 4096 <= BODY);
});

test("0016: the text and the files name the same cases, and no private key is in them", () => {
  const text = read("proposals/0016-mandates.md"), marked = [...text.matchAll(/^\| (\d+) \| V \|/gm)].map(m => Number(m[1])); assert.deepEqual([...new Set([...vectors.cases, ...JSON.parse(read("drafts/v0.3/vectors/version-cases.json")).cases].map(c => c.of))].sort((a, b) => a - b), marked);
  JSON.stringify(vectors, (k, v) => { assert.ok(k !== "d", "a private key"); return v; });
  for (const [name, s] of Object.entries(schemas)) { const n = /section ([\d.]+)\./.exec(s.$comment)[1]; assert.match(text, new RegExp(`^#+ ${n.replace(".", "\\.")}\\.? `, "m"), name); }
});

test("0016: the examples of the text have the shape of the schemas", () => {
  const text = read("proposals/0016-mandates.md"), H = "A".repeat(43), blocks = examples(text);
  const find = k => { const b = blocks.find(x => k in x); assert.ok(b, k); return structuredClone(b); };
  const m = blocks.find(b => b.type === "urn:agent-handle:mandate:1"); assert.deepEqual(validate(schemas.mandate, { ...m, nonce: H, holder: { ...m.holder, id: H, cnf: { jwk: { ...m.holder.cnf.jwk, x: H, y: H } } } }), []);
  const u = blocks.find(b => b.type === "urn:agent-handle:mandate-use:1"); assert.deepEqual(validate(schemas["mandate-use"], { ...u, mandate: H, use_id: H }), []);
  assert.deepEqual(validate(schemas["use-answer"], { ...find("use_id"), ...blocks.find(b => b.state === "answered"), use_id: H }), []); assert.deepEqual(validate(schemas["holder-registered"], { ...find("holder_id"), holder_id: H }), []);
  assert.deepEqual(validate(schemas["holder-status"], { ...find("last_seq"), mandate: H }), []); assert.deepEqual(validate(schemas["mandate-refused"], find("isError")), []);
  const head = blocks.find(b => b.typ === "agent-holder-key+jwt"); assert.deepEqual(validate(schemas["holder-key"], { header: { ...head, jwk: { ...head.jwk, x: H, y: H } }, claims: find("code") }), []);
  const told = k => structuredClone(blocks.find(b => b.events?.[`urn:agent-handle:event:${k}`]).events), created = told("mandate-created"), signed = created["urn:agent-handle:event:mandate-created"].mandate; for (const k in signed) signed[k] = H;
  assert.deepEqual(validate(schemas["mandate-created"], { header: { typ: "secevent+jwt", alg: "ES256", kid: "p-1" }, claims: { iss: "https://provider.example", aud: m.aud, sub: m.sub, iat: 1, jti: "j", events: created } }), []);
  const events = told("mandate-ended"), event = events["urn:agent-handle:event:mandate-ended"]; event.mandate = H; assert.deepEqual(validate(schemas["mandate-ended"], { header: { typ: "secevent+jwt", alg: "ES256", kid: "p-1" }, claims: { iss: "https://provider.example", aud: m.aud, sub: m.sub, iat: 1, jti: "j", events } }), []);
  assert.deepEqual(validate(schemas["mandate-ack"], { header: { typ: "agent-mandate-ack+jwt", alg: "ES256", kid: "s-1" }, claims: { ...find("notice"), mandate: H } }), []); assert.deepEqual(validate(schemas["receipt-approved"], { ...find("approved").approved, statement_sha256: H, use_sha256: H, key_sha256: H }), []);
});

test("which module works on a connection of which version, for one that speaks 0.3 (section 4)", () => {
  const { cases } = JSON.parse(read("drafts/v0.3/vectors/version-cases.json")), SINCE = { "0002": ["0.2", "0.3"], "0005": ["0.2", "0.3"], "0007": ["0.2", "0.3"], "0009": ["0.2", "0.3"], "0014": ["0.3"], "0016": ["0.3"] }; // the others relax no rule
  for (const { id, name, input: { module, version }, expected } of cases) assert.equal(!SINCE[module] || SINCE[module].includes(version), expected.works, `${id}: ${name}`);
  assert.ok(cases.length >= 19 && new Set(cases.map(c => c.id)).size === cases.length);
});
