// Addresses are given out once (proposal 0013, section 6). Whoever held an address first is its only holder, for ever: a
// name that passed to somebody else would bring that person the messages, the contacts and the trust of the one before.
//
// The mark is an HMAC of the holder and names nobody, so it stays when everything else about a person is erased. The kit
// writes it the first time that it serves an address, or earlier if you ask (claim, reserve). Checked from the day that
// you announce 0.2; under 0.1 nothing here changes what is served.
import { createHmac } from "node:crypto";
import { isHandle, normalizeHandle } from "./handle.mjs";

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function createAddresses({ store, key, domains, agents, proven, enforced, onError }) {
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
  const warned = new Set();
  /** May this agent be served under its address? An address of somebody before is answered as one that does not exist. */
  async function serves(agent) {
    if (!enforced || await claim(agent.ownerId, agent.handle)) return true;
    if (!warned.has(agent.handle) && warned.size < 1000) { warned.add(agent.handle); onError(new Error(`${agent.handle} belonged to another account before, so it is not served. Give this account an address that nobody had`), "addresses"); }
    return false;
  }
  return {
    claim, serves,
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
