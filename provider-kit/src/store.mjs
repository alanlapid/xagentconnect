// Where the kit keeps its records. Seven functions, so that it fits the database you already have.
// createPostgresStore() is two tables; checkStore() tells you whether an adapter of your own keeps the promises.
//
//   get(kind, id)                             { value, version } or null. Never an expired record.
//   create(kind, id, value, options)          true if it was created, false if the id exists. ATOMIC.
//   replace(kind, id, version, value, options) true if the record still had that version. ATOMIC compare and swap.
//   take(kind, id)                            reads and deletes: the value, or null. ATOMIC: one caller gets it.
//   list(kind, group, limit)                  [{ id, value, version }], newest first.
//   due(kind, before, limit)                  [{ id, value, version }] whose `at` is <= before, oldest first.
//   count(key, windowMs)                      adds 1 to a counter that starts again after windowMs, and answers it. ATOMIC.
//
// A version is opaque: the kit only hands back the one that get(), list() or due() gave, and never works out the next one.
// A number, an ETag or a random text all do. It must be another one after every write.
//
// options: { group, at, expiresAt }, all optional; times in milliseconds. replace() sets all three again.
// A value is plain JSON. Its texts can hold any character: a store must take U+0000 and lone surrogates without an error,
// which jsonb of Postgres does not (storable() below replaces them). Ids that stand for secrets (tokens, codes) arrive already hashed.

/** Has this text, written by JSON.stringify, no character that some databases refuse? */
export const isStorable = json => !/(?<!\\)(?:\\\\)*\\u(?:0000|d[89a-f][0-9a-f]{2})/i.test(json);
/** The same value with U+FFFD in place of U+0000 and lone surrogates. */
export function storable(value) {
  if (isStorable(JSON.stringify(value) ?? "")) return value;
  const text = s => s.replaceAll("\0", "\ufffd").toWellFormed();
  const clean = v => typeof v === "string" ? text(v) : Array.isArray(v) ? v.map(clean) : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [text(k), clean(x)])) : v;
  return clean(value);
}

/** For development and tests: everything is lost when the process stops, and nothing is shared between processes. */
export function createMemoryStore({ now = Date.now } = {}) {
  const records = new Map(), counters = new Map();
  let order = 0;
  const key = (kind, id) => `${kind}\n${id}`;
  const live = k => { const r = records.get(k); if (r && r.expiresAt !== undefined && r.expiresAt <= now()) { records.delete(k); return; } return r; };
  const copy = r => ({ id: r.id, value: JSON.parse(r.json), version: r.version });
  const all = kind => [...records.keys()].filter(k => k.startsWith(`${kind}\n`)).map(live).filter(Boolean);
  const put = (kind, id, value, version, n, { group, at, expiresAt } = {}) => records.set(key(kind, id), { id, json: JSON.stringify(value), version, order: n, group, at, expiresAt });
  return {
    durable: false,
    async get(kind, id) { const r = live(key(kind, id)); return r ? { value: copy(r).value, version: r.version } : null; },
    async create(kind, id, value, options) { if (live(key(kind, id))) return false; put(kind, id, value, 1, ++order, options); return true; },
    async replace(kind, id, version, value, options) { const r = live(key(kind, id)); if (!r || r.version !== version) return false; put(kind, id, value, version + 1, r.order, options); return true; },
    async take(kind, id) { const r = live(key(kind, id)); records.delete(key(kind, id)); return r ? copy(r).value : null; },
    async list(kind, group, limit = 100) { return all(kind).filter(r => r.group === group).sort((a, b) => b.order - a.order).slice(0, limit).map(copy); },
    async due(kind, before, limit = 20) { return all(kind).filter(r => r.at !== undefined && r.at <= before).sort((a, b) => a.at - b.at).slice(0, limit).map(copy); },
    async count(name, windowMs) {
      const t = now(), c = counters.get(name);
      if (counters.size > 50_000) for (const [k, v] of counters) if (v.until <= t) counters.delete(k);
      if (!c || c.until <= t) { counters.set(name, { n: 1, until: t + windowMs }); return 1; }
      return ++c.n;
    },
  };
}

