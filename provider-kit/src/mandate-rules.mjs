// The rules of proposal 0016 that need neither a store nor a network: the form of a mandate and of a use, what a constraint
// lets through, and how uses are counted. Numbers in brackets are sections of the proposal.
import { problemWith, same } from "./schema.mjs";
import { isObject, isTool } from "./field-rules.mjs";
import { thumbprint } from "./jose.mjs";
import { address, bytesOf, exact, isId, isNonce, isPublicJwk, isS256, isSummary, passkeySigned, readCanonical, seconds, short, SIGNED } from "./signed.mjs";

export const MANDATE_1 = "mandate-1", OPT_IN = "com.xagentconnect/mandate", USE_MEMBER = "com.xagentconnect/mandate-use", REFUSED = "com.xagentconnect/mandate-refused";
/** 100 days, 30 s of skew, 15 minutes. */
export const MANDATE_LIFE = 8_640_000, SKEW = 30, USE_LIFE = 900, MAX_MANDATE = 32 * 1024, MAX_USE = 4 * 1024, AT_ONCE = 3, ACTIONS = 3;
export const SIGNALS = ["idle", "needs_person", "receipt", "recovery", "refused", "sequence", "site_changed", "unknown"];
const whole = (v, from, to) => Number.isSafeInteger(v) && v >= from && v <= to;

