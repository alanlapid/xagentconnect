// The provider's signing keys and their rotation (section 8.3). bin/keys.mjs creates and rotates the file.
// To sign in a KMS, pass createProvider an object of your own with the same three members.
import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { signJwt, signingKeys, thumbprint, verifiedBy } from "./jose.mjs";

/** A new key is published this long before it signs. The specification asks for at least 1 hour. */
export const ADVANCE = 2 * 3600_000;

/** The members of a signing key that count, and no other. */
export const publicPart = k => k && { kty: k.kty, crv: k.crv, x: k.x, y: k.y, kid: k.kid, alg: "ES256", use: "sig" };

export function newKey(activeFrom = 0) {
  const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
  return { ...jwk, kid: thumbprint(jwk).slice(0, 16), activeFrom };
}

/** ring: { keys: [private JWK with kid and activeFrom, in ms], endorsements: [compact JWS] }, what bin/keys.mjs writes. */
export function createKeyRing(ring, { now = Date.now } = {}) {
  const keys = ring?.keys ?? [];
  if (!keys.length || signingKeys(keys.map(publicPart)).length !== keys.length || keys.some(k => typeof k.d !== "string")) throw new Error("the key ring needs at least one P-256 private key with a kid");
  if (new Set(keys.map(k => k.kid)).size !== keys.length) throw new Error("two keys of the ring share a kid");
  const active = keys.filter(k => (k.activeFrom ?? 0) <= now());
  if (!active.length) throw new Error("no key of the ring is active yet");
  const signer = k => { const key = createPrivateKey({ key: k, format: "jwk" }); return { kid: k.kid, sign: async bytes => sign("sha256", bytes, { key, dsaEncoding: "ieee-p1363" }) }; };
  const signers = new Map(keys.map(k => [k.kid, signer(k)]));
  return {
    /** The key that signs now: the newest one that is active. */
    current: () => signers.get(keys.filter(k => (k.activeFrom ?? 0) <= now()).reduce((a, b) => ((b.activeFrom ?? 0) >= (a.activeFrom ?? 0) ? b : a)).kid),
    jwks: () => keys.map(publicPart),
    endorsements: () => ring.endorsements ?? [],
    /** Those that signed before, with from when to when, in seconds: for whoever checks something old (proposal 0004, section 6.1). */
    retired: () => (ring.retired ?? []).slice(-50).map(({ key, from, until }) => ({ key: publicPart(key), from, until })),
  };
}

/** A copy of the ring with a new key, endorsed by the current one. It is published at once and signs after ADVANCE. */
export async function rotate(ring, issuer, { now = Date.now } = {}) {
  if (ring.keys.some(k => (k.activeFrom ?? 0) > now())) throw new Error("a rotation is under way: its new key is not active yet");
  const next = newKey(now() + ADVANCE);
  const jws = await signJwt(createKeyRing(ring, { now }).current(), "agent-key+jwt", { iss: issuer, iat: Math.floor(now() / 1000), jwk: publicPart(next) });
  return { keys: [...ring.keys, next], endorsements: [...(ring.endorsements ?? []), jws] };
}

/**
 * Removes a retired key. Its endorsements stay listed, so that a site that was away can follow the chain, and so does its
 * public half, apart from those that sign: a call of last month can still be checked (proposal 0004, section 6.1).
 */
export function retire(ring, kid, { now = Date.now } = {}) {
  if (createKeyRing(ring, { now }).current().kid === kid) throw new Error("that key signs now: rotate first and wait until the new one is active");
  const old = ring.keys.find(k => k.kid === kid); if (!old) throw new Error("no such key");
  // It signed until the next one did.
  const from = old.activeFrom ?? 0, next = Math.min(...ring.keys.filter(k => k !== old && (k.activeFrom ?? 0) >= from).map(k => k.activeFrom ?? 0), now()), s = ms => Math.max(1, Math.floor(ms / 1000));
  return { ...ring, keys: ring.keys.filter(k => k.kid !== kid), retired: [...(ring.retired ?? []), { key: publicPart(old), from: s(from), until: Math.max(s(from) + 1, Math.ceil(next / 1000)) }].slice(-50) };
}

/** After a compromise: the key goes, and so does every endorsement it signed. The connections that
 *  trusted only that key have to be made again. */
export function compromise(ring, kid, { now = Date.now } = {}) {
  const old = ring.keys.find(k => k.kid === kid) ?? ring.retired?.find(r => r.key.kid === kid)?.key;
  if (!old) throw new Error("no such key");
  const signedByIt = jws => { try { return verifiedBy(jws, [publicPart(old)]); } catch { return true; } };
  const endorsements = (ring.endorsements ?? []).filter(jws => !signedByIt(jws));
  const keys = ring.keys.filter(k => k.kid !== kid);
  if (!keys.some(k => (k.activeFrom ?? 0) <= now())) keys.push(newKey(0)); // nothing else can sign: the new one starts at once
  // A stolen key is not listed as retired either: whoever has it can write any date.
  const retired = (ring.retired ?? []).filter(r => r.key.kid !== kid);
  return { keys, endorsements, ...(retired.length ? { retired } : {}) };
}
