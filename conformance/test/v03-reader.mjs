// What the readers of proposals 0014 and 0016 share: the form of a statement (0016, 6) and the check of a passkey signature.
// They exist to check the vectors, not to be used: they keep nothing and run nothing.
import { createHash, createPublicKey, verify } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { validate } from "../lib/validate.mjs";
import { parseStrict } from "../../provider-kit/src/schema.mjs";
import { canonical } from "../../provider-kit/src/i-json.mjs";

export const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"), DIR = "drafts/v0.3/schemas/", KB = 1024, BODY = 128 * KB;
export const schemas = Object.fromEntries(readdirSync(new URL(`../../${DIR}`, import.meta.url)).map(f => [f.replace(".schema.json", ""), JSON.parse(read(DIR + f))]));
export const fits = (name, v) => validate(schemas[name], v).length === 0, isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
export const hash = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); }, s256 = v => hash(v).toString("base64url"), bytes = v => Buffer.from(v, "base64url");
/** Base64url without padding and without bits left over: the one way to write these bytes. */
export const exactly = v => typeof v === "string" && bytes(v).toString("base64url") === v;
/** The table of 0016, 6: a prefix for each kind of object. A caller names the kind that it expects, never one that came with the call. */
export const PREFIX = Object.freeze({ mandate: "xac-mandate-v1", use: "xac-mandate-use-v1", delegation: "xac-delegation-v1", delegated: "xac-delegated-approval-v1" });

const levels = v => v !== null && typeof v === "object" ? 1 + Math.max(0, ...Object.values(v).map(levels)) : 0;
const exact = v => typeof v === "string" ? v.isWellFormed() : typeof v === "number" ? !Number.isInteger(v) || Number.isSafeInteger(v) : !isObject(v) && !Array.isArray(v) || Object.entries(v).every(([k, x]) => k.isWellFormed() && exact(x));
/** An object in canonical form within its size, or null. */
export function statement(raw, most) {
  if (raw.length > most) return null;
  try { const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw), v = parseStrict(text); return isObject(v) && levels(v) <= 32 && exact(v) && canonical(v) === text ? v : null; } catch { return null; }
}
export const jwkKey = ({ kty, crv, x, y }) => { try { return createPublicKey({ key: { kty, crv, x, y }, format: "jwk" }); } catch { return null; } };
/** RFC 7638. */
export const thumbprint = ({ kty, crv, x, y }) => s256(JSON.stringify({ crv, kty, x, y }));
/** 0001, 7, points 7 to 9, with the prefix of the object that is expected. */
export function passkeySigned(p, raw, key, prefix) {
  const data = bytes(p.authenticatorData), client = bytes(p.clientDataJSON), point = jwkKey(key.jwk); let c; try { c = parseStrict(client.toString("utf8")); } catch { return false; }
  return point !== null && c.type === "webauthn.get" && c.origin === key.origin && c.crossOrigin !== true && c.challenge === hash(`${prefix}\0`, raw).toString("base64url") &&
    data.length >= 37 && data.length <= KB && client.length <= KB && data.subarray(0, 32).equals(hash(key.rp_id)) && (data[32] & 0x05) === 0x05 && verify("sha256", Buffer.concat([data, hash(client)]), point, bytes(p.signature));
}
/** The ```json blocks of a proposal, parsed. */
export const examples = text => [...text.matchAll(/^ *```json\n([\s\S]*?)```/gm)].map(m => m[1].trim()).map(t => t.startsWith('"') ? `{${t}}` : t).map(t => { try { return JSON.parse(t); } catch (e) { throw new Error(`${e.message}: ${t.slice(0, 80)}`); } });
/** An event token of the size it has on the wire: the claims are base64url once more. */
export const eventSize = claims => Buffer.byteLength(JSON.stringify(claims)) * 4 / 3 + 300;
