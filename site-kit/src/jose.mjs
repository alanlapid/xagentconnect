// JWT and JWK for the one algorithm of the specification, ES256, with node:crypto (section 8.3).
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";

export const sha256 = v => createHash("sha256").update(v).digest("base64url");
export const random = (bytes = 32) => randomBytes(bytes).toString("base64url");
const b64 = v => Buffer.from(JSON.stringify(v)).toString("base64url");

const COORDINATE = /^[A-Za-z0-9_-]{43}$/;
const coordinate = v => typeof v === "string" && COORDINATE.test(v) && Buffer.from(v, "base64url").toString("base64url") === v;
/** The keys of a JWK Set that count: EC P-256, for signing, with a kid and no private member. Every other key is ignored. */
export const signingKeys = keys => (Array.isArray(keys) ? keys : []).filter(k => !!k && typeof k === "object" && k.kty === "EC" && k.crv === "P-256" &&
  coordinate(k.x) && coordinate(k.y) && k.d === undefined && typeof k.kid === "string" && k.kid !== "" &&
  [undefined, "sig"].includes(k.use) && [undefined, "ES256"].includes(k.alg));

/** The keys of a provider's JWK Set, 100 at most and one for each kid (8.3): the list is the provider's, the time to go through it is ours. */
export function providerKeys(keys) {
  const byKid = new Map();
  for (const k of signingKeys(keys)) if (byKid.size < 100 && !byKid.has(k.kid)) byKid.set(k.kid, publicPart(k));
  return [...byKid.values()];
}

/** The members of a signing key that count, and no other. Never the private one. */
export const publicPart = k => ({ kty: k.kty, crv: k.crv, x: k.x, y: k.y, kid: k.kid, alg: "ES256", use: "sig" });

const bytes = v => typeof v === "string" ? Buffer.from(v, "base64url").toString("base64url") : v;
/** RFC 7638. Two keys are the same key only if these are equal; the kid says nothing about that. The coordinates count as bytes, however base64url wrote them. */
export const thumbprint = k => sha256(JSON.stringify({ crv: k.crv, kty: k.kty, x: bytes(k.x), y: bytes(k.y) }));

export function newKey() {
  const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
  return { ...jwk, kid: thumbprint(jwk).slice(0, 16) };
}

export function signJwt(privateJwk, typ, claims) {
  const input = `${b64({ typ, alg: "ES256", kid: privateJwk.kid })}.${b64(claims)}`, key = createPrivateKey({ key: privateJwk, format: "jwk" });
  return `${input}.${sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

/** Reads a compact JWS without checking it. Throws if it is not one. */
export function decodeJwt(token) {
  const parts = String(token).split(".");
  if (parts.length !== 3) throw new Error("not a compact JWS");
  const read = p => { const v = JSON.parse(Buffer.from(p, "base64url").toString("utf8")); if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object"); return v; };
  return { header: read(parts[0]), claims: read(parts[1]), input: `${parts[0]}.${parts[1]}`, signature: Buffer.from(parts[2], "base64url") };
}

/** Is this token signed by the key that its kid names, one of these? The type of the key is checked, not what the token claims. */
export function verifiedBy(token, keys) {
  const t = decodeJwt(token);
  if (t.header.alg !== "ES256" || t.header.crit !== undefined) return false;
  return signingKeys(keys).some(k => {
    if (k.kid !== t.header.kid) return false;
    let key; try { key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: k.x, y: k.y }, format: "jwk" }); } catch { return false; } // not a point of the curve
    return verify("sha256", Buffer.from(t.input), { key, dsaEncoding: "ieee-p1363" }, t.signature);
  });
}
