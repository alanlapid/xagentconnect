// Mandates at the site (proposal 0016): what the vectors cannot say, because it takes time, two processes or a stop half way.
// T1 to T28 are the attack cases of the threat model that concern the site.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ActionNeedsPerson, ActionRefused, createSiteKit } from "../src/index.mjs";
import { decodeJwt, newKey, publicPart, sha256, signJwt } from "../src/jose.mjs";
import { REVOKED } from "../src/revocation.mjs";
import { MANDATE } from "../src/mandate.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { answerOf, b64, claimsOf, DAY, holderSigns, HOUR, ISSUER, nonce, PREFIX, site03, TOOLS } from "./v03-world.mjs";
import { signJwt as ring } from "../../provider-kit/src/jose.mjs";
import { opaque, world } from "./world.mjs";

const schema = name => JSON.parse(readFileSync(new URL(`../../drafts/v0.3/schemas/${name}.schema.json`, import.meta.url), "utf8")), BAD = [400, '{"err":"invalid_request"}'];
const site = async (t, o) => { const w = await site03(o); t.after(w.close); return w; }, meta = async w => (await fetch(`${w.at}/.well-known/agent-client/client.json`)).json(), gate = () => { let open; const shut = new Promise(done => { open = done; }); return { open, shut }; };
const until = async ok => { for (let n = 0; n < 300; n++) { const v = await ok(); if (v) return v; await new Promise(d => setTimeout(d, 5)); } throw new Error("it did not happen"); };

test("off unless asked for: nothing is announced, served or taken, and act or a mandate says nothing to a site of 0.1", async t => {
  const w = await site(t, { mandates: false, delegates: false, experimental: { approvalProofs: false } }), m = await meta(w);
  for (const k of ["agent_mandates", "agent_delegates"]) assert.equal(k in m, false); assert.deepEqual(m.agent_events_accepted, [REVOKED]); for (const tool of await w.tools()) assert.deepEqual(Object.keys(tool), ["name", "description", "inputSchema"]);
  assert.equal(w.kit.mandates, undefined); assert.equal(w.kit.delegates, undefined); assert.equal((await w.form("/agent/mandates", { all: "refuse" })).status, 404);
  const x = await w.mandate().catch(() => null); assert.ok(x); assert.deepEqual([(await w.tell(x)).status, (await w.tell(await w.delegation())).status], [400, 400]);
  assert.equal((await w.send(w.sign(x))).answer, "401"); assert.equal((await w.send({ name: "cancel_charger", id: nonce(), args: { reservation: "R" }, typ: "agent-call+jwt", member: {} }, { act: { sub: "x" } })).answer, "runs", "as before: a site of 0.1 ignores what it does not know");
  assert.equal((await fetch(`${w.at}/mcp`, { method: "POST", body: "a".repeat(65 * 1024) })).status, 413);
});

test("on: the metadata has all that a site needs, 0.3 beside the others, and the opt-in is part of the definition", async t => {
  const w = await site(t), m = await meta(w); assert.deepEqual(validate(schema("client-members"), m), []); assert.deepEqual(validate(schema("delegation-client-members"), m), []);
  const tools = await w.tools(); assert.deepEqual(tools[0]._meta, { "com.xagentconnect/mandate": { undo: "cancel_charger" } }); assert.equal(tools[1]._meta, undefined);
  const door = createSiteKit({ ...w.options, experimental: { ...w.options.experimental, door: true } }).poppyExtension; assert.deepEqual(door["xagentconnect.com/door"][0].profile_versions, ["0.1", "0.2", "0.3"]);
});

test("a site that lacks something of section 4 or 5 does not start, and says what", async () => {
  const no = (o, why) => assert.rejects(site03({ connect: false, ...o }), why);
  for (const [k, v] of [["approvalProofs", "requested"], ["receipts", false], ["field", false]]) await no({ experimental: { [k]: v } }, /mandates: it needs/);
  await no({ tools: TOOLS().map(({ mandate, ...x }) => x) }, /nothing to give one for/); await no({ exits: [] }, /cancel_charger, which undoes it/);
  const change = f => { const all = TOOLS(); f(all[0]); return { tools: all }; };
  await no(change(x => { x.mandate = { undo: "nothing" }; }), /another of your actions/); await no(change(x => { x.mandate = { undo: x.name }; }), /another of your actions/); await no(change(x => { x.personOnly = true; }), /only the person/); await no(change(x => { x.mandate = { undo: "cancel_charger", more: 1 }; }), /another of your actions/);
  await no({ mandates: false, delegates: false, more: { onMandate() {} } }, /onMandate/);
});

