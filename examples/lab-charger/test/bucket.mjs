// A bucket in memory with the rules of the real one: a write without an etag needs an empty place, one with an etag needs that
// version, and each answer takes a while, so that calls made together do meet.
import { createHash } from "node:crypto";
export function memoryBucket({ now = Date.now, slow = 3 } = {}) {
  const files = new Map(), wait = () => new Promise(done => setTimeout(done, Math.random() * slow)), b = { files, writes: 0, lose: null };
  const put = (path, text) => { const etag = `"${createHash("md5").update(text).digest("hex")}"`; files.set(path, { text, etag, at: now() }); b.writes++; return etag; };
  return Object.assign(b, {
    async read(path) { await wait(); const f = files.get(path); await wait(); return f ? { text: f.text, etag: f.etag } : null; },
    async write(path, text, etag) { await wait(); const f = files.get(path); if (etag ? f?.etag !== etag : f) return false; const tag = put(path, text); await wait(); if (b.lose?.(path)) throw new Error("the answer was lost"); return tag; },
    async mark(path) { await wait(); put(path, "1"); },
    async remove(path, etag) { await wait(); const f = files.get(path); if (etag && f?.etag !== etag) return false; return files.delete(path); },
    async list(start, cursor) { await wait(); const all = [...files].filter(([p]) => p.startsWith(start)).sort(([a], [z]) => a < z ? -1 : 1), from = Number(cursor ?? 0), next = from + 3; return { items: all.slice(from, next).map(([path, f]) => ({ path, at: f.at })), cursor: next < all.length ? String(next) : undefined }; },
  });
}
/** The same bucket, counting: n has how often each function ran. */
export function counting(bucket) { const n = { read: 0, write: 0, mark: 0, remove: 0, list: 0 }; return { ...bucket, ...Object.fromEntries(Object.keys(n).map(k => [k, (...a) => { n[k]++; return bucket[k](...a); }])), n, all: () => Object.values(n).reduce((x, y) => x + y) }; }
