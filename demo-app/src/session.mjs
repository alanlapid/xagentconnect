/**
 * All per-visitor state is one cookie, encrypted and authenticated (AES-256-GCM) with a key derived
 * from the client secret. No database. It dies 24 h after it was created.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from "node:crypto";

export const TTL_MS = 24 * 60 * 60 * 1000;

export const rnd = (n) => randomBytes(n).toString("base64url");
export const challengeOf = (verifier) => createHash("sha256").update(verifier).digest("base64url");
const key = (secret, label) => Buffer.from(hkdfSync("sha256", secret, "xagentconnect-demo-v1", label, 32));
/** keyed hash, so that neither server memory nor confirmations carry an id or address */
export const mac = (secret, label, value) => createHmac("sha256", key(secret, label)).update(value).digest();

export const cookieName = (secure) => (secure ? "__Host-xac_demo" : "xac_demo");
const freshFlow = () => ({ verifier: rnd(48), state: rnd(16), nonce: rnd(16) });
export const newSession = (now) => ({ exp: now + TTL_MS, ...freshFlow(), user: null, sent: 0, sentAt: 0, badge: false });
export const rotate = (s) => Object.assign(s, freshFlow());

export const seal = (secret, s) => sealed(secret, "cookie", s);
export const open = (secret, value, now) => openSealed(secret, "cookie", value, now);

/** label: one key per use, so that one cookie can never be read as the other */
export function sealed(secret, label, s) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret, label), iv);
  const body = Buffer.concat([c.update(JSON.stringify(s), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}

export function openSealed(secret, label, value, now) {
  try {
    const raw = Buffer.from(value, "base64url");
    const d = createDecipheriv("aes-256-gcm", key(secret, label), raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(12, 28));
    const s = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"));
    return s.exp > now ? s : null;
  } catch {
    return null;
  }
}

export function readSession(secret, req, now, secure) {
  const prefix = `${cookieName(secure)}=`;
  const found = (req.headers.get("cookie") ?? "").split(";").map((p) => p.trim()).find((p) => p.startsWith(prefix));
  return found ? open(secret, found.slice(prefix.length), now) : null;
}

export function sessionCookie(secret, s, now, secure) {
  const maxAge = Math.max(0, Math.floor((s.exp - now) / 1000));
  return `${cookieName(secure)}=${seal(secret, s)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}
