// Addresses are given out once (proposal 0013, section 6). Whoever held an address first is its only holder, for ever: a
// name that passed to somebody else would bring that person the messages, the contacts and the trust of the one before.
//
// The mark is an HMAC of the holder and names nobody, so it stays when everything else about a person is erased. The kit
// writes it the first time that it serves an address, or earlier if you ask (claim, reserve). Checked from the day that
// you announce 0.2 or let people sign up during a connection (6.6); otherwise nothing here changes what is served.
import { createHmac } from "node:crypto";
import { isHandle, normalizeHandle } from "./handle.mjs";
import { random } from "./jose.mjs";

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

const HOLD = 5 * 60_000;

export function createAddresses({ store, now = Date.now, key, domains, agents, proven, enforced, onError }) {
  const mac = text => createHmac("sha256", key).update(text).digest("base64url"), markOf = ownerId => mac(`\0holder\n${ownerId}`);
  const read = handle => { if (!isHandle(handle)) throw new Error(`"${handle}" is not a normalized handle`); return normalizeHandle(handle); };
  /** ana@agents.example and ana.agents.example are one address in a domain of yours: people read them as the same agent. */
  const canonical = handle => { const { host } = read(handle), [name, domain] = handle.split("@"); return domain && domains.has(host) && LABEL.test(name) ? `${name}.${host}` : handle; };
  const idOf = handle => mac(`address\n${canonical(handle)}`);
  /** One of your own domains: there you decide who gets a name, so there is no reason to give one twice. */
  const own = handle => { const { host } = read(handle); return domains.has(host) || (!handle.includes("@") && domains.has(host.slice(host.indexOf(".") + 1))); };

  /** Is it theirs? Nobody's becomes theirs with this call. Of several at once, one wins. */
  async function claim(ownerId, handle) {
    const id = idOf(handle), holder = markOf(ownerId);
    for (let n = 0; n < 5; n++) { const held = await store.get("address", id); if (held) return held.value.holder === holder; if (await store.create("address", id, { holder })) return true; }
    throw new Error("the mark of an address could not be kept");
  }
  /** The two forms of a name in a domain of yours. */
  const forms = handle => { const { host } = read(handle), [name, domain] = handle.split("@"); if (domain) return [handle, ...(domains.has(host) && LABEL.test(name) ? [`${name}.${host}`] : [])]; const parent = host.slice(host.indexOf(".") + 1); return [handle, ...(domains.has(parent) ? [`${host.slice(0, host.indexOf("."))}@${parent}`] : [])]; };
  /** For a sign-up of the kit (6.6). Has somebody this name now, in either form? The marks are asked with free(). */
  async function inUse(handle) { for (const h of forms(handle)) if (await agents.byHandle(h)) return true; return false; }
  /**
   * Keeps a name for one sign-up while your code makes the account, or null if it has a mark or somebody holds it. Until it
   * is settled it is nobody's, and it ends by itself: a process that stops half way uses no name up.
   */
  async function hold(handle) {
    const id = idOf(handle), holder = mac(`\0hold\n${random()}`);
    if (!await store.create("address", id, { holder }, { expiresAt: now() + HOLD })) return null;
    const held = await store.get("address", id), mine = held?.value.holder === holder;
    // Still this hold? After it ran out, a new record under the same name starts at the same version.
    const still = async () => { const now = await store.get("address", id); return now?.value.holder === holder ? now : null; };
    return !mine ? null : {
      /** It is this person's from now on, for ever. False: somebody else got it, because this took too long. */
      settle: async ownerId => { const mineStill = await still(); return !!mineStill && await store.replace("address", id, mineStill.version, { holder: markOf(ownerId) }) || await claim(ownerId, handle); },
      /** No account was made. */
      release: async () => { const mineStill = await still(); return !!mineStill && store.replace("address", id, mineStill.version, { holder }, { expiresAt: now() }); },
    };
  }
  const warned = new Set();
  /** May this agent be served under its address? An address of somebody before is answered as one that does not exist. */
  async function serves(agent) {
    if (!enforced || await claim(agent.ownerId, agent.handle)) return true;
    if (!warned.has(agent.handle) && warned.size < 1000) { warned.add(agent.handle); onError(new Error(`${agent.handle} belonged to another account before, so it is not served. Give this account an address that nobody had`), "addresses"); }
    return false;
  }
  return {
    claim, serves, inUse, hold,
    /** Free for a new account? For your sign-up form, which should answer "taken" and not why. claim() is what decides. */
    free: async handle => !await store.get("address", idOf(handle)),
    /** Addresses that were deleted before you had this kit: nobody gets them again. Answers how many were new. */
    async reserve(handles) { let n = 0; for (const h of handles) if (await store.create("address", idOf(h), { holder: null })) n++; return n; },
    /**
     * A person's own domain can change hands, and the new holder can prove it. Only then, and never in a domain of yours.
     * Nothing passes over: the connections of the one before end when they are next used, and every site gets a new `sub`.
     */
    async newHolder(ownerId, handle) {
      if (own(handle)) throw new Error("an address of your own domains is given out once: this account needs another one");
      const agent = await agents.byHandle(handle);
      if (agent?.handle !== handle || agent.ownerId !== ownerId || await proven?.(agent) !== true) throw new Error("this account has not proved that it holds the domain");
      const id = idOf(handle), value = { holder: markOf(ownerId) };
      for (let n = 0; n < 5; n++) { const held = await store.get("address", id); if (held ? await store.replace("address", id, held.version, value) : await store.create("address", id, value)) { warned.delete(handle); return true; } }
      throw new Error("the mark of an address could not be kept");
    },
  };
}
