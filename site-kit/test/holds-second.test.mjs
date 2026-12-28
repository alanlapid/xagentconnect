// Proposal 0010: what a second review found. What a site counts and this provider cannot compare holds nothing, and one
// site that never answers holds up nobody else.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { rulesFile } from "../src/index.mjs";
import { newKey, publicPart, signJwt } from "../src/jose.mjs";
import { readNotice } from "../../provider-kit/src/hold-notice.mjs";
import { CLIENT, DAY, ISSUER, sleep } from "./world.mjs";
import { CONDUCT, EXIT, file, hostile, PACE } from "./hostile.mjs";
import * as shops from "../../provider-kit/test/starts-world.mjs";

const old = () => file([PACE, CONDUCT], {}, { valid_from: new Date(Date.now() - 200 * DAY).toISOString() });
const callsOf = async w => (await w.store.list("sent", "a", 50)).map(r => r.value).filter(v => v.tool === "hold_order").map(v => ({ kind: "call", id: v.id, s256: v.bodies[0] }));
const told = async (w, notice) => { w.say([await w.notice({ rule: "pace", ...notice })]); await w.peek(); return (await w.holds())[0]; };

test("calls from before the connection were never made, however long ago the site says that it was", async t => {
  for (const days of [1, 40, 61, 150]) { const w = await hostile({ rules: old() }); t.after(w.close); const from = w.s() - days * 86400, h = await told(w, { facts: { from, to: from + 60 }, evidence: [{ kind: "call", id: "x", s256: "A".repeat(43) }] }); assert.deepEqual([h.state, h.inForce], ["against_the_rules", false], `${days} days`); }
});

test("calls from a time that is not on record any more hold nothing, and nobody is called a liar for them", async t => {
  const w = await hostile({ rules: old() }); t.after(w.close); const from = w.s() + 60; for (let i = 0; i < 62; i++) await w.read(DAY); await w.connect(); // another grant of the same connection
 
  const h = await told(w, { facts: { from, to: from + 60 }, evidence: [{ kind: "call", id: "x", s256: "A".repeat(43) }] }); assert.deepEqual([h.state, h.inForce], ["unchecked", false]); assert.match((await w.go("/connections/holds")).html, /a time that is not on record here/); assert.equal(await w.can("hold_order"), "sent");
});

test("a kit that was just updated does not call an honest site a liar, and the first calls after it count as always", async t => {
  const w = await hostile(); t.after(w.close); w.takesAll = true; const s = w.s(); for (let i = 0; i < 3; i++) await w.can("hold_order"); const evidence = await callsOf(w);
  for (const r of await w.store.list("sent", "a", 50)) await w.store.take("sent", r.id); // as if they had left before there was this record
  w.skip(1000); assert.equal((await told(w, { facts: { from: s, to: w.s() }, evidence })).state, "unchecked");
  w.skip(20 * 60_000); const from = w.s(); for (let i = 0; i < 3; i++) await w.can("hold_order"); w.skip(1000); const now = (await callsOf(w)).filter(e => !evidence.some(x => x.id === e.id)); assert.equal(now.length, 3);
  assert.equal((await told(w, { facts: { from, to: w.s() }, evidence: now })).inForce, true, "and these it can compare");
});

