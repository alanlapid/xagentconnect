// The provider says that a connection ended (proposal 0003): both kits over HTTP, and the vectors of the draft.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ActionRefused, createMemoryStore, createSiteKit } from "../src/index.mjs";
import { connectionId, createConnections } from "../src/connections.mjs";
import { createEvents } from "../src/events.mjs";
import { decodeJwt, newKey, sha256, signingKeys, signJwt as sign } from "../src/jose.mjs";
import { signJwt as signRing } from "../../provider-kit/src/jose.mjs";
import { createEndings, createGrants, REVOKED } from "../src/revocation.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { CLIENT, DAY, HOUR, ISSUER, MINUTE, SITE, sleep, world } from "./world.mjs";

/** With a private key, or with the key ring of the provider kit. */
const signJwt = (key, ...a) => key.kty ? sign(key, ...a) : signRing(key, ...a);
const draft = name => JSON.parse(readFileSync(new URL(`../../drafts/v0.2/${name}`, import.meta.url), "utf8")), BAD = [400, '{"err":"invalid_request"}'];

/** Both kits with the notices on, connected. w.ended: what the site's own code was told. */
async function both(t, { onEnded, provider = {}, site = {}, connect = true, ...more } = {}) {
  const told = [], w = await world({ provider: { revocationNotices: true, ...provider }, site: { revocationNotices: true, ...site }, siteMore: { onEnded: async x => { told.push(x); return onEnded?.(x, told.length); } }, ...more }); t.after(w.close); w.ended = told;
  w.sent = []; w.answers = []; w.fault = async (to, init, r) => { if (to === "/agent/events") { w.sent.push(decodeJwt(init.body).claims); w.answers.push(r); } };
  w.record = async (account = "me") => { const id = (await w.siteStore.get("account", sha256(account))).value.connection; return { id, ...await w.siteStore.get("connection", id) }; };
  w.end = () => w.provider.connections.end("a", w.id);
  w.state = async () => (await w.provider.connections.ended("a")).at(0);
  w.final = () => w.until(async () => { const s = await w.state(); if (!s || s.trying) { await sleep(40); if ((await w.state())?.trying === false) return; w.skip(HOUR); /* never while the first answer is on its way */ await w.provider.tick(); return; } return s; });
  /** A notice about the connection that the site has now, signed by the provider unless `key` says another. */
  w.notice = async (event = {}, change = {}, { key = w.keys.current(), typ = "secevent+jwt" } = {}) => { const c = await w.record(); return signJwt(key, typ, { iss: ISSUER, aud: CLIENT, sub: c.value.sub, iat: Math.floor(w.now() / 1000), jti: `${Math.random()}`, events: { [REVOKED]: { connection: c.value.ref, revocation_id: "rv-1", revoked_at: Math.floor(w.now() / 1000), approvals: [], ...event } }, ...change }); };
  w.give = async token => { const r = await w.ring(token); return [r.status, r.text]; };
  w.lend = async () => { const c = await w.record(); await w.siteStore.create("lent", c.id, { grant: c.value.grant, items: [{ operationId: "o", keepUntil: w.now() + DAY, value: "10:30" }] }, { expiresAt: w.now() + 5 * DAY }); return c; };
  w.act = async (order = "A-1", tool = "hold_order") => { const { id } = await w.provider.actions.propose({ ownerId: "a", connectionId: w.id, tool, args: { order_id: order }, instruction: `${tool} ${order}` }); await w.approve(id); return id; };
  if (connect) assert.equal((await w.connect()).back.status, 303);
  return w;
}

test("off unless asked for: nothing is announced, the connection has no reference, and a notice is refused", async t => {
  const w = await world({ provider: { revocationNotices: true }, site: { bell: true } }); t.after(w.close); await w.connect();
  const meta = async () => (await fetch(`${w.siteAt}/.well-known/agent-client/client.json`)).json(); assert.deepEqual((await meta()).agent_events_accepted, ["urn:agent-handle:event:task-updated"]);
  const c = (await w.siteStore.due("connection", Infinity, 5))[0].value; assert.equal(c.ref, undefined);
  const body = await w.mint("t", { events: { [REVOKED]: { connection: "x", revocation_id: "r", revoked_at: 1, approvals: [] } } }); assert.equal((await w.ring(body)).status, 400); assert.ok(await w.shop.connection("me"));
  const config = { origin: SITE, name: "Shop", keys: { keys: [newKey()] }, store: { ...createMemoryStore(), durable: true }, account: () => null };
  assert.throws(() => createSiteKit({ ...config, experimental: { revocationNotices: true } }), /onEnded/); assert.throws(() => createSiteKit({ ...config, onEnded() {} }), /onEnded/);
});

