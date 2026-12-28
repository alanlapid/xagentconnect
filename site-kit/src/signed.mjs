// What people and holders sign, each with its own prefix (proposal 0016, section 6, and proposal 0001, section 7). One closed
// table: whoever checks names the kind that it expects, and takes no type, prefix or key from what it is checking.
import { createHash, createPublicKey, verify } from "node:crypto";
import { canonical, parseIJson } from "./i-json.mjs";
import { signingKeys } from "./jose.mjs";

export const KINDS = Object.freeze(Object.fromEntries(Object.entries({
  approval: ["urn:agent-handle:approval:1", "xac-approval-v1", "passkey"],
  mandate: ["urn:agent-handle:mandate:1", "xac-mandate-v1", "passkey"],
  use: ["urn:agent-handle:mandate-use:1", "xac-mandate-use-v1", "holder"],
  delegation: ["urn:agent-handle:delegation:1", "xac-delegation-v1", "passkey"],
  delegated: ["urn:agent-handle:delegated-approval:1", "xac-delegated-approval-v1", "passkey"],
}).map(([k, [type, prefix, by]]) => [k, Object.freeze({ type, prefix, by })])));

export const isObject = v => v !== null && typeof v === "object" && !Array.isArray(v);
export const need = (ok, why) => { if (!ok) throw new Error(why); };
/** What fails in fn is said with the number of the check of the proposal, for your log. Nobody outside gets it. */
export const step = (n, fn) => { try { return fn(); } catch (e) { throw new Error(`${n}: ${e.message}`); } };
export const digest = (...parts) => { const h = createHash("sha256"); for (const p of parts) h.update(p); return h.digest(); };
/** Exactly these members, all of them and no other. */
export const exactly = (v, ...names) => isObject(v) && Object.keys(v).length === names.length && names.every(n => Object.hasOwn(v, n));
export const same = (a, b) => a !== undefined && b !== undefined && canonical(a) === canonical(b);

/** JSON of an object in which no object has a key twice. */
export function parseStrict(text) {
  const value = JSON.parse(text), stack = [];
  for (const [t] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]/g)) {
    const top = stack.at(-1);
    if (t === "{") stack.push({ keys: new Set(), key: true }); else if (t === "[") stack.push({}); else if (t === "}" || t === "]") stack.pop();
    else if (t === ",") { if (top.keys) top.key = true; } else if (t === ":") top.key = false;
    else if (top?.keys && top.key) { const k = JSON.parse(t); need(!top.keys.has(k), "an object has the same key twice"); top.keys.add(k); }
  }
  need(isObject(value), "not an object"); return value;
}

/** Points 7 to 9 of 0001, section 7: the assertion of a passkey over these bytes, as this kind of object. parts: Buffers. */
export function checkAssertion(kind, bytes, { auth, clientData, signature }, key) {
  need(KINDS[kind]?.by === "passkey", "7: not something that a passkey signs");
  let c; try { c = parseStrict(clientData.toString("utf8")); } catch { throw new Error("7: clientDataJSON cannot be read"); }
  need(c.type === "webauthn.get" && c.origin === key.origin && c.crossOrigin !== true, "7: signed on another page");
  need(c.challenge === digest(`${KINDS[kind].prefix}\0`, bytes).toString("base64url"), "7: the signature is for another statement");
  need(auth.length >= 37 && auth.subarray(0, 32).equals(digest(key.rp_id)), "8: another RP ID"); need((auth[32] & 0x05) === 0x05, "8: no user verification");
  need(verify("sha256", Buffer.concat([auth, digest(clientData)]), createPublicKey({ key: key.jwk, format: "jwk" }), signature), "9: the signature is not valid");
}

/** The signature of a use: ES256, the 64 bytes r || s of a JWS and nothing else. */
export function checkHolder(bytes, signature, jwk) {
  need(signature.length === 64 && verify("sha256", Buffer.concat([Buffer.from(`${KINDS.use.prefix}\0`), bytes]), { key: createPublicKey({ key: jwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, signature), "the holder's signature is not valid");
}

/** Base64url in the one way to write these bytes: no padding, and no bits left over that are not zero. */
export function b64(v, most, what) {
  need(typeof v === "string" && /^[A-Za-z0-9_-]+$/.test(v) && v.length <= Math.ceil(most * 4 / 3), `${what}: not base64url, or too long`);
  const out = Buffer.from(v, "base64url"); need(out.length <= most && out.toString("base64url") === v, `${what}: not base64url as it has to be written`); return out;
}
/** A statement with its assertion, as it travels: { bytes, auth, clientData, signature }. */
export function readSigned(v, what) {
  need(exactly(v, "statement", "authenticatorData", "clientDataJSON", "signature"), `${what}: its members are others`);
  return { bytes: b64(v.statement, 32 * 1024, what), auth: b64(v.authenticatorData, 1024, what), clientData: b64(v.clientDataJSON, 1024, what), signature: b64(v.signature, 80, what) };
}
/** A statement of this kind, in its canonical form: one byte of difference refuses it. */
export function readStatement(kind, bytes, most) {
  need(bytes.length <= most, `${kind}: too large`);
  let v; try { v = parseIJson(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes), 32); } catch (e) { throw new Error(`${kind}: ${e.message}`); }
  need(isObject(v) && Buffer.from(canonical(v)).equals(bytes), `${kind}: not in its canonical form`); need(v.type === KINDS[kind].type, `${kind}: another kind of object`); return v;
}

// --- what several statements have in common ---
export const text = (v, least, most) => typeof v === "string" && v.length >= least && v.length <= 2 * most && [...v].length >= least && [...v].length <= most;
export const isTime = v => Number.isSafeInteger(v) && v > 0;
export const isUrl = v => text(v, 1, 1000) && v.startsWith("https://");
export const isNonce = v => typeof v === "string" && /^[A-Za-z0-9_-]{22,200}$/.test(v);
export const isId = v => typeof v === "string" && /^[A-Za-z0-9_-]{22,64}$/.test(v);
export const isTool = t => isObject(t) && typeof t.name === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(t.name) && isObject(t.inputSchema);
/** A public point of P-256, written as it has to be, and on the curve. */
export function isPoint(jwk) {
  if (signingKeys([{ kty: jwk?.kty, crv: jwk?.crv, x: jwk?.x, y: jwk?.y, kid: "k" }]).length !== 1) return false;
  try { createPublicKey({ key: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, format: "jwk" }); return true; } catch { return false; }
}
