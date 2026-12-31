// The owner's proof of proposal 0001, a module of v0.2, as the test provider makes it: with the key that a test connection
// names. There is no authenticator here and nobody approves anything: what it shows is what the site does with a proof.
import { createHash, createPrivateKey, sign } from "node:crypto";
import { isEs256Key, randomToken } from "./jwt.mjs";

export const PROOF = "com.xagentconnect/approval-proof";
const digest = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); };
const text = v => typeof v === "string" && v !== "";

/** Why the approvalKey of a test connection cannot sign, or undefined if it can: { credential_id, rp_id, origin, privateJwk }. */
export function keyProblem(k) {
  if (k === undefined) return "the file of --connection has no approvalKey";
  if (k === null || typeof k !== "object" || !["credential_id", "rp_id", "origin"].every(m => text(k[m]))) return "approvalKey needs credential_id, rp_id, origin and privateJwk";
  try { if (!isEs256Key({ ...k.privateJwk, d: undefined })) throw new Error(); createPrivateKey({ key: k.privateJwk, format: "jwk" }); } catch { return "privateJwk of approvalKey is not a P-256 private key"; }
}

/**
 * The value of params._meta for one approval (0001, section 6). about: { iss, aud, sub, approvalId, tool, args }.
 * change: what is wrong with it, for the proofs that a site must refuse. Everything else stays right.
 */
export function approvalProof(key, { iss, aud, sub, approvalId, tool, args }, change = {}) {
  const iat = Math.floor(Date.now() / 1000), b64 = v => v.toString("base64url");
  const make = more => Buffer.from(JSON.stringify({ type: "urn:agent-handle:approval:1", iss, aud, sub, approval_id: approvalId, tool, arguments: args, iat, exp: iat + 900, nonce: randomToken(16), ...more }));
  const statement = make(change.statement), signed = change.swap ? make() : statement;
  const client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: b64(digest("xac-approval-v1\0", signed)), origin: key.origin, crossOrigin: false, ...change.client }));
  const auth = Buffer.concat([digest(change.rpId ?? key.rp_id), Buffer.from([change.flags ?? 0x05, 0, 0, 0, 0])]);
  const signature = sign("sha256", Buffer.concat([auth, digest(client)]), createPrivateKey({ key: change.key ?? key.privateJwk, format: "jwk" }));
  return { type: change.type ?? "webauthn-1", statement: b64(statement), authenticatorData: b64(auth), clientDataJSON: b64(client), signature: b64(signature) };
}