test("on: it says so, without a new version, and the owner's end is known at once: no connection, no lent data, signed answer", async t => {
  const w = await both(t), meta = await (await fetch(`${w.siteAt}/.well-known/agent-client/client.json`)).json();
  assert.deepEqual([meta.agent_events_url, meta.agent_events_accepted], [`${SITE}/agent/events`, [REVOKED]]); assert.equal((await w.shop.connection("me")).version, "0.1", "it works on a connection of 0.1");
  const c = await w.lend(); await w.act(); assert.equal(w.runs.length, 1);
  await w.end(); const s = await w.final();
  assert.equal(s.state, "already_executed"); assert.equal(await w.shop.connection("me"), null); assert.equal(await w.siteStore.get("lent", c.id), null); assert.equal(await w.siteStore.get("connection", c.id), null);
  assert.equal(w.ended.length, 1); assert.deepEqual({ ...w.ended[0], actions: w.ended[0].actions.map(x => x.status) }, { account: "me", handle: "ana@agents.test", issuer: ISSUER, sub: c.value.sub, actions: ["already_executed"] });
  const r = w.answers[0]; assert.equal(r.headers.get("content-type"), "application/agent-revocation-ack+jwt"); const { header, claims } = decodeJwt(r.text); assert.deepEqual(validate(draft("schemas/revocation-ack.schema.json"), { header, claims }), []);
  assert.deepEqual(validate(draft("schemas/revocation-notice.schema.json"), { header: decodeJwt(w.bells[0].body).header, claims: w.sent[0] }), []); await assert.rejects(w.shop.send("me", "Hello"), e => e.code === "not_connected"); assert.deepEqual(w.siteErrors, []);
});

test("nothing ran: stopped. The end of a connection that was suspended already is taken too", async t => {
  const w = await both(t); await w.end(); assert.equal((await w.final()).state, "stopped");
  await w.connect(); const c = await w.record(); await w.siteStore.replace("connection", c.id, c.version, { ...c.value, suspended: "ended" });
  assert.equal((await w.give(await w.notice()))[0], 200); assert.equal(await w.shop.connection("me"), null);
});

test("a notice that is forged, altered, stale, used, or for somebody else ends nothing, and every refusal is the same", async t => {
  const w = await both(t), s = Math.floor(w.now() / 1000), good = await w.notice(), c = await w.lend(), stranger = { ...newKey(), kid: w.keys.current().kid }, ref = c.value.ref;
  const bad = { "a stranger's key with the kid of the provider": await w.notice({}, {}, { key: stranger }), "a key that nobody knows": await w.notice({}, {}, { key: newKey() }), "a changed byte": good.replace(/.{8}$/, "AAAAAAAA"), "the claims of another": `${good.split(".")[0]}.${(await w.notice()).split(".")[1]}.${good.split(".")[2]}`,
    "no signature": `${Buffer.from(JSON.stringify({ typ: "secevent+jwt", alg: "none", kid: "x" })).toString("base64url")}.${good.split(".")[1]}.`, "91 s old": await w.notice({}, { iat: s - 95 }), "of the future": await w.notice({}, { iat: s + 60 }), "another site": await w.notice({}, { aud: "https://other.example/c" }), "two sites": await w.notice({}, { aud: [CLIENT, "https://other.example/c"] }),
    "another person": await w.notice({}, { sub: "somebody" }), "another provider": await w.notice({}, { iss: "https://other.example" }), "a connection of nobody": await w.notice({ connection: "nobody" }), "no connection": await w.notice({ connection: undefined }), "no revocation_id": await w.notice({ revocation_id: undefined }),
    "a call token": await w.notice({}, {}, { typ: "agent-call+jwt" }), "no jti": await w.notice({}, { jti: undefined }), "two events": await w.notice({}, { events: { [REVOKED]: { connection: ref, revocation_id: "r", approvals: [] }, x: {} } }), "51 actions": await w.notice({ approvals: Array.from({ length: 51 }, (_, i) => `a${i}`) }), "one action twice": await w.notice({ approvals: ["a", "a"] }), "no list": await w.notice({ approvals: undefined }), "not a token": "x" };
  for (const [name, body] of Object.entries(bad)) assert.deepEqual(await w.give(body), BAD, name);
  assert.equal((await w.ring(good, { "content-type": "application/json" })).status, 400);
  assert.ok(await w.shop.connection("me")); assert.ok(await w.siteStore.get("lent", c.id)); assert.equal(w.ended.length, 0); await w.act(); assert.equal(w.runs.length, 1);
  // The good one works once. Used again it says nothing, also not that the connection ended.
  assert.equal((await w.give(good))[0], 200); assert.deepEqual(await w.give(good), BAD); assert.equal(w.ended.length, 1);
  // And a notice opens nothing at the address for calls.
  const call = await fetch(`${w.siteAt}/mcp`, { method: "POST", headers: { authorization: `Bearer ${good}` }, body: "{}" }); assert.equal(call.status, 401);
});

