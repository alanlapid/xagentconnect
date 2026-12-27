// Where the kit keeps connections, sign-ins under way, used call tokens and approved calls. Five functions, a part of
// those of the provider starter kit with the same meaning, so a store written for that kit works here too.
//
//   get(kind, id)                              { value, version } or null. Never an expired record.
//   create(kind, id, value, options)           true if it was created, false if the id exists. ATOMIC.
//   replace(kind, id, version, value, options) true if the record still had that version. ATOMIC compare and swap.
//   take(kind, id)                             reads and deletes: the value, or null. ATOMIC: one caller gets it.
//   due(kind, before, limit)                   [{ id, value, version }] whose `at` is <= before, oldest first.
//
// A version is opaque: the kit only hands back the one that get() or due() gave, and never works out the next one. A
// number, an ETag or a random text all do. It must be another one after every write.
//
// options: { at, expiresAt }, both optional, in milliseconds. replace() sets both again. A value is plain JSON.
// All instances of your site must share the store: it is what makes a call token and an approval work once (8.3).
// It holds access and refresh tokens. Protect it like your sessions.

/** For development and tests: everything is lost when the process stops, and nothing is shared between processes. */
export function createMemoryStore({ now = Date.now } = {}) {
  const records = new Map(), key = (kind, id) => `${kind}\n${id}`;
  let writes = 0;
  const live = k => { const r = records.get(k); if (r && r.expiresAt !== undefined && r.expiresAt <= now()) { records.delete(k); return; } return r; };
  const put = (kind, id, value, version, { at, expiresAt } = {}) => {
    if (++writes % 1000 === 0) for (const k of [...records.keys()]) live(k);
    records.set(key(kind, id), { kind, id, json: JSON.stringify(value), version, at, expiresAt });
  };
  const copy = r => ({ id: r.id, value: JSON.parse(r.json), version: r.version });
  return {
    durable: false,
    async get(kind, id) { const r = live(key(kind, id)); return r ? { value: copy(r).value, version: r.version } : null; },
    async create(kind, id, value, options) { if (live(key(kind, id))) return false; put(kind, id, value, 1, options); return true; },
    async replace(kind, id, version, value, options) { const r = live(key(kind, id)); if (!r || r.version !== version) return false; put(kind, id, value, version + 1, options); return true; },
    async take(kind, id) { const r = live(key(kind, id)); records.delete(key(kind, id)); return r ? copy(r).value : null; },
    async due(kind, before, limit = 20) { return [...records.keys()].map(live).filter(r => r?.kind === kind && r.at !== undefined && r.at <= before).sort((a, b) => a.at - b.at).slice(0, limit).map(copy); },
  };
}

/** Checks the promises of an adapter against a real database. Answers what is wrong; [] means nothing was found. */
export async function checkStore(store) {
  const problems = [], kind = "check", id = `check-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const ok = (cond, what) => { if (!cond) problems.push(what); };
  const winners = async fn => (await Promise.all(Array.from({ length: 12 }, (_, i) => fn(i)))).filter(v => v !== false && v !== null).length;
  ok(await store.get(kind, id) === null, "get: a record that does not exist is null");
  ok(await winners(() => store.create(kind, id, { text: "ñ", list: [null, 1.5] })) === 1, "create: exactly one of several simultaneous calls creates the record");
  const r = await store.get(kind, id);
  ok(r?.value.text === "ñ" && r.value.list?.[0] === null && r.value.list?.[1] === 1.5, "get: the value comes back as it was written");
  ok(await winners(i => store.replace(kind, id, r?.version, { i })) === 1, "replace: exactly one of several simultaneous calls with the same version wins");
  ok(await store.replace(kind, id, r?.version, {}) === false, "replace: an old version is refused");
  const after = await store.get(kind, id);
  ok(after && after.version !== undefined && after.version !== r?.version, "replace: the record has another version afterwards");
  ok((await store.get(kind, id))?.version === after?.version, "get: the version stays while nobody writes");
  ok(await winners(() => store.take(kind, id)) === 1, "take: exactly one of several simultaneous calls gets the value");
  ok(await store.get(kind, id) === null, "take: the record is gone");
  const t = Date.now();
  await store.create(kind, id, {}, { expiresAt: t - 1000 });
  ok(await store.get(kind, id) === null, "get: an expired record is not returned");
  ok(await store.create(kind, id, {}, { at: t - 5 }) === true, "create: an expired id can be used again");
  ok((await store.due(kind, t, 1000)).some(x => x.id === id), "due: finds a record whose time has come");
  ok(!(await store.due(kind, t - 1000, 1000)).some(x => x.id === id), "due: leaves out what is not due yet");
  const again = await store.get(kind, id);
  await store.replace(kind, id, again?.version, {}, { expiresAt: t - 1 });
  ok(await store.get(kind, id) === null, "replace: a record can be made to expire at once");
  await store.take(kind, id);
  return problems;
}
