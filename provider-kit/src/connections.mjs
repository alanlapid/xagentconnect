// One record for each pair of agent and site. It holds the current grant, so that ending it, or replacing it when the
// person connects again, is a single atomic write that every token and proposal depends on (sections 6.4 and 6.5).
import { same } from "./schema.mjs";
import { storable } from "./store.mjs";
import { random, sha256 } from "./jose.mjs";

export function createConnections({ store, now, agents, emit, ending, mark, ended: after }) {
  const idOf = (agentId, clientId) => sha256(`${agentId}\n${clientId}`).slice(0, 32);
  const live = c => !!c && c.endedAt === undefined;
  const get = id => store.get("connection", id);
  const options = c => ({ group: c.ownerId, ...(live(c) ? {} : { expiresAt: now() + 30 * 24 * 3600_000 }) });

  /** Compare and swap with a function. change() answers the new value, or undefined to leave it. */
  async function change(id, fn) {
    for (let n = 0; n < 10; n++) {
      const held = await get(id), value = held && fn(held.value);
      if (!value) return null;
      if (await store.replace("connection", id, held.version, value, options(value))) return value;
    }
    throw new Error("the connection is changing too often");
  }

  async function start(id, grant) {
    for (let n = 0; n < 10; n++) {
      const held = await get(id), before = held && live(held.value) && held.value.ownerId === grant.ownerId ? held.value : null;
      // A live connection hands its messages over to the new grant. One that ended, or that was another person's, does not.
      const again = held && held.value.ownerId === grant.ownerId && held.value.sub === grant.sub;
      const value = { ...grant, since: now(), first: again ? held.value.first ?? held.value.since : now(), thread: before?.thread ?? random(16) };
      if (held ? await store.replace("connection", id, held.version, value, options(value)) : await store.create("connection", id, value, options(value))) {
        // Each grant has a task of its own, so that one of an earlier grant that ends late cannot take this one away.
        if (value.act) { if (held) await store.take("job", `tools:${id}:${held.value.grantId}`); await store.create("job", `tools:${id}:${value.grantId}`, { type: "tools", connection: id, grantId: value.grantId, attempt: 1 }, { at: now() + 1000 }); }
        await emit({ type: "connected", ownerId: value.ownerId, connectionId: id });
        return value;
      }
    }
    throw new Error("the connection is changing too often");
  }

  // The site's tools have a record of their own: they can be large, and every request of the site reads the connection.
  async function keepTools(id, c, tools) {
    const value = storable(JSON.parse(JSON.stringify({ grantId: c.grantId, tools }))); // as the store gives it back
    for (let n = 0; n < 10; n++) {
      const held = await store.get("tools", id);
      if (!await usable(id, c.grantId)) return;
      if (held && same(held.value, value)) return; // the same list again: several processes that read it at once would only get in each other's way
      if (held ? await store.replace("tools", id, held.version, value, { group: c.ownerId }) : await store.create("tools", id, value, { group: c.ownerId })) {
        // It may have ended meanwhile: then nothing of it stays.
        if (!await usable(id, c.grantId) && (await store.get("tools", id))?.value.grantId === c.grantId) await store.take("tools", id);
        return;
      }
    }
    throw new Error("the list of actions is changing too often");
  }
  /** [{ hash, tool }] as this grant last read them, or undefined. */
  const toolsOf = async (id, c) => { const held = (await store.get("tools", id))?.value; return held?.grantId === c.grantId ? held.tools : undefined; };

  /** Ends the connection, or only one grant of it. Tokens, calls and proposals stop at that write. */
  async function end(id, by, grantId) {
    // What the site will be told is written down first, so that a stop right after the end cannot lose it (proposal 0003).
    const before = (await get(id))?.value;
    // An ended record is forgotten after 30 days. Whose the identifier is must outlive it, also if it was made before the kit kept marks.
    if (before) await mark?.(before.agentId, before.clientId, before.ownerId);
    const mine = live(before) && (grantId === undefined || before.grantId === grantId);
    let notice = mine ? await ending?.prepare(id, before, by) : undefined;
    const ended = await change(id, c => live(c) && (grantId === undefined || c.grantId === grantId) ? { ...c, endedAt: now(), endedBy: by } : undefined);
    if (notice && ended?.grantId !== before.grantId) { await notice.cancel(); notice = undefined; }
    if (ended) await after?.(id, ended);
    if (ended) await (notice ?? await ending?.prepare(id, ended, by))?.go();
    if (ended) { await store.take("job", `tools:${id}:${ended.grantId}`); await store.take("tools", id); await emit({ type: "ended", ownerId: ended.ownerId, connectionId: id, by }); }
    return !!ended;
  }

  /** The connection behind a token, if this very grant is live and the agent still has the handle it was made for. */
  async function usable(id, grantId) {
    const c = (await get(id))?.value;
    if (!live(c) || c.grantId !== grantId) return null;
    const agent = await agents.byId(c.agentId);
    if (!agent || agent.handle !== c.handle || agent.ownerId !== c.ownerId) { await end(id, "handle_changed"); return null; }
    return c;
  }

  const list = async ownerId => (await store.list("connection", ownerId, 500)).filter(r => live(r.value)).map(r => ({ id: r.id, ...r.value }));
  /** Every one that a person has, for when an operator closes or a person is erased: also behind 500 that ended. How many. */
  async function endAll(ownerId, by) { let n = 0; for (const r of await store.list("connection", ownerId, 10_000)) if (live(r.value) && await end(r.id, by)) n++; return n; }
  return { idOf, live, endAll, get, change, keepTools, toolsOf, start, end, usable, list, find: (agentId, clientId) => get(idOf(agentId, clientId)) };
}