test("the key of one connection's provider does nothing to the connection of another person", async t => {
  const w = await both(t); const mine = await w.record(), other = { ...mine.value, sub: "p-eva", ref: "ref-eva", account: "eva", grant: "g-eva" }, id = connectionId(ISSUER, "p-eva");
  await w.siteStore.create("connection", id, other); await w.siteStore.create("account", sha256("eva"), { connection: id });
  assert.deepEqual(await w.give(await w.notice({ connection: "ref-eva" })), BAD, "their connection with my sub"); assert.deepEqual(await w.give(await w.notice({}, { sub: "p-eva" })), BAD, "my connection with theirs");
  // An action of theirs that I name: for me it never arrived, and theirs is not touched.
  const key = sha256(JSON.stringify([ISSUER, "p-eva", "apr-eva"])); await w.siteStore.create("approval", key, { what: "w", result: {}, effect: "waiting", grant: "g-eva" });
  const [status, text] = await w.give(await w.notice({ approvals: ["apr-eva"] })); assert.equal(status, 200); assert.deepEqual(decodeJwt(text).claims.actions, [{ approval_id: "apr-eva", status: "stopped" }]);
  assert.equal((await w.siteStore.get("approval", key)).value.effect, "waiting"); assert.ok(await w.shop.connection("eva")); assert.equal(await w.shop.connection("me"), null); assert.doesNotMatch(JSON.stringify(decodeJwt(text).claims), /p-eva|g-eva|ref-eva/);
});

test("the person connected again before the notice arrived: the old connection ends, the new one works", async t => {
  const w = await both(t), old = await w.notice(), before = await w.record(); await w.connect(); const c = await w.lend(); assert.notEqual(c.value.ref, before.value.ref);
  const [status, text] = await w.give(old); assert.equal(status, 200); assert.equal(decodeJwt(text).claims.connection, before.value.ref);
  assert.ok(await w.shop.connection("me")); assert.ok(await w.siteStore.get("lent", c.id)); assert.equal(w.ended[0].reconnected, true); await w.act(); assert.equal(w.runs.length, 1);
});

test("a provider that gives one reference twice cannot end the new connection with the old notice", async t => {
  for (const between of [w => w.shop.disconnect("me"), () => {}]) { // after an end, and over a live connection
    const w = await both(t), old = await w.notice(), { ref } = (await w.record()).value, inner = w.store.create; let same = 0;
    w.store.create = async (kind, id, value, ...a) => inner(kind, id, kind === "code" && value.ref ? (same++, { ...value, ref }) : value, ...a);
    await between(w); await w.connect(); assert.equal(same, 1); assert.equal((await w.record()).value.ref, undefined, "it names the earlier one"); assert.equal((await w.give(old))[0], 200); assert.ok(await w.shop.connection("me")); await w.act(); assert.equal(w.runs.length, 1);
  }
});

