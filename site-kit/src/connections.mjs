// The connections: one for each agent, keyed on (iss, sub) and linked to one account of your site (section 6.4).
import { sha256 } from "./jose.mjs";

const DAY = 24 * 3600_000;
export const connectionId = (iss, sub) => sha256(JSON.stringify([iss, sub]));
/** Suspended, or without any sign of life from the provider for 30 days (8.3). */
export const suspendedNow = (value, now) => value.suspended ?? (now - value.refreshedAt > 30 * DAY ? "stale" : undefined);

export function createConnections({ store, now }) {
  const options = value => value.suspended ? {} : { at: value.maintainAt };
  const get = async id => { const r = await store.get("connection", id); return r && { id, ...r }; };
  /** Deletes a record only if nobody changed it since it was read. */
  const expire = (kind, id, version) => store.replace(kind, id, version, {}, { expiresAt: now() - 1 });
  async function put(kind, id, value, o) {
    for (let n = 0; n < 20; n++) {
      const held = await store.get(kind, id);
      if (held ? await store.replace(kind, id, held.version, value, o) : await store.create(kind, id, value, o)) return held?.value;
    }
    throw new Error("a record is changing too often");
  }
  /** The live link of an account. Both records must agree, so a half finished change never links anybody. */
  async function ofAccount(account) {
    const link = await store.get("account", sha256(account)), held = link && await get(link.value.connection);
    return held && held.value.account === account ? held : null;
  }
  return {
    get, ofAccount,
    /** Changes a connection, unless it ended or was made again meanwhile. fn answers the new value, or nothing to leave it. */
    async update(id, grant, fn) {
      for (let n = 0; n < 20; n++) {
        const held = await get(id);
        if (!held || held.value.grant !== grant) return null;
        const value = fn(structuredClone(held.value));
        if (!value) return held;
        if (await store.replace("connection", id, held.version, value, options(value))) return get(id);
      }
      throw new Error("a connection is changing too often");
    },
    /** Links an agent to an account. An earlier link of the same agent ends here. Answers the other agent this account had, if any. */
    async link(value) {
      const id = connectionId(value.iss, value.sub), before = await ofAccount(value.account);
      await put("connection", id, value, options(value));
      await put("account", sha256(value.account), { connection: id });
      return before && before.id !== id ? before : null;
    },
    /** Forgets a connection, if it is still the same grant. */
    async forget({ id, value }) {
      for (let n = 0; n < 20; n++) {
        const held = await get(id);
        if (!held || held.value.grant !== value.grant) return;
        if (await expire("connection", id, held.version)) break;
      }
      const link = await store.get("account", sha256(value.account));
      if (link?.value.connection === id) await expire("account", sha256(value.account), link.version);
    },
  };
}
