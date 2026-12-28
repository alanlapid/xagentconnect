// Cases of the modules of 0.2 that need more than one person, more than one site or time that passes: both kits over HTTP.
import http from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { ActionRefused, createMemoryStore, createSiteKit, rulesFile } from "../src/index.mjs";
import { newKey, publicPart, sha256, signJwt } from "../src/jose.mjs";
import { signJwt as providerSign } from "../../provider-kit/src/jose.mjs";
import { startRestaurant, ORIGIN as TABLE } from "../../examples/fair-field/restaurant.mjs";
import { startDev } from "../../provider-kit/dev/server.mjs";
import { browser, freePort, unescape } from "../../provider-kit/test/person.mjs";
import { CLIENT, DAY, HANDLE, HOUR, ISSUER, proposal, SITE, sleep, world } from "./world.mjs";
import { CONDUCT, PACE, staff } from "./hostile.mjs";
import { claimsOf, paper } from "./case-world.mjs";

const EXIT = `${SITE}/orders`, rules = (list, exit_tools = ["cancel_order"]) => rulesFile({ origin: SITE, draft: { rules: list, exit_tools, exit_url: EXIT } });
const HOLDS = "com.xagentconnect/holds", HOLD = "com.xagentconnect/hold", RECEIPT = "com.xagentconnect/receipt";
const open = async (t, options) => { const w = await world(options); t.after(w.close); return w; };
/** The answers of the site to the calls of actions, as they came. */
const answers = w => { const list = [], before = w.fault; w.fault = async (to, init, r) => { r = await before?.(to, init, r) ?? r; if (to === "/mcp" && JSON.parse(init.body).method === "tools/call") list.push(r); return r; }; return list; };

test("a site that gives receipts sends none to a provider that does not ask (0004, 8)", async t => {
  for (const asks of [false, true]) {
    const w = await open(t, { site: { receipts: true }, run: (args, { ran }) => { ran?.({ arguments: args, recipients: [] }); return "On hold."; }, provider: asks ? { receipts: true } : {} }), got = answers(w); await w.connect();
    const { id } = await w.own(); await w.approve(id); assert.equal((await w.provider.actions.get("a", id)).status, "sent"); assert.equal(got.length, 1);
    assert.equal(typeof got[0].json.result._meta?.[RECEIPT], asks ? "string" : "undefined", "the same site, asked and not asked"); assert.equal(got[0].text.includes("receipt"), asks); assert.deepEqual(w.siteErrors, []);
  }
});