test("an action under way: received, then what became of it. One that asks before its effect does not go on", async t => {
  let go; const gate = new Promise(done => { go = done; }), asked = [];
  const w = await both(t, { run: async ({ order_id }, context) => { if (order_id === "A-1") { await gate; const on = await context.stillConnected(); asked.push(on); return on ? "Held." : "whatever"; } if (order_id === "A-2") { await gate; return "Held."; } } });
  const acts = [w.act("A-1"), w.act("A-2")]; await w.until(() => w.runs.length === 2); await w.end(); await w.until(() => w.answers.length); assert.equal(decodeJwt(w.answers[0].text).claims.status, "received");
  assert.equal(await w.shop.connection("me"), null, "the connection ended all the same"); go(); await Promise.all(acts); const s = await w.final(); assert.deepEqual(asked, [false]); assert.equal(s.state, "already_executed");
  const last = decodeJwt(w.answers.at(-1).text).claims; assert.deepEqual(last.actions.map(x => x.status).sort(), ["already_executed", "stopped"]);
});

test("an action that waits for the person at the site: stopped, and it cannot be confirmed any more", async t => {
  const ids = [], w = await both(t, { run: async (args, { ran, approvalId }) => { ids.push(approvalId); ran({ status: "awaiting_confirmation", arguments: args, recipients: [] }); return "Confirm at the shop."; } });
  await w.act("A-1", "cancel_order"); await w.act("A-2", "cancel_order"); assert.equal(await w.shop.confirm("eva", ids[0]), false); assert.equal(await w.shop.confirm("me", "nothing"), false);
  assert.equal(await w.shop.confirm("me", ids[0]), true); assert.equal(await w.shop.confirm("me", ids[0]), false, "once");
  await w.end(); const s = await w.final(); assert.equal(s.state, "already_executed"); assert.equal(await w.shop.confirm("me", ids[1]), false);
  const said = Object.fromEntries(decodeJwt(w.answers.at(-1).text).claims.actions.map(x => [x.approval_id, x.status])); assert.deepEqual(said, { [ids[0]]: "already_executed", [ids[1]]: "stopped" });
  await w.connect(); assert.equal(await w.shop.confirm("me", ids[1]), false, "nor under a new connection");
});

test("confirming works with a provider without notices too", async t => {
  const ids = [], w = await world({ provider: {}, site: {}, run: async (args, { ran, approvalId }) => { ids.push(approvalId); ran({ status: "awaiting_confirmation" }); return "Confirm."; } }); t.after(w.close); await w.connect(); const { id } = await w.own(); await w.approve(id);
  w.skip(3 * DAY); assert.equal(await w.shop.confirm("me", ids[0]), true); assert.equal(await w.shop.confirm("me", ids[0]), false);
});

test("what nobody can tell is never called stopped: an action that failed half way, until settle()", async t => {
  const w = await both(t, { run: async (_, { approvalId }) => { if (approvalId) throw new Error("the line was cut"); } }); await w.act().catch(() => {}); await w.end(); await w.until(() => w.answers.length); assert.equal(decodeJwt(w.answers[0].text).claims.status, "received");
  w.skip(11 * MINUTE); const [u] = await w.shop.unsettled(); assert.ok(u); await w.shop.settle(u.id, "It had been held."); assert.equal((await w.final()).state, "already_executed");
  const x = await both(t, { run: async (args, { ran }) => { ran({ status: "done", arguments: args, recipients: [] }); throw new ActionRefused("No."); } }); await x.act(); await x.end(); await x.until(() => x.answers.length); assert.equal(decodeJwt(x.answers[0].text).claims.status, "received", "it said both");
});

test("a call that arrives after the end finds nothing to run, whichever of the two the store writes first", async t => {
  const w = await both(t); let hold; const inner = w.siteStore.create;
  // The notice comes between the check of the call token and the record of the action.
  w.siteStore.create = async (kind, ...a) => { const ok = await inner(kind, ...a); if (kind === "jti" && !hold) { hold = true; assert.equal((await w.give(await w.notice()))[0], 200); } return ok; };
  await w.act().catch(() => {}); assert.equal(hold, true); assert.equal(w.runs.length, 0); assert.equal(await w.shop.connection("me"), null);
});