test("the site is told, lists it at once, and a use runs once with a receipt. The same use again, also after its exp and the end: one unit (T10)", async t => {
  const w = await site(t), x = await w.told(), [seen] = await w.kit.mandates.list("ann");
  assert.deepEqual({ ...seen, id: 0, short: 0 }, { id: 0, short: 0, provider: "provider.example", holder: "machine", limits: { maxUses: 1, windowSeconds: DAY, total: 90 }, actions: [{ tool: "reserve_charger", undo: "cancel_charger", arguments: x.m.actions[0].arguments, words: ['minutes is from 15 to 60', 'station is "MAD-014" or "MAD-022"'] }], since: x.m.iat * 1000, until: x.m.exp * 1000, recordedAt: w.now(), calls: [], ended: null });
  assert.equal(seen.id, x.id); assert.equal(seen.short, x.id.slice(0, 8)); assert.deepEqual(w.made.map(e => [e.event, e.account, e.id]), [["created", "ann", x.id]]); assert.equal((await w.tell(x)).status, 202); assert.equal(w.made.length, 1); assert.deepEqual(await w.kit.mandates.list("bob"), []);
  const u = w.sign(x), r = await w.send(u); assert.equal(r.answer, "runs"); assert.deepEqual(validate(schema("receipt-approved"), r.receipt.approved), []); assert.deepEqual([r.receipt.approved.statement_sha256, r.receipt.approved.use_sha256, r.receipt.approval_id], [x.id, u.hash, u.id]);
  const [, , context] = w.runs[0]; assert.equal(context.approval, "mandate-1"); assert.deepEqual(context.mandate, { id: x.id, holder: "machine" }); assert.deepEqual(context.evidence.mandate, u.member["com.xagentconnect/mandate-use"]);
  w.skip(600); assert.equal((await w.send(u)).text, r.text); await w.end(x); assert.equal((await w.send(u)).text, r.text); assert.equal(w.runs.length, 1); assert.equal(await w.units(x), 1);
  const other = await w.mandate({ holder: x.holder }); assert.equal((await w.send({ ...u, member: { "com.xagentconnect/mandate-use": { ...u.member["com.xagentconnect/mandate-use"], mandate: other.parts } } })).answer, "approval_conflict");
  assert.deepEqual((await w.kit.mandates.list("ann"))[0].calls.map(c => [c.tool, c.arguments, c.outcome, c.unit, c.approvalId]), [["reserve_charger", u.args, "done", true, u.id]]);
});

test("a connection of 0.2, without a key or without a name takes none, and one that ended or is suspended neither (T1)", async t => {
  for (const connection of [{ version: "0.2" }, { version: "0.1" }, { version: "0.4" }, { version: undefined }, { approvalKey: undefined }, { ref: undefined }, { suspended: "keys" }]) {
    const w = await site(t, { connection }), x = await w.mandate({ change: { connection: "c_one" } }).catch(() => null); if (!x) { assert.ok(connection.suspended); continue; }
    assert.deepEqual([(r => [r.status, r.text])(await w.event(x.kind.created, { connection: "c_one", mandate: x.parts }))], [BAD]); assert.equal((await w.send(w.sign(x))).answer, "401"); assert.equal(w.runs.length, 0); assert.equal((await w.event(x.kind.ended, { connection: "c_one", mandate: x.id, exp: x.m.exp, notice_id: "n", approvals: [] })).status, 400);
  }
});

test("the modules of 0.2 go on working under 0.3, and a connection is made under it: the signed ID token says so (T1, T28)", async t => {
  // The provider kit of this repository may not speak 0.3 yet, so what it says on the wire is put into 0.3 here, with the approval key.
  const w = await world({ provider: { bell: true, playbook: true, revocationNotices: true, receipts: true }, site: { bell: true, playbook: true, approvalProofs: "required", receipts: true, revocationNotices: true, delegates: true }, siteMore: { onEnded() {} } }); t.after(w.close); let says = "0.3"; const { x: kx, y } = w.key.publicKey.export({ format: "jwk" }), key = { type: "webauthn-1", rp_id: "agents.test", origin: "https://agents.test", credential_id: w.key.id, jwk: { kty: "EC", crv: "P-256", x: kx, y } };
  w.siteFetch = async (u, init) => {
    const meta = u.pathname.endsWith("openid-configuration"); if (!meta && !(init.body ?? "").includes("authorization_code")) return null;
    const r = await w.provider.fetch(new Request(u, { method: init.method, headers: init.headers, body: init.body }), { ip: "192.0.2.1" }), json = await r.json(); if (meta) Object.assign(json, { agent_profile_versions_supported: ["0.1", "0.2", "0.3"], agent_approval_proofs_supported: ["webauthn-1"] });
    if (json.id_token) { const { header, claims } = decodeJwt(json.id_token); json.id_token = await ring(w.keys.current(), header.typ, { ...claims, agent_profile_version: says, agent_approval_key: key }); } return { status: r.status, headers: r.headers, text: JSON.stringify(json), json };
  };
  const connect = () => w.connect({ change: u => { assert.equal(u.searchParams.get("agent_profile_version"), "0.3"); u.searchParams.set("agent_profile_version", "0.2"); } });
  says = "0.2"; assert.notEqual((await connect()).back.status, 303); assert.equal(await w.shop.connection("me"), null, "two versions are none"); says = "0.3";
  assert.equal((await connect()).back.status, 303, w.siteErrors.join()); assert.equal((await w.shop.connection("me")).version, "0.3"); assert.equal((await w.ring(await w.mint("task-1"))).status, 202, "a bell of 0.2 on a connection of 0.3"); await w.shop.send("me", "Hello.");
  // Connecting again ends what the owner had signed for the connection before.
  const { value: c } = (await w.siteStore.due("connection", Infinity, 5))[0], gid = sha256(JSON.stringify([c.iss, c.sub, c.ref])); assert.ok(c.ref, "a reference"); assert.ok(c.approvalKey, "a key"); await w.siteStore.create("delegations", gid, { items: { x: { exp: Math.floor(w.now() / 1000) + 9999, at: 1 } }, strange: {} }); await connect(); const list = (await w.siteStore.get("delegations", gid)).value; assert.deepEqual([list.closed, list.items.x.by], [true, "connection"]);
});