export const POSTGRES_SCHEMA = `
create table if not exists xac_records (
  kind text not null, id text not null, value jsonb not null, version integer not null default 1,
  grp text, due_at bigint, expires_at bigint, seq bigint generated always as identity, primary key (kind, id));
create index if not exists xac_records_grp on xac_records (kind, grp, seq desc) where grp is not null;
create index if not exists xac_records_due on xac_records (kind, due_at) where due_at is not null;
create index if not exists xac_records_expires on xac_records (expires_at) where expires_at is not null;
create table if not exists xac_counters (key text primary key, n integer not null, until bigint not null);
create index if not exists xac_counters_until on xac_counters (until);`;

/**
 * query(text, params) answers the rows, or an object with `rows`: pg, Neon, postgres.js (unsafe) and most drivers fit.
 * Run POSTGRES_SCHEMA once, with your migrations. Call prune() daily.
 */
export function createPostgresStore(query, { now = Date.now } = {}) {
  const run = async (text, params) => { const r = await query(text, params); return Array.isArray(r) ? r : r.rows; };
  const parse = v => typeof v === "string" ? JSON.parse(v) : v;
  const row = r => ({ id: r.id, value: parse(r.value), version: Number(r.version) });
  const num = v => v === undefined ? null : Math.floor(v);
  const alive = n => `(expires_at is null or expires_at > $${n})`;
  return {
    durable: true,
    async get(kind, id) { const [r] = await run(`select id, value, version from xac_records where kind = $1 and id = $2 and ${alive(3)}`, [kind, id, now()]); return r ? { value: parse(r.value), version: Number(r.version) } : null; },
    async create(kind, id, value, { group, at, expiresAt } = {}) {
      // An expired record that was not pruned yet gives its place up.
      const rows = await run(`insert into xac_records (kind, id, value, grp, due_at, expires_at) values ($1, $2, $3::jsonb, $4, $5, $6)
        on conflict (kind, id) do update set value = excluded.value, version = xac_records.version + 1, grp = excluded.grp, due_at = excluded.due_at, expires_at = excluded.expires_at
        where xac_records.expires_at <= $7 returning id`, [kind, id, JSON.stringify(storable(value)), group ?? null, num(at), num(expiresAt), now()]);
      return rows.length === 1;
    },
    async replace(kind, id, version, value, { group, at, expiresAt } = {}) {
      const rows = await run(`update xac_records set value = $4::jsonb, version = version + 1, grp = $5, due_at = $6, expires_at = $7
        where kind = $1 and id = $2 and version = $3 and ${alive(8)} returning id`, [kind, id, version, JSON.stringify(storable(value)), group ?? null, num(at), num(expiresAt), now()]);
      return rows.length === 1;
    },
    async take(kind, id) { const [r] = await run("delete from xac_records where kind = $1 and id = $2 returning value, expires_at", [kind, id]); return r && (r.expires_at === null || Number(r.expires_at) > now()) ? parse(r.value) : null; },
    async list(kind, group, limit = 100) { return (await run(`select id, value, version from xac_records where kind = $1 and grp = $2 and ${alive(3)} order by seq desc limit $4`, [kind, group, now(), limit])).map(row); },
    async due(kind, before, limit = 20) { return (await run(`select id, value, version from xac_records where kind = $1 and due_at <= $2 and ${alive(3)} order by due_at limit $4`, [kind, before, now(), limit])).map(row); },
    async count(key, windowMs) {
      const t = now();
      const [r] = await run(`insert into xac_counters (key, n, until) values ($1, 1, $2) on conflict (key) do update set
        n = case when xac_counters.until <= $3 then 1 else xac_counters.n + 1 end, until = case when xac_counters.until <= $3 then $2 else xac_counters.until end returning n`, [key, t + windowMs, t]);
      return Number(r.n);
    },
    async prune() { const t = now(); await run("delete from xac_records where expires_at <= $1", [t]); await run("delete from xac_counters where until <= $1", [t]); },
  };
}

/**
 * Checks the promises an adapter must keep, against a real database: `for (const problem of await checkStore(store)) ...`.
 * It writes records of kind "check" and leaves none.
 */