test("your code failed, said no or took long: received, and it is called again until it is done", async t => {
  const w = await both(t, { onEnded: (_, n) => { if (n === 1) throw new Error("the queue is down"); if (n === 2) return false; } }); await w.end(); const s = await w.final();
  assert.equal(s.state, "stopped"); assert.equal(w.ended.length, 3); assert.deepEqual(w.answers.map(r => decodeJwt(r.text).claims.status), ["received", "received", "stopped"]); assert.deepEqual(w.siteErrors, ["onEnded: the queue is down"]);
  const again = w.sent.at(-1); const body = await signJwt(w.keys.current(), "secevent+jwt", { ...again, jti: "again", iat: Math.floor(w.now() / 1000) }); const r = await w.ring(body); assert.equal(decodeJwt(r.text).claims.status, "stopped"); assert.equal(w.ended.length, 3, "a final state stays");
});

test("the store fails half way: 503, and the repeat finishes what was begun", async t => {
  const w = await both(t), c = await w.lend(), inner = w.siteStore.replace; let broken = true;
  w.siteStore.replace = async (kind, ...a) => { if (broken && kind === "lent") throw new Error("the database went away"); return inner(kind, ...a); };
  const again = decodeJwt(await w.notice()).claims; const r = await w.ring(await w.notice()); assert.equal(r.status, 503); assert.ok(Number(r.after) > 0); assert.equal(w.ended.length, 0); broken = false;
  assert.equal((await w.ring(await signJwt(w.keys.current(), "secevent+jwt", { ...again, jti: "n" }))).status, 200); assert.equal(await w.siteStore.get("lent", c.id), null); assert.equal(w.ended.length, 1);
});

test("the site was down for most of the day: an action that ran before the end is still said to have run", async t => {
  const w = await both(t); await w.act(); w.skip(23 * HOUR); let down = true; const seen = w.fault; w.fault = async (to, init, r) => { if (to === "/agent/events" && down) return { status: 502, headers: new Headers(), text: "" }; return seen(to, init, r); };
  // The answers of the site are lost, and it had already acted on the first notice.
  await w.end(); await sleep(30); w.skip(22 * HOUR); down = false; await w.provider.tick(); assert.equal((await w.final()).state, "already_executed"); assert.equal(w.ended.length, 1);
});

test("a notice that comes days after the end: what the site may have deleted is received, never stopped", async t => {
  for (const event of [w => ({ revoked_at: Math.floor(w.now() / 1000) - 4 * 86400 }), () => ({ revoked_at: undefined })]) {
    let id; const w = await both(t, { run: (args, c) => { id = c.approvalId; c.ran({ arguments: args, recipients: [] }); } }); await w.act(); assert.ok(id); w.skip(4 * DAY);
    const r = await w.ring(await w.notice({ approvals: [id], ...event(w) })), { status, actions } = decodeJwt(r.text).claims; assert.deepEqual([status, actions], ["received", [{ approval_id: id, status: "received" }]]);
    assert.equal(await w.shop.connection("me"), null, "it ended all the same"); await w.connect(); const late = decodeJwt((await w.ring(await w.notice({ approvals: [], ...event(w) }))).text).claims; assert.deepEqual([late.status, late.actions], ["stopped", []], "nothing asked, nothing running");
  }
});

test("an action that ran and was left open by a failure is not said to have stopped once its record is gone", async t => {
  let id; const w = await both(t, { run: (args, c) => { id = c.approvalId; c.ran({ arguments: args, recipients: [] }); } }), inner = w.siteStore.replace; let broken = true; w.siteStore.replace = async (kind, ...a) => { if (broken && kind === "grant" && id) throw new Error("the database went away"); return inner(kind, ...a); };
  await w.act(); assert.ok(id); broken = false; w.skip(4 * DAY); const r = decodeJwt((await w.ring(await w.notice())).text).claims; assert.deepEqual([r.status, r.actions], ["received", []]); assert.deepEqual(w.ended.map(x => x.actions), [[{ approvalId: id, status: "received" }]]);
});

