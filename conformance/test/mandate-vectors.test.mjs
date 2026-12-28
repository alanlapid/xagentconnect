// The vectors and schemas of proposal 0016. The reader here follows the text of sections 6 and 8.2. It exists to check the
// vectors, not to be used: it keeps nothing and runs nothing.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createPublicKey, verify } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { validate } from "../lib/validate.mjs";
import { parseStrict, problemWith, same } from "../../provider-kit/src/schema.mjs";

const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"), DIR = "drafts/v0.3/schemas/";
const schemas = Object.fromEntries(readdirSync(new URL(`../../${DIR}`, import.meta.url)).map(f => [f.replace(".schema.json", ""), JSON.parse(read(DIR + f))]));
const fits = (name, v) => validate(schemas[name], v).length === 0, isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const hash = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); }, s256 = v => hash(v).toString("base64url"), bytes = v => Buffer.from(v, "base64url");
const MEMBER = "com.xagentconnect/mandate-use", vectors = JSON.parse(read("drafts/v0.3/vectors/mandate-cases.json"));

// --- section 6 ---
const levels = v => v !== null && typeof v === "object" ? 1 + Math.max(0, ...Object.values(v).map(levels)) : 0;
const exact = v => typeof v === "string" ? v.isWellFormed() : typeof v === "number" ? !Number.isInteger(v) || Number.isSafeInteger(v) : !isObject(v) && !Array.isArray(v) || Object.entries(v).every(([k, x]) => k.isWellFormed() && exact(x));
function statement(raw, most) {
  if (raw.length > most) return null;
  try { const v = parseStrict(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw)); return isObject(v) && levels(v) <= 32 && exact(v) ? v : null; } catch { return null; }
}
const jwkKey = ({ kty, crv, x, y }) => { try { return createPublicKey({ key: { kty, crv, x, y }, format: "jwk" }); } catch { return null; } };
const isValue = v => typeof v === "boolean" || Number.isSafeInteger(v) || (typeof v === "string" && [...v].length >= 1 && [...v].length <= 200 && !/[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/u.test(v));
function isConstraint(c) {
  if (!fits("constraint", c)) return false; const [[kind, v]] = Object.entries(c);
  return kind === "equals" ? isValue(v) : kind === "one_of" ? v.every(isValue) && new Set(v).size === v.length : kind === "integer_between" ? v[0] <= v[1] : true;
}
function mandateOf(raw) {
  const m = statement(raw, 32 * 1024); if (!m || !fits("mandate", m)) return null;
  const names = m.actions.map(a => a.tool.name), good = m.exp > m.iat && m.exp - m.iat <= 8_640_000 && m.limits.total >= m.limits.max_uses && new Set(names).size === names.length && jwkKey(m.holder.cnf.jwk) &&
    m.actions.every(a => Object.values(a.arguments).every(isConstraint) && (a.tool.inputSchema.required ?? []).every(k => Object.hasOwn(a.arguments, k)));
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

// --- section 8.2, checks 1 to 13 ---
function signedByOwner(p, raw, key) {
  const data = bytes(p.authenticatorData), client = bytes(p.clientDataJSON); let c; try { c = parseStrict(client.toString("utf8")); } catch { return false; }
  return c.type === "webauthn.get" && c.origin === key.origin && c.crossOrigin !== true && c.challenge === hash("xac-mandate-v1\0", raw).toString("base64url") &&
    data.length >= 37 && data.subarray(0, 32).equals(hash(key.rp_id)) && (data[32] & 0x05) === 0x05 && verify("sha256", Buffer.concat([data, hash(client)]), jwkKey(key.jwk), bytes(p.signature));
}
function decide({ provider, site, connection }, { call: { typ, approval_id: id, params }, connection_version: version, state, served_tools: tools = site.tools, now }) {
  const meta = params._meta, member = meta[MEMBER], mine = typ === "agent-mandate-call+jwt";
  if (mine && version !== "0.3") return "401"; // 1
  if (mine !== (member !== undefined) || (mine && meta["com.xagentconnect/approval-proof"] !== undefined)) return "403"; // 2
  const raw = typeof member?.use?.statement === "string" ? bytes(member.use.statement) : Buffer.alloc(0);
  if (state.record) return state.record.typ === typ && state.record.use_sha256 === s256(raw) ? "stored" : "approval_conflict"; // 3
  if (!fits("mandate-call-members", meta)) return "403"; // 4
  const text = bytes(member.mandate.statement), m = mandateOf(text), u = statement(raw, 4 * 1024);
  if (!m || !u || !fits("mandate-use", u)) return "403";
  if (!signedByOwner(member.mandate, text, connection.approval_key)) return "403"; // 5
  if (m.iss !== provider.issuer || m.aud !== site.client_id || m.sub !== connection.sub || m.connection !== connection.connection) return "403"; // 6
  if (!verify("sha256", Buffer.concat([Buffer.from("xac-mandate-use-v1\0"), raw]), { key: jwkKey(m.holder.cnf.jwk), dsaEncoding: "ieee-p1363" }, bytes(member.use.signature))) return "403"; // 7
  if (u.mandate !== s256(text) || u.aud !== site.client_id || u.use_id !== id || u.tool !== params.name || !same(u.arguments, params.arguments)) return "403"; // 8
  if (u.exp <= u.iat || u.exp - u.iat > 900 || u.iat > now + 30 || u.exp < now - 30 || u.iat < m.iat || u.exp > m.exp) return "403"; // 9
  if (state.ended || !m.actions.every(a => tools.some(t => same(t, a.tool)))) return "ended"; // 10
  const action = m.actions.find(a => a.tool.name === u.tool), names = Object.keys(action?.arguments ?? {});
  if (!action || Object.keys(u.arguments).length !== names.length || !names.every(k => Object.hasOwn(u.arguments, k) && within(action.arguments[k], u.arguments[k], u, m)) || problemWith(action.tool.inputSchema, u.arguments)) return "not_covered"; // 11
  if (state.units.length >= m.limits.total) return "ended"; // 13
  if (u.seq <= state.last_seq) return "needs_person";
  return state.units.filter(t => Math.abs(u.iat - t) < m.limits.window_seconds).length >= m.limits.max_uses ? "limit" : "runs";
}

test("0016: each case, and every answer is seen", () => {
  for (const c of vectors.cases) {
    if (c.kind === "mandate") { assert.equal(!!mandateOf(Buffer.from(c.input.statement)), c.expected.accepted, `${c.id}: ${c.name}`); continue; }
    const answer = decide(vectors.given, c.input); assert.deepEqual({ answer, takes_unit: answer === "runs" }, c.expected, `${c.id}: ${c.name}`);
  }
  assert.deepEqual([...new Set(vectors.cases.map(c => c.expected.answer).filter(Boolean))].sort(), ["401", "403", "approval_conflict", "ended", "limit", "needs_person", "not_covered", "runs", "stored"]);
  assert.equal(new Set(vectors.cases.map(c => c.id)).size, vectors.cases.length);
});

test("0016: a case fails for its own reason, and not for a fault of the vector", () => {
  // With the cause put right, each of these is the good use of case 1.
  const good = vectors.cases.find(c => c.expected.answer === "runs").input;
  assert.equal(decide(vectors.given, { ...good, connection_version: "0.2" }), "401"); assert.equal(decide(vectors.given, { ...good, state: { ...good.state, ended: true } }), "ended");
  for (const c of vectors.cases.filter(c => c.kind === "call" && ["ended", "needs_person", "limit", "401", "approval_conflict"].includes(c.expected.answer) && !/total/.test(c.name))) assert.equal(decide(vectors.given, { ...c.input, connection_version: "0.3", served_tools: undefined, state: good.state }), "runs", c.id);
});

test("0016: the text and the files name the same cases, and no private key is in them", () => {
  const text = read("proposals/0016-mandates.md"), marked = [...text.matchAll(/^\| (\d+) \| V \|/gm)].map(m => Number(m[1])); assert.deepEqual([...new Set(vectors.cases.map(c => c.of))].sort((a, b) => a - b), marked);
  JSON.stringify(vectors, (k, v) => { assert.ok(k !== "d", "a private key"); return v; });
  for (const [name, s] of Object.entries(schemas)) { const n = /section ([\d.]+)\./.exec(s.$comment)[1]; assert.match(text, new RegExp(`^#+ ${n.replace(".", "\\.")}\\.? `, "m"), name); }
});

test("0016: the examples of the text have the shape of the schemas", () => {
  const text = read("proposals/0016-mandates.md"), H = "A".repeat(43), blocks = [...text.matchAll(/^ *```json\n([\s\S]*?)```/gm)].map(m => m[1].trim()).map(t => t.startsWith('"') ? `{${t}}` : t).flatMap(t => { try { return [JSON.parse(t)]; } catch (e) { throw new Error(`${e.message}: ${t.slice(0, 80)}`); } });
  const find = k => { const b = blocks.find(x => k in x); assert.ok(b, k); return structuredClone(b); };
  const m = blocks.find(b => b.type === "urn:agent-handle:mandate:1"); assert.deepEqual(validate(schemas.mandate, { ...m, nonce: H, holder: { ...m.holder, id: H, cnf: { jwk: { ...m.holder.cnf.jwk, x: H, y: H } } } }), []);
  const u = blocks.find(b => b.type === "urn:agent-handle:mandate-use:1"); assert.deepEqual(validate(schemas["mandate-use"], { ...u, mandate: H, use_id: H }), []);
  assert.deepEqual(validate(schemas["use-answer"], { ...find("use_id"), ...blocks.find(b => b.state === "answered"), use_id: H }), []); assert.deepEqual(validate(schemas["holder-registered"], { ...find("holder_id"), holder_id: H }), []);
  assert.deepEqual(validate(schemas["holder-status"], { ...find("last_seq"), mandate: H }), []); assert.deepEqual(validate(schemas["mandate-refused"], find("isError")), []);
  const head = blocks.find(b => b.typ === "agent-holder-key+jwt"); assert.deepEqual(validate(schemas["holder-key"], { header: { ...head, jwk: { ...head.jwk, x: H, y: H } }, claims: find("code") }), []);
  const { events } = find("events"), event = events["urn:agent-handle:event:mandate-ended"]; event.mandate = H; assert.deepEqual(validate(schemas["mandate-ended"], { header: { typ: "secevent+jwt", alg: "ES256", kid: "p-1" }, claims: { iss: "https://provider.example", aud: m.aud, sub: m.sub, iat: 1, jti: "j", events } }), []);
  assert.deepEqual(validate(schemas["mandate-ack"], { header: { typ: "agent-mandate-ack+jwt", alg: "ES256", kid: "s-1" }, claims: { ...find("notice"), mandate: H } }), []); assert.deepEqual(validate(schemas["receipt-approved"], { ...find("approved").approved, statement_sha256: H, use_sha256: H, key_sha256: H }), []);
});
