import { createPrivateKey, createPublicKey, sign, verify, createHash, randomBytes, randomUUID } from "node:crypto";

export const b64 = v => Buffer.from(typeof v === "string" || Buffer.isBuffer(v) ? v : JSON.stringify(v)).toString("base64url");
export const sha256 = v => createHash("sha256").update(v).digest("base64url");
export { randomUUID };
/** Values that must not exist, made new for every request, so that a server cannot know a probe of this tool by its words. */
export const randomName = (n = 12) => Array.from(randomBytes(n), b => "abcdefghijklmnopqrstuvwxyz"[b % 26]).join("");
export const randomToken = (n = 32) => randomBytes(n).toString("base64url");

export function signJwt(header, claims, privateJwk) {
  const input = `${b64(header)}.${b64(claims)}`;
  const key = createPrivateKey({ key: privateJwk, format: "jwk" });
  return `${input}.${sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" }).toString("base64url")}`;
}

export function decodeJwt(token) {
  const parts = String(token).split(".");
  if (parts.length !== 3) throw new Error("not a compact JWS");
  const read = p => JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  return { header: read(parts[0]), claims: read(parts[1]), input: `${parts[0]}.${parts[1]}`, signature: Buffer.from(parts[2], "base64url") };
}

const COORDINATE = /^[A-Za-z0-9_-]{43}$/;
/** Can this public JWK make an ES256 signature under the profile (spec 8.3)? RSA and every other key type cannot. */
export const isEs256Key = k => !!k && typeof k === "object" && k.kty === "EC" && k.crv === "P-256" && k.d === undefined &&
  [k.x, k.y].every(v => typeof v === "string" && COORDINATE.test(v) && Buffer.from(v, "base64url").toString("base64url") === v) &&
  (k.use === undefined || k.use === "sig") && (k.alg === undefined || k.alg === "ES256");

/** The signing keys of a JWK Set (spec 8.3): P-256 keys for ES256 that have a kid. Every other key is ignored. */
export const signingKeys = keys => (Array.isArray(keys) ? keys : []).filter(k => isEs256Key(k) && typeof k.kid === "string" && k.kid !== "");

/** RFC 7638 thumbprint. Two keys are the same key only if their thumbprints are equal; the kid says nothing about that. */
export function thumbprint(k) {
  if (!isEs256Key(k)) throw new Error("not an ES256 key");
  return sha256(JSON.stringify({ crv: k.crv, kty: k.kty, x: k.x, y: k.y }));
}

export function verifyEs256(token, publicJwk) {
  const t = decodeJwt(token);
  if (t.header.alg !== "ES256" || t.header.crit !== undefined || !isEs256Key(publicJwk)) return false;
  const { kty, crv, x, y } = publicJwk;
  let key; try { key = createPublicKey({ key: { kty, crv, x, y }, format: "jwk" }); } catch { return false; } // not a point of the curve
  return verify("sha256", Buffer.from(t.input), { key, dsaEncoding: "ieee-p1363" }, t.signature);
}