test("a site that ended the connection itself answers a notice about it, and forgets it after some days", async t => {
  const w = await both(t), one = await w.notice(), two = decodeJwt(await w.notice()).claims; await w.shop.disconnect("me"); assert.equal((await w.give(one))[0], 200); w.skip(3 * DAY);
  assert.deepEqual(await w.give(await signJwt(w.keys.current(), "secevent+jwt", { ...two, iat: Math.floor(w.now() / 1000) })), BAD);
});

/** What the Disconnect button of the site sends. */
const press = w => fetch(`${w.siteAt}/agent/disconnect`, { method: "POST", redirect: "manual", headers: { origin: SITE, "x-account": "me", "content-type": "application/x-www-form-urlencoded" } });

test("the site's own Disconnect button tells the site's code, once, though the provider sends no notice", async t => {
  const w = await both(t), c = await w.lend(); assert.equal((await press(w)).status, 303);
  assert.deepEqual(w.ended, [{ account: "me", handle: "ana@agents.test", issuer: ISSUER, sub: c.value.sub, by: "site", actions: [] }]); assert.equal(await w.siteStore.get("lent", c.id), null);
  await sleep(40); assert.equal(w.sent.length, 0, "0003, section 5"); w.skip(HOUR); await w.shop.tick(); await w.provider.tick(); await press(w); assert.equal(w.ended.length, 1); assert.deepEqual(w.siteErrors, []);
});

test("the button: an action that waits for the person is stopped and named, and a late notice does not tell twice", async t => {
  const w = await both(t), late = await w.notice(), c = await w.record(), key = sha256(JSON.stringify([ISSUER, c.value.sub, "a-1"]));
  const { grant } = c.value, grants = createGrants({ store: w.siteStore, now: w.now }); await grants.enter(c.value, key, "a-1"); await w.siteStore.create("approval", key, { what: null, result: {}, effect: "waiting", grant });
  await press(w); assert.deepEqual(w.ended.map(x => x.actions), [[{ approvalId: "a-1", status: "stopped" }]]); assert.equal((await w.siteStore.get("approval", key)).value.effect, "not_done");
  assert.equal((await w.give(late))[0], 200); assert.equal(w.ended.length, 1);
});

test("the button: your code failed or said no: the person is disconnected all the same, and it is called again until it is done", async t => {
  const w = await both(t, { onEnded: (_, n) => { if (n === 1) throw new Error("the queue is down"); if (n === 2) return false; } });
  assert.equal((await press(w)).status, 303); assert.equal(await w.shop.connection("me"), null); assert.equal(w.ended.length, 1); await w.shop.tick(); assert.equal(w.ended.length, 1, "not before a minute");
  w.skip(61_000); await Promise.all([w.shop.tick(), w.shop.tick()]); assert.equal(w.ended.length, 2, "two processes that look at once tell once"); w.skip(HOUR); await w.shop.tick(); assert.equal(w.ended.length, 3); w.skip(HOUR); await w.shop.tick(); assert.equal(w.ended.length, 3);
  assert.ok(w.ended.every(x => x.by === "site")); assert.deepEqual(w.siteErrors, ["onEnded: the queue is down"]);
});

test("the button: also for a provider that sends no notices, and with the provider out of reach", async t => {
  const w = await both(t, { provider: { revocationNotices: false } }); assert.equal((await w.record()).value.ref, undefined); w.siteFetch = async u => { if (u.pathname === "/revoke") throw new Error("no line"); };
  const r = await press(w); assert.equal(r.status, 200); assert.match(await r.text(), /has not confirmed yet/); assert.equal(w.ended.length, 1); assert.equal(w.ended[0].by, "site"); w.skip(HOUR); await w.shop.tick(); assert.equal(w.ended.length, 1);
});

test("the button: connected again before your code took it: it hears that the account has a newer connection, and that one stays", async t => {
  const w = await both(t, { onEnded: (_, n) => n > 1 }); await press(w); await w.connect(); w.skip(61_000); await w.shop.tick(); assert.deepEqual(w.ended.map(x => x.reconnected), [undefined, true]); assert.ok(await w.shop.connection("me"));
});

