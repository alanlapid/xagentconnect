// Work that outlives a request, one record for each piece: calls being repeated, tool lists, events for your product.
import { random } from "./jose.mjs";

const SECOND = 1000, LEASE = 180 * SECOND;

/**
 * step(value) does one piece and answers undefined when it is over, or { at, ...change }: when to come back, and what
 * to change in the value. A step that throws is tried again when its lease ends.
 */
export function createQueue({ store, kind, now, step, onError, group = () => undefined }) {
  /** Runs one piece if nobody else has it. The lease lets another process take over after a crash. seen: the record as due() gave it, so that one that somebody took since then is left alone. */
  async function run(id, seen) {
    const held = seen ?? await store.get(kind, id); if (!held) return false;
    const options = { group: group(held.value) };
    // The lease says whose it is. A version of the store says only that something was written (store.mjs).
    const lease = random(12), { lease: _, ...value } = held.value;
    if (!await store.replace(kind, id, held.version, { ...value, lease }, { ...options, at: now() + LEASE })) return false;
    const next = await step(value), mine = await store.get(kind, id);
    if (mine?.value.lease !== lease) return true; // it took too long, and somebody else has it now
    if (next === undefined) await store.take(kind, id);
    else { const { at, ...change } = next; await store.replace(kind, id, mine.version, { ...value, ...change }, { ...options, at }); }
    return true;
  }
  const add = (id, value, at = now()) => store.create(kind, id, value, { group: group(value), at });
  /** Everything that is due. Several processes may do this at once. */
  async function tick(limit = 20) {
    const due = await store.due(kind, now(), limit);
    return (await Promise.all(due.map(x => run(x.id, x).catch(e => { onError(e, kind); return false; })))).filter(Boolean).length;
  }
  return { add, run, tick };
}
