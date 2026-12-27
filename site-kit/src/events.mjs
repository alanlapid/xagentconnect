// What a provider tells this site, at one address (agent_events_url): Security Event Tokens (RFC 8417) in the body of a
// POST. For now one kind, the doorbell (proposal 0009, a draft for v0.2; only with experimental.bell): a Task has something
// new, and the kit asks at once with GetTask. It carries no content. Polling (7.2) goes on as before.
import { decodeJwt, sha256, verifiedBy } from "./jose.mjs";
import { connectionId, suspendedNow } from "./connections.mjs";
import { SKEW } from "./oauth.mjs";
import { isV02 } from "./versions.mjs";

export const TASK_UPDATED = "urn:agent-handle:event:task-updated";
/** The oldest token that is read, in seconds: the time of proposal 0003, section 5. */
const OLDEST = 90;

export function createEvents({ store, connections, trust, now, clientId }) {
  /** Whose event is this, and about which Task? { held, task }, or null for every reason alike. */
  return async function authenticate(type, body) {
    if (!/^application\/secevent\+jwt\s*(;|$)/i.test(type ?? "")) return null;
    const token = body.trim();
    let h, c; try { ({ header: h, claims: c } = decodeJwt(token)); } catch { return null; }
    const s = Math.floor(now() / 1000), text = v => typeof v === "string" && v !== "";
    // typ keeps this apart from every other token that the same key signs, such as a call.
    if (h.typ !== "secevent+jwt" || h.alg !== "ES256" || h.crit !== undefined || !text(h.kid) || !text(c.iss) || !text(c.sub) || !text(c.jti) || c.aud !== clientId) return null;
    if (!Number.isInteger(c.iat) || c.iat > s + SKEW || c.iat < s - OLDEST) return null;
    const kinds = c.events !== null && typeof c.events === "object" && !Array.isArray(c.events) ? Object.keys(c.events) : [], task = c.events?.[TASK_UPDATED]?.task;
    if (kinds.length !== 1 || !text(task) || task.length > 200) return null;
    const held = await connections.get(connectionId(c.iss, c.sub));
    // v0.1 fixes how often a site may ask: under it, nothing makes this site ask sooner.
    if (!held || !isV02(held.value) || suspendedNow(held.value, now()) || !verifiedBy(token, await trust.keysFor(held, h.kid))) return null;
    // Used up only now, so that nobody but the signer can spend a jti.
    if (!await store.create("jti", sha256(JSON.stringify([c.iss, c.jti])), {}, { expiresAt: (c.iat + OLDEST + SKEW + 1) * 1000 })) return null;
    return { held, task };
  };
}