test("two kinds of evidence, none, or act without a delegation: refused, and never taken for a call of the owner (T2, T3, T4)", async t => {
  const w = await site(t), x = await w.told(), d = await w.named(), own = await w.own(), u = w.sign(x), a = w.approve(d);
  const mix = { ...own.member, ...u.member, ...a.member };
  for (const [name, c] of Object.entries({ "both in one": { ...u, member: mix }, "a proof beside a use": { ...u, member: { ...own.member, ...u.member } }, "a delegation beside a use": { ...u, member: { ...a.member, ...u.member } }, "a use without its evidence": { ...u, member: {} }, "a use with a proof only": { ...u, member: own.member }, "a use with act": { ...u, act: { sub: "x" } },
    "a use sent as approved": { ...u, typ: "agent-call+jwt" }, "a use beside a proof": { ...own, member: { ...own.member, ...u.member } }, "act beside a proof": { ...own, act: { sub: d.d.delegate.id } }, "a delegation without act": { ...a, act: undefined }, "a delegation sent as approved": { ...a, typ: "agent-call+jwt", act: undefined }, "no evidence": { ...own, member: {} } })) assert.equal((await w.send(c)).answer, "403", name);
  assert.equal(w.runs.length, 0); assert.equal(await w.units(x), 0); assert.equal((await w.rpc("tools/list", {}, { claims: { act: { sub: "x" } } })).status, 403); assert.equal((await w.rpc("tools/list", {}, { typ: "agent-mandate-call+jwt" })).status, 401);
  for (const c of [own, u, a]) assert.equal((await w.send(c)).answer, "runs"); // each alone is good
  // act with only the other module on, and the calls of a module that is off.
  const m = await site(t, { delegates: false }), y = await m.told(), e = await m.own(); assert.equal((await m.send({ ...e, act: { sub: "x" } })).answer, "403"); assert.equal((await m.send(m.approve(await m.delegation()))).answer, "401"); assert.equal((await m.send(m.sign(y))).answer, "runs");
});

test("what one signs is never taken for another kind of object, with any key (T4, T9)", async t => {
  const w = await site(t), delegate = newKey(), holder = newKey(), keys = { owner: w.owner, delegate, holder, provider: w.pk };
  // Mandates and delegations: only the owner's passkey, and only with the prefix of each.
  for (const [who, by] of Object.entries(keys)) for (const [kind, prefix] of Object.entries(PREFIX)) {
    const good = kind => who === "owner" && kind; const m = await w.mandate({ holder: newKey(), by, prefix }), d = await w.delegation({ by, prefix });
    assert.equal((await w.tell(m)).status, good(kind === "mandate") ? 202 : 400, `mandate: ${who}, ${kind}`); assert.equal((await w.tell(d)).status, good(kind === "delegation") ? 202 : 400, `delegation: ${who}, ${kind}`);
  }
  const x = await w.told({ holder, uses: { max_uses: 90 } }), d = await w.named({ delegate });
  for (const [who, by] of Object.entries(keys)) for (const [kind, prefix] of Object.entries(PREFIX)) {
    assert.equal((await w.send(await w.own({ by, prefix }))).answer, who === "owner" && kind === "approval" ? "runs" : "403", `approval: ${who}, ${kind}`);
    assert.equal((await w.send(w.approve(d, { by, prefix }))).answer, who === "delegate" && kind === "delegated" ? "runs" : "403", `delegated approval: ${who}, ${kind}`);
    assert.equal((await w.send(w.sign(x, { by, signing: { prefix } }))).answer, who === "holder" && kind === "use" ? "runs" : "403", `use: ${who}, ${kind}`);
  }
  // The use of a holder as DER, one byte less or more, and a JWS of the same key, such as the proof that it has the key.
  const u = w.sign(x), bad = f => ({ ...u, member: { "com.xagentconnect/mandate-use": f(structuredClone(u.member["com.xagentconnect/mandate-use"])) } }), sig = Buffer.from(u.member["com.xagentconnect/mandate-use"].use.signature, "base64url");
  const jws = signJwt({ ...holder, kid: "h" }, "agent-holder-key+jwt", { aud: ISSUER, code: "K7QMX2PD" }).split(".");
  for (const [name, v] of Object.entries({ "63 bytes": sig.subarray(1), "65 bytes": Buffer.concat([sig, Buffer.from([0])]), DER: Buffer.from(holderSigns(holder, Buffer.from(u.member["com.xagentconnect/mandate-use"].use.statement, "base64url"), { der: true }), "base64url"), "a JWS": Buffer.from(jws[2], "base64url") })) assert.equal((await w.send(bad(m => (m.use.signature = b64(v), m)))).answer, "403", name);
  assert.equal((await w.send(bad(m => (m.use.statement = b64(`${jws[0]}.${jws[1]}`), m.use.signature = jws[2], m)))).answer, "403"); assert.equal((await w.send(bad(m => ({ ...m, note: "x" })))).answer, "403", "a member more"); assert.equal((await w.send(u)).answer, "runs");
});

test("a holder's key is one of its own: not the owner's, a key that signs for the provider or the site, nor one of another (T8)", async t => {
  const spare = newKey(), old = newKey(), w = await site(t, { provider: [], retired: [publicPart(old)] }), x = await w.told(), d = await w.named();
  for (const [name, holder] of Object.entries({ owner: w.owner, provider: w.pk, site: w.keys.keys[0], "the site before": old, "another mandate": x.holder, "a delegate": d.delegate })) assert.equal((await w.tell(await w.mandate({ holder }))).status, 400, name);
  for (const [name, delegate] of Object.entries({ owner: w.owner, provider: w.pk, site: w.keys.keys[0], "another delegate": d.delegate, "a holder": x.holder })) assert.equal((await w.tell(await w.delegation({ delegate }))).status, 400, name);
  // The one of another person here: it is on record too.
  await w.link({ ...w.held, sub: "pairwise-2", ref: "c_two", account: "bob", grant: "g2" }); const { held } = w; w.held = { ...held, sub: "pairwise-2", ref: "c_two" }; assert.equal((await w.tell(await w.mandate({ holder: x.holder }))).status, 400); assert.equal((await w.tell(await w.mandate({ holder: spare }))).status, 202);
});

