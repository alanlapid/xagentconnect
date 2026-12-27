// What the agent's owner lent to your site (proposal 0007, section 7), one record for each connection. It is deleted when
// its time ends and when the connection ends: connections.mjs does that at once, and tick() finds what was left behind.
import { valueProblem } from "./playbook.mjs";

const CHECK = 12 * 3600_000; // half a day between two looks, so that no more than a day passes between two requests to the provider
export const LENT = "agent_lent_datum";
/** A store never returns an expired record, so it outlives its values: tick() has to find it to overwrite them. */
const GRACE = 30 * 24 * 3600_000;

export function createLent({ store, connections, now }) {
  const live = async (id, grant) => { const c = await connections.get(id); return !!c && c.value.grant === grant && !c.value.suspended; };
  const alive = items => items.filter(x => x.keepUntil > now());
  /** at: when tick() has to look at it. Half a day at most, because the owner may have ended the connection at the provider. */
  const options = items => ({ at: Math.min(now() + CHECK, ...items.map(x => x.keepUntil)), expiresAt: Math.max(...items.map(x => x.keepUntil)) + GRACE });

  async function change(id, grant, fn) {
    for (let n = 0; n < 20; n++) {
      const held = await store.get("lent", id); if (held && held.value.grant !== grant && !await live(id, grant)) return; // what is there belongs to a later grant
      const items = alive(fn(held?.value.grant === grant ? alive(held.value.items) : []));
      if (!items.length) { if (!held || await connections.dropLent(id)) return; continue; }
      const value = { grant, items };
      if (held ? await store.replace("lent", id, held.version, value, options(items)) : await store.create("lent", id, value, options(items))) return;
    }
    throw new Error("a record is changing too often");
  }

  /** Keeps what an Artifact lends, if it answers what this site asked. asked: { operation, revision, category, subject, datum, keepUntil }. */
  async function keep({ id, value: { grant } }, asked, artifact) {
    const v = artifact.metadata[LENT], datum = v?.form === "less" ? asked.datum.less : v?.form === "full" ? asked.datum : undefined;
    if (!datum || v.operation_id !== asked.operation || v.revision !== asked.revision || v.datum !== asked.datum.name || valueProblem(datum, v.value)) return false;
    const until = Math.min(asked.keepUntil, Date.parse(v.keep_until)); if (!(until > now())) return false; // the shorter of what was asked and what was given
    const item = { operationId: asked.operation, category: asked.category, subject: asked.subject, name: asked.datum.name, form: v.form, value: v.value, keepUntil: until };
    await change(id, grant, items => [...items.filter(x => x.operationId !== item.operationId && !(x.name === item.name && x.subject === item.subject)), item].slice(-50));
    if (!await live(id, grant)) await connections.dropLent(id, grant); // it ended meanwhile
    return true;
  }
  /** What is lent now for an account. */
  async function of(account) {
    const c = await connections.ofAccount(account); if (!c || c.value.suspended) return [];
    const held = await store.get("lent", c.id); return held?.value.grant === c.value.grant ? alive(held.value.items) : [];
  }
  /** You no longer need it: deletes one, or all of them. */
  async function forget(account, operationId) {
    const c = await connections.ofAccount(account);
    if (c) await change(c.id, c.value.grant, items => operationId === undefined ? [] : items.filter(x => x.operationId !== operationId));
  }
  /** Deletes what is over. refresh asks the provider at least once a day whether the connection still stands. */
  async function tick(limit, refresh, onError) {
    for (const { id, value } of await store.due("lent", now(), limit)) {
      try {
        await change(id, value.grant, items => items);
        let c = await connections.get(id);
        if (c && c.value.grant === value.grant && !c.value.suspended && now() - c.value.refreshedAt >= CHECK) c = await refresh(c);
        if (!c || c.value.grant !== value.grant || c.value.suspended) await connections.dropLent(id, value.grant);
      } catch (e) { onError(e, "tick"); } // the provider is out of reach: what is over is gone already, the rest is looked at again
    }
  }
  return { keep, of, forget, tick };
}