test("the difference of the clocks adds nothing to the window of a rule", () => {
  const key = newKey(), base = Math.floor(Date.now() / 1000) - 1000, fast = { ...PACE, window_seconds: 60 }, doc = JSON.parse(file([fast], {}, { valid_from: new Date((base - 86400) * 1000).toISOString() })), s256 = "A".repeat(43);
  const judged = (at, { from = base, window = 60, kind = "rate", marks = [] } = {}) => { const rule = { ...fast, kind, window_seconds: window }, calls = at.map((x, i) => ({ id: `c${i}`, tool: "hold_order", mark: marks[i] ?? "m", first: x * 1000, last: x * 1000, bodies: [s256] }));
    const jws = signJwt(key, "agent-hold+jwt", { iss: CLIENT, aud: ISSUER, sub: "s", iat: base + 900, jti: "j", case_id: `c-${"x".repeat(24)}`, rule: { id: "pace", rules_version: 1, s256 }, scope: "tools", tools: ["hold_order"], facts: { kind, limit: 2, count: 3, window_seconds: window, from, to: from + Math.min(window, 60) }, evidence: [{ kind: "call", id: "c1", s256 }], decided_by: "rule", confirmed: false, until: base + 1900, appeal_url: doc.appeal_url, exit_url: EXIT });
    return readNotice(jws, { clientId: CLIENT, issuer: ISSUER, sub: "s", keys: [publicPart(key)], rules: { doc: { ...doc, rules: [rule] } }, now: (base + 950) * 1000, sent: { calls, since: 0, began: 0 } }); };
  assert.equal(judged([base, base + 20, base + 40]).state, "shown"); assert.equal(judged([base + 100, base + 120, base + 140]).state, "shown", "the same, with a clock that is 100 seconds off");
  for (const step of [40, 61, 90]) assert.equal(judged([base, base + step, base + 2 * step]).why, "calls", `one each ${step} seconds`);
  assert.equal(judged([base, base + 20, base + 40], { kind: "repeat", marks: ["a", "a", "b"] }).why, "calls"); assert.equal(judged([base, base + 20, base + 40], { kind: "repeat" }).state, "shown");
});

test("sites that never answer, with many connections, hold up neither the repeats of another site nor its first call", async () => {
  const { world, SHOP, CLINIC, MINUTE } = shops, w = world(), a = await w.connect(), b = await w.connect({ site: CLINIC }), net = w.config.fetch; let release, hangs = false, open = 0, most = 0; const gate = new Promise(d => { release = d; });
  w.restart({ fetch: async (url, init) => { if (hangs && url.startsWith(SHOP) && url.endsWith("/mcp")) { most = Math.max(most, ++open); await gate; open--; } return net(url, init); } }); hangs = true;
  const { grantId } = (await w.store.get("connection", a.id)).value; for (let i = 0; i < 300; i++) await w.store.create("job", `slow${i}`, { type: "tools", connection: a.id, grantId, attempt: 1 }, { at: 1 });
  const stop = w.provider.start({ every: 5 }), clinic = w.sites[CLINIC]; try {
    await sleep(200); const p = await w.provider.actions.propose({ ownerId: "a", connectionId: b.id, tool: "send_note", args: { text: "Hi." }, instruction: "say hi" }); clinic.mute = true; await w.approve(p.id); clinic.mute = false; w.skip(3 * MINUTE);
    for (let i = 0; i < 200 && (await w.provider.actions.get("a", p.id)).status !== "sent"; i++) await sleep(10); assert.equal((await w.provider.actions.get("a", p.id)).status, "sent"); assert.ok(most <= 5, `${most} at once at the slow site`);
    assert.equal((await w.store.due("job", Number.MAX_SAFE_INTEGER, 1000)).filter(j => j.id.startsWith("slow")).length, 300, "its work waits, and none of it is lost");
  } finally { release(); stop(); }
});

test("messages from before the update are in the export after keepMarks, however much another site writes later", async () => {
  const { world, CLINIC, DAY: D } = shops, w = world(), a = await w.connect(), b = await w.connect({ site: CLINIC }), put = (c, id, text) => w.store.create("task", id, { connection: c.id, ownerId: "a", thread: "t", host: "x.example", clientId: shops.clientOf(CLINIC), at: w.now(), until: w.now() + 14 * D, text, replies: [] }, { group: "a", expiresAt: w.now() + 44 * D });
  await put(b, "clinic", "Your result is ready."); await w.provider.connections.keepMarks("a"); await w.provider.connections.keepMarks("a"); w.skip(1000); for (let i = 0; i < 10_000; i++) await put(a, `x${i}`, "Hi.");
  assert.equal((await w.provider.exportOwner("a")).messages.filter(m => m.message === "Your result is ready.").length, 1);
});

test("a rule that seems to name somebody stops the website kit, and the texts say so", () => {
  assert.throws(() => rulesFile({ origin: "https://shop.example", draft: { rules: [{ ...PACE, text: "Node.js courses only." }], exit_tools: [], exit_url: EXIT } }), /rule pace: text names an address or a host.*Write it in other words/s);
  const read = p => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8"); if (existsSync(new URL("../../CHANGELOG.md", import.meta.url))) /* the kit download has none */ assert.match(read("CHANGELOG.md"), /website kit does not start with such a sentence/); assert.match(read("site-kit/README.md"), /does not start/);
});
