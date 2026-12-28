// The site's signed receipt for a call (proposal 0004; only with experimental.receipts). A receipt is the site's own
// statement, signed with its key. It shows what the site says it did. It does not show that it is true.
import { decodeJwt, sha256, verifiedBy } from "./jose.mjs";
import { depth, same } from "./schema.mjs";

export const RECEIPT = "com.xagentconnect/receipt", RECEIPT_REQUEST = "com.xagentconnect/receipt-request", MAX_RECEIPT = 64 * 1024;
const STATUS = ["done", "not_done", "awaiting_confirmation", "unknown"];
/** Does the receipt agree with the answer of the call (success, or isError)? */
const agrees = { done: ok => ok, not_done: ok => !ok, awaiting_confirmation: ok => ok, unknown: () => true };
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v), short = (v, n) => typeof v === "string" && v !== "" && v.length <= n;

/** Every text and number inside a value. */
export const leaves = v => v !== null && typeof v === "object" ? Object.values(v).flatMap(leaves) : [v];

/** Has a receipt the form of section 4? The signature and what it is about are checked apart. */
export function wellFormed({ approved: a, executed: e, recipients: r }, evidence = ["webauthn-1", "provider_statement"]) {
  return isObject(a) && evidence.includes(a.evidence) &&
    isObject(e) && STATUS.includes(e.status) && short(e.tool, 64) && isObject(e.arguments) && depth(e.arguments, 33) <= 32 && (e.reference === undefined || short(e.reference, 200)) &&
    Array.isArray(r) && r.length <= 20 && r.every(x => isObject(x) && short(x.kind, 40) && short(x.value, 500));
}

/**
 * keys: the site's signing keys. sent: what this provider knows of the call. Answers { state, ... }:
 *   valid       signed by the site, about this approval, and it ran what was approved
 *   differs     signed by the site, and what it says it ran is not what was approved
 *   invalid     not a receipt for this call; `why` says which part
 * evidence: for a call that was not approved by the owner (0016, 10; 0014, 9), what `approved` has to say, member for member.
 */
export function readReceipt(jws, keys, { clientId, issuer, sub, approvalId, approvedAt, bodies, tool, args, statement, keyHash, outcome, evidence }, now) {
  const no = why => ({ state: "invalid", why });
  let t, signed; try { t = decodeJwt(jws); signed = t.header.typ === "agent-receipt+jwt" && verifiedBy(jws, keys); } catch { return no("form"); }
  if (!signed) return no("signature");
  const { claims: c } = t;
  if (c.iss !== clientId || c.aud !== issuer || c.sub !== sub) return no("parties");
  if (c.approval_id !== approvalId) return no("approval"); // a genuine receipt of another call
  if (!Number.isInteger(c.iat) || c.iat < approvedAt / 1000 - 31 || c.iat > now / 1000 + 30 || !short(c.jti, 200)) return no("time");
  if (!isObject(c.asked) || !bodies.includes(c.asked.body_sha256)) return no("request");
  const { approved: a, executed: e, recipients: r } = c;
  if (!wellFormed(c, evidence && [evidence.evidence])) return no("form");
  if (evidence && Object.entries(evidence).some(([k, v]) => a[k] !== v)) return no("evidence");
  if (a.evidence === "webauthn-1" && (!statement || a.statement_sha256 !== sha256(Buffer.from(statement, "base64url")))) return no("evidence");
  // The key of the passkey that the site checked with, if it says: it has to be the one this provider recorded for the site.
  if (!evidence && a.key_sha256 !== undefined && (!keyHash || a.key_sha256 !== keyHash)) return no("evidence");
  const approved = new Set(leaves(args));
  return { state: e.tool === tool && same(e.arguments, args) ? "valid" : "differs", evidence: a.evidence, status: e.status, tool: e.tool, arguments: e.arguments, at: c.iat * 1000, ...(e.reference ? { reference: e.reference } : {}),
    // A recipient that is not one of the approved values is not wrong by itself: a site can look an address up. The owner sees it marked.
    recipients: r.map(x => ({ kind: x.kind, value: x.value, approved: approved.has(x.value) })),
    ...(statement && a.evidence !== "webauthn-1" ? { unchecked: true } : {}), ...(agrees[e.status](outcome === "sent") ? {} : { conflict: true }) };
}
