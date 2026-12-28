// Delegated approvers at the site (proposal 0014): what the vectors cannot say. What it shares with mandates is in mandates.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ActionNeedsPerson, createSiteKit } from "../src/index.mjs";
import { decodeJwt, newKey } from "../src/jose.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { claimsOf, DAY, nonce, site03, TOOLS } from "./v03-world.mjs";

const schema = name => JSON.parse(readFileSync(new URL(`../../drafts/v0.3/schemas/${name}.schema.json`, import.meta.url), "utf8"));
const site = async (t, o) => { const w = await site03(o); t.after(w.close); return w; }, gate = () => { let open; const shut = new Promise(done => { open = done; }); return { open, shut }; };
const until = async ok => { for (let n = 0; n < 300; n++) { const v = await ok(); if (v) return v; await new Promise(d => setTimeout(d, 5)); } throw new Error("it did not happen"); };

test("it needs no rules and no mandates, and a call runs once, as approved by another person and never by the account holder", async t => {
  const w = await site(t, { mandates: false, experimental: { field: false } }), d = await w.named(), a = w.approve(d), r = await w.send(a); assert.equal(r.answer, "runs"); assert.deepEqual(validate(schema("delegation-receipt-approved"), r.receipt.approved), []);
  assert.deepEqual([r.receipt.approved.statement_sha256, r.receipt.approved.delegation_sha256], [a.hash, d.id]); const [, , c] = w.runs[0]; assert.equal(c.approval, "delegated-webauthn-1"); assert.deepEqual(c.delegation, { id: d.id, delegate: d.d.delegate.id }); assert.ok(c.evidence.delegation);
  w.skip(2000); assert.equal((await w.send(a)).text, r.text); assert.equal((await w.send(a, { args: { station: "MAD-022", minutes: 45 } })).text, r.text, "the record is of what was signed"); assert.equal(w.runs.length, 1); assert.equal((await w.tools())[0]._meta, undefined);
  const [seen] = await w.kit.delegates.list("ann"); assert.deepEqual({ delegate: seen.delegate, provider: seen.provider, short: seen.short, actions: seen.actions, ended: seen.ended, calls: seen.calls.map(x => [x.tool, x.outcome]) }, { delegate: true, provider: "provider.example", short: d.id.slice(0, 8), actions: [{ tool: "reserve_charger", sensitiveAllowed: true }], ended: null, calls: [["reserve_charger", "done"]] }); assert.equal(JSON.stringify(seen).includes(d.d.delegate.id), false);
});

test("what the site keeps for the person is refused, whatever the delegation says; so is what the action itself refuses (check 14)", async t => {
  const w = await site(t, { run: () => { throw new ActionNeedsPerson("Not this one."); } }), d = await w.named({ names: ["pay_bill", "cancel_charger"] }); const r = await w.send(w.approve(d, { name: "pay_bill", args: { bill: "B" } })); assert.equal(r.answer, "needs_person"); assert.equal(r.receipt.executed.status, "not_done"); assert.equal(w.runs.length, 0);
  assert.equal((await w.send(w.approve(d, { name: "cancel_charger", args: { reservation: "R" } }))).answer, "needs_person"); assert.equal(w.runs.length, 1); const own = await w.own({ name: "cancel_charger", args: { reservation: "R" } }); assert.equal((await w.send(own)).answer, "error", "for the owner it is an ordinary refusal");
  await assert.rejects(site(t, { tools: TOOLS().map(x => x.personOnly ? { ...x, personOnly: "yes" } : x) }), /personOnly/);
});

test("a definition that changed: not covered, and the delegation goes on when it is the same again", async t => {
  const w = await site(t), d = await w.named(), other = TOOLS(); other[0].description += " More."; const next = await w.serve(createSiteKit({ ...w.options, actions: other.map(a => ({ ...a, run: () => "Never." })) })); assert.equal((await w.send(w.approve(d), { at: next })).answer, "not_covered"); assert.equal((await w.send(w.approve(d))).answer, "runs");
});

