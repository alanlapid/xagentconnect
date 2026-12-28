// Fresh user verification with a passkey: a WebAuthn assertion, bound to one decision (sections 6.3, 7.2, 8.2 rule 5).
// Registration stays in your product. The kit only reads the public keys through auth.passkeys(ownerId).
import { createHash, createPublicKey, KeyObject, verify } from "node:crypto";

const sha = v => createHash("sha256").update(v).digest();

/** The part of CBOR that a COSE key uses. Answers the value and how many bytes it took. */
function cbor(bytes) {
  let i = 0;
  const read = () => {
    const first = bytes[i++], major = first >> 5; let n = first & 31;
    if (first === undefined) throw new Error("truncated");
    if (n > 23) { const size = { 24: 1, 25: 2, 26: 4 }[n]; if (!size || i + size > bytes.length) throw new Error("unsupported"); n = bytes.readUIntBE(i, size); i += size; }
    if (major === 0) return n;
    if (major === 1) return -1 - n;
    if (major === 2 || major === 3) { const v = bytes.subarray(i, i += n); if (v.length !== n) throw new Error("truncated"); return major === 2 ? v : v.toString("utf8"); }
    if (major === 5) { const m = new Map(); for (let k = 0; k < n; k++) { const key = read(); m.set(key, read()); } return m; }
    throw new Error("unsupported");
  };
  const value = read();
  return { value, size: i };
}

/** A public key as your passkey library stored it: COSE bytes (as SimpleWebAuthn does), SPKI bytes, JWK, PEM or KeyObject. */
export function publicKey(value) {
  if (value instanceof KeyObject) return value;
  if (typeof value === "string" && value.startsWith("-----BEGIN")) return createPublicKey(value);
  if (value && typeof value === "object" && typeof value.kty === "string") return createPublicKey({ key: value, format: "jwk" });
  const bytes = typeof value === "string" ? Buffer.from(value, "base64url") : Buffer.from(value);
  if (bytes[0] === 0x30) return createPublicKey({ key: bytes, format: "der", type: "spki" });
  const m = cbor(bytes).value, b = n => m.get(n).toString("base64url");
  const jwk = { 2: () => ({ kty: "EC", crv: { 1: "P-256", 2: "P-384" }[m.get(-1)], x: b(-2), y: b(-3) }), 3: () => ({ kty: "RSA", n: b(-1), e: b(-2) }), 1: () => ({ kty: "OKP", crv: "Ed25519", x: b(-2) }) }[m.get(1)];
  if (!jwk) throw new Error("unsupported key type");
  return createPublicKey({ key: jwk(), format: "jwk" });
}

const HASH = { ec: k => ({ prime256v1: "sha256", secp384r1: "sha384" })[k.asymmetricKeyDetails.namedCurve], rsa: () => "sha256", ed25519: () => null };

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/;
/** When a passkey may start to approve, in milliseconds. Anything whose meaning is not certain throws: in doubt it may not. */
export function startOf(usableFrom) {
  if (usableFrom === undefined || usableFrom === null) return 0;
  const t = usableFrom instanceof Date ? usableFrom.getTime() : typeof usableFrom === "string" && ISO.test(usableFrom) ? Date.parse(usableFrom) : usableFrom;
  // A small number is a time in seconds: read as milliseconds it would lie in 1970.
  if (typeof t !== "number" || !Number.isFinite(t) || (t !== 0 && t < 1e11)) throw new Error("the usableFrom of that passkey cannot be read: it must be milliseconds as a number, a Date or an ISO 8601 text with its zone");
  return t;
}

/**
 * Checks an assertion made by the kit's page script. The caller has already consumed the challenge.
 * credentials: [{ id, publicKey, usableFrom }]. Throws unless everything holds.
 */
export function verifyAssertion(raw, { challenge, origin, rpId, credentials, now = Date.now() }) {
  const a = JSON.parse(raw), bytes = k => Buffer.from(String(a[k]), "base64url");
  const credential = credentials.find(c => c.id === a.id);
  if (!credential) throw new Error("not a passkey of this account");
  // A passkey that was added or recovered recently cannot approve yet (8.2 rule 5).
  if (startOf(credential.usableFrom) > now) throw new Error("that passkey cannot approve yet");
  const clientData = bytes("clientDataJSON"), authData = bytes("authenticatorData"), c = JSON.parse(clientData);
  if (c.type !== "webauthn.get" || c.challenge !== challenge || c.origin !== origin || c.crossOrigin === true) throw new Error("the passkey answered another page");
  if (authData.length < 37 || !authData.subarray(0, 32).equals(sha(rpId))) throw new Error("the passkey is for another site");
  if ((authData[32] & 0x05) !== 0x05) throw new Error("the passkey did not verify the person"); // user present and user verified
  const key = publicKey(credential.publicKey), hash = HASH[key.asymmetricKeyType]?.(key);
  if (hash === undefined || !verify(hash, Buffer.concat([authData, sha(clientData)]), key, bytes("signature"))) throw new Error("the passkey signature is not valid");
}

