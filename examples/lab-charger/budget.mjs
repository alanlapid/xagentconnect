// The most that this site does with its storage in a day (UTC), all instances together. Every operation is paid for, and anybody
// can cause one, so what ends them is a number and not good behaviour. An instance takes a part of the day's budget from one
// record, on the condition that nobody changed it meanwhile, and then counts down in memory. When nothing is left it answers 503
// without touching the storage, until the next day.
//
// One thing goes on after that: erasing what people gave for a pretend delivery, whose time is over (delivery.mjs). It has a
// small part of its own, on top of the other and in the same record, so the most of a day is the sum of the two.
//
// What can go over it: an instance looks at that record before it has a part of the budget. That is 1 read for each instance
// that starts after the end, and at most 24 operations if many ask at the same moment.

import { AsyncLocalStorage } from "node:async_hooks";

const DAY = 86400_000;
/** Outside of r/ and due/ (blob-store.mjs): one record, written again every day. */
export const BUDGET_PATH = "budget/day.json";

/** bucket: see blob-store.mjs, not metered. most: operations a day. part: how many an instance takes at once. reserve: what has to be left to begin a request, so that few stop half way. spare: operations a day more, only for erasing(). */
export function createBudget(bucket, { most = 30_000, part = 100, reserve = 40, spare = 2000, now = Date.now } = {}) {
  const pool = (limit, part) => ({ limit, part, left: 0, closed: false, waitUntil: 0, asked: null }), all = pool(most, part), extra = pool(most + spare, 20), inErasing = new AsyncLocalStorage(); let day = "";
  const turn = () => { const d = new Date(now()).toISOString().slice(0, 10); if (d !== day) { day = d; for (const p of [all, extra]) { p.left = 0; p.closed = false; } } };
  async function take(p) {
    const mine = day;
    for (let n = 0; n < 8 && day === mine; n++) {
      p.left -= 3; // what asking costs at most: to read, to write, and to read why it was not written
      const held = await bucket.read(BUDGET_PATH), v = held && JSON.parse(held.text), used = v?.day === mine ? v.n : 0;
      // A later day in the record: the clock of this instance is behind.
      if (v?.day > mine || used + p.part > p.limit) { p.closed = true; return; }
      if (await bucket.write(BUDGET_PATH, JSON.stringify({ day: mine, n: used + p.part }), held?.etag)) { if (day === mine) p.left += p.part; return; }
      await new Promise(done => setTimeout(done, Math.random() * 40 * (n + 1)));
    }
    throw new Error("the budget is changing too often");
  }
  /** Are there at least this many left, after asking for more if need be? */
  async function have(least, p = all) {
    for (turn(); p.left < least && !p.closed && now() >= p.waitUntil; turn()) await (p.asked ??= take(p).catch(() => { p.waitUntil = now() + 30_000; }).finally(() => { p.asked = null; }));
    return p.left >= least;
  }
  async function spend() { turn(); const p = inErasing.getStore() && all.left < 1 ? extra : all; while (p.left < 1) if (!await have(1, p)) throw new Error("the storage operations of today are used up"); p.left--; }
  return {
    /** Can a request begin? */
    open: () => have(reserve),
    /** Seconds until it is worth asking again. */
    retryAfter: () => Math.ceil((all.closed ? DAY - now() % DAY : 30_000) / 1000),
    /** What fn does, also after it returned, may use the part for erasing once the other is used up. */
    erasing: fn => inErasing.run(true, fn),
    /** The same object, with these functions paid from the budget. */
    metered: (target, names) => ({ ...target, ...Object.fromEntries(names.map(k => [k, async (...a) => { await spend(); return target[k](...a); }])) }),
  };
}

/** Nothing of the site runs, not even its start, while the budget is used up. erase: what goes on then. It returns at once, and decides itself how often it does something. */
export const gated = (budget, listener, erase = listener.erase) => async (req, res) => {
  if (await budget.open()) return listener(req, res);
  if (erase) budget.erasing(erase);
  res.writeHead(503, { "content-type": "text/plain", "retry-after": String(budget.retryAfter()), "cache-control": "no-store" }).end("This test site has done all that it does in a day. It opens again after 00:00 UTC.");
};
