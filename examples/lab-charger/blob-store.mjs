// The five functions of the kit's store (site-kit/src/store.mjs) on object storage that can write on a condition: "only if
// nothing is there" and "only if it is still the version I read". Those two are decided by the storage, never by this code,
// so they hold between any number of instances.
//
// A bucket is { read, write, mark, remove, list }, see vercelBucket() below. Paths:
//   r/<kind>/<hash of the id>.json        a record: { kind, id, value, at, expiresAt, nonce }
//   due/<kind>/<time>-<hash of the id>    says where to look for a record whose `at` has come. Only a hint: the record decides
import { createHash, randomUUID } from "node:crypto";

const MINUTE = 60_000, DAY = 86400_000;
const hash = id => createHash("sha256").update(String(id)).digest("hex"), pad = t => String(Math.max(0, Math.trunc(t))).padStart(15, "0");
/** These live for minutes and there are many of them: they are looked at first when old records are deleted. */
const SHORT = ["jti", "signin", "refresh", "turn"];

export function createBlobStore(bucket, { now = Date.now } = {}) {
  const pathOf = (kind, id) => `r/${kind}/${hash(id)}.json`;
  const over = r => r.expiresAt !== undefined && r.expiresAt <= now();
  async function read(path) { const b = await bucket.read(path); return b && { ...JSON.parse(b.text), etag: b.etag }; }
  /** One conditional write. The nonce makes every version different, and tells a write whose answer was lost from one that lost. */
  async function write(kind, id, value, { at, expiresAt } = {}, etag) {
    const path = pathOf(kind, id), nonce = randomUUID();
    // The hint first: a record without one would never be found. A hint without its record is deleted when it is met.
    if (at !== undefined) await bucket.mark(`due/${kind}/${pad(at)}-${hash(id)}`);
    let failed;
    try { const tag = await bucket.write(path, JSON.stringify({ kind, id, value, at, expiresAt, nonce }), etag); if (tag) return tag; } catch (e) { failed = e; }
    const held = await read(path);
    if (held?.nonce === nonce) return held.etag;
    if (failed) throw failed;
    return false;
  }
  /** Deletes the hint of a version that was replaced, if the new one has another date. If that fails, sweep() does it. */
  const unmark = (kind, id, was, at) => was?.at !== undefined && was.at !== at ? bucket.remove(`due/${kind}/${pad(was.at)}-${hash(id)}`).catch(() => {}) : undefined;
  const store = {
    async get(kind, id) { const r = await read(pathOf(kind, id)); return r && !over(r) ? { value: r.value, version: r.etag } : null; },
    async create(kind, id, value, options) {
      if (await write(kind, id, value, options)) return true;
      const r = await read(pathOf(kind, id));
      // Something expired is in the way: it is replaced, by one caller only. If it went meanwhile, once more.
      if (r && !over(r)) return false;
      if (!await write(kind, id, value, options, r?.etag)) return false;
      await unmark(kind, id, r, options?.at); return true;
    },
    async replace(kind, id, version, value, options) {
      if (typeof version !== "string" || !version) return false;
      const r = await read(pathOf(kind, id)); if (!r || over(r) || r.etag !== version) return false;
      if (!await write(kind, id, value, options, version)) return false;
      await unmark(kind, id, r, options?.at); return true;
    },
    async take(kind, id) {
      const path = pathOf(kind, id), r = await read(path); if (!r || over(r)) return null;
      // Whoever writes the empty record has the value. Deleting it afterwards is only tidying up.
      const tag = await write(kind, id, null, { expiresAt: 0 }, r.etag); if (!tag) return null;
      await bucket.remove(path, tag).catch(() => {}); await unmark(kind, id, r);
      return r.value;
    },
    /** Deletes this version and no other: what was written meanwhile stays. true: it is gone because of this call. */
    async discard(kind, id, version) {
      const path = pathOf(kind, id), r = await read(path); if (!r || r.etag !== version || !await bucket.remove(path, version)) return false;
      await unmark(kind, id, r); return true;
    },
    async due(kind, before, limit = 20) {
      const found = [], seen = new Set(), last = pad(before); let cursor;
      do {
        const page = await bucket.list(`due/${kind}/`, cursor); cursor = page.cursor;
        for (const m of page.items) {
          const [time, name] = m.path.split("/").pop().split("-"); if (time > last) return found;
          const r = await read(`r/${kind}/${name}.json`);
          if (r && !over(r) && r.at !== undefined && pad(r.at) === time) { if (!seen.has(name)) { seen.add(name); found.push({ id: r.id, value: r.value, version: r.etag }); } }
          // Not one whose record may be on its way.
          else if (m.at < now() - 10 * MINUTE) await bucket.remove(m.path).catch(() => {});
          if (found.length >= limit) return found;
        }
      } while (cursor);
      return found;
    },
    /** How many records of a kind there are, up to a number. Expired ones count until sweep() deletes them. */
    async count(kind, most = 1000) { let n = 0, cursor; do { const p = await bucket.list(`r/${kind}/`, cursor); n += p.items.length; cursor = p.cursor; } while (cursor && n < most); return n; },
    /**
     * Deletes what expired, and what nobody wrote for `idle` milliseconds. It looks at no more than `most` records written over a
     * day ago, short-lived ones first and the others in any order, and stops when `until` comes: the next run goes on. Hints that
     * nobody asks for with due() go too, a day after their date: at most `most` of them are looked at.
     */
    async sweep({ most = 500, idle = 120 * DAY, until = Infinity } = {}) {
      const old = []; let cursor, pages = 0, gone = 0;
      do { const p = await bucket.list("r/", cursor); cursor = p.cursor; for (const x of p.items) if (x.at < now() - DAY) old.push({ ...x, order: SHORT.includes(x.path.split("/")[1]) ? 0 : 1 + Math.random() }); } while (cursor && ++pages < 20);
      for (const x of old.sort((a, b) => a.order - b.order).slice(0, most)) {
        if (now() >= until) break;
        const r = await read(x.path); if (!r || !(over(r) || x.at < now() - idle)) continue;
        // Only this version: if it was written again just now, it stays.
        if (await bucket.remove(x.path, r.etag).catch(() => false)) gone++;
      }
      let looked = 0; cursor = undefined; pages = 0;
      do {
        const p = await bucket.list("due/", cursor); cursor = p.cursor;
        for (const m of p.items) {
          const [, kind, last] = m.path.split("/"), [time, name] = last.split("-"); if (time > pad(now() - DAY) || m.at > now() - DAY) continue;
          if (now() >= until || ++looked > most) return gone;
          const r = await read(`r/${kind}/${name}.json`); if (!r || over(r) || r.at === undefined || pad(r.at) !== time) await bucket.remove(m.path).catch(() => {});
        }
      } while (cursor && ++pages < 20);
      return gone;
    },
  };
  return store;
}