test("three at a time. The fourth is not taken until one ends or its total is spent; another connection is another count", async t => {
  const w = await site(t), xs = [await w.told({ uses: { total: 1 } }), await w.told(), await w.told()]; const four = await w.mandate(); assert.equal((await w.tell(four)).status, 400); assert.equal((await w.kit.mandates.list("ann")).length, 3);
  assert.equal((await w.send(w.sign(xs[0]))).answer, "runs"); assert.equal((await w.kit.mandates.list("ann")).find(x => x.id === xs[0].id).ended.by, "total"); assert.equal((await w.send(w.sign(xs[0]))).answer, "ended"); assert.equal((await w.tell(four)).status, 202, "a spent one leaves its place");
  await w.kit.mandates.end("ann", xs[1].id); await w.told(); assert.equal((await w.tell(await w.mandate())).status, 400); w.skip(61 * DAY); // none is in force any more
  await w.link({ ...w.held, refreshedAt: w.now() }); assert.equal((await w.tell(await w.mandate())).status, 202);
});

test("four told at the same moment, on a store that changes one record at a time: three are taken", async t => {
  const w = await site(t, { store: opaque }), all = await Promise.all([1, 2, 3, 4, 5].map(() => w.mandate())), said = await Promise.all(all.map(x => w.tell(x))); assert.deepEqual(said.map(r => r.status).sort(), [202, 202, 202, 400, 400]);
});

test("the limits count by the iat of the uses, and a unit is taken once, also by two at the same moment in two processes (T11)", async t => {
  const wait = gate(), w = await site(t, { store: opaque, run: async () => { await wait.shut; } }), x = await w.told(), second = await w.serve(createSiteKit(w.options)), [a, b] = [w.sign(x), w.sign(x)];
  const both = [w.send(a), w.send(b, { at: second })]; await until(() => w.runs.length === 1); wait.open(); const said = (await Promise.all(both)).map(r => r.answer).sort(); assert.equal(said[1], "runs"); assert.ok(["limit", "needs_person"].includes(said[0]), said[0]); assert.equal(w.runs.length, 1); assert.equal(await w.units(x), 1);
  const at = async s => { w.skip(s); return (await w.send(w.sign(x))).answer; }; assert.equal(await at(DAY - 1), "limit"); assert.equal(await at(1), "runs");
});

test("the same use twice at once: it runs once, and the other waits for that answer (vector 33)", async t => {
  const wait = gate(), w = await site(t, { run: async () => { await wait.shut; } }), x = await w.told(), second = await w.serve(createSiteKit(w.options)), u = w.sign(x), first = w.send(u); await until(() => w.runs.length);
  const r = await w.send(u, { at: second }); assert.equal(r.answer, "approval_in_progress"); wait.open(); assert.equal((await first).answer, "runs"); assert.equal(w.runs.length, 1); assert.equal(await w.units(x), 1);
});

test("a stop between any two writes: the same use later finds its own unit, takes no other and runs once (T12)", async t => {
  // The process ends just after each write of a use in turn: nothing after that write happens, also no clean-up.
  for (let stop = 1; stop < 30; stop++) {
    let writes = 0, on = false, dead = false; const w = await site(t, { store: s => Object.fromEntries(Object.entries(s).map(([k, f]) => [k, typeof f !== "function" ? f : async (...a) => { if (dead) throw new Error("the process is gone"); const out = await f(...a); if (on && k !== "get" && k !== "due" && ++writes === stop) dead = true; return out; }])) });
    const x = await w.told(), u = w.sign(x), next = await w.serve(createSiteKit({ ...w.options, store: { ...w.inner, durable: true } })); on = true; const r = await w.send(u).catch(() => null), done = writes < stop; on = false; w.skip(91); // the turn of whoever stopped is over
    const again = await w.send(u, { at: next }); const ran = w.runs.length; assert.ok(ran <= 1, `write ${stop}`); assert.equal(await w.units(x), 1, `write ${stop}`);
    if (done) { assert.equal(r.answer, "runs"); return assert.ok(stop > 5); }
    // Once the record of the call exists nobody knows whether it ran: it says so and never runs again. Before that it runs now.
    assert.ok(again.answer === "runs" || again.answer === "approval_in_progress", `write ${stop}: ${again.answer}`); if (again.answer === "runs") assert.equal(ran, 1);
  }
  assert.fail("it never got to the end");
});

test("a lower or equal seq with a new use_id: needs_person, also when the unit of the higher one came back (T21)", async t => {
  const w = await site(t, { run: () => { throw new ActionRefused("Taken."); } }), x = await w.told({ uses: { max_uses: 5 } }); x.seq = 6; const late = w.sign(x, { change: { seq: 4 } }), u = w.sign(x, { change: { seq: 7 } });
  const r = await w.send(u); assert.equal(r.answer, "error"); assert.equal(r.receipt.executed.status, "not_done"); assert.equal(await w.units(x), 0, "the unit came back"); assert.equal((await w.send(late)).answer, "needs_person"); assert.equal((await w.send(w.sign(x, { change: { seq: 7 } }))).answer, "needs_person"); assert.equal((await w.send(u)).text, r.text);
});

test("a unit comes back only with a signed not_done: not without a receipt, not for what nobody knows", async t => {
  const runs = { quiet: () => "Done, and I say no more.", throws: () => { throw new Error("the line was cut"); }, both: (args, c) => { c.ran({ arguments: args, recipients: [] }); throw new ActionRefused("No."); }, unknown: (args, c) => { c.ran({ status: "unknown", arguments: args, recipients: [] }); return "Who knows."; } };
  for (const [name, run] of Object.entries(runs)) { const w = await site(t, { run }), x = await w.told(), r = await w.send(w.sign(x)); assert.equal(await w.units(x), 1, name); assert.equal(!!r.receipt, name === "unknown", name); if (name === "quiet") assert.match(w.errors.join(), /did not call ran\(\)/);
    if (name !== "throws") continue; w.skip(601); const [late] = await w.kit.unsettled(); await w.kit.settle(late.id, "It had not been reserved.", { isError: true }); assert.equal(await w.units(x), 1); assert.equal((await w.kit.mandates.list("ann"))[0].calls[0].outcome, "not_done"); }
});

