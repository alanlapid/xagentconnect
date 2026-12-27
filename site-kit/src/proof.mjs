// The owner's passkey for this site, checked here (proposal 0001, a draft for v0.2). Only with experimental.approvalProofs.
import { createHash, createPublicKey, verify } from "node:crypto";
import { signingKeys } from "./jose.mjs";

export const PROOF = "com.xagentconnect/approval-proof";
const B64 = /^[A-Za-z0-9_-]+$/, MAX_STATEMENT = 32 * 1024, SKEW = 30;
const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
const digest = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); };
const stable = v => Array.isArray(v) ? `[${v.map(stable)}]` : isObject(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`)}}` : JSON.stringify(v) ?? "null";
const inexact = v => typeof v === "number" ? Number.isInteger(v) && !Number.isSafeInteger(v) : v !== null && typeof v === "object" && Object.values(v).some(inexact);
const need = (ok, why) => { if (!ok) throw new Error(why); };

/** JSON of an object in which no object has a key twice. */
function parseStrict(text) {
  const value = JSON.parse(text), stack = [];
  for (const [t] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]/g)) {
    const top = stack.at(-1);
    if (t === "{") stack.push({ keys: new Set(), key: true }); else if (t === "[") stack.push({}); else if (t === "}" || t === "]") stack.pop();
    else if (t === ",") { if (top.keys) top.key = true; } else if (t === ":") top.key = false;
    else if (top?.keys && top.key) { const k = JSON.parse(t); need(!top.keys.has(k), "an object has the same key twice"); top.keys.add(k); }
  }
  need(isObject(value), "not an object"); return value;
}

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
  need(s.type === "urn:agent-handle:approval:1", "2: another kind of statement");
  need(s.iss === issuer && s.aud === clientId && s.sub === sub, "3: for another connection"); need(s.approval_id === approvalId, "3: for another approval");
  const args = params.arguments ?? {};
  need(!inexact(s) && !inexact(args), "a number that JSON does not keep exactly");
  need(tool && isObject(s.tool) && s.tool.name === params.name && stable(s.tool) === stable(tool), "4: another action, or its definition changed");
  need(isObject(s.arguments) && stable(s.arguments) === stable(args), "5: other arguments");
  const t = now / 1000; need(Number.isInteger(s.iat) && Number.isInteger(s.exp) && s.exp > s.iat && s.exp - s.iat <= 900 && s.iat <= t + SKEW && s.exp >= t - SKEW, "6: not valid now");
  let c; try { c = parseStrict(clientData.toString("utf8")); } catch { throw new Error("7: clientDataJSON cannot be read"); }
  need(c.type === "webauthn.get" && c.origin === key.origin && c.crossOrigin !== true, "7: signed on another page");
  need(c.challenge === digest("xac-approval-v1\0", bytes).toString("base64url"), "7: the signature is for another statement");
  need(auth.length >= 37 && auth.subarray(0, 32).equals(digest(key.rp_id)), "8: another RP ID"); need((auth[32] & 0x05) === 0x05, "8: no user verification");
  need(verify("sha256", Buffer.concat([auth, digest(clientData)]), createPublicKey({ key: key.jwk, format: "jwk" }), Buffer.from(proof.signature, "base64url")), "9: the signature is not valid");
  return digest(bytes).toString("base64url");
}
