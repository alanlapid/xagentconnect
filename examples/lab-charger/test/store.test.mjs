import test from "node:test";
import assert from "node:assert/strict";
import { checkStore } from "../../../site-kit/src/index.mjs";
import { createBlobStore, vercelBucket } from "../blob-store.mjs";
import { memoryBucket } from "./bucket.mjs";

const DAY = 86400_000, won = list => list.filter(v => v !== false && v !== null).length;

test("it keeps every promise of the kit's store", async () => { assert.deepEqual(await checkStore(createBlobStore(memoryBucket())), []); });

test("two instances share one bucket: of many calls at once, exactly one wins, round after round", async () => {
  const bucket = memoryBucket(), stores = [createBlobStore(bucket), createBlobStore(bucket)], many = fn => Promise.all(Array.from({ length: 16 }, (_, i) => fn(stores[i % 2], i)));
  for (let n = 0; n < 15; n++) {
    const id = `x${n}`; assert.equal(won(await many((s, i) => s.create("k", id, { i }))), 1);
    const { version } = await stores[0].get("k", id); assert.equal(won(await many((s, i) => s.replace("k", id, version, { i }))), 1); assert.equal(await stores[1].replace("k", id, version, {}), false);
    assert.equal(won(await many(s => s.take("k", id))), 1); assert.equal(await stores[1].get("k", id), null);
  }
});

test("an expired record is replaced by one caller only, and the same value again is another version", async () => {
  let t = 1e12; const s = createBlobStore(memoryBucket({ now: () => t }), { now: () => t }); await s.create("k", "a", 1, { expiresAt: t + 10 }); t += 10;
  assert.equal(await s.take("k", "a"), null); assert.equal(won(await Promise.all(Array.from({ length: 12 }, () => s.create("k", "a", 1)))), 1);
  const one = await s.get("k", "a"); assert.equal(await s.replace("k", "a", one.version, 1), true); assert.notEqual((await s.get("k", "a")).version, one.version); assert.equal(await s.replace("k", "a", one.version, 1), false);
});

test("a write whose answer was lost is known to have been made", async () => {
  const bucket = memoryBucket(), s = createBlobStore(bucket); bucket.lose = () => true;
  assert.equal(await s.create("k", "a", 1), true); assert.equal(await s.replace("k", "a", (await s.get("k", "a")).version, 2), true); assert.equal(await s.create("k", "a", 3), false); assert.equal(await s.take("k", "a"), 2);
});

test("a write that failed is an error, never an answer", async () => { const bucket = memoryBucket(); bucket.write = async () => { throw new Error("down"); }; await assert.rejects(createBlobStore(bucket).create("k", "a", 1), /down/); });

test("due: by date, once each, over several pages; old hints go, and one whose record may be on its way stays", async () => {
  let t = 1e12; const bucket = memoryBucket({ now: () => t }), s = createBlobStore(bucket, { now: () => t });
  for (const n of [5, 1, 4, 2, 3, 9]) await s.create("k", `r${n}`, n, { at: t + n }); assert.deepEqual((await s.due("k", t + 5)).map(x => x.value), [1, 2, 3, 4, 5]); assert.deepEqual((await s.due("k", t + 9, 2)).map(x => x.id), ["r1", "r2"]);
  const r = await s.get("k", "r1"); await s.replace("k", "r1", r.version, "later", { at: t + 7 }); await s.take("k", "r2"); assert.deepEqual((await s.due("k", t + 9)).map(x => x.value), [3, 4, 5, "later", 9]);
  for (const n of ["1", "2"]) await bucket.mark(`due/k/${String(t).padStart(15, "0")}-${n.repeat(64)}`); await s.due("k", t + 9); // of a write that stopped half way
  assert.equal([...bucket.files.keys()].filter(p => p.startsWith("due/")).length, 7); t += 11 * 60_000; await s.due("k", t); assert.equal([...bucket.files.keys()].filter(p => p.startsWith("due/")).length, 5);
});

