// The site ends a connection and the provider does not answer: it ends here at once, and the kit asks until it is confirmed.
import test from "node:test";
import assert from "node:assert/strict";
import { DAY, HANDLE, HOUR, ISSUER, MINUTE, SITE, world } from "./world.mjs";

/** w.down: how the provider answers /revoke, or null for as it is. w.asked: the tokens that it was asked to end. */
async function owing(t, down = () => { throw new Error("no line"); }, more = {}) {
  const w = await world({ provider: {}, site: {}, ...more }); t.after(w.close); Object.assign(w, { down, asked: [] });
  w.siteFetch = async (u, init) => { if (u.pathname !== "/revoke") return; w.asked.push(new URLSearchParams(init.body).get("token")); return w.down?.(); };
  w.press = (headers = {}) => fetch(`${w.siteAt}/agent/disconnect`, { method: "POST", redirect: "manual", headers: { origin: SITE, "x-account": "me", "content-type": "application/x-www-form-urlencoded", ...headers } });
  w.owed = async () => (await w.siteStore.due("revoke", Number.MAX_SAFE_INTEGER, 10)).map(x => x.value); w.grants = () => w.provider.connections.list("a");
  await w.connect(); return w;
}
const answers = (status, headers = {}) => () => ({ status, headers: new Headers(headers), text: "" });

test("the provider is out of reach: the person is told, nothing is used, and the end arrives when it is back", async t => {
  const w = await owing(t), token = (await w.siteStore.due("connection", Number.MAX_SAFE_INTEGER, 1))[0].value.refresh, r = await w.press(), html = await r.text();
  assert.equal(r.status, 200); assert.match(html, /Your provider has not confirmed yet/); assert.ok(html.includes(HANDLE) && html.includes(new URL(ISSUER).host)); assert.match(html, /We keep telling it/); assert.match(html, /<a href="\/">Continue/); assert.ok(!html.includes(token));
  assert.equal(await w.shop.connection("me"), null); await assert.rejects(w.shop.send("me", "Hello"), e => e.code === "not_connected"); assert.equal((await w.grants()).length, 1, "it still stands at the provider");
  const { id } = await w.own(); await w.approve(id); assert.equal(w.runs.length, 0, "and nothing runs here for it");
  const [owed] = await w.owed(); assert.deepEqual(Object.keys(owed).sort(), ["endpoints", "grant", "iss", "refresh", "since", "tries", "until"], "no account and no name");
  const before = w.asked.length; await w.shop.tick(); assert.equal(w.asked.length, before, "not before a minute"); w.skip(MINUTE + 1000); await w.shop.tick(); assert.equal(w.asked.length, before + 1); await w.shop.tick(); assert.equal(w.asked.length, before + 1, "and then later");
  w.down = null; w.skip(2 * MINUTE); await w.shop.tick(); assert.equal((await w.grants()).length, 0); assert.deepEqual(await w.owed(), []); const n = w.asked.length; w.skip(DAY); await w.shop.tick(); assert.equal(w.asked.length, n);
  assert.deepEqual(w.toProvider.filter(x => x.method), []);
});

test("confirmed at once: no page, nothing kept", async t => {
  const w = await owing(t, null), r = await w.press(); assert.equal(r.status, 303); assert.equal(r.headers.get("location"), "/"); assert.deepEqual(await w.owed(), []); assert.equal((await w.grants()).length, 0); assert.equal((await w.press()).status, 303, "nothing to end");
  assert.equal((await w.press({ origin: "https://evil.example" })).status, 403);
});

test("a refusal is not a confirmation, Retry-After is kept, and it stops when the token is over", async t => {
  const w = await owing(t, answers(400)); assert.deepEqual(await w.shop.disconnect("me"), { revoked: false }); assert.equal((await w.owed()).length, 1);
  w.down = answers(503, { "retry-after": "7200" }); w.skip(MINUTE + 1); await w.shop.tick(); let n = w.asked.length; w.skip(HOUR); await w.shop.tick(); assert.equal(w.asked.length, n); w.skip(HOUR + MINUTE); await w.shop.tick(); assert.equal(w.asked.length, n + 1);
  w.down = answers(503); for (let d = 0; d < 100; d++) { w.skip(DAY); await w.shop.tick(); } assert.deepEqual(await w.owed(), []); assert.ok(w.asked.length < 110, `${w.asked.length}`); n = w.asked.length; w.skip(DAY); await w.shop.tick(); assert.equal(w.asked.length, n);
});

test("connected again meanwhile: the new connection is not touched", async t => {
  const w = await owing(t); await w.press(); assert.equal((await w.owed()).length, 1); await w.connect(); assert.deepEqual(await w.owed(), [], "the provider ended the earlier grant itself (6.5)");
  w.down = null; const n = w.asked.length; w.skip(HOUR); await w.shop.tick(); assert.equal(w.asked.length, n); assert.equal((await w.grants()).length, 1); assert.ok(await w.shop.connection("me")); await w.shop.send("me", "Hello");
});

test("the process stops between the end here and the request: it is asked all the same", async t => {
  const w = await owing(t, () => new Promise(() => {})); w.shop.disconnect("me"); await w.until(() => w.asked.length); assert.equal(await w.shop.connection("me"), null); assert.equal((await w.owed()).length, 1);
  w.down = null; w.skip(MINUTE + 1000); await w.shop.tick(); assert.equal((await w.grants()).length, 0); assert.deepEqual(await w.owed(), []);
});

test("two processes that look at once ask once", async t => {
  const w = await owing(t); await w.press(); w.skip(MINUTE + 1000); const n = w.asked.length; await Promise.all([w.shop.tick(), w.shop.tick(), w.shop.tick()]); assert.equal(w.asked.length, n + 1);
});

test("disconnected while the tokens were being renewed: the new token is the one that is ended later", async t => {
  const w = await owing(t), first = (await w.siteStore.due("connection", Number.MAX_SAFE_INTEGER, 1))[0].value.refresh; const asked = w.siteFetch; let once;
  w.siteFetch = async (u, init) => { if (u.pathname === "/token" && !once) { once = w.shop.disconnect("me"); await once; } return asked(u, init); };
  w.skip(8 * DAY); await w.shop.tick(); assert.ok(once); const [owed] = await w.owed(); assert.notEqual(owed.refresh, first); w.down = null; w.skip(MINUTE * 2); await w.shop.tick(); assert.equal((await w.grants()).length, 0);
});

test("the notice of the provider settles what the site still owed", async t => {
  const w = await owing(t, undefined, { provider: { revocationNotices: true }, site: { revocationNotices: true }, siteMore: { onEnded() {} } }); await w.press(); assert.equal((await w.owed()).length, 1);
  await w.provider.connections.end("a", w.id); await w.until(async () => (await w.owed()).length === 0); await w.until(async () => (await w.provider.connections.ended("a"))[0]?.state === "stopped");
});

test("Disconnect pressed while the connection is being made is still owed to the provider", async t => {
  let during;
  const w = await world({ provider: {}, site: {}, store: s => ({ ...s, get: async (kind, id) => { if (kind === "revoke" && during) { const run = during; during = undefined; await run(); } return s.get(kind, id); } }) }); t.after(w.close);
  w.siteFetch = async u => { if (u.pathname === "/revoke") throw new Error("no line"); };
  during = () => w.shop.disconnect("me");
  await w.connect();
  assert.equal(await w.shop.connection("me"), null); assert.equal((await w.siteStore.due("revoke", Number.MAX_SAFE_INTEGER, 10)).length, 1);
});
