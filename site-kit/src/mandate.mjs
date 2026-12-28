// Mandates (proposal 0016, a draft for v0.3; only with experimental.mandates): what one is, and what a use of it may do.
// The owner signs the mandate once, and the holder, a machine or an agent, signs each use. Nothing is kept here: standing.mjs does.
import { sha256, thumbprint } from "./jose.mjs";
import { argumentProblem, schemaProblem } from "./schema.mjs";
import { b64, checkAssertion, checkHolder, exactly, isId, isNonce, isObject, isPoint, isTime, isTool, isUrl, need, readSigned, readStatement, same, step, text } from "./signed.mjs";
import { SKEW } from "./oauth.mjs";

export const OPT_IN = "com.xagentconnect/mandate";
const within = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max, LIFE = 8_640_000;
const isValue = v => typeof v === "boolean" || Number.isSafeInteger(v) || (text(v, 1, 200) && !/[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/u.test(v));

/** Each constraint: is its value well made, which values have to pass the schema, does an argument fit, and how it reads. */
const CONSTRAINTS = {
  equals: { good: isValue, tries: v => [v], fits: (v, x) => x === v, words: v => `is ${JSON.stringify(v)}` },
  one_of: { good: v => Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every(isValue) && new Set(v).size === v.length, tries: v => v, fits: (v, x) => v.includes(x), words: v => `is ${v.map(x => JSON.stringify(x)).join(" or ")}` },
  integer_between: { good: v => Array.isArray(v) && v.length === 2 && v.every(Number.isSafeInteger) && v[0] <= v[1], tries: v => v, fits: ([a, b], x) => within(x, a, b), words: ([a, b]) => `is from ${a} to ${b}` },
  time_within_seconds: { good: v => within(v, 1, LIFE), tries: (_, m) => [`${new Date(m.iat * 1000).toISOString().slice(0, 19)}Z`], fits: (v, x, use, m) => { const t = timeOf(x); return t !== null && t >= use.iat && t <= use.iat + v && t <= m.exp; }, words: v => `is a time at most ${v} seconds after the request` },
};
const kindOf = c => { const [k, ...more] = isObject(c) ? Object.keys(c) : []; return k !== undefined && !more.length && Object.hasOwn(CONSTRAINTS, k) ? CONSTRAINTS[k] : null; }, valueOf = c => Object.values(c)[0];

/** Seconds of a text YYYY-MM-DDThh:mm:ssZ that names a time that exists, or null. No other form is one. */
function timeOf(v) {
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)) return null;
  const t = Date.parse(v); return Number.isNaN(t) || new Date(t).toISOString().slice(0, 19) !== v.slice(0, 19) ? null : t / 1000;
}

/** The mandate in these bytes (sections 6 and 6.1), or it throws. What a value may be by the schema of a tool is left to admits(). */
export function readMandate(bytes) {
  const m = readStatement("mandate", bytes, 32 * 1024), h = m.holder, l = m.limits;
  need(exactly(m, "type", "iss", "aud", "sub", "connection", "responsible", "signer", "holder", "actions", "limits", "summary", "iat", "exp", "nonce"), "mandate: its members are others");
  need(isUrl(m.iss) && isUrl(m.aud) && text(m.sub, 1, 255) && text(m.connection, 1, 255) && text(m.summary, 1, 1000) && isNonce(m.nonce), "mandate: iss, aud, sub, connection, summary or nonce");
  need(exactly(m.responsible, "kind") && m.responsible.kind === "person" && exactly(m.signer, "role") && m.signer.role === "self", "mandate: responsible or signer");
  need(exactly(h, "kind", "id", "proof", "cnf") && ["machine", "agent"].includes(h.kind) && isId(h.id) && h.proof === "es256-1" && exactly(h.cnf, "jwk") && exactly(h.cnf.jwk, "kty", "crv", "x", "y") && isPoint(h.cnf.jwk), "mandate: holder");
  need(isTime(m.iat) && isTime(m.exp) && m.exp > m.iat && m.exp - m.iat <= LIFE, "mandate: it ends before it begins, or lasts more than 100 days");
  need(exactly(l, "max_uses", "window_seconds", "total") && within(l.max_uses, 1, 100) && within(l.window_seconds, 3600, Math.min(LIFE, m.exp - m.iat)) && within(l.total, l.max_uses, 1000), "mandate: limits");
  need(Array.isArray(m.actions) && m.actions.length >= 1 && m.actions.length <= 3 && new Set(m.actions.map(a => a?.tool?.name)).size === m.actions.length, "mandate: 1 to 3 different actions");
  for (const a of m.actions) {
    need(exactly(a, "tool", "arguments") && isTool(a.tool) && isObject(a.arguments), "mandate: an action");
    const { undo } = a.tool._meta?.[OPT_IN] ?? {}; need(typeof undo === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(undo) && undo !== a.tool.name, "mandate: the site did not offer that tool for mandates");
    const { properties = {}, required = [] } = a.tool.inputSchema;
    for (const [k, c] of Object.entries(a.arguments)) need(kindOf(c)?.good(valueOf(c)) && isObject(properties) && Object.hasOwn(properties, k), `mandate: the constraint of ${JSON.stringify(k)}`);
    need(Array.isArray(required) && required.every(k => Object.hasOwn(a.arguments, k)), "mandate: an argument that the tool requires has no constraint");
  }
  return m;
}
/** Does every value that the mandate allows pass the schema of its argument? Only for tools that this site serves: a pattern of somebody else runs nowhere here. */
export const admits = m => m.actions.every(a => !schemaProblem(a.tool.inputSchema) && Object.entries(a.arguments).every(([k, c]) => kindOf(c).tries(valueOf(c), m).every(x => argumentProblem(a.tool.inputSchema.properties[k], x) === null)));
/** Is each tool the one served now, and each undo served and always allowed? */
export const servedAs = (m, tools, exits) => m.actions.every(({ tool }) => { const { undo } = tool._meta[OPT_IN]; return tools.some(t => same(t, tool)) && tools.some(t => t.name === undo) && exits.includes(undo); });
/** Check 14: every constraint, exactly the arguments of the action, and the inputSchema. */
export function covers(m, u) {
  const a = m.actions.find(a => a.tool.name === u.tool), names = Object.keys(a?.arguments ?? {});
  return !!a && Object.keys(u.arguments).length === names.length && names.every(k => Object.hasOwn(u.arguments, k) && kindOf(a.arguments[k]).fits(valueOf(a.arguments[k]), u.arguments[k], u, m)) && argumentProblem(a.tool.inputSchema, u.arguments) === null;
}

