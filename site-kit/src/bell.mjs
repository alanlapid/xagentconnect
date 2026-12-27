// The doorbell (proposal 0009, a draft for v0.2; only with experimental.bell). The provider says that a Task has
// something new, and the kit asks at once with GetTask. A ring carries no content. Polling (7.2) goes on as before.
import { decodeJwt, sha256, verifiedBy } from "./jose.mjs";
import { connectionId, suspendedNow } from "./connections.mjs";
import { SKEW } from "./oauth.mjs";

export function createBell({ store, connections, trust, now, clientId, url }) {
  /** Whose ring is this, and about which Task? { held, task }, or null for every reason alike. */
  return async function authenticate(authorization) {
    const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(authorization ?? "")?.[1];
    let h, c; try { ({ header: h, claims: c } = decodeJwt(token)); } catch { return null; }
    const s = Math.floor(now() / 1000), text = v => typeof v === "string" && v !== "";
    if (h.typ !== "agent-bell+jwt" || h.alg !== "ES256" || h.crit !== undefined || !text(h.kid) || !text(c.iss) || !text(c.sub) || !text(c.jti)) return null;
    if (c.aud !== clientId || c.htm !== "POST" || c.htu !== url || !text(c.task) || c.task.length > 200) return null;
    if (!Number.isInteger(c.iat) || !Number.isInteger(c.exp) || c.iat > s + SKEW || c.exp < s - SKEW || c.exp < c.iat || c.exp - c.iat > 60) return null;
    const held = await connections.get(connectionId(c.iss, c.sub));
    if (!held || suspendedNow(held.value, now()) || !verifiedBy(token, await trust.keysFor(held, h.kid))) return null;
    // Used up only now, so that nobody but the signer can spend a jti.
    if (!await store.create("jti", sha256(JSON.stringify([c.iss, c.jti])), {}, { expiresAt: (c.exp + 2 * SKEW + 1) * 1000 })) return null;
    return { held, task: c.task };
  };
}