/** A boolean, an integer or a short text that can be seen (6.1). */
export const isValue = v => typeof v === "boolean" || Number.isSafeInteger(v) || (typeof v === "string" && [...v].length >= 1 && [...v].length <= 200 && !/[\p{Cc}\p{Default_Ignorable_Code_Point}\p{Bidi_Control}]/u.test(v));
export function isConstraint(c) {
  if (!isObject(c) || Object.keys(c).length !== 1) return false; const [[kind, v]] = Object.entries(c);
  return kind === "equals" ? isValue(v) : kind === "one_of" ? Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every(isValue) && new Set(v).size === v.length :
    kind === "integer_between" ? Array.isArray(v) && v.length === 2 && v.every(Number.isSafeInteger) && v[0] <= v[1] : kind === "time_within_seconds" && whole(v, 1, MANDATE_LIFE);
}
/** The one way to write a time: YYYY-MM-DDThh:mm:ssZ, of a date that exists. In seconds, or null. */
export function timeOf(v) {
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)) return null;
  const t = Date.parse(v); return Number.isNaN(t) || `${new Date(t).toISOString().slice(0, 19)}Z` !== v ? null : t / 1000;
}
export const timeText = t => `${new Date(t * 1000).toISOString().slice(0, 19)}Z`;
/** Does this value fit the constraint, for a use made at iat under a mandate that ends at exp? */
export function within(c, v, { iat, exp }) {
  const [[kind, x]] = Object.entries(c);
  if (kind === "equals") return v === x; if (kind === "one_of") return x.includes(v); if (kind === "integer_between") return Number.isInteger(v) && v >= x[0] && v <= x[1];
  const t = kind === "time_within_seconds" ? timeOf(v) : null; return t !== null && t >= iat && t <= iat + x && t <= exp;
}
/** Every value that the constraint lets through passes the schema of an argument that the tool declares. */
export function admitted(schema, name, c, iat) {
  if (!isObject(schema?.properties) || !Object.hasOwn(schema.properties, name)) return false;
  const [[kind, v]] = Object.entries(c), at = encodeURIComponent(name.replace(/~/g, "~0").replace(/\//g, "~1")), one = { ...(schema.$defs ? { $defs: schema.$defs } : {}), properties: schema.properties, $ref: `#/properties/${at}` };
  return (kind === "equals" ? [v] : kind === "time_within_seconds" ? [timeText(iat)] : v).every(x => !problemWith(one, x));
}
export const undoOf = tool => tool?._meta?.[OPT_IN]?.undo;

/** The mandate in these bytes, or null (6, 6.1). The form alone: no signature, clock or connection. */
export function mandateOf(raw) {
  const m = readCanonical(raw, MAX_MANDATE);
  if (!exact(m, ["type", "iss", "aud", "sub", "connection", "responsible", "signer", "holder", "actions", "limits", "summary", "iat", "exp", "nonce"]) || m.type !== SIGNED.mandate.type) return null;
  if (!address(m.iss) || !address(m.aud) || !short(m.sub) || !short(m.connection) || !isSummary(m.summary) || !isNonce(m.nonce) || !seconds(m.iat) || !seconds(m.exp)) return null;
  if (!exact(m.responsible, ["kind"]) || m.responsible.kind !== "person" || !exact(m.signer, ["role"]) || m.signer.role !== "self") return null;
  const h = m.holder, l = m.limits, life = m.exp - m.iat;
  if (!exact(h, ["kind", "id", "proof", "cnf"]) || !["machine", "agent"].includes(h.kind) || !isId(h.id) || h.proof !== "es256-1" || !exact(h.cnf, ["jwk"]) || !isPublicJwk(h.cnf.jwk)) return null;
  if (life < 1 || life > MANDATE_LIFE || !exact(l, ["max_uses", "window_seconds", "total"]) || !whole(l.max_uses, 1, 100) || !whole(l.window_seconds, 3600, life) || !whole(l.total, l.max_uses, 1000)) return null;
  if (!Array.isArray(m.actions) || m.actions.length < 1 || m.actions.length > ACTIONS || !m.actions.every(a => exact(a, ["tool", "arguments"]) && isObject(a.tool) && isTool(a.tool.name) && isObject(a.tool.inputSchema) && isTool(undoOf(a.tool)) && isObject(a.arguments))) return null;
  if (new Set(m.actions.map(a => a.tool.name)).size !== m.actions.length) return null;
  const required = s => Array.isArray(s.required) ? s.required : [];
  return m.actions.every(a => Object.entries(a.arguments).every(([k, c]) => isConstraint(c) && admitted(a.tool.inputSchema, k, c, m.iat)) && required(a.tool.inputSchema).every(k => Object.hasOwn(a.arguments, k))) ? m : null;
}

/** The use in these bytes, or null (6.3): all that can be told without the mandate. */
export function useOf(raw) {
  const u = readCanonical(raw, MAX_USE);
  return exact(u, ["type", "mandate", "aud", "use_id", "seq", "tool", "arguments", "iat", "exp"]) && u.type === SIGNED.use.type && isS256(u.mandate) && address(u.aud) && isId(u.use_id) && seconds(u.seq) && isTool(u.tool) && isObject(u.arguments) &&
    seconds(u.iat) && seconds(u.exp) && u.exp > u.iat && u.exp - u.iat <= USE_LIFE ? u : null;
}
/** Are the dates of the use good now (t, in seconds), and within those of the mandate? No skew at its end: nothing is sent after it. */
export const validNow = (u, m, t) => u.iat <= t + SKEW && u.exp > t && u.iat >= m.iat && u.exp <= m.exp;
/** The tool, exactly the arguments of its action, every constraint, and the schema (8.1, point 7). */
export function covers(m, u) {
  const a = m.actions.find(a => a.tool.name === u.tool), names = Object.keys(a?.arguments ?? {});
  return !!a && Object.keys(u.arguments).length === names.length && names.every(k => Object.hasOwn(u.arguments, k) && within(a.arguments[k], u.arguments[k], { iat: u.iat, exp: m.exp })) && !problemWith(a.tool.inputSchema, u.arguments);
}

/** Both sides count by the iat of the uses, and the provider also by its own clock (6.5). units: the time of each one that is taken, in seconds. */
export const room = (units, iat, { max_uses, window_seconds, total }) => units.length >= total ? "total" : units.filter(u => Math.abs(iat - u) < window_seconds).length >= max_uses ? "window" : null;
/** In how many seconds from t a use signed then fits the window. */
export const freeAfter = (units, t, { max_uses, window_seconds }) => { const u = [...units].sort((a, b) => b - a)[max_uses - 1]; return u === undefined ? 1 : Math.max(1, u + window_seconds - t); };

/**
 * What is different now in what the site serves (8.1, point 10), in a word, or null. tools: its list, whole definitions.
 * complete: the list was read to its end, so what is not there is gone. exits: exit_tools of the rules in force.
 */
export function changedAt(m, { tools, complete, exits }) {
  for (const { tool } of m.actions) {
    const undo = undoOf(tool), now = tools.filter(t => t?.name === tool.name);
    if (now.length ? now.length > 1 || !same(now[0], tool) : complete) return "definition";
    if ((complete && !tools.some(t => t?.name === undo)) || !exits.includes(undo)) return "undo";
  }
  return null;
}
/**
 * May this signed mandate stand on this connection (6.1, 6.2, 6.4)? Answers what is wrong, or null.
 * at: { issuer, clientId, sub, ref, key, others }. others: thumbprints that the holder must not share.
 */
export function mandateProblem(member, at, t) {
  const raw = bytesOf(member?.statement), m = raw && mandateOf(raw);
  if (!m) return "form";
  if (m.iat > t + SKEW || m.exp <= t) return "time";
  if (!passkeySigned("mandate", member, raw, at.key)) return "signature";
  if (m.iss !== at.issuer || m.aud !== at.clientId || m.sub !== at.sub || m.connection !== at.ref) return "connection";
  return (at.others ?? []).includes(thumbprint(m.holder.cnf.jwk)) || thumbprint(m.holder.cnf.jwk) === thumbprint(at.key.jwk) ? "key" : null;
}
/** The object that the owner signs to resume (8.3). */
export const resumeOf = (mandate, signals, iat, nonce) => ({ type: SIGNED.resume.type, mandate, signals: [...new Set(signals)].sort(), iat, nonce });
