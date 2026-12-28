// The owner's passkey for this site, checked here (proposal 0001, a draft for v0.2). Only with experimental.approvalProofs.
import { createPublicKey } from "node:crypto";
import { signingKeys } from "./jose.mjs";
import { checkAssertion, digest, isObject, KINDS, need, parseStrict } from "./signed.mjs";

export const PROOF = "com.xagentconnect/approval-proof";
const B64 = /^[A-Za-z0-9_-]+$/, MAX_STATEMENT = 32 * 1024, SKEW = 30;
const stable = v => Array.isArray(v) ? `[${v.map(stable)}]` : isObject(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`)}}` : JSON.stringify(v) ?? "null";
const inexact = v => typeof v === "number" ? Number.isInteger(v) && !Number.isSafeInteger(v) : v !== null && typeof v === "object" && Object.values(v).some(inexact);

/**
 * The key to record with a connection, from the claims of the ID token of the code exchange (section 5). Never from a
 * refresh, a call or metadata. null: there is none that can be used. localOrigins: http origins of this machine, for tests.
 */
export function approvalKeyOf(claims, localOrigins = []) {
  const k = claims.agent_approval_key;
  if (!isObject(k) || k.type !== "webauthn-1" || typeof k.credential_id !== "string" || !B64.test(k.credential_id) || k.credential_id.length > 1400 || !isObject(k.jwk) || typeof k.rp_id !== "string" || !k.rp_id) return null;
  const jwk = { kty: k.jwk.kty, crv: k.jwk.crv, x: k.jwk.x, y: k.jwk.y };
  if (k.jwk.d !== undefined || signingKeys([{ ...jwk, kid: "approval" }]).length !== 1) return null;
  let o; try { createPublicKey({ key: jwk, format: "jwk" }); o = new URL(k.origin); } catch { return null; }
  if (o.origin !== k.origin || (o.protocol !== "https:" && !localOrigins.includes(k.origin))) return null;
  if (o.hostname !== k.rp_id && !o.hostname.endsWith(`.${k.rp_id}`)) return null;
  return { type: k.type, rp_id: k.rp_id, origin: k.origin, credential_id: k.credential_id, jwk };
}

/**
 * Points 1 to 9 of section 7. Throws with the point that fails; answers the hash of the statement.
 * params: those of the signed body. tool: the definition this site serves now.
 */
export function verifyApprovalProof({ key, issuer, clientId, sub, approvalId, params, tool, now }) {
  const proof = params?._meta?.[PROOF];
  need(key && isObject(proof) && proof.type === key.type, "1: no proof for the recorded key");
  for (const m of ["statement", "authenticatorData", "clientDataJSON", "signature"]) need(typeof proof[m] === "string" && B64.test(proof[m]), `1: ${m} is missing`);
  const [bytes, auth, clientData] = [proof.statement, proof.authenticatorData, proof.clientDataJSON].map(v => Buffer.from(v, "base64url"));
  need(bytes.length <= MAX_STATEMENT, "2: the statement is too large");
  let s; try { s = parseStrict(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); } catch (e) { throw new Error(`2: ${e.message}`); }
  need(s.type === KINDS.approval.type, "2: another kind of statement");
  need(s.iss === issuer && s.aud === clientId && s.sub === sub, "3: for another connection"); need(s.approval_id === approvalId, "3: for another approval");
  const args = params.arguments ?? {};
  need(!inexact(s) && !inexact(args), "a number that JSON does not keep exactly");
  need(tool && isObject(s.tool) && s.tool.name === params.name && stable(s.tool) === stable(tool), "4: another action, or its definition changed");
  need(isObject(s.arguments) && stable(s.arguments) === stable(args), "5: other arguments");
  const t = now / 1000; need(Number.isInteger(s.iat) && Number.isInteger(s.exp) && s.exp > s.iat && s.exp - s.iat <= 900 && s.iat <= t + SKEW && s.exp >= t - SKEW, "6: not valid now");
  checkAssertion("approval", bytes, { auth, clientData, signature: Buffer.from(proof.signature, "base64url") }, key);
  return digest(bytes).toString("base64url");
}
