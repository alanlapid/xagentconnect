// The rules of proposal 0014 that need neither a store nor a network: the form of a delegation and of what the delegate
// signs, and what has to agree between them. Numbers in brackets are sections of the proposal.
import { problemWith, same } from "./schema.mjs";
import { isObject, isTool } from "./field-rules.mjs";
import { thumbprint } from "./jose.mjs";
import { address, bytesOf, exact, isId, isNonce, isPublicJwk, isS256, isSummary, passkeySigned, readCanonical, s256Of, seconds, short, SIGNED } from "./signed.mjs";

export const DELEGATION_1 = "delegation-1", APPROVAL_MEMBER = "com.xagentconnect/delegated-approval", REFUSED = "com.xagentconnect/delegation-refused";
/** 90 days, 15 minutes, 30 s of skew. */
export const DELEGATION_LIFE = 7_776_000, APPROVAL_LIFE = 900, SKEW = 30, AT_ONCE = 3, ACTIONS = 10, MAX_STATEMENT = 32 * 1024;
/** How many a connection may have at a site that says this in agent_delegates_max (0017, 4). What is not a whole number from 4 to 20 counts as absent: three. */
export const mostOf = v => Number.isInteger(v) && v >= 4 && v <= 20 ? v : AT_ONCE;
const isDefinition = t => isObject(t) && isTool(t.name) && isObject(t.inputSchema);

/** The delegation in these bytes, or null (5.1). localOrigin: the one http origin to let through, for tests on one machine. */
export function delegationOf(raw, localOrigin) {
  const d = readCanonical(raw, MAX_STATEMENT);
  if (!exact(d, ["type", "iss", "aud", "sub", "connection", "delegate", "actions", "summary", "iat", "exp", "nonce"]) || d.type !== SIGNED.delegation.type) return null;
  if (!address(d.iss) || !address(d.aud) || !short(d.sub) || !short(d.connection) || !isSummary(d.summary) || !isNonce(d.nonce) || !seconds(d.iat) || !seconds(d.exp) || d.exp <= d.iat || d.exp - d.iat > DELEGATION_LIFE) return null;
  const k = d.delegate?.cnf;
  if (!exact(d.delegate, ["id", "cnf"]) || !isId(d.delegate.id) || !exact(k, ["type", "rp_id", "origin", "credential_id", "jwk"]) || k.type !== "webauthn-1" || !short(k.rp_id) || !(address(k.origin) || (localOrigin && k.origin === localOrigin)) || !short(k.credential_id, 1366) || !bytesOf(k.credential_id) || !isPublicJwk(k.jwk, ["kty", "crv", "alg", "x", "y"])) return null;
  return Array.isArray(d.actions) && d.actions.length >= 1 && d.actions.length <= ACTIONS && d.actions.every(a => exact(a, ["tool", "sensitive_allowed"]) && isDefinition(a.tool) && typeof a.sensitive_allowed === "boolean") && new Set(d.actions.map(a => a.tool.name)).size === d.actions.length ? d : null;
}
/** What the delegate signs for one call, or null (7.1). */
export function delegatedOf(raw) {
  const a = readCanonical(raw, MAX_STATEMENT);
  return exact(a, ["type", "iss", "aud", "sub", "approval_id", "delegation", "tool", "arguments", "iat", "exp", "nonce"]) && a.type === SIGNED.delegated.type && address(a.iss) && address(a.aud) && short(a.sub) && short(a.approval_id, 200) && isS256(a.delegation) &&
    isDefinition(a.tool) && isObject(a.arguments) && Buffer.byteLength(JSON.stringify(a.arguments)) <= 8 * 1024 && isNonce(a.nonce) && seconds(a.iat) && seconds(a.exp) && a.exp > a.iat && a.exp - a.iat <= APPROVAL_LIFE ? a : null;
}

/** May this signed delegation stand on this connection (5.1, 5.3, 5.4)? What is wrong, or null. at: as in mandate-rules.mjs. */
export function delegationProblem(member, at, t) {
  const raw = bytesOf(member?.statement), d = raw && delegationOf(raw, at.localOrigin);
  if (!d) return "form";
  if (d.iat > t + SKEW || d.exp <= t) return "time";
  if (!passkeySigned("delegation", member, raw, at.key)) return "signature";
  const k = d.delegate.cnf;
  if (d.iss !== at.issuer || d.aud !== at.clientId || d.sub !== at.sub || d.connection !== at.ref || k.rp_id !== at.key.rp_id || k.origin !== at.key.origin) return "connection";
  return (at.others ?? []).includes(thumbprint(k.jwk)) || thumbprint(k.jwk) === thumbprint(at.key.jwk) ? "key" : null;
}
/** Is this the delegate's signature under this delegation, for exactly this call, and good now (7.2, 7 to 9 and 13)? What is wrong, or null. */
export function approvalProblem(member, d, s256, { approvalId, name, args }, t) {
  const raw = bytesOf(member?.statement), a = raw && delegatedOf(raw);
  if (!a) return "form";
  if (!passkeySigned("delegated", member, raw, d.delegate.cnf)) return "signature";
  if (a.iss !== d.iss || a.aud !== d.aud || a.sub !== d.sub) return "connection";
  if (a.delegation !== s256 || a.approval_id !== approvalId || a.tool.name !== name || !same(a.arguments, args)) return "call";
  if (a.iat > t + SKEW || a.exp <= t || a.iat < d.iat || a.exp > d.exp) return "time";
  return d.actions.some(x => same(x.tool, a.tool)) && !problemWith(a.tool.inputSchema, a.arguments) ? null : "not_covered";
}
export const memberHash = member => s256Of(bytesOf(member.statement));
