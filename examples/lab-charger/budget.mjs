// The most that this site does with its storage in a day (UTC), all instances together. Every operation is paid for, and anybody
// can cause one, so what ends them is a number and not good behaviour. An instance takes a part of the day's budget from one
// record, on the condition that nobody changed it meanwhile, and then counts down in memory. When nothing is left it answers 503
// without touching the storage, until the next day.
//
// What can go over it: an instance looks at that record before it has a part of the budget. That is 1 read for each instance
// that starts after the end, and at most 24 operations if many ask at the same moment.

const DAY = 86400_000;
/** Outside of r/ and due/ (blob-store.mjs): one record, written again every day. */
export const BUDGET_PATH = "budget/day.json";

/** bucket: see blob-store.mjs, not metered. most: operations a day. part: how many an instance takes at once. reserve: what has to be left to begin a request, so that few stop half way. */
export function createBudget(bucket, { most = 30_000, part = 100, reserve = 40, now = Date.now } = {}) {
  let day = "", left = 0, closed = false, waitUntil = 0, asked = null;
  const turn = () => { const d = new Date(now()).toISOString().slice(0, 10); if (d !== day) { day = d; left = 0; closed = false; } };
  async function take() {
    const mine = day;
    for (let n = 0; n < 8 && day === mine; n++) {
      left -= 3; // what asking costs at most: to read, to write, and to read why it was not written
      const held = await bucket.read(BUDGET_PATH), v = held && JSON.parse(held.text), used = v?.day === mine ? v.n : 0;
      // A later day in the record: the clock of this instance is behind.
      if (v?.day > mine || used + part > most) { closed = true; return; }
      if (await bucket.write(BUDGET_PATH, JSON.stringify({ day: mine, n: used + part }), held?.etag)) { if (day === mine) left += part; return; }
      await new Promise(done => setTimeout(done, Math.random() * 40 * (n + 1)));
    }
    throw new Error("the budget is changing too often");
  }
  /** Are there at least this many left, after asking for more if need be? */
  async function have(least) {
    for (turn(); left < least && !closed && now() >= waitUntil; turn()) await (asked ??= take().catch(() => { waitUntil = now() + 30_000; }).finally(() => { asked = null; }));
    return left >= least;
  }
  async function spend() { turn(); while (left < 1) if (!await have(1)) throw new Error("the storage operations of today are used up"); left--; }
  return {
    /** Can a request begin? */
    open: () => have(reserve),
    /** Seconds until it is worth asking again. */
    retryAfter: () => Math.ceil((closed ? DAY - now() % DAY : 30_000) / 1000),
    /** The same object, with these functions paid from the budget. */
    metered: (target, names) => ({ ...target, ...Object.fromEntries(names.map(k => [k, async (...a) => { await spend(); return target[k](...a); }])) }),
  };
}

/** Nothing of the site runs, not even its start, while the budget is used up. */
export const gated = (budget, listener) => async (req, res) => await budget.open() ? listener(req, res)
  : res.writeHead(503, { "content-type": "text/plain", "retry-after": String(budget.retryAfter()), "cache-control": "no-store" }).end("This test site has done all that it does in a day. It opens again after 00:00 UTC.");
