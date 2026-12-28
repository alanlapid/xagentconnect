// Which keys of a provider may sign for a connection (section 8.3): pinned by thumbprint, followed through endorsements.
import { decodeJwt, providerKeys, publicPart, signingKeys, thumbprint, verifiedBy } from "./jose.mjs";
import { unavailable } from "./errors.mjs";
import { VERSION as PLAYBOOK } from "./playbook.mjs";

const HOUR = 3600_000, marks = keys => keys.map(k => `${thumbprint(k)} ${k.kid}`).sort().join("\n");
/** No provider is asked for its keys more often than this, whatever calls arrive. */
export const COOL = 10_000;

export function createTrust({ discovery, connections, now }) {
  const cache = new Map(), asked = new Map(), running = new Map(); // by issuer, in this process

  async function load(iss) {
    const at = now(); // the age counts from before the request
    asked.set(iss, at);
    const meta = await discovery.metadata(iss), jwks = await discovery.document(meta.jwks_uri);
    const c = { at, keys: providerKeys(jwks.keys), reached: new Map(), single: meta.agent_playbook_single_option_supported === true, playbook: Array.isArray(meta.agent_playbook_versions_supported) && meta.agent_playbook_versions_supported.includes(PLAYBOOK), endorsements: Array.isArray(meta.agent_key_endorsements) ? meta.agent_key_endorsements : [] };
    cache.set(iss, c);
    return c;
  }
  /** The keys a provider publishes, from a copy no older than maxAge. Past 1 hour a copy is never used, also if the provider cannot be reached. */
  async function published(iss, maxAge = HOUR) {
    const c = cache.get(iss), age = c ? now() - c.at : Infinity;
    if (age < Math.min(maxAge, HOUR)) return c;
    if (!running.has(iss)) {
      if (now() - (asked.get(iss) ?? -Infinity) < COOL) { if (age < HOUR) return c; throw unavailable("The provider's keys cannot be read at the moment."); }
      running.set(iss, load(iss).finally(() => running.delete(iss)));
    }
    try { return await running.get(iss); } catch (e) { throw unavailable("The provider's keys cannot be read at the moment.", 10, e); }
  }

  /** The published keys that are pinned, or reached from a pinned one through endorsements. Worked out once for each copy and set of pins, not for each call. */
  function reach(value, c) {
    const pins = marks(value.pinned);
    if (!c.reached.has(pins)) { if (c.reached.size >= 1000) c.reached.clear(); c.reached.set(pins, follow(value, c)); }
    return c.reached.get(pins);
  }
  function follow(value, c) {
    const known = new Map(value.pinned.map(k => [thumbprint(k), k])), queue = [...known.values()];
    const links = c.endorsements.flatMap(jws => {
      try { const { header, claims } = decodeJwt(jws), [next] = signingKeys([claims.jwk]); return typeof jws === "string" && header.typ === "agent-key+jwt" && claims.iss === value.iss && next ? [{ jws, by: header.kid, next: publicPart(next) }] : []; } catch { return []; }
    });
    let work = 1000; // signatures checked at most: the list is the provider's
    for (let k; (k = queue.shift());) for (const l of links) {
      const t = thumbprint(l.next);
      if (l.by !== k.kid || known.has(t) || work-- <= 0 || !verifiedBy(l.jws, [k])) continue;
      known.set(t, l.next); queue.push(l.next);
    }
    return c.keys.filter(k => known.has(thumbprint(k)));
  }

  /**
   * The keys that may verify something of this connection now. They become its pins, so a retired key starts no later chain.
   * If the provider publishes keys and none can be reached, the connection is suspended until the person connects again.
   */
  async function keysFor({ id, value }, kid) {
    let c = await published(value.iss);
    if (kid !== undefined && !c.keys.some(k => k.kid === kid)) c = await published(value.iss, COOL);
    let keys = reach(value, c);
    // Another instance may have seen a newer list than this copy: look again before giving up on a connection.
    if (!keys.length) {
      c = await published(value.iss, COOL); keys = reach(value, c);
      if (!keys.length && now() - c.at >= COOL) throw unavailable("The provider's keys cannot be read at the moment."); // an old copy suspends nobody
    }
    if (marks(keys) === marks(value.pinned) || !c.keys.length) return keys;
    await connections.update(id, value.grant, v => {
      const reached = reach(v, c); // from what is pinned at this moment
      if (reached.length) v.pinned = reached; else v.suspended = "keys";
      return v;
    });
    return keys;
  }
  /** Does this provider read the moves of a playbook (proposal 0007)? From its metadata, at most 1 hour old. */
  const takesMoves = async iss => (await published(iss)).playbook;
  /** Does it take a proposal with one option, answered yes or no (0007, section 5)? One that does not say so refuses it. */
  const takesOne = async iss => (await published(iss)).single;
  /** Every key that this provider signs with now, pinned or not. */
  const keysOf = async iss => (await published(iss)).keys;
  return { keysFor, keysOf, takesMoves, takesOne };
}
