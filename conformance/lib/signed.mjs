// What an owner, a holder and a delegate sign in the drafts for 0.3 (proposals 0016, section 6, and 0014), made and read
// from the text and not with the code of a kit. As in approval-proof.mjs, nobody approves anything here.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { parseStrict } from "./strict.mjs";
import { isEs256Key } from "./jwt.mjs";

/** The table of 0016, 6: who reads one names the prefix that it expects. */
export const PREFIX = Object.freeze({ approval: "xac-approval-v1", mandate: "xac-mandate-v1", use: "xac-mandate-use-v1", delegation: "xac-delegation-v1", delegated: "xac-delegated-approval-v1" });
export const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
/** RFC 8785, for the values that JSON.parse gives: members in the order of their UTF-16 code units, and no spaces. */
export const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(",")}]` : isObject(v) ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}` : JSON.stringify(v);
export const same = (a, b) => a !== undefined && b !== undefined && canonical(a) === canonical(b);
export const digest = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); };
export const s256 = v => digest(v).toString("base64url"), b64 = v => Buffer.from(v).toString("base64url"), bytes = v => Buffer.from(String(v), "base64url");
export const newKey = () => generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" });
export const point = ({ kty, crv, x, y }) => ({ kty, crv, x, y });
const secret = jwk => createPrivateKey({ key: jwk, format: "jwk" });

/** A statement in canonical form, as its bytes. An object in, or a text that is sent as it is. */
export const encode = v => Buffer.from(typeof v === "string" ? v : canonical(v));
/** The four members of a passkey's signature over these bytes. key: { rp_id, origin, privateJwk }. */
export function passkeySigns(key, prefix, raw, { flags = 0x05, by = key.privateJwk } = {}) {
  const auth = Buffer.concat([digest(key.rp_id), Buffer.from([flags, 0, 0, 0, 0])]), client = Buffer.from(JSON.stringify({ type: "webauthn.get", challenge: b64(digest(`${prefix}\0`, raw)), origin: key.origin, crossOrigin: false }));
  return { statement: b64(raw), authenticatorData: b64(auth), clientDataJSON: b64(client), signature: b64(sign("sha256", Buffer.concat([auth, digest(client)]), secret(by))) };
}
/** 64 bytes r || s, or DER, which 0016, 6.3 refuses. */
export const holderSigns = (jwk, raw, { der = false } = {}) => b64(sign("sha256", Buffer.concat([Buffer.from(`${PREFIX.use}\0`), raw]), der ? secret(jwk) : { key: secret(jwk), dsaEncoding: "ieee-p1363" }));

/** A statement as it travels, or null: canonical, and with no key twice. */
export function readStatement(v, most) {
  const raw = bytes(v); if (raw.length > most || b64(raw) !== v) return null;
  try { const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw), value = parseStrict(text); return canonical(value) === text ? { raw, value } : null; } catch { return null; }
}
/** 0001, 7, points 7 to 9, with the prefix of the object that is expected. key: { rp_id, origin, jwk }. */
export function passkeySigned(p, raw, key, prefix) {
  try {
    const auth = bytes(p.authenticatorData), client = bytes(p.clientDataJSON), said = parseStrict(client.toString("utf8"));
    return isEs256Key(key.jwk) && said.type === "webauthn.get" && said.origin === key.origin && said.crossOrigin !== true && said.challenge === b64(digest(`${prefix}\0`, raw)) && auth.length >= 37 && auth.subarray(0, 32).equals(digest(key.rp_id)) && (auth[32] & 0x05) === 0x05 &&
      verify("sha256", Buffer.concat([auth, digest(client)]), createPublicKey({ key: point(key.jwk), format: "jwk" }), bytes(p.signature));
  } catch { return false; }
}