test("notices without end from one connection are told to wait, and the bell and the end do not use up each other", async t => {
  const w = await both(t, { provider: { bell: true }, site: { bell: true } }), one = decodeJwt(await w.notice()).claims, send = async n => w.ring(await signJwt(w.keys.current(), "secevent+jwt", { ...one, jti: `n-${n}` }));
  for (let n = 0; n < 61; n++) await w.ring(await w.mint("t")); assert.equal((await w.ring(await w.mint("t"))).status, 503); assert.equal((await send(0)).status, 200);
  let last; for (let n = 1; n < 70; n++) last = await send(n); assert.equal(last.status, 503);
});

test("the vectors of 0003 for a site", async () => {
  const { given, cases } = draft("vectors/revocation-cases.json"), { provider, site, sub } = given, key = { ...newKey(), kid: "k" };
  const setup = async (at, onEnded = () => {}) => {
    const now = () => at * 1000, store = createMemoryStore({ now }), grants = createGrants({ store, now }), connections = createConnections({ store, now, ended: grants.end }), trust = { keysFor: async held => held.value.pinned };
    const endings = createEndings({ store, connections, grants, now, clientId: site.client_id, signingKey: key, onEnded, onError: e => { throw e; } });
    for (const [i, x] of given.connections.entries()) await connections.link({ iss: x.iss, sub: x.sub, ref: x.connection, grant: `g${i}`, account: x.sub, handle: "h", pinned: signingKeys(provider.keys), refreshedAt: now(), scopes: [], maintainAt: now() });
    return { now, store, grants, connections, endings, events: createEvents({ store, connections, trust, now, clientId: site.client_id, bell: false, endings }) };
  };
  let seen = 0;
  for (const c of cases) {
    if (c.kind === "notice") {
      seen++; const { token, used_jti, now } = c.input, w = await setup(now); if (used_jti.length) assert.ok(await w.events("application/secevent+jwt", token), c.name);
      const event = await w.events("application/secevent+jwt", token); assert.equal(!!event, c.expected.accepted, c.name); if (!event) continue;
      const ack = decodeJwt(await w.endings.answer(event)).claims; assert.equal(ack.connection, c.expected.ends, c.name);
      for (const x of given.connections) assert.equal((await w.connections.get(connectionId(x.iss, x.sub)))?.value.ref === x.connection, x.live && x.connection !== c.expected.ends, `${c.name}: ${x.connection}`);
    }
    if (c.kind === "status") {
      seen++; const t = Math.floor(Date.now() / 1000), w = await setup(t), id = connectionId(provider.issuer, sub), { value } = await w.connections.get(id), effects = { taken: "done", waiting_for_confirmation: "waiting", prevented: "not_done" };
      const put = async (a, effect) => { const k = sha256(JSON.stringify([provider.issuer, sub, a])); await w.grants.enter(value, k, a); await w.store.create("approval", k, { what: "x", grant: value.grant, ...(effects[effect] ? { result: {}, effect: effects[effect] } : {}) }); };
      for (const a of c.input.actions) if (!a.effect.startsWith("no_record")) await put(a.approval_id, a.effect); if (c.input.other_work === "running") await put("other", "running");
      const ack = decodeJwt(await w.endings.answer({ held: { id, value }, notice: { jti: "j", revocationId: "r", revokedAt: t - (c.input.actions.some(a => a.effect === "no_record_any_more") ? 4 * 86400 : 0), approvals: c.input.actions.map(a => a.approval_id) } })).claims; assert.deepEqual({ status: ack.status, actions: ack.actions }, c.expected, c.name);
    }
  }
  assert.equal(seen, 34);
});

test("an end that overlaps a reconnect leaves the new connection linked", async () => {
  const inner = createMemoryStore(), id = connectionId("https://p.test", "s1");
  const value = grant => ({ iss: "https://p.test", sub: "s1", account: "me", grant, maintainAt: Date.now() + DAY });
  let again;
  const store = { ...inner, get: async (kind, key) => { const found = await inner.get(kind, key); if (kind === "account" && again) { const run = again; again = undefined; await run(); return inner.get(kind, key); } return found; } };
  const connections = createConnections({ store, now: Date.now });
  await connections.link(value("g1"));
  again = () => connections.link(value("g2")); // the person connects again while the old connection is being forgotten
  await connections.forget({ id, value: value("g1") });
  assert.equal((await connections.ofAccount("me"))?.value.grant, "g2");
});