test("the site wants the person: before anything begins, and also when the action asks for a confirmation (T16)", async t => {
  const ids = [], w = await site(t, { run: (args, c, w) => { ids.push(c.approvalId); if (w.runs.length === 1) throw new ActionNeedsPerson("Ask her."); c.ran({ status: "awaiting_confirmation", arguments: args, recipients: [] }); return "Confirm at our site."; } }), x = await w.told({ uses: { max_uses: 9 } });
  for (const n of [1, 2]) { const r = await w.send(w.sign(x)); assert.equal(r.answer, "needs_person", n); assert.deepEqual([r.receipt.executed.status, r.json.result.isError], ["not_done", true]); assert.equal(await w.units(x), 0); assert.equal(await w.kit.confirm("ann", ids.at(-1)), false, "nothing waits"); }
});

test("the end while it runs: received, then what became of it; what asks before its effect does not go on (T13, vector 19)", async t => {
  const wait = gate(), w = await site(t, { run: async (args, c) => { await wait.shut; if (args.station === "MAD-014") return await c.stillConnected() ? undefined : "too late"; } }), x = await w.told({ uses: { max_uses: 9 } }), us = [w.sign(x), w.sign(x, { args: { station: "MAD-022", minutes: 20 } })], own = await w.own(), sent = [];
  for (const u of us) { sent.push(w.send(u)); await until(() => w.runs.length === sent.length); } const mine = w.send({ ...own }); await until(() => w.runs.length === 3);
  const late = w.sign(x), all = [...us.map(u => u.id), late.id, own.id], r = await w.end(x, all); assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "application/agent-mandate-ack+jwt"); assert.deepEqual(validate(schema("mandate-ack"), { header: decodeJwt(r.text).header, claims: claimsOf(r) }), []);
  assert.deepEqual([claimsOf(r).status, ...claimsOf(r).actions.map(a => a.status)], ["received", "received", "received", "stopped", "received"]); const after = await w.send(late); assert.equal(after.answer, "ended"); assert.equal(after.receipt.approved.use_sha256, late.hash, "with a receipt, though the end left the record");
  wait.open(); const [a, b] = await Promise.all(sent); assert.equal(a.answer, "ended"); assert.equal(a.receipt.executed.status, "not_done"); assert.equal(b.answer, "runs"); const o = await mine; assert.equal(o.json.result.isError, undefined);
  const again = claimsOf(await w.end(x, all)); assert.deepEqual([again.status, ...again.actions.map(a => a.status)], ["already_executed", "stopped", "already_executed", "stopped", "already_executed"]); assert.ok(await w.kit.connection("ann")); assert.equal((await w.send(await w.own())).status, 200, "the connection goes on");
});

test("an end between the unit and the record: the use finds it, and does not run", async t => {
  let w, x, u, hit; w = await site(t, { store: s => ({ ...s, create: async (kind, ...a) => { if (kind === "approval" && x && !hit) { hit = true; assert.equal((await w.end(x, [u.id])).status, 200); } return s.create(kind, ...a); } }) }); x = await w.told(); u = w.sign(x);
  assert.equal((await w.send(u)).answer, "ended"); assert.equal(hit, true); assert.equal(w.runs.length, 0); assert.equal((await w.record(x)).calls.some(c => c.open), false);
});

test("the notice of an end is one of a live or ended connection of 0.3, in its form; anything else is 400 (vector 20)", async t => {
  const w = await site(t), x = await w.told(); const bad = { "another connection": { connection: "c_two" }, "a year": { exp: w.t + 365 * DAY }, "101 days": { exp: w.t + 100 * DAY + 31 }, "no exp": { exp: undefined }, "no id": { mandate: undefined }, "a short id": { mandate: "abc" }, "no notice_id": { notice_id: undefined }, "51 uses": { approvals: Array.from({ length: 51 }, (_, i) => `u${i}`) }, "one twice": { approvals: ["a", "a"] } };
  for (const [name, e] of Object.entries(bad)) { const r = await w.end(x, [], e); assert.deepEqual([r.status, r.text], BAD, name); } for (const change of [{ sub: "x" }, { iss: "https://other.example" }, { aud: "https://other.example/c" }, { iat: w.t - 95 }]) assert.equal((await w.end(x, [], {}, change)).status, 400);
  assert.equal((await w.event(x.kind.ended, { connection: w.held.ref, mandate: x.id, exp: x.m.exp, notice_id: "n", approvals: [] }, {}, { key: { ...newKey(), kid: w.pk.kid } })).status, 400); assert.equal((await w.kit.mandates.list("ann"))[0].ended, null); assert.equal((await w.end(x)).status, 200);
});

test("an end that arrives first, or of one never seen: the use gets ended, and it is not taken later (T14, T24)", async t => {
  const w = await site(t), x = await w.mandate(), u = w.sign(x), r = await w.end(x, [u.id]); assert.deepEqual([claimsOf(r).status, claimsOf(r).actions[0].status], ["stopped", "stopped"]); for (let n = 0; n < 3; n++) assert.equal((await w.tell(x)).status, 400); assert.equal((await w.send(u)).answer, "ended"); assert.equal((await w.send(w.sign(x))).answer, "ended"); assert.deepEqual(await w.kit.mandates.list("ann"), []);
  const y = await w.mandate(); assert.equal((await w.send(w.sign(y))).answer, "403", "one that came only with the call"); assert.equal((await w.kit.mandates.list("ann")).length, 0);
});

