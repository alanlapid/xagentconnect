// JWT and JWK for the one algorithm of the specification, ES256, with node:crypto (section 8.3).
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";

export const b64 = v => Buffer.from(v).toString("base64url");
export const sha256 = v => createHash("sha256").update(v).digest("base64url");
export const random = (bytes = 32) => randomBytes(bytes).toString("base64url");

const COORDINATE = /^[A-Za-z0-9_-]{43}$/;
/** The keys of a JWK Set that count: EC P-256, for signing, with a kid and no private member. Every other key is ignored. */
export const signingKeys = keys => (Array.isArray(keys) ? keys : []).filter(k => !!k && typeof k === "object" && k.kty === "EC" && k.crv === "P-256" &&
  COORDINATE.test(k.x) && COORDINATE.test(k.y) && k.d === undefined && typeof k.kid === "string" && k.kid !== "" &&
  [undefined, "sig"].includes(k.use) && [undefined, "ES256"].includes(k.alg));

const bytes = v => typeof v === "string" ? Buffer.from(v, "base64url").toString("base64url") : v;
export const thumbprint = k => sha256(JSON.stringify({ crv: k.crv, kty: k.kty, x: bytes(k.x), y: bytes(k.y) }));

/** Signs with signer.sign(bytes), which answers the 64 byte R||S signature. A KMS can do it. */
export async function signJwt(signer, typ, claims) {
  const input = `${b64(JSON.stringify({ typ, alg: "ES256", kid: signer.kid }))}.${b64(JSON.stringify(claims))}`;
  const signature = Buffer.from(await signer.sign(Buffer.from(input)));
  if (signature.length !== 64) throw new Error("sign() must answer 64 bytes, R and S (IEEE P1363), not DER");
  return `${input}.${signature.toString("base64url")}`;
}

/** Reads a compact JWS without checking it. */
export function decodeJwt(token) {
  const parts = String(token).split(".");
  if (parts.length !== 3) throw new Error("not a compact JWS");
  const read = p => { const v = JSON.parse(Buffer.from(p, "base64url").toString("utf8")); if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object"); return v; };
  return { header: read(parts[0]), claims: read(parts[1]), input: `${parts[0]}.${parts[1]}`, signature: Buffer.from(parts[2], "base64url") };
}

/** Is this token signed by the key that its kid names, one of these? The type of the key is checked, not what the token claims. */
export function verifiedBy(token, keys) {
  const t = decodeJwt(token);
  const jwk = signingKeys(keys).find(k => k.kid === t.header.kid);
  if (!jwk || t.header.alg !== "ES256" || t.header.crit !== undefined) return false;
  let key; try { key = createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" }); } catch { return false; } // not a point of the curve
  return verify("sha256", Buffer.from(t.input), { key, dsaEncoding: "ieee-p1363" }, t.signature);
}