test("delegation-ended ends no connection, no other delegation and no mandate: the owner's call runs (T4 of D, T23, vector 18)", async t => {
  const w = await site(t), d = await w.named(), e = await w.named(), x = await w.told(), a = w.approve(d); await w.send(a); const r = await w.end(d, [a.id, "never-came"]); assert.equal(r.headers.get("content-type"), "application/agent-delegation-ack+jwt"); assert.deepEqual(validate(schema("delegation-ack"), { header: decodeJwt(r.text).header, claims: claimsOf(r) }), []); assert.deepEqual([claimsOf(r).status, claimsOf(r).delegation, claimsOf(r).actions.map(y => y.status)], ["already_executed", d.id, ["already_executed", "stopped"]]);
  assert.equal((await w.send(w.approve(d))).answer, "ended"); assert.equal((await w.send(w.approve(e))).answer, "runs"); assert.equal((await w.send(await w.own())).answer, "runs"); assert.equal((await w.send(w.sign(x))).answer, "runs"); assert.equal((await w.end(d, [], { exp: w.t + 90 * DAY + 31 })).status, 400, "90 days, not the 100 of a mandate"); assert.equal((await w.tell(d)).status, 400);
  // The end of one kind says nothing about the other, also with its number.
  assert.equal((await w.event(x.kind.ended, { connection: w.held.ref, mandate: e.id, exp: w.t + DAY, notice_id: "n", approvals: [] })).status, 200); assert.equal((await w.send(w.approve(e))).answer, "runs");
});

test("an end while a call commits; one that waits for the holder can only be confirmed by them, and not after the end", async t => {
  const ids = [], wait = gate(), w = await site(t, { run: async (args, c) => { ids.push(c.approvalId); if (args.station === "wait") { await wait.shut; return; } c.ran({ status: "awaiting_confirmation", arguments: args, recipients: [] }); return "The holder confirms."; } }), d = await w.named(), say = station => w.approve(d, { args: { station, minutes: 20 } });
  assert.equal((await w.send(say("A"))).receipt.executed.status, "awaiting_confirmation"); await w.send(say("B")); assert.equal(await w.kit.confirm("bob", ids[0]), false); assert.equal(await w.kit.confirm("ann", ids[0]), true); assert.equal(await w.kit.confirm("ann", ids[0]), false);
  const slow = w.send(say("wait")); await until(() => ids.length === 3); assert.equal((await w.form("/agent/delegates", { id: d.id })).status, 303, "the person ends it at the site"); assert.equal(await w.kit.confirm("ann", ids[1]), false); wait.open(); await slow;
  const r = claimsOf(await w.end(d, ids)); assert.deepEqual([r.status, ...r.actions.map(a => a.status)], ["already_executed", "already_executed", "stopped", "already_executed"]); assert.equal((await w.send(say("C"))).answer, "ended"); assert.deepEqual(w.made.map(e => [e.event, e.by]).filter(e => e[0] === "ended"), [["ended", "person"]]);
});

test("four at once: three. A thousand of a stranger's are nothing: it is refused until told (T24)", async t => {
  const w = await site(t); const said = await Promise.all((await Promise.all([1, 2, 3, 4].map(() => w.delegation()))).map(x => w.tell(x))); assert.deepEqual(said.map(r => r.status).sort(), [202, 202, 202, 400]); assert.equal((await w.send(w.approve(await w.delegation()))).answer, "403"); await w.kit.delegates.refuseAll("ann"); assert.equal((await w.kit.delegates.list("ann")).every(x => x.ended?.by === "person"), true); assert.equal((await w.tell(await w.delegation())).status, 400); assert.equal((await w.tell(await w.mandate())).status, 202, "mandates are another list");
});

test("a key at another page or RP ID than the owner's, or act with a member more, is no delegate of this connection", async t => {
  const w = await site(t); for (const cnf of [{ rp_id: "other.example" }, { origin: "https://other.example" }, { type: "webauthn-2" }]) assert.equal((await w.tell(await w.delegation({ cnf }))).status, 400); const d = await w.named(), a = w.approve(d);
  for (const act of [{ sub: d.d.delegate.id, act: { sub: "x" } }, { sub: "x" }, d.d.delegate.id, null]) assert.equal((await w.send(a, { act })).answer, "403"); assert.equal((await w.send(w.approve(d, { by: newKey() }))).answer, "403"); assert.equal((await w.send(a, { id: nonce() })).answer, "403"); assert.equal((await w.send(a)).answer, "runs");
});

test("the rules of the site hold a delegate as they hold the owner, and leaving is never held", async t => {
  const rules = [{ id: "one-a-day", kind: "rate", tools: ["reserve_charger"], limit: 1, window_seconds: DAY, per: "connection", text: "At most one reservation a day.", then: "hold", max_hold_hours: 24 }], w = await site(t, { rules }), d = await w.named({ names: ["reserve_charger", "cancel_charger"] });
  assert.equal((await w.send(await w.own())).answer, "runs"); w.skip(5); const a = w.approve(d), r = await w.send(a); assert.equal(r.answer, "hold"); assert.equal((await w.send(a)).text, r.text); assert.equal((await w.send(w.approve(d, { name: "cancel_charger", args: { reservation: "R" } }))).answer, "runs"); assert.equal((await w.kit.delegates.end("ann", d.id)), true);
});