test("the connection ends while a call of it is being checked: the call gets ended, and nothing runs (0016, 8.2)", async t => {
  for (const at of ["turn", "approval"]) {
    let w, on = false; const inner = store => ({ ...store, create: async (kind, ...more) => { if (on && kind === at) { on = false; w.down = true; await w.kit.disconnect("ann"); } return store.create(kind, ...more); } });
    w = await site(t, { store: inner }); const x = await w.told(), u = w.sign(x); on = true; const r = await w.send(u); assert.equal(on, false); assert.equal(r.answer, "ended", at); assert.equal(w.runs.length, 0); assert.equal((await w.send(w.sign(x))).answer, "401", "check 1 of the next one");
  }
});

test("a call without the random value of 0010 is not refused for it", async t => { const w = await site(t), x = await w.told(); assert.equal((await w.send(w.sign(x), { meta: { "com.xagentconnect/nonce": undefined } })).answer, "runs"); });

test("an end that left the record of a call: a receipt only for one that passes checks 4 to 9", async t => {
  const w = await site(t), x = await w.told(), good = w.sign(x), bad = w.sign(x, { by: newKey() }); await w.end(x, [good.id, bad.id]);
  const a = await w.send(good), b = await w.send(bad); assert.deepEqual([a.answer, b.answer], ["ended", "ended"]); assert.equal(a.receipt.executed.status, "not_done"); assert.ok(!b.receipt); assert.equal(w.runs.length, 0);
});

test("made-up ends fill a hundred places and no more: they are still answered, nothing new is taken, and those on record end as ever (T14)", async t => {
  const w = await site(t), x = await w.told(), u = w.sign(x), last = w.sign(x); assert.equal((await w.send(u)).answer, "runs"); const fake = (i, exp = w.t + DAY) => ({ kind: x.kind, id: sha256(`made up ${i}`), m: { exp } });
  for (let i = 0; i < 101; i++) { assert.equal((await w.end(fake(i))).status, 200); if (i % 50 === 49) w.skip(61); } const inside = async () => Object.keys((await w.inner.get("mandates", w.gid)).value.strange).length; assert.equal(await inside(), 100);
  const y = await w.mandate(); assert.equal((await w.tell(y)).status, 400); assert.equal((await w.end(x)).status, 200); assert.equal((await w.send(last)).answer, "ended"); assert.equal((await w.kit.mandates.list("ann"))[0].ended.by, "provider"); w.skip(2 * DAY); assert.equal((await w.tell(y)).status, 202, "until they lapse");
});

test("an end that found no room is not forgotten: nothing new is taken until it would have lapsed, also when there is room again", async t => {
  const w = await site(t), x = await w.told(), late = await w.mandate({ change: { exp: w.t + 20 * DAY } }), until = late.m.exp, fake = i => ({ kind: x.kind, id: sha256(`made up ${i}`), m: { exp: w.t + DAY } });
  for (let i = 0; i < 100; i++) { assert.equal((await w.end(fake(i))).status, 200); if (i % 50 === 49) w.skip(61); } assert.equal((await w.end(late)).status, 200);
  w.skip(2 * DAY + 60); assert.equal((await w.tell(late)).status, 400, "it ended before it came"); assert.equal((await w.tell(await w.mandate())).status, 400, "nobody knows any more which ones ended"); assert.equal((await w.send(w.sign(x))).answer, "runs", "what was on record goes on");
  w.skip(until + DAY + 61 - w.t); assert.equal((await w.tell(late)).status, 400); assert.equal((await w.tell(await w.mandate())).status, 202);
});

test("what the owner tries while there is no room neither takes a place nor makes the wait longer, and its end still wins", async t => {
  const w = await site(t), lapse = w.t + 2 * DAY, inside = async () => (await w.inner.get("mandates", w.gid)).value; for (let i = 0; i < 101; i++) { assert.equal((await w.end({ kind: MANDATE, id: sha256(`made up ${i}`), m: { exp: w.t + DAY } })).status, 200); if (i % 50 === 49) w.skip(61); } const { full } = await inside();
  const tried = []; for (let i = 0; i < 4; i++) { const x = await w.mandate(); assert.ok(x.m.exp > lapse + DAY); for (let n = 0; n < 3; n++) assert.equal((await w.tell(x)).status, 400); for (let n = 0; n < 2; n++) assert.equal((await w.end(x)).status, 200); tried.push(x); } assert.equal((await inside()).full, full);
  w.skip(lapse + 180 - w.t); assert.equal((await w.tell(await w.mandate())).status, 202, "the wait is over when the made-up ones lapse"); for (const x of tried) { assert.equal((await w.tell(x)).status, 400, "it ended"); assert.equal((await w.send(w.sign(x))).answer, "ended"); }
  // One that the person refused takes no place among the strangers either. A made-up one does.
  const p = await site(t); await p.kit.mandates.refuseAll("ann"); for (let i = 0; i < 3; i++) { const x = await p.mandate(); assert.equal((await p.tell(x)).status, 400); assert.equal((await p.end(x)).status, 200); } const forged = await p.mandate({ by: newKey() }); assert.equal((await p.tell(forged)).status, 400); await p.end(forged); assert.equal(Object.keys((await p.inner.get("mandates", p.gid)).value.strange).length, 1);
});

test("a definition that changes and changes back: it ended at the first difference, for good (T15)", async t => {
  const w = await site(t), x = await w.told({ uses: { max_uses: 9 } }), other = TOOLS(); other[0].description += " Now with parking."; const next = await w.serve(createSiteKit({ ...w.options, actions: other.map(a => ({ ...a, run: () => "Never." })) }));
  assert.equal((await w.send(w.sign(x))).answer, "runs"); assert.equal((await w.send(w.sign(x), { at: next })).answer, "ended"); assert.equal((await w.send(w.sign(x))).answer, "ended"); assert.equal((await w.tell(x)).status, 400); assert.equal((await w.kit.mandates.list("ann"))[0].ended.by, "changed"); assert.equal(w.runs.length, 1);
});