// --- the owner's passkey for one site, and what it signs (proposal 0001; only with experimental.approvalProofs) ---
/** The challenge that stands for these statement bytes (0001, 6.2). */
export const statementChallenge = bytes => createHash("sha256").update("xac-approval-v1\0").update(bytes).digest("base64url");

/** What a new passkey says, if it was made on this page, for this challenge and with user verification: { id, cose }. */
function created(raw, { challenge, origin, rpId }) {
  const a = JSON.parse(raw), c = JSON.parse(Buffer.from(String(a.clientDataJSON), "base64url")), data = Buffer.from(String(a.authenticatorData), "base64url");
  if (c.type !== "webauthn.create" || c.challenge !== challenge || c.origin !== origin || c.crossOrigin === true) throw new Error("the passkey was made on another page");
  if (data.length < 55 || !data.subarray(0, 32).equals(sha(rpId))) throw new Error("the passkey is for another site");
  if ((data[32] & 0x45) !== 0x45) throw new Error("the passkey did not verify the person"); // present, verified, and with a key
  // The identifier and the key come from the same bytes, never from members of their own that could disagree.
  const length = data.readUInt16BE(53), id = data.subarray(55, 55 + length), cose = data.subarray(55 + length);
  if (!length || length > 1023 || id.length !== length || (cose[0] >> 5) !== 5) throw new Error("the passkey cannot be read");
  return { id: id.toString("base64url"), cose };
}

/** Checks a passkey that the page script has just created. The caller has consumed the challenge. Answers { credential_id, jwk }. */
export function readCreated(raw, expected) {
  const { id, cose } = created(raw, expected), { kty, crv, x, y } = publicKey(cose).export({ format: "jwk" });
  if (kty !== "EC" || crv !== "P-256") throw new Error("the passkey has a key of another type");
  return { credential_id: id, jwk: { kty, crv, alg: "ES256", x, y } };
}

/** The algorithms of a new account's passkey (6.6), and what a key has to be to count as one of each. */
export const ACCOUNT_KEYS = { [-7]: k => k.asymmetricKeyDetails.namedCurve === "prime256v1", [-8]: k => k.asymmetricKeyType === "ed25519", [-257]: k => k.asymmetricKeyType === "rsa" && k.asymmetricKeyDetails.modulusLength >= 2048 };
/** The same check for the first passkey of a new account. Answers { id, publicKey }: the COSE bytes, in base64url. */
export function readAccountKey(raw, expected) {
  const { id, cose } = created(raw, expected), { value, size } = cbor(cose);
  if (!ACCOUNT_KEYS[value.get(3)]?.(publicKey(cose))) throw new Error("the passkey has a key of another type");
  return { id, publicKey: cose.subarray(0, size).toString("base64url") };
}

/** The script of the kit's pages. It runs only when the person presses a button that needs the passkey. */
export const PAGE_SCRIPT = `"use strict";
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const text = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
for (const button of document.querySelectorAll("[data-passkey]")) button.addEventListener("click", async () => {
  const form = button.form, options = JSON.parse(button.dataset.passkey), say = form.querySelector("[data-say]");
  options.challenge = bytes(options.challenge);
  for (const c of options.allowCredentials) c.id = bytes(c.id);
  button.disabled = true; say.textContent = "";
  try {
    const cred = await navigator.credentials.get({ publicKey: options }), r = cred.response;
    form.elements.assertion.value = JSON.stringify({ id: cred.id, clientDataJSON: text(r.clientDataJSON), authenticatorData: text(r.authenticatorData), signature: text(r.signature) });
    form.elements.decision.value = "approve";
    form.submit();
  } catch { say.textContent = "The passkey step did not finish. You can try again."; button.disabled = false; }
});
for (const button of document.querySelectorAll("[data-site-passkey]")) button.addEventListener("click", async () => {
  const form = button.form, options = JSON.parse(button.dataset.sitePasskey), say = form.querySelector("[data-say]");
  options.challenge = bytes(options.challenge); options.user.id = bytes(options.user.id);
  button.disabled = true; say.textContent = "";
  try {
    const r = (await navigator.credentials.create({ publicKey: options })).response;
    form.elements.created.value = JSON.stringify({ clientDataJSON: text(r.clientDataJSON), authenticatorData: text(r.getAuthenticatorData()) });
    form.elements.decision.value = "approve";
    form.submit();
  } catch { say.textContent = "The passkey step did not finish. You can try again."; button.disabled = false; }
});
`;
