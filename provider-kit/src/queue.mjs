// Work that outlives a request, one record for each piece: calls being repeated, tool lists, events for your product.
const SECOND = 1000, LEASE = 180 * SECOND;

/**
 * step(value) does one piece and answers undefined when it is over, or { at, ...change }: when to come back, and what
 * to change in the value. A step that throws is tried again when its lease ends.
 */
export function createQueue({ store, kind, now, step, onError, group = () => undefined }) {
  /** Runs one piece if nobody else has it. The lease lets another process take over after a crash. */
  async function run(id) {
    const held = await store.get(kind, id); if (!held) return false;
    const options = { group: group(held.value) };
    if (!await store.replace(kind, id, held.version, held.value, { ...options, at: now() + LEASE })) return false;
    const next = await step(held.value);
    if (next === undefined) await store.take(kind, id);
    else { const { at, ...change } = next; await store.replace(kind, id, held.version + 1, { ...held.value, ...change }, { ...options, at }); }
    return true;
  }
  const add = (id, value, at = now()) => store.create(kind, id, value, { group: group(value), at });
  /** Everything that is due. Several processes may do this at once. */
  async function tick(limit = 20) {
    const due = await store.due(kind, now(), limit);
    return (await Promise.all(due.map(x => run(x.id).catch(e => { onError(e, kind); return false; })))).filter(Boolean).length;
  }
  return { add, run, tick };
}