test("a request of an agent is no call token at a site, whatever else it says (0005, 12)", async t => {
  const w = await open(t, { provider: {}, site: {} }); await w.connect(); const sub = await w.sub(), url = `${SITE}/mcp`; let n = 0;
  const send = async typ => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "hold_order", arguments: { order_id: "A-1" }, _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }), s = Math.floor(w.now() / 1000);
    const token = await providerSign(w.keys.current(), typ, { iss: ISSUER, aud: CLIENT, sub, iat: s, exp: s + 60, jti: `j-${++n}`, htm: "POST", htu: url, body_sha256: sha256(body), approval_id: `a-${n}` });
    return (await fetch(`${w.siteAt}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call", "mcp-name": "hold_order", authorization: `Bearer ${token}` }, body })).status;
  };
  assert.equal(await send("agent-proposal-request+jwt"), 401); assert.equal(w.runs.length, 0); assert.equal(await send("agent-call+jwt"), 200, "with the right typ, the rest is right"); assert.equal(w.runs.length, 1); assert.equal(await send("secevent+jwt"), 401);
});

test("nothing rings when the owner reads, ignores, refuses or declines, or when something expires; a reply does (0009, 2)", async t => {
  const w = await open(t); await w.connect(); await w.allow(); const rings = async () => { await w.provider.tick(); await sleep(20); await w.provider.tick(); return w.bells.length; };
  const arrived = () => w.until(async () => { const x = await w.waiting(); return x.length && x; });
  const message = async () => (await w.shop.send("me", "Your order is ready.")).id, look = id => w.go(`/connections/messages/${id}`);
  const read = await message(); assert.equal((await look(read)).status, 200); await w.go("/connections/"); assert.equal(await rings(), 0, "read");
  await message(); w.skip(HOUR / 2); assert.equal(await rings(), 0, "ignored");
  await w.raw(proposal()); const [p] = await arrived(); assert.equal((await w.go(`/connections/proposals/${p.id}`)).status, 200); await w.refuse(p.id); assert.equal((await w.waiting()).length, 0); assert.equal(await rings(), 0, "refused");
  const asked = await w.shop.ask("me", { category: "delivery", subject: "order-1", summary: "When are you at home?" }), [q] = await w.until(async () => { const x = await w.provider.asks.list("a"); return x.length && x; }); assert.ok(asked.id); assert.equal((await w.go(`/connections/asks/${q.id}/decline`, { form: { csrf: w.fields((await w.go(`/connections/asks/${q.id}`)).html).csrf } })).status, 303); assert.equal(await rings(), 0, "declined");
  await w.raw(proposal()); assert.equal((await arrived()).length, 1);
  const last = await message(); await w.reply(last); assert.equal(await rings(), 1, "and a reply rings, so the bell works"); w.skip(40 * DAY); for (let i = 0; i < 3; i++) await rings(); assert.equal((await w.waiting()).length, 0); assert.equal(w.bells.length, 1, "expired");
});

/** A second person of the same provider, connected at the same time. */
async function andZoe(w) {
  const s = await w.start("zoe-account", "zoe@agents.test"), page = await w.go(s.headers.get("location"), { session: "zoe" }), done = await w.go("/connections/consent", { session: "zoe", form: w.signed(page.html) });
  await fetch(`${w.siteAt}/agent/callback${new URL(done.location).search}`, { redirect: "manual", headers: { cookie: s.headers.get("set-cookie").split(";")[0], "x-account": "zoe-account" } }); w.skip(1100); await w.provider.tick();
  return (await w.provider.connections.list("z"))[0].id;
}
const PEOPLE = [{ id: "1", ownerId: "a", handle: HANDLE, discoverable: true }, { id: "2", ownerId: "z", handle: "zoe@agents.test", discoverable: true }];
const people = { byHandle: async h => PEOPLE.find(x => x.handle === h) ?? null, byId: async id => PEOPLE.find(x => x.id === id) ?? null, ofOwner: async o => PEOPLE.filter(x => x.ownerId === o) };
const actAs = async (w, ownerId, connectionId, tool, order, session = "one") => { const { id } = await w.provider.actions.propose({ ownerId, connectionId, tool, args: { order_id: order }, instruction: `${tool} ${order}` }), path = `/connections/proposals/${id}`; await w.go(path, { session, form: w.signed((await w.go(path, { session })).html) }); return (await w.provider.actions.get(ownerId, id)).status; };

test("a hold of one person does not touch another person of the same provider, both connected (0010, 16)", async t => {
  const w = await open(t, { provider: { field: true }, site: { field: true }, siteMore: { field: { rules: [rules([PACE])], staff: () => null } }, providerMore: { agents: people } }); await w.connect(); const zoe = await andZoe(w); assert.equal((await w.provider.connections.list("a")).length, 1); assert.notEqual(zoe, w.id);
  for (const [n, want] of [[1, "sent"], [2, "sent"], [3, "site_error"]]) assert.equal(await actAs(w, "a", w.id, "hold_order", `A-${n}`), want);
  assert.equal((await w.provider.holds.list("a"))[0].inForce, true); await assert.rejects(actAs(w, "a", w.id, "hold_order", "A-4"), /holds this action/);
  const lists = []; w.fault = (to, init, r) => { if (to === "/mcp" && JSON.parse(init.body).method === "tools/list") lists.push(r.json.result._meta?.[HOLDS]); return r; };
  assert.equal(await actAs(w, "z", zoe, "hold_order", "Z-1", "zoe"), "sent"); assert.equal(await actAs(w, "z", zoe, "hold_order", "Z-2", "zoe"), "sent", "with a count of her own"); assert.ok(lists.length > 0 && lists.every(x => x === undefined), "and her list says nothing of the hold");
  assert.deepEqual(await w.provider.holds.list("z"), []); assert.doesNotMatch((await w.go("/connections/holds", { session: "zoe" })).html, /It holds hold_order/); assert.equal((await w.provider.holds.list("a")).length, 1);
});

test("a hold at one site does not follow the person to another, which is not told (0010, 17)", async t => {
  const OTHER = "https://books.example", store = createMemoryStore(), runs = []; let w, clock = () => Date.now(), other; const said = [];
  const kit = createSiteKit({ origin: OTHER, name: "Books", keys: { keys: [newKey()] }, store: { ...store, durable: true }, now: () => clock(), account: q => q.headers["x-account"] ?? null, experimental: { field: true }, field: { rules: [rulesFile({ origin: OTHER, draft: { rules: [PACE], exit_tools: ["cancel_order"], exit_url: `${OTHER}/orders` } })], staff: () => null },
    fetch: async (url, init = {}) => { const r = await w.provider.fetch(new Request(url, { method: init.method, headers: init.headers, body: init.body }), { ip: "192.0.2.9" }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ } return { status: r.status, headers: r.headers, text, json, size: text.length }; },
    actions: ["hold_order", "cancel_order"].map(name => ({ name, description: `Does ${name}.`, inputSchema: { type: "object", properties: { order_id: { type: "string" } }, required: ["order_id"], additionalProperties: false }, run: args => { runs.push([name, args]); return "Done."; } })) });
  const server = http.createServer((q, a) => kit.node(q, a, () => { a.writeHead(404); a.end(); })); await new Promise(done => server.listen(0, "127.0.0.1", done)); t.after(() => { server.closeAllConnections(); server.close(); }); const at = `http://127.0.0.1:${server.address().port}`;
  const net = async (url, init = {}) => { const u = new URL(url), to = { [SITE]: w.siteAt, [OTHER]: at }[u.origin], r = await fetch(to + u.pathname, { method: init.method, headers: init.headers, body: init.body, redirect: "manual" }), text = await r.text(); let json; try { json = JSON.parse(text); } catch { /* not JSON */ }
    if (u.origin === OTHER) said.push(`${u.pathname} ${init.body ?? ""} ${JSON.stringify(init.headers ?? {})}`); return { status: r.status, headers: r.headers, text, json, size: text.length }; };
  w = await open(t, { provider: { field: true }, site: { field: true }, siteMore: { field: { rules: [rules([PACE])], staff: () => null } }, providerMore: { fetch: net } }); clock = w.now; await w.connect();
  const s = await fetch(`${at}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin: OTHER, "x-account": "me", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle: HANDLE }) }), page = await w.go(s.headers.get("location")), done = await w.go("/connections/consent", { form: w.signed(page.html) });
  await fetch(`${at}/agent/callback${new URL(done.location).search}`, { redirect: "manual", headers: { cookie: s.headers.get("set-cookie").split(";")[0], "x-account": "me" } }); w.skip(1100); await w.provider.tick();
  const books = (await w.provider.connections.list("a")).find(c => c.id !== w.id).id; for (const n of [1, 2, 3]) await actAs(w, "a", w.id, "hold_order", `A-${n}`);
  const [h] = await w.provider.holds.list("a"); assert.deepEqual([h.connectionId, h.inForce], [w.id, true]); const before = said.length; w.skip(HOUR + 5000); for (let i = 0; i < 3; i++) await w.provider.tick();
  assert.equal(await actAs(w, "a", books, "hold_order", "B-1"), "sent"); assert.equal(await actAs(w, "a", books, "cancel_order", "B-1"), "sent"); assert.equal(runs.length, 2);
  assert.equal((await w.provider.holds.list("a")).length, 1); for (const text of said) for (const secret of [h.caseId, "shop.example", HOLD, "agent-hold"]) assert.ok(!text.includes(secret), `the other site saw ${secret}`);
  assert.ok(said.length > before);
});

test("during a hold a way out for something of somebody else is refused as always, and never as a hold (0010, 4)", async t => {
  const w = await open(t, { provider: { field: true }, site: { field: true }, run: args => { if (args.order_id === "THEIRS") throw new ActionRefused("There is no such order of yours."); }, siteMore: { field: { rules: [rules([PACE])], staff: () => null } } }), got = answers(w); await w.connect();
  for (const n of [1, 2, 3]) await actAs(w, "a", w.id, "hold_order", `A-${n}`); assert.equal(got.at(-1).json.result._meta[HOLD] !== undefined, true, "it is held");
  assert.equal(await actAs(w, "a", w.id, "cancel_order", "A-1"), "sent"); const mine = got.at(-1); assert.deepEqual([mine.status, mine.json.result.isError ?? false, mine.json.result._meta?.[HOLD]], [200, false, undefined]);
  assert.equal(await actAs(w, "a", w.id, "cancel_order", "THEIRS"), "site_error"); const theirs = got.at(-1); assert.deepEqual([theirs.status, theirs.json.result.isError, theirs.json.result._meta?.[HOLD]], [200, true, undefined]); assert.match(theirs.text, /no such order of yours/);
});

test("during a hold the page for leaving works for a person without any agent (0010, 3)", { timeout: 60_000 }, async t => {
  const port = await freePort(), provider = await startDev({ port: 0, shopPort: port, experimental: { field: true }, sites: { [TABLE]: `http://localhost:${port}` } }); t.after(() => provider.close());
  const site = await startRestaurant({ port, providers: { "https://provider.test": provider.browserOrigin } }), me = browser(); t.after(() => site.close());
  await me.submit(await me.go(`${provider.browserOrigin}/account/setup`), { change: { code: provider.code } }); await me.go(`${site.browserOrigin}/`); const consent = await me.go(`${site.browserOrigin}/agent/connect`, { form: { handle: "you@provider.test" } }); await me.submit(consent);
  const act = async (tool, args) => { let ask, value; for (let n = 0; n < 200 && !value; n++) { ask = await me.go(`${provider.browserOrigin}/ask`); value = new RegExp(`value="([^"]+ ${tool})"`).exec(ask.text)?.[1]; if (!value) await sleep(30); } return me.submit(await me.submit(ask, { change: { instruction: "Do it", tool: unescape(value), args: JSON.stringify(args) } })); };
  for (const day of ["2027-03-01", "2027-03-02", "2027-03-03"]) await act("book_table", { day }); for (let n = 0; n < 100 && !(await provider.provider.holds.list("owner")).length; n++) await sleep(30);
  assert.equal((await provider.provider.holds.list("owner"))[0].inForce, true); assert.equal(site.bookings.size, 2);
  // The connection is gone too: what is left is the person, signed in at the site as anybody.
  await provider.provider.connections.end("owner", (await provider.provider.connections.list("owner"))[0].id);
  const list = await me.go(`${site.browserOrigin}/bookings`); assert.equal(list.status, 200); assert.match(list.text, /R-1.*R-2/s); await me.submit(list, { form: "/bookings" }); assert.equal(site.bookings.size, 1); assert.doesNotMatch((await me.go(`${site.browserOrigin}/bookings`)).text, /<p>R-1,/);
});

test("a move that a rule of the site stops, one that the owner refused and one that is off get the same answers (0010, 19)", async t => {
  const shape = r => { const v = structuredClone(r.result.task ?? r.result); v.id = v.metadata.agent_reply_until = ""; for (const m of v.history ?? []) m.messageId = ""; return v; };
  const w = await open(t, { provider: { playbook: true, bell: true, field: true }, site: { playbook: true, bell: true, field: true }, siteMore: { field: { rules: [rules([{ ...CONDUCT, tools: ["hold_order", "cancel_order"] }], [])], staff: q => q.headers["x-staff"] ?? null } } }); await w.connect(); await w.allow();
  const move = async () => { const sent = await w.raw(proposal()), outcome = await w.until(() => w.outcome(sent)); return { sent, outcome, later: async () => { w.skip(31_000); return shape(await w.rpc("GetTask", { id: sent.result.task.id })); } }; };
  const seen = [], outcomes = [], before = () => w.toSite.filter(p => p === "/mcp" || p === "/agent/events").length;
  const refused = await move(); outcomes.push(refused.outcome); const [p] = await w.until(async () => { const x = await w.waiting(); return x.length && x; }); await w.refuse(p.id); seen.push([shape(refused.sent), await refused.later()]);
  await w.shop.field.hold(staff("marta"), { account: "me", rule: CONDUCT.id, from: w.now() }); await actAs(w, "a", w.id, "hold_order", "A-9"); assert.equal((await w.provider.holds.list("a"))[0].inForce, true);
  const n = before(), held = await move(); outcomes.push(held.outcome); const [stopped] = await w.until(async () => { const x = await w.waiting(); return x.length && x; }), page = `/connections/proposals/${stopped.id}`; assert.doesNotMatch((await w.go(page)).html, /data-passkey/, "the hold leaves nothing to approve"); await w.go(page, { form: { decision: "approve", option: "a", assertion: "{}" } }); assert.equal(w.runs.length, 0); seen.push([shape(held.sent), await held.later()]);
  await w.provider.playbook.stop("a", w.id, { move: "propose", category: "orders" });
  const gone = await move(); outcomes.push(gone.outcome); seen.push([shape(gone.sent), await gone.later()]);
  assert.deepEqual(outcomes, ["prepared", "prepared", "off"]); for (const x of seen) assert.deepEqual(x, seen[0]); assert.equal(before(), n, "and asked the site nothing because of them");
});

test("31 days after a hold ended the arbiter has nothing of its case (0010, 41)", async () => {
  const p = paper(), clock = { ms: 0 }, court = p.court({ clock }), file = p.bySite([p.call("c-1")]); await court.take(file); await court.take(p.byProvider([p.call("c-1")])); const [k] = court.list(); assert.ok(k); assert.ok(court.look(k));
  await court.decide("judge", k, { outcome: "lifted", reason: "Too few facts." });
  clock.ms = p.n.until * 1000 - p.now + 29 * DAY; assert.deepEqual(court.list(), [k], "29 days after"); clock.ms += 2 * DAY; assert.deepEqual(court.list(), []); assert.throws(() => court.look(k)); assert.throws(() => court.decided(k));
});

test("a key withdrawn as stolen after a message: the message stays, and its proof is not usable in a case (0011, 14)", async t => {
  const stolen = newKey(), next = newKey(), w = await open(t, { provider: { messageProofs: true }, site: { messageProofs: "sign" }, siteMore: { keys: { keys: [stolen] } } }); await w.connect();
  const { id } = await w.shop.send("me", "Your order is ready."), path = `/connections/messages/${id}`; assert.match((await w.go(path)).html, /Your order is ready/); const proof = JSON.parse((await w.go(`${path}/proof`)).html);
  assert.ok(proof.jws ?? proof.proof, Object.keys(proof).join()); const jws = proof.jws ?? proof.proof, c = claimsOf(jws);
  w.fault = (to, init, r) => to === "/agent/jwks.json" ? { ...r, text: JSON.stringify({ keys: [publicPart(next)] }), json: { keys: [publicPart(next)] } } : r; w.skip(DAY); await w.provider.tick();
  assert.match((await w.go(path)).html, /Your order is ready/, "the message is still there"); assert.equal((await w.provider.connections.list("a")).length, 1);
  // The same message in the file of a case: with the key it shows something against the site, and without it nothing.
  const s = Math.floor(Date.now() / 1000), at = { from: s - 100, to: s - 100 };
  for (const [withdrawn, want] of [[false, ["third_party", "signed"]], [true, ["indication", "key"]]]) {
    const p = paper({ rule: CONDUCT, facts: at }), old = newKey(), signed = signJwt(old, "agent-message+jwt", { iss: CLIENT, aud: ISSUER, sub: "p-1", iat: s - 100, message_id: c.message_id, content_sha256: c.content_sha256 }), piece = { kind: "message", id: c.message_id, s256: c.content_sha256, jws: signed };
    p.pub.field.keys = [publicPart(p.site), ...(withdrawn ? [] : [publicPart(old)])]; const read = p.read(p.byProvider([piece])), got = read.pieces.find(x => x.id === c.message_id); assert.deepEqual([got.class, got.why], want, `withdrawn: ${withdrawn}`);
  }
});