/** A bucket on a private Vercel Blob store. blob: the module @vercel/blob. prefix: keeps environments apart. */
export function vercelBucket(blob, prefix) {
  const access = "private", at = p => `${prefix}/${p}`, signal = () => AbortSignal.timeout(15_000);
  // The copy of the CDN may be old: useCache: false reads the storage itself. What is over 1 KB comes compressed, with the etag
  // marked as weak (W/), and a write on the condition of that one never holds: the mark goes.
  const read = async path => {
    const r = await blob.get(at(path), { access, useCache: false, abortSignal: signal() });
    return r && r.statusCode === 200 ? { text: await new Response(r.stream).text(), etag: r.blob.etag.replace(/^W\//, "") } : null;
  };
  return {
    /** { text, etag } or null. */
    read,
    /** Writes if the version is still `etag`, or, without one, if nothing is there. Answers the new etag, or false if that did not hold. */
    async write(path, text, etag) {
      try { return (await blob.put(at(path), text, { access, contentType: "application/json", addRandomSuffix: false, cacheControlMaxAge: 60, abortSignal: signal(), ...(etag ? { ifMatch: etag, allowOverwrite: true } : { allowOverwrite: false }) })).etag; }
      // Which error it gives for a condition that did not hold is not the same in every case: what is there now decides.
      catch (e) { if (e instanceof blob.BlobPreconditionFailedError) return false; const held = await read(path); if (etag ? held?.etag !== etag : held) return false; throw e; }
    },
    /** Writes a path whose content means nothing. */
    async mark(path) { await blob.put(at(path), "1", { access, contentType: "text/plain", addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60, abortSignal: signal() }); },
    /** Deletes a path, or only that version of it. true if it did not fail. */
    async remove(path, etag) { try { await blob.del(at(path), { abortSignal: signal(), ...(etag ? { ifMatch: etag } : {}) }); return true; } catch (e) { if (e instanceof blob.BlobPreconditionFailedError || !await read(path)) return false; throw e; } },
    /** One page, in the order of the paths: { items: [{ path, at }], cursor }. */
    async list(start, cursor) { const r = await blob.list({ prefix: at(start), limit: 1000, cursor, abortSignal: signal() }); return { items: r.blobs.map(b => ({ path: b.pathname.slice(prefix.length + 1), at: new Date(b.uploadedAt).getTime() })), cursor: r.hasMore ? r.cursor : undefined }; },
  };
}