test("the person ends one at the site, in one step, and it is final: also with the provider out of reach and while something is held (T14, vectors 21 and 23)", async t => {
  const rules = [{ id: "one-a-day", kind: "rate", tools: ["reserve_charger"], limit: 1, window_seconds: DAY, per: "connection", text: "At most one reservation a day.", then: "hold", max_hold_hours: 24 }];
  const w = await site(t, { rules }), x = await w.told({ uses: { max_uses: 9 } }), y = await w.told(); assert.equal((await w.send(w.sign(x))).answer, "runs"); w.skip(5); const held = await w.send(w.sign(x)); assert.equal(held.answer, "hold"); assert.equal(held.receipt.executed.status, "not_done"); assert.equal(held.receipt.approved.evidence, "mandate-1"); assert.equal(await w.units(x), 1, "a hold takes no unit");
  w.down = true; assert.equal((await w.form("/agent/mandates", { id: x.id }, null)).status, 401); assert.equal((await w.form("/agent/mandates", { id: x.id }, "bob")).status, 404); assert.equal((await w.form("/agent/mandates", { id: x.id }, "ann", { origin: "https://evil.example" })).status, 403); assert.equal((await w.kit.mandates.list("ann")).find(m => m.id === x.id).ended, null);
  assert.equal((await w.form("/agent/mandates", { id: x.id })).status, 303); const seen = (await w.kit.mandates.list("ann")).find(m => m.id === x.id); assert.equal(seen.ended.by, "person"); assert.deepEqual(seen.calls.map(c => c.outcome), ["held", "done"]); w.down = false;
  assert.equal((await w.send(w.sign(x))).answer, "ended"); assert.equal((await w.tell(x)).status, 400); assert.equal((await w.kit.mandates.list("ann")).find(m => m.id === y.id).ended, null, "the other one stands"); assert.equal(await w.kit.mandates.end("ann", "nothing"), false);
  w.skip(29 * DAY); await w.link({ ...w.held, refreshedAt: w.now() }); assert.equal((await w.kit.mandates.list("ann")).length, 2); w.skip(2 * DAY); assert.equal((await w.kit.mandates.list("ann")).length, 1, "for 30 days after its end");
});

test("the person refuses all: every one ends, none is taken, until they take it back (T24)", async t => {
  const w = await site(t), x = await w.told(), next = await w.mandate(); assert.equal((await w.form("/agent/mandates", { all: "refuse" })).status, 303); assert.equal(await w.kit.mandates.refusesAll("ann"), true); assert.equal((await w.send(w.sign(x))).answer, "ended"); assert.equal((await w.tell(next)).status, 400); assert.equal((await w.send(await w.own())).answer, "runs", "the owner's own calls go on"); assert.equal((await w.tell(await w.delegation())).status, 202, "and delegations are another list");
  assert.equal((await w.form("/agent/mandates", { all: "allow" })).status, 303); assert.equal((await w.tell(next)).status, 202); assert.equal((await w.tell(x)).status, 400, "what ended stays ended"); assert.equal(await w.kit.mandates.refuseAll("bob"), false);
});

test("the end of the connection ends them all, whoever ends it, and nothing of before counts for a new one (T23, T28)", async t => {
  for (const how of ["notice", "site", "again"]) {
    const w = await site(t), x = await w.told(), d = await w.named(), u = w.sign(x), a = w.approve(d), own = await w.own();
    if (how === "notice") { const r = await w.event(REVOKED, { connection: w.held.ref, revocation_id: "r1", revoked_at: w.t, approvals: [] }); assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "application/agent-revocation-ack+jwt"); } if (how === "site") { w.down = true; await w.kit.disconnect("ann"); }
    if (how !== "again") for (const c of [u, a, own]) assert.equal((await w.send(c)).answer, "401", how);
    const key = newKey(); await w.link({ ...w.held, ref: "c_two", grant: "g2", approvalKey: { ...w.held.approvalKey, jwk: { kty: key.kty, crv: key.crv, x: key.x, y: key.y } } }); w.down = false;
    for (const c of [w.sign(x), w.approve(d)]) assert.equal((await w.send(c)).answer, "403", `${how}: signed for the connection before`); assert.equal((await w.tell(x)).status, 400); assert.deepEqual([await w.kit.mandates.list("ann"), await w.kit.delegates.list("ann")], [[], []]);
    if (how !== "again") { for (const y of [x, d]) assert.equal((await w.record(y)).by, "connection", how); assert.equal((await w.kit.mandates.file("ann", x.id)).ended.by, "connection", "the evidence stays"); } assert.equal(w.runs.length, 0);
    if (how === "notice") assert.equal((await w.end(x)).status, 200, "a late notice about one of them is still answered");
  }
});

test("no request for a receipt, or a store that fails: nothing runs. The tools out of reach is never an end (T17)", async t => {
  let broken = false; const w = await site(t, { store: s => ({ ...s, replace: async (k, ...a) => { if (broken && k === "mandate") throw new Error("the database went away"); return s.replace(k, ...a); } }) }), x = await w.told(), u = w.sign(x);
  assert.equal((await w.send(u, { meta: { "com.xagentconnect/receipt-request": undefined } })).answer, "403"); assert.equal((await w.send(u, { meta: { "com.xagentconnect/receipt-request": "execution-2" } })).answer, "403"); broken = true; assert.equal((await w.send(u)).answer, "503"); assert.equal(w.runs.length, 0); broken = false; assert.equal((await w.send(u)).answer, "runs");
  w.skip(2 * HOUR); w.down = true; assert.equal((await w.tell(await w.mandate({ change: {} }).catch(() => x))).status, 503); w.down = false; w.skip(11); assert.equal((await w.kit.mandates.list("ann"))[0].ended, null);
});

