// What a provider tells this site, at one address (agent_events_url): Security Event Tokens (RFC 8417) in the body of a
// POST. Two kinds, both drafts for v0.2. The doorbell (proposal 0009; only with experimental.bell): a Task has something
// new, and the kit asks at once with GetTask. It carries no content. Polling (7.2) goes on as before. And the end of a
// connection (proposal 0003; only with experimental.revocationNotices), which revocation.mjs carries out. With mandates or
// delegates (proposals 0016 and 0014, drafts for v0.3) also the beginning and the end of each of those, for standing.mjs.
import { decodeJwt, sha256, verifiedBy } from "./jose.mjs";
import { connectionId, suspendedNow } from "./connections.mjs";
import { SKEW } from "./oauth.mjs";
import { unavailable } from "./errors.mjs";
import { allows } from "./versions.mjs";
import { REVOKED } from "./revocation.mjs";

export const TASK_UPDATED = "urn:agent-handle:event:task-updated";
/** The oldest token that is read, in seconds: the time of proposal 0003, section 5. */
const OLDEST = 90;

/** Rings of one connection that are taken in a minute, in this process. A reply or a lent datum is one ring. */
const MOST = 60;

/** bell: does it take rings? endings: what takes the end of a connection, if anything does. standings: what takes mandates and delegations. */
export function createEvents({ store, connections, trust, now, clientId, bell = true, endings, standings = [] }) {
  const rings = new Map();
  function count(id) {
    const t = now(); if (rings.size > 10_000) for (const [k, v] of rings) if (v.until <= t) rings.delete(k);
    const v = rings.get(id); if (!v || v.until <= t) return void rings.set(id, { n: 1, until: t + 60_000 });
    if (++v.n > MOST) throw Object.assign(unavailable("Too many rings from one connection.", 60), { quiet: v.n > MOST + 1 }); // one line in your log for each minute
  }
  // Used up only after the signature, so that nobody but the signer can spend a jti; and counted only after that, so that
  // whoever repeats an event does not use up what the provider may send. One over the limit was not taken: it may come again.
  async function spend(c, who) {
    const jti = sha256(JSON.stringify([c.iss, c.jti]));
    if (!await store.create("jti", jti, {}, { expiresAt: (c.iat + OLDEST + SKEW + 1) * 1000 })) return false;
    try { count(who); } catch (e) { await store.take("jti", jti); throw e; }
    return true;
  }
  /**
   * Whose event is this, and about what? { held, task }, { held, notice } or, of a mandate or a delegation, { held, of } with made or notice; or null for every reason alike. Throws if that cannot be
   * worked out now, or if this connection rings too often: only its own provider, whose signature was checked, learns that.
   */
  return async function authenticate(type, body) {
    if (!/^application\/secevent\+jwt\s*(;|$)/i.test(type ?? "")) return null;
    const token = body.trim();
    let h, c; try { ({ header: h, claims: c } = decodeJwt(token)); } catch { return null; }
    const s = Math.floor(now() / 1000), text = v => typeof v === "string" && v !== "";
    // typ keeps this apart from every other token that the same key signs, such as a call.
    if (h.typ !== "secevent+jwt" || h.alg !== "ES256" || h.crit !== undefined || !text(h.kid) || !text(c.iss) || !text(c.sub) || !text(c.jti) || c.aud !== clientId) return null;
    if (!Number.isInteger(c.iat) || c.iat > s + SKEW || c.iat < s - OLDEST) return null;
    const kinds = c.events !== null && typeof c.events === "object" && !Array.isArray(c.events) ? Object.keys(c.events) : [];
    if (kinds.length !== 1) return null;
    if (kinds[0] === REVOKED && endings) {
      const notice = endings.read(c.events[REVOKED]), held = notice && await endings.find(c.iss, c.sub, notice.connection);
      // Live, suspended, ended or replaced: whichever it is, only that one, and only with the keys pinned for it.
      if (!held || !verifiedBy(token, await trust.keysFor(held, h.kid)) || !await spend(c, `end ${held.id}`)) return null;
      return { held, notice: { ...notice, jti: c.jti } };
    }
    for (const of of standings) {
      const event = c.events[kinds[0]], id = connectionId(c.iss, c.sub);
      if (kinds[0] === of.on.created) {
        const held = await connections.get(id);
        if (!held || !of.live(held.value) || !verifiedBy(token, await trust.keysFor(held, h.kid)) || !await spend(c, `begin ${id}`)) return null;
        return { held, of, made: event };
      }
      if (kinds[0] !== of.on.ended) continue;
      // Of a live connection, or of one that ended: an end is never refused because of that.
      const notice = of.read(event), held = notice && await endings.find(c.iss, c.sub, notice.connection);
      if (!held || !of.may(held.value.ended ? { ...held.value, approvalKey: true } : held.value) || !verifiedBy(token, await trust.keysFor(held, h.kid)) || !await spend(c, `end ${id}`)) return null;
      return { held, of, notice: { ...notice, jti: c.jti }, token };
    }
    const task = c.events[TASK_UPDATED]?.task; if (!bell || !text(task) || task.length > 200) return null;
    const held = await connections.get(connectionId(c.iss, c.sub));
    // v0.1 fixes how often a site may ask: under it, nothing makes this site ask sooner.
    if (!held || !allows(held.value, "bell") || suspendedNow(held.value, now()) || !verifiedBy(token, await trust.keysFor(held, h.kid))) return null;
    return await spend(c, held.id) ? { held, task } : null;
  };
}
