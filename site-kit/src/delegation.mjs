// Delegated approvers (proposal 0014, a draft for v0.3; only with experimental.delegates): another person, whom the owner's
// passkey named, approves listed actions, each one with a passkey of their own. Nothing is kept here: standing.mjs does.
import { sha256, thumbprint } from "./jose.mjs";
import { argumentProblem } from "./schema.mjs";
import { b64, checkAssertion, exactly, isId, isNonce, isObject, isPoint, isTime, isTool, isUrl, need, readSigned, readStatement, same, step, text } from "./signed.mjs";
import { SKEW } from "./oauth.mjs";

const LIFE = 7_776_000;

/** The delegation in these bytes (section 5.1), or it throws. */
export function readDelegation(bytes) {
  const d = readStatement("delegation", bytes, 32 * 1024), k = d.delegate?.cnf;
  need(exactly(d, "type", "iss", "aud", "sub", "connection", "delegate", "actions", "summary", "iat", "exp", "nonce"), "delegation: its members are others");
  need(isUrl(d.iss) && isUrl(d.aud) && text(d.sub, 1, 255) && text(d.connection, 1, 255) && text(d.summary, 1, 1000) && isNonce(d.nonce), "delegation: iss, aud, sub, connection, summary or nonce");
  need(exactly(d.delegate, "id", "cnf") && isId(d.delegate.id) && exactly(k, "type", "rp_id", "origin", "credential_id", "jwk") && k.type === "webauthn-1" && text(k.rp_id, 1, 1000) && text(k.origin, 1, 1000), "delegation: delegate");
  b64(k.credential_id, 1024, "delegation: credential_id"); need(exactly(k.jwk, "kty", "crv", "alg", "x", "y") && k.jwk.alg === "ES256" && isPoint(k.jwk), "delegation: the key of the delegate");
  need(isTime(d.iat) && isTime(d.exp) && d.exp > d.iat && d.exp - d.iat <= LIFE, "delegation: it ends before it begins, or lasts more than 90 days");
  need(Array.isArray(d.actions) && d.actions.length >= 1 && d.actions.length <= 10 && new Set(d.actions.map(a => a?.tool?.name)).size === d.actions.length && d.actions.every(a => exactly(a, "tool", "sensitive_allowed") && isTool(a.tool) && typeof a.sensitive_allowed === "boolean"), "delegation: 1 to 10 different actions");
  return d;
}
function readApproval(bytes) {
  const a = readStatement("delegated", bytes, 32 * 1024);
  need(exactly(a, "type", "iss", "aud", "sub", "approval_id", "delegation", "tool", "arguments", "iat", "exp", "nonce") && isUrl(a.iss) && isUrl(a.aud) && text(a.sub, 1, 255) && text(a.approval_id, 1, 200) && isTool(a.tool) && isObject(a.arguments) && Buffer.byteLength(JSON.stringify(a.arguments)) <= 8 * 1024 && isTime(a.iat) && isTime(a.exp) && isNonce(a.nonce), "approval: its members"); return a;
}
const ofThis = (d, value, clientId) => d.iss === value.iss && d.aud === clientId && d.sub === value.sub && d.connection === value.ref && d.delegate.cnf.rp_id === value.approvalKey.rp_id && d.delegate.cnf.origin === value.approvalKey.origin;
const served = (tool, tools) => tools.some(t => same(t, tool));

export const DELEGATION = {
  kind: "delegation", member: "com.xagentconnect/delegated-approval", refused: "com.xagentconnect/delegation-refused", typ: "agent-delegated-call+jwt", ack: "agent-delegation-ack+jwt", code: 40303,
  created: "urn:agent-handle:event:delegation-created", ended: "urn:agent-handle:event:delegation-ended", life: LIFE, statement: "delegation", limited: false,
  read: readDelegation, holderKey: d => d.delegate.cnf.jwk, admits: () => true, servedAs: (d, tools) => d.actions.every(a => served(a.tool, tools)),
  texts: v => [v?.delegation?.statement, v?.approval?.statement],
  /** Checks 4 to 9 of section 7.2. Throws with the one that fails; answers what the rest needs. */
  check(v, { value, clientId, claims, name, args, now, tools }) {
    need(exactly(v, "type", "delegation", "approval") && v.type === "delegation-1", "4: delegated-approval");
    const p = readSigned(v.delegation, "4: delegation"), q = readSigned(v.approval, "4: approval"), d = step(4, () => readDelegation(p.bytes)), a = step(4, () => readApproval(q.bytes)), id = sha256(p.bytes), hash = sha256(q.bytes), s = now / 1000;
    step(5, () => checkAssertion("delegation", p.bytes, p, value.approvalKey));
    need(ofThis(d, value, clientId) && a.iss === value.iss && a.aud === clientId && a.sub === value.sub, "6: of another connection");
    step(7, () => checkAssertion("delegated", q.bytes, q, d.delegate.cnf));
    need(a.delegation === id && a.approval_id === claims.approval_id && exactly(claims.act, "sub") && claims.act.sub === d.delegate.id && a.tool.name === name && same(a.arguments, args), "8: the approval is for another call");
    need(a.exp > a.iat && a.exp - a.iat <= 900 && a.iat <= s + SKEW && a.exp >= s - SKEW && a.iat >= d.iat && a.exp <= d.exp && d.iat <= s + SKEW, "9: the approval is not valid now");
    return { id, statement: d, use: { id: claims.approval_id, hash, iat: a.iat }, part: v.approval,
      covered: () => d.actions.some(x => same(x.tool, a.tool)) && served(a.tool, tools) && argumentProblem(a.tool.inputSchema, a.arguments) === null,
      approved: { evidence: "delegated-webauthn-1", statement_sha256: hash, delegation_sha256: id, key_sha256: thumbprint(value.approvalKey.jwk) }, context: { delegation: { id, delegate: d.delegate.id } } };
  },
  ofThis,
  describe: d => ({ delegate: true, actions: d.actions.map(a => ({ tool: a.tool.name, sensitiveAllowed: a.sensitive_allowed })) }),
};
