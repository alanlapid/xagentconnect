// What is signed in version 0.3 (proposal 0016, section 6): the closed table of the objects, their one canonical form, and
// the two kinds of signature. Whoever checks something names the kind that it expects. No type, prefix or key is taken from
// the thing that is being checked.
import { createHash, createPublicKey, verify } from "node:crypto";
import { canonical, parseIJson } from "./i-json.mjs";
import { sha256 } from "./jose.mjs";
import { isObject } from "./field-rules.mjs";

export const SIGNED = Object.freeze({
  approval: Object.freeze({ type: "urn:agent-handle:approval:1", prefix: "xac-approval-v1" }),
  mandate: Object.freeze({ type: "urn:agent-handle:mandate:1", prefix: "xac-mandate-v1" }),
  resume: Object.freeze({ type: "urn:agent-handle:mandate-resume:1", prefix: "xac-mandate-resume-v1" }),
  use: Object.freeze({ type: "urn:agent-handle:mandate-use:1", prefix: "xac-mandate-use-v1" }),
  delegation: Object.freeze({ type: "urn:agent-handle:delegation:1", prefix: "xac-delegation-v1" }),
  delegated: Object.freeze({ type: "urn:agent-handle:delegated-approval:1", prefix: "xac-delegated-approval-v1" }),
});
const prefixOf = kind => { if (!Object.hasOwn(SIGNED, kind)) throw new Error(`${kind} is not a kind of signed object`); return Buffer.from(`${SIGNED[kind].prefix}\0`); };
const digest = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); };

/** Has it exactly these members? */
export const exact = (o, names) => isObject(o) && Object.keys(o).length === names.length && names.every(k => Object.hasOwn(o, k));
/** The bytes of a base64url text without padding and without bits left over, or null. */
export const bytesOf = v => { if (typeof v !== "string" || !v) return null; const b = Buffer.from(v, "base64url"); return b.toString("base64url") === v ? b : null; };
export const encode = value => Buffer.from(canonical(value));
/** The object that these bytes are the canonical form of, or null: one byte of difference refuses it. */
export function readCanonical(raw, most) {
  if (!raw || raw.length > most) return null;
  try { const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw), v = parseIJson(text, 32); return isObject(v) && canonical(v) === text ? v : null; } catch { return null; }
}

const COORDINATE = v => typeof v === "string" && v.length === 43 && bytesOf(v) !== null;
/** A public P-256 key with exactly these members, on the curve. */
export function isPublicJwk(k, members = ["kty", "crv", "x", "y"]) {
  if (!exact(k, members) || k.kty !== "EC" || k.crv !== "P-256" || (members.includes("alg") && k.alg !== "ES256") || !COORDINATE(k.x) || !COORDINATE(k.y)) return false;
  return keyOf(k) !== null;
}
const keyOf = ({ kty, crv, x, y }) => { try { return createPublicKey({ key: { kty, crv, x, y }, format: "jwk" }); } catch { return null; } };

/** What a passkey is asked to sign, for one kind of object. */
export const challengeFor = (kind, raw) => digest(prefixOf(kind), raw).toString("base64url");
export const PASSKEY_PART = 1024, PASSKEY_SIGNATURE = 80;
/**
 * The assertion of a passkey over these bytes, as proposal 0001, section 7, points 7 to 9 (0016, 6.2). key: { rp_id, origin,
 * credential_id, jwk }, the one on record here. p: { authenticatorData, clientDataJSON, signature }.
 */
export function passkeySigned(kind, p, raw, key) {
  const data = bytesOf(p?.authenticatorData), client = bytesOf(p?.clientDataJSON), signature = bytesOf(p?.signature), point = keyOf(key.jwk);
  if (!data || !client || !signature || !point || data.length > PASSKEY_PART || client.length > PASSKEY_PART || signature.length > PASSKEY_SIGNATURE) return false;
  let c; try { c = parseIJson(client.toString("utf8"), 8); } catch { return false; }
  return isObject(c) && c.type === "webauthn.get" && c.origin === key.origin && c.crossOrigin !== true && c.challenge === challengeFor(kind, raw) &&
    data.length >= 37 && data.subarray(0, 32).equals(digest(key.rp_id)) && (data[32] & 0x05) === 0x05 && verify("sha256", Buffer.concat([data, digest(client)]), point, signature);
}
/** What a holder signs, and its check: 64 bytes, r and s. Any other length, DER too, is refused. */
export const useInput = raw => Buffer.concat([prefixOf("use"), raw]);
export function holderSigned(input, signature, jwk) {
  const key = keyOf(jwk); return !!key && signature?.length === 64 && verify("sha256", input, { key, dsaEncoding: "ieee-p1363" }, signature);
}
/** A compact JWS as a holder makes it: { header, claims, input, signature }, or null. Nothing of it is checked yet but its form. */
export function readJws(text, header, claims) {
  const parts = String(text).split("."); if (parts.length !== 3 || text.length > 4096) return null;
  try { const read = p => parseIJson(new TextDecoder("utf-8", { fatal: true }).decode(bytesOf(p)), 8), t = { header: read(parts[0]), claims: read(parts[1]), input: Buffer.from(`${parts[0]}.${parts[1]}`), signature: bytesOf(parts[2]) }; return exact(t.header, header) && exact(t.claims, claims) && t.header.alg === "ES256" && t.signature?.length === 64 ? t : null; }
  catch { return null; }
}

export const address = (v, max = 1000) => typeof v === "string" && v.startsWith("https://") && v.length <= max;
export const short = (v, max = 255) => typeof v === "string" && v.length >= 1 && v.length <= max;
export const seconds = v => Number.isSafeInteger(v) && v >= 1;
export const isId = v => typeof v === "string" && /^[A-Za-z0-9_-]{22,64}$/.test(v), isNonce = v => typeof v === "string" && /^[A-Za-z0-9_-]{22,200}$/.test(v), isS256 = v => typeof v === "string" && /^[A-Za-z0-9_-]{43}$/.test(v);
/** The text for people. No decision reads it. */
export const isSummary = v => typeof v === "string" && [...v].length >= 1 && [...v].length <= 1000;
/** The members of a signed object as they travel: the statement and its assertion. */
export const memberOf = ({ statement, assertion }) => ({ statement, authenticatorData: assertion.authenticatorData, clientDataJSON: assertion.clientDataJSON, signature: assertion.signature });
export const s256Of = raw => sha256(raw);
/** Is this content type that media type, with or without parameters? */
export const isMedia = (header, type) => (header ?? "").split(";")[0].trim().toLowerCase() === type;