test("a hint goes with the version that it was for, and sweep takes those that nobody asks for", async () => {
  let t = 1e12; const bucket = memoryBucket({ now: () => t }), s = createBlobStore(bucket, { now: () => t }), hints = () => [...bucket.files.keys()].filter(p => p.startsWith("due/")).length, again = async o => s.replace("approval", "a", (await s.get("approval", "a")).version, 1, o);
  await s.create("approval", "a", 1, { at: t + 5 }); await again({ at: t + 5 }); assert.equal(hints(), 1); await again({ at: t + 9 }); assert.equal(hints(), 1); assert.equal((await s.due("approval", t + 9)).length, 1); await again({ expiresAt: t + 9 * DAY }); assert.equal(hints(), 0);
  await s.create("approval", "b", 1, { at: t + 5 }); await s.take("approval", "b"); assert.equal(hints(), 0); await s.create("approval", "c", 1, { at: t + 5, expiresAt: t + 6 }); t += 6; await s.create("approval", "c", 1); assert.equal(hints(), 0);
  await s.create("approval", "kept", 1, { at: t + 5 }); await bucket.mark(`due/approval/${String(t).padStart(15, "0")}-${"0".repeat(64)}`); t += DAY / 2; await s.sweep(); assert.equal(hints(), 2); t += DAY; await s.sweep(); assert.equal(hints(), 1); assert.equal((await s.due("approval", t)).length, 1);
});

test("sweep deletes what expired over a day ago and what nobody touched for long, and nothing else", async () => {
  let t = 1e12; const bucket = memoryBucket({ now: () => t }), s = createBlobStore(bucket, { now: () => t });
  for (let n = 0; n < 5; n++) await s.create("jti", `j${n}`, {}, { expiresAt: t + 1000 }); await s.create("k", "old", 1); await s.create("k", "long", 1, { expiresAt: t + 500 * DAY }); t += DAY / 2; assert.equal(await s.sweep(), 0);
  t += DAY; assert.equal(await s.sweep({ most: 2 }), 2); assert.equal(await s.sweep(), 3); assert.equal((await s.get("k", "old")).value, 1); assert.equal(await s.count("k"), 2);
  t += 121 * DAY; await s.replace("k", "long", (await s.get("k", "long")).version, 2, { expiresAt: t + DAY }); assert.equal(await s.sweep(), 1); assert.equal((await s.get("k", "long")).value, 2);
});

test("the real client is asked for conditions, and never for a cached copy", async () => {
  class Failed extends Error {} const asked = [];
  const blob = { BlobPreconditionFailedError: Failed, put: async (path, text, o) => { asked.push(["put", path, o]); if (o.ifMatch === "old") throw new Failed(); if (o.ifMatch === "gone") throw new Error("The specified key does not exist."); return { etag: "new" }; }, get: async (path, o) => { asked.push(["get", path, o]); return null; }, del: async (path, o) => { asked.push(["del", path, o]); }, list: async o => { asked.push(["list", o.prefix, o]); return { blobs: [{ pathname: "preview/r/k/a.json", uploadedAt: new Date(5) }], hasMore: false }; } };
  const b = vercelBucket(blob, "preview"); assert.equal(await b.write("p", "x"), "new"); assert.equal(await b.write("p", "x", "old"), false); assert.equal(await b.read("p"), null); await b.remove("p", "e"); assert.deepEqual(await b.list("r/"), { items: [{ path: "r/k/a.json", at: 5 }], cursor: undefined });
  assert.ok(asked.every(([, path, o]) => path.startsWith("preview/") && (o.access === "private" || !("access" in o)))); const [first, second, read, del] = asked.map(x => x[2]);
  assert.equal(first.allowOverwrite, false); assert.equal(first.ifMatch, undefined); assert.equal(second.ifMatch, "old"); assert.equal(read.useCache, false); assert.equal(del.ifMatch, "e");
  // As the real one answers when the file went meanwhile: another kind of error, and it still means that the condition did not hold.
  assert.equal(await b.write("p", "x", "gone"), false); blob.get = async () => ({ statusCode: 200, stream: new Response("text").body, blob: { etag: 'W/"tag"' } }); assert.deepEqual(await b.read("p"), { text: "text", etag: '"tag"' });
  blob.get = async () => null; blob.put = async () => { throw new Error("down"); }; await assert.rejects(b.write("p", "x"), /down/);
});