test("the largest objects fit, and one byte more is a clear 413 at both addresses (T27)", async t => {
  const w = await site(t), post = (path, n) => fetch(w.at + path, { method: "POST", headers: { "content-type": "application/secevent+jwt" }, body: "a".repeat(n) }).then(r => r.status); const K = 128 * 1024;
  assert.deepEqual([await post("/mcp", K), await post("/mcp", K + 1), await post("/agent/events", K), await post("/agent/events", K + 1)], [401, 413, 400, 413]);
});

test("a use on its way when the clocks differ: counted by iat, refused only by its own dates", async t => {
  const w = await site(t), x = await w.told(), a = w.sign(x), b = w.sign(x, { change: { iat: w.t + 29, exp: w.t + 329 } }); assert.equal((await w.send(a)).answer, "runs"); assert.equal((await w.send(b)).answer, "limit"); w.skip(DAY - 40); const c = w.sign(x, { change: { iat: w.t + 30 } }); assert.equal((await w.send(c)).answer, "limit"); w.skip(20); assert.equal((await w.send(w.sign(x, { change: { iat: w.t + 20, exp: w.t + 320 } }))).answer, "runs", "86,400 s after the first by iat");
});

test("the evidence of the site: both statements, the receipts and the notice with its answer, until it is erased", async t => {
  const w = await site(t), x = await w.told(), u = w.sign(x); await w.send(u); await w.end(x, [u.id]); const f = await w.kit.mandates.file("ann", x.id); assert.deepEqual(f.mandate, x.parts); assert.deepEqual(f.key, w.held.approvalKey); assert.deepEqual(f.calls[0].signed, u.member["com.xagentconnect/mandate-use"].use); assert.equal(decodeJwt(f.calls[0].receipt).claims.approval_id, u.id); assert.equal(decodeJwt(f.notice.answer).claims.notice, decodeJwt(f.notice.event).claims.jti); assert.equal(await w.kit.mandates.file("bob", x.id), null);
  const y = await w.told(); assert.equal(await w.kit.mandates.erase("ann"), 1); assert.equal(await w.kit.mandates.file("ann", x.id), null); assert.ok(await w.kit.mandates.file("ann", y.id), "one in force stays"); assert.equal((await w.tell(x)).status, 400, "an end is not forgotten"); assert.equal((await w.kit.mandates.list("ann")).length, 1);
  assert.equal(answerOf(await w.send(w.sign(y))), "runs");
});

test("an end that arrives days late: what ran is said to have run, what never came is stopped, and what was erased is not known", async t => {
  for (const make of ["told", "named"]) {
    let mode = "ok"; const w = await site(t, { run: () => { if (mode === "refuse") throw new ActionRefused("Not today."); if (mode === "lost") throw new Error("the line fell"); } }), x = await w[make](make === "told" ? { uses: { max_uses: 9 } } : {}), call = () => make === "told" ? w.sign(x) : w.approve(x);
    const ran = call(), not = call(), lost = call(); await w.send(ran); mode = "refuse"; await w.send(not); mode = "lost"; await w.send(lost); const said = async ids => { const r = claimsOf(await w.end(x, ids)); return [r.status, ...r.actions.map(a => a.status)]; };
    w.skip(4 * DAY); assert.deepEqual(await said([ran.id, not.id, "never-came"]), ["received", "already_executed", "stopped", "stopped"], make);
    assert.deepEqual(await said([ran.id, lost.id]), ["received", "already_executed", "received"], `${make}: nobody knows what became of the last`);
    const [u] = await w.kit.unsettled(); await w.kit.settle(u.id, "It had not been reserved.", { isError: true }); assert.deepEqual(await said([ran.id, not.id, "never-came"]), ["already_executed", "already_executed", "stopped", "stopped"], make);
    w.skip(60 * DAY); assert.deepEqual(await said([ran.id, not.id, "never-came"]), ["already_executed", "already_executed", "stopped", "stopped"], `${make}: also after its date, and the same as before`);
    // The person has the evidence deleted: the site cannot tell any more, and says no more than that it has the notice.
    assert.equal(await (make === "told" ? w.kit.mandates : w.kit.delegates).erase("ann"), 1); assert.deepEqual(await said([ran.id]), ["received", "received"], `${make}: erased`);
  }
});

test("the log of a call could not be written when it settled: days later the site does not say that nothing ran", async t => {
  let broken = false; const w = await site(t, { store: s => ({ ...s, replace: async (kind, ...a) => { if (broken && (kind === "mandate-call" || kind === "mandate")) throw new Error("the database went away"); return s.replace(kind, ...a); } }), run: () => { broken = true; } }), x = await w.told({ uses: { max_uses: 9 } }), u = w.sign(x);
  await w.send(u); assert.equal(w.runs.length, 1); broken = false; w.skip(4 * DAY); const r = claimsOf(await w.end(x, [u.id])); assert.deepEqual([r.status, r.actions[0].status], ["received", "received"]);
});

test("an erasure that stops half way never makes a late notice say that nothing ran", async t => {
  for (const kind of ["told", "named"]) {
    let broken = false;
    const w = await site03({ store: s => ({ ...s, take: async (k, id) => { if (broken && (k === "mandate" || k === "delegation")) throw new Error("the process stopped"); return s.take(k, id); } }) });
    t.after(() => w.close());
    const x = await w[kind](), u = kind === "told" ? w.sign(x) : w.approve(x), page = kind === "told" ? w.kit.mandates : w.kit.delegates;
    await w.send(u); await page.end("ann", x.id); w.skip(4 * DAY);
    broken = true; await assert.rejects(page.erase("ann")); broken = false;
    const r = claimsOf(await w.end(x, [u.id]));
    assert.equal(r.actions[0].status, "received", kind); assert.equal(r.status, "received", kind);
  }
});
