// The doorbell (proposal 0009, a draft for v0.2; only with experimental.bell, and on connections made under 0.2): when a
// Task of a site has something new to read, the provider says so at once, and the site asks with GetTask as always. A ring
// is a Security Event Token at the site's one address for events. It carries no content, only which Task. It is rung
// only for what the site may read anyway, a reply the owner authorized or a datum the owner lent, never for a refusal.
// One lost ring loses nothing: the site still polls (7.2).
import { random, signJwt } from "./jose.mjs";
import { createQueue } from "./queue.mjs";
import { EVENT } from "./sites.mjs";
import { allows } from "./versions.mjs";

const SECOND = 1000, HOUR = 3600 * SECOND, WAITS = [5 * SECOND, 30 * SECOND, 300 * SECOND];

/** What a site asks us to wait, in milliseconds (v0.1, 2.3). 0 if it does not say. */
const retryAfter = (v, now) => v === null ? 0 : /^\d{1,9}$/.test(v.trim()) ? Number(v) * SECOND : Math.max(0, Date.parse(v) - now) || 0;

export function createBell({ store, issuer, now, keys, sites, connections, fetch, onError }) {
  async function send(job) {
    const c = (await connections.get(job.connection))?.value;
    if (!connections.live(c) || c.grantId !== job.grantId || !allows(c, "bell")) return; // the connection ended: nothing to say to anybody
    const url = (await sites.site(c.clientId)).bellUrl; if (!url) return;
    const body = await signJwt(keys.current(), "secevent+jwt", { iss: issuer, aud: c.clientId, sub: c.sub, iat: Math.floor(now() / 1000), jti: random(18), events: { [EVENT.task]: { task: job.task } } });
    let r;
    try { r = await fetch(url, { method: "POST", body, headers: { "content-type": "application/secevent+jwt", accept: "application/json" }, timeout: 5 * SECOND, limit: 1024 }); }
    catch (e) { if (e.code === "too_large") return; throw e; } // it answered, with more than anybody asked for
    if (r.status < 200 || r.status > 299) throw Object.assign(new Error(`the site answered ${r.status}`), { after: retryAfter(r.headers.get("retry-after"), now()) });
  }
  async function step(job) {
    try { await send(job); }
    catch (e) {
      onError(e, "bell");
      const wait = WAITS[job.attempt - 1];
      if (wait) return { at: now() + Math.max(wait, Math.min(e.after ?? 0, HOUR)), attempt: job.attempt + 1 };
    }
  }
  const queue = createQueue({ store, kind: "bell", now, step, onError, group: v => v.ownerId, lane: async v => (await connections.get(v.connection))?.value.domain });

  /** Never throws, and never waits for the site. */
  async function ring(connection, task) {
    try {
      const c = (await connections.get(connection))?.value;
      if (!allows(c, "bell")) return;
      const id = random(18);
      await queue.add(id, { connection, grantId: c.grantId, ownerId: c.ownerId, task, attempt: 1 });
      queue.run(id).catch(e => onError(e, "bell")); // tick() does it if this process stops
    } catch (e) { onError(e, "bell"); }
  }
  return { ring, tick: queue.tick, pull: queue.pull };
}
