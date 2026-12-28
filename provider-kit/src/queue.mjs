// Work that outlives a request, one record for each piece: calls being repeated, tool lists, events for your product.
import { random } from "./jose.mjs";

const SECOND = 1000, LEASE = 180 * SECOND, LATER = 10 * SECOND;
/** In this process: how many pieces run at once, and how many of them for one party. */
const ROOM = 80, EACH = 5;

/**
 * step(value) does one piece and answers undefined when it is over, or { at, ...change }: when to come back, and what
 * to change in the value. A step that throws is tried again when its lease ends.
 * lane(value): whom the piece has to wait for, such as a site, or undefined. One party that never answers gets a few
 * places and no more, however many connections it has, so that it holds up nobody else.
 */
export function createQueue({ store, kind, now, step, onError, group = () => undefined, lane = async () => undefined }) {
  const busy = new Map(); let running = 0;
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
  /** One piece that is due, if its party has a place left. If not, it steps back in the line, so that others are seen. */
  async function turn(x) {
    try {
      const key = await lane(x.value), n = busy.get(key) ?? 0;
      if (key !== undefined && n >= EACH) { await store.replace(kind, x.id, x.version, x.value, { group: group(x.value), at: now() + LATER }); return false; }
      if (key !== undefined) busy.set(key, n + 1);
      try { return await run(x.id, x); } finally { if (key !== undefined) { const left = busy.get(key) - 1; if (left) busy.set(key, left); else busy.delete(key); } }
    } catch (e) { onError(e, kind); return false; }
  }
  /** Starts what is due and does not wait for it: for a server that keeps running. Answers a promise for each piece. */
  async function pull(limit = 20) {
    const room = Math.min(limit, ROOM - running); if (room <= 0) return [];
    const due = await store.due(kind, now(), room); running += due.length;
    return due.map(x => turn(x).finally(() => { running--; }));
  }
  /** Everything that is due, done. Several processes may do this at once. */
  const tick = async limit => (await Promise.all(await pull(limit))).filter(Boolean).length;
  return { add, run, tick, pull };
}