export async function checkStore(store) {
  const problems = [], id = `check-${Date.now()}-${Math.random().toString(36).slice(2)}`, kind = "check";
  const ok = (cond, what) => { if (!cond) problems.push(what); };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const value = { text: "ñ \u0001 \"x\"", n: 1.5, list: [null, true, { a: [] }] };
  const many = (n, fn) => Promise.all(Array.from({ length: n }, (_, i) => fn(i)));
  const wins = list => list.filter(v => v !== false && v !== null).length;

  ok(await store.get(kind, id) === null, "get: a record that does not exist is null");
  ok(wins(await many(12, () => store.create(kind, id, value, { group: id }))) === 1, "create: exactly one of several simultaneous calls creates the record");
  const r = await store.get(kind, id);
  ok(r && same(Object.keys(r.value).sort(), ["list", "n", "text"]) && r.value.text === value.text && same(r.value.list, value.list) && r.value.n === 1.5, "get: the value comes back as it was written");
  ok(wins(await many(12, i => store.replace(kind, id, r?.version, { i }, { group: id }))) === 1, "replace: exactly one of several simultaneous calls with the same version wins");
  ok(await store.replace(kind, id, r?.version, { late: true }) === false, "replace: an old version is refused");
  ok(typeof (await store.get(kind, id))?.value.i === "number", "replace: the winner's value stays");
  const after = await store.get(kind, id);
  ok(after && after.version !== undefined && after.version !== r?.version, "replace: the record has another version afterwards");
  ok((await store.get(kind, id))?.version === after?.version, "get: the version stays while nobody writes");
  ok(await store.replace(kind, `${id}-none`, 1, {}) === false, "replace: a record that does not exist is not created");
  ok(wins(await many(12, () => store.take(kind, id))) === 1, "take: exactly one of several simultaneous calls gets the value");
  ok(await store.get(kind, id) === null, "take: the record is gone");

  // Sites can write any character, and an error here would make the kit answer 500 or lose the outcome of an action.
  const odd = { text: "a\0b \ud800 c \udc00", "k\0": ["\0"] }, kept = async what => { const v = (await store.get(kind, `${id}-odd`))?.value.text; ok(typeof v === "string" && v.length === odd.text.length && v[0] === "a" && v[2] === "b" && v[6] === "c", `${what}: the rest of a text with U+0000 or a lone surrogate comes back`); };
  const tried = async (what, fn) => { try { ok(await fn() === true, `${what}: accepts U+0000 and lone surrogates`); await kept(what); } catch { ok(false, `${what}: accepts U+0000 and lone surrogates`); } };
  await tried("create", () => store.create(kind, `${id}-odd`, odd, { group: `${id}-odd` }));
  if (!await store.get(kind, `${id}-odd`)) await store.create(kind, `${id}-odd`, {}, { group: `${id}-odd` });
  const v = (await store.get(kind, `${id}-odd`))?.version;
  await tried("replace", () => store.replace(kind, `${id}-odd`, v, odd, { group: `${id}-odd` }));
  await store.take(kind, `${id}-odd`);

  const at = Date.now();
  ok(await store.create(kind, `${id}-old`, {}, { group: id, expiresAt: at - 1000 }) === true, "create: accepts a record that expired already");
  ok(await store.get(kind, `${id}-old`) === null && (await store.list(kind, id)).length === 0, "get and list: an expired record is not returned");
  ok(await store.create(kind, `${id}-old`, { again: 1 }, { group: id }) === true, "create: an expired id can be used again");
  await store.create(kind, `${id}-2`, { n: 2 }, { group: id, at: at - 5 });
  await store.create(kind, `${id}-3`, { n: 3 }, { group: `${id}-other`, at: at - 9 });
  await store.create(kind, `${id}-4`, { n: 4 }, { group: id, at: at + 3600_000 });
  ok(same((await store.list(kind, id)).map(x => x.id), [`${id}-4`, `${id}-2`, `${id}-old`]), "list: the records of that group only, newest first");
  ok((await store.list(kind, id, 1)).length === 1, "list: respects the limit");
  ok(same((await store.due(kind, at, 1000)).map(x => x.id).filter(x => x.startsWith(id)), [`${id}-3`, `${id}-2`]), "due: only what is due, oldest first");
  const two = await store.get(kind, `${id}-2`);
  await store.replace(kind, `${id}-2`, two?.version, { n: 2 }, { group: id });
  ok(!(await store.due(kind, at, 1000)).some(x => x.id === `${id}-2`), "replace: `at` is cleared when it is not given");
  for (const x of ["old", 2, 3, 4]) await store.take(kind, `${id}-${x}`);

  const counts = await many(12, () => store.count(id, 60_000));
  ok(same([...counts].sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => i + 1)), "count: simultaneous calls get different numbers, from 1");
  await store.count(`${id}-w`, 30); await new Promise(done => setTimeout(done, 60));
  ok(await store.count(`${id}-w`, 30) === 1, "count: starts again after its window");
  return problems;
}