function readUse(bytes) {
  const u = readStatement("use", bytes, 4 * 1024);
  need(exactly(u, "type", "mandate", "aud", "use_id", "seq", "tool", "arguments", "iat", "exp") && isId(u.use_id) && isTime(u.seq) && isTime(u.iat) && isTime(u.exp) && typeof u.tool === "string" && isObject(u.arguments), "use: its members"); return u;
}

const ofThis = (m, value, clientId) => m.iss === value.iss && m.aud === clientId && m.sub === value.sub && m.connection === value.ref;

export const MANDATE = {
  kind: "mandate", member: "com.xagentconnect/mandate-use", refused: "com.xagentconnect/mandate-refused", typ: "agent-mandate-call+jwt", ack: "agent-mandate-ack+jwt", code: 40302,
  created: "urn:agent-handle:event:mandate-created", ended: "urn:agent-handle:event:mandate-ended", life: LIFE, statement: "mandate", limited: true,
  read: readMandate, holderKey: m => m.holder.cnf.jwk, admits, servedAs,
  /** The two texts that make a call, as they came: the record of a call knows them by their hashes. */
  texts: v => [v?.mandate?.statement, v?.use?.statement],
  /** Checks 4 to 9 of section 8.2. Throws with the one that fails; answers what the rest needs. */
  check(v, { value, clientId, claims, name, args, now }) {
    need(exactly(v, "type", "mandate", "use") && v.type === "mandate-1" && exactly(v.use, "statement", "signature"), "4: mandate-use");
    const p = readSigned(v.mandate, "4: mandate"), raw = b64(v.use.statement, 4 * 1024, "4: use"), signature = b64(v.use.signature, 64, "4: use"), m = step(4, () => readMandate(p.bytes)), u = step(4, () => readUse(raw)), id = sha256(p.bytes), s = now / 1000;
    need(signature.length === 64, "4: the signature of the use has 64 bytes");
    step(5, () => checkAssertion("mandate", p.bytes, p, value.approvalKey));
    need(ofThis(m, value, clientId), "6: a mandate of another connection");
    step(7, () => checkHolder(raw, signature, m.holder.cnf.jwk));
    need(u.mandate === id && u.aud === clientId && u.use_id === claims.approval_id && u.tool === name && same(u.arguments, args), "8: the use is for another call");
    need(u.exp > u.iat && u.exp - u.iat <= 900 && u.iat <= s + SKEW && u.exp >= s - SKEW && u.iat >= m.iat && u.exp <= m.exp && m.iat <= s + SKEW, "9: the use is not valid now");
    return { id, statement: m, use: { id: u.use_id, hash: sha256(raw), iat: u.iat, seq: u.seq }, covered: () => covers(m, u), part: v.use,
      approved: { evidence: "mandate-1", statement_sha256: id, use_sha256: sha256(raw), key_sha256: thumbprint(value.approvalKey.jwk) }, context: { mandate: { id, holder: m.holder.kind } } };
  },
  ofThis,
  /** For the page of the account, from the signed members and nothing else. */
  describe: m => ({ holder: m.holder.kind, limits: { maxUses: m.limits.max_uses, windowSeconds: m.limits.window_seconds, total: m.limits.total },
    actions: m.actions.map(a => ({ tool: a.tool.name, undo: a.tool._meta[OPT_IN].undo, arguments: a.arguments, words: Object.entries(a.arguments).map(([k, c]) => `${k} ${kindOf(c).words(valueOf(c))}`) })) }),
};
