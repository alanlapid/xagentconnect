#!/usr/bin/env node
// A car that reserves its charger within limits that its owner signed, and a family that shares one account, on this
// machine: node examples/mandates/run.mjs plays everybody and tells each step. See README.md.
import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { softwareKey } from "../../provider-kit/src/holder.mjs";
import { DAY, HOUR, startWorld, TOOL } from "./world.mjs";

const { round } = Math;
/** log: gets each line of the story. Every sentence of it is checked before it is said. */
export async function play({ log = console.log } = {}) {
  const w = await startWorld(), { site } = w, ran = () => site.reservations.size, part = t => log(`\n${t}`); let n = 0; const say = t => log(`${++n}. ${t}`);
  /** Nothing runs in here: neither at the site nor in the count of either side. */
  const nothing = async (id, fn) => { const before = [ran(), (await w.state(id)).uses, (await w.listed(id)).calls.filter(c => c.unit).length], out = await fn(); assert.deepEqual([ran(), (await w.state(id)).uses, (await w.listed(id)).calls.filter(c => c.unit).length], before); return out; };
  /** The car asks, and its own program says no before anything leaves. */
  const kept = async (car, args, code) => { const sent = w.sent.length; await assert.rejects(w.drive(car, args), e => e.code === code); assert.equal(w.sent.length, sent); };
  try {
    part("A machine acts within a mandate");
    const ana = await w.person("ana"); assert.match((await ana.connect()).text, /ana@provider\.example<\/b>, under 0\.3/);
    say("Ana connects her account at the charger site to her agent, under version 0.3, with a passkey made for that site.");
    const car = w.car(), { id, review } = await ana.mandate(car); assert.match(review.text, /without asking you again/); assert.match(review.text, /At most 1 time in any 1 day, and 5 times in all/); assert.equal((await w.state(id)).state, "active"); assert.equal(ran(), 0);
    say(`Her car makes a key of its own and shows six digits. She types them, chooses two stations, 15 to 45 minutes and once in 24 hours, and signs once. The mandate is ${id.slice(0, 8)}.`);
    const page = await ana.go(`${w.S}/account`); assert.ok(page.text.includes(id.slice(0, 8)) && page.text.includes("End it")); assert.equal((await w.listed(id)).calls.length, 0); assert.ok(site.told.some(x => x.event === "created" && x.id === id));
    say("The site was told before the first use. It lists the same mandate on her account, with a button to end it.");
    assert.equal((await w.drive(car)).state, "answered"); assert.equal(ran(), 1); const [use] = (await w.provider.provider.mandates.record("ana", id)).uses; assert.equal(use.receipt.checked, "valid"); const first = w.lastCall(); assert.equal(first.typ, "agent-mandate-call+jwt");
    say("The car reserves a charger. Nobody was asked. The site checked both signatures, and the receipt that it signed holds.");

    part("Outside the mandate, nothing runs");
    await kept(car, { station: "BCN-001" }, "not_covered"); await kept(car, { minutes: 46 }, "not_covered"); await kept(car, { start: w.start(25) }, "not_covered");
    say("Another station, 46 minutes, or a time 25 hours ahead: the car's own program does not even sign it.");
    // From here on somebody has the key of the car and signs what they like, and somebody else has the call key of the provider and leaves out its checks.
    w.skip(DAY); const wrong = await w.makeUse(car, { arguments: { station: "BCN-001", minutes: 30, start: w.start() } });
    assert.deepEqual(await nothing(id, () => w.sendUse(wrong)), { status: 403, error: "not_covered", state: undefined, after: undefined }); assert.equal(await nothing(id, () => w.straight(w.around(first, wrong))), "not_covered");
    say("Signed all the same, with the car's real key: the provider refuses it. Sent past the provider's checks: the site refuses it too.");
    const good = await w.makeUse(car), thief = await w.makeUse(car, {}, { by: softwareKey() }), changed = { ...good, use: Buffer.from(Buffer.from(good.use, "base64url").toString().replace('"minutes":30', '"minutes":45')).toString("base64url") }; assert.notEqual(changed.use, good.use);
    for (const [x, made] of [[thief, thief], [changed, { ...changed, u: { ...good.u, arguments: { ...good.u.arguments, minutes: 45 } } }]]) { assert.equal((await nothing(id, () => w.sendUse(x))).error, "invalid_signature"); assert.equal(await nothing(id, () => w.straight(w.around(first, made))), "403"); }
    say("Signed with another key, or with 30 minutes made 45 after signing: the provider and the site refuse both.");
    assert.equal((await w.drive(car)).state, "answered"); assert.equal(ran(), 2); const second = w.lastCall(), { use: sent, signature } = car.disk.v.last;
    say("The next day, one more is within the limits: it runs. Being refused had cost it nothing.");
    const third = await nothing(id, () => w.drive(car)); assert.deepEqual([third.state, third.error], ["refused", "limit"]); const more = await w.makeUse(car); assert.equal(await nothing(id, () => w.straight(w.around(second, more))), "limit");
    say(`Another one on the same day is over the count. The provider says no, and when one may be next: in ${round(third.retryAfter / 3600)} hours. The site keeps its own count, and says no by itself.`);
    assert.equal(await nothing(id, () => w.again(second)), "401"); assert.equal(await nothing(id, () => w.straight(second)), "runs"); const clean = await w.makeUse(car, { seq: 1 });
    say("The same call again, byte for byte: 401. With a new token of the provider: the site answers what it had answered before, and does nothing again.");
    const copy = await nothing(id, () => w.sendUse(clean)); assert.equal(copy.error, "use_conflict"); assert.deepEqual((await w.state(id)).signals, ["sequence"]); assert.equal((await nothing(id, () => w.sendUse({ use: sent, signature }))).state, "answered"); await assert.rejects(w.drive(car), { code: "paused" });
    say("The use that ran, sent to the provider again, gets its old answer. One with a number that was used before looks like a copied key: refused, and the mandate is paused.");
    const look = await ana.go(`${w.P}/mandates/${id}/resume`); assert.match(look.text, /Somebody else may have a copy of its key/); await ana.sign(look, ana.siteKey); assert.equal((await w.state(id)).state, "active");
    say("Only Ana's passkey resumes it, on a screen that says why it stopped.");

    part("Ana ends it at the site");
    w.skip(DAY); const account = await ana.go(`${w.S}/account`), ended = await ana.go(`${w.S}/agent/mandates`, { form: { id } }); assert.equal(account.status, 200); assert.match(ended.text, /It ended \(person\)/);
    assert.equal((await w.state(id)).state, "active"); const refused = await w.drive(car); assert.equal(refused.state, "not_run"); assert.equal(ran(), 2); await w.until("the provider ends it too", async () => (await w.state(id)).state === "ended"); assert.match((await w.state(id)).say, /ended at the site/);
    say("One press, without a passkey. The car, which did not know, tries: nothing runs. The provider learns it from the answer, ends it too and tells her.");
    await assert.rejects(w.drive(car), { code: "ended" }); const after = await w.makeUse(car, {}, { mandate: id }); assert.equal((await w.sendUse(after)).error, "ended"); assert.equal(await w.straight(w.around(second, after)), "ended"); assert.equal(ran(), 2);
    say("From then on every use gets `ended`, at the provider and at the site.");

    part("Ana ends it at the provider");
    const next = await ana.mandate(car, { max_uses: 3, total: 5 }); assert.notEqual(next.id, id); assert.equal((await w.drive(car)).state, "answered"); assert.equal(ran(), 3); const call = w.lastCall(), waiting = await w.makeUse(car);
    await ana.post(await ana.go(`${w.P}/mandates/${next.id}`), `mandates/${next.id}/end`); assert.equal((await w.state(next.id)).state, "ended"); await w.until("the site confirms", async () => /The site says that it stopped/.test((await w.state(next.id)).say)); assert.equal((await w.listed(next.id)).ended.by, "provider");
    say("A new mandate, with a new key, and a use of it. Then one press at the provider. The site confirms with a signed answer, and says that one action had run before.");
    assert.equal((await w.sendUse(waiting)).error, "ended"); assert.equal(await w.straight(w.around(call, waiting)), "ended"); await assert.rejects(w.drive(car), { code: "ended" }); assert.equal(ran(), 3);
    say("A use that the car had signed before the end does not run: not through the provider, and not past it.");

    part("A mandate runs out by itself");
    const short = await ana.mandate(car, { days: 1, max_uses: 5, total: 5 }); assert.equal((await w.drive(car)).state, "answered"); assert.equal(ran(), 4); const old = w.lastCall(), stale = await w.makeUse(car);
    w.skip(6 * 60_000); assert.equal((await w.sendUse(stale)).error, "not_valid_now"); assert.equal(await w.straight(w.around(old, stale)), "403"); say("A signed use lives five minutes. Sent after six, it does not run, on either side.");
    w.skip(DAY); const dead = await w.makeUse(car, {}, { mandate: short.id }); assert.equal((await w.sendUse(dead)).error, "ended"); assert.equal(await w.straight(w.around(old, dead)), "403"); await assert.rejects(w.drive(car), { code: "ended" }); assert.equal(ran(), 4); say("And a day later the mandate itself is over. Nobody had to remember it.");

    part("A family: two people, two permissions, one account");
    const bo = await w.person("bo"), cleo = await w.person("cleo"), forBo = await ana.delegate(bo, ["reserve_charger", "cancel_charger"]), forCleo = await ana.delegate(cleo, ["list_reservations"], { sensitive: ["list_reservations"] });
    const people = await ana.go(`${w.S}/account`); for (const d of [forBo, forCleo]) assert.ok(people.text.includes(d.id.slice(0, 8))); assert.doesNotMatch(people.text, /bo@|cleo@/);
    say("Ana lets Bo reserve and cancel, and lets Cleo see the reservations. Each told her a code by telephone, and has a passkey for this alone. The site lists two people, and not their names.");
    const booked = await bo.actFor(forBo.id, TOOL, { station: "BCN-001", minutes: 60, start: w.start() }); assert.equal(booked.status, "sent"); assert.equal(booked.receipt.state, "valid"); assert.equal(ran(), 5); assert.equal([...site.reservations.values()].at(-1).account, "ana");
    const seen = await cleo.actFor(forCleo.id, "list_reservations", {}); assert.equal(seen.status, "sent"); assert.match(seen.answer.text, /BCN-001/); await w.until("Ana is told of both", async () => w.provider.events.filter(e => e.type === "delegated-call" && e.ownerId === "ana" && e.state === "sent").length === 2);
    say("Bo reserves, and Cleo reads the list. Each approved the exact call with their own passkey, and Ana was told of both.");
    const P = w.provider.provider.delegations, no = (who, d, tool, args) => assert.rejects(P.propose(who.id, d.id, { tool, args, instruction: tool }), e => [403, 404].includes(e.status));
    await no(cleo, forCleo, "cancel_charger", { reservation: "R-5" }); await no(bo, forBo, "list_reservations", {}); await no(cleo, forBo, "cancel_charger", { reservation: "R-5" }); await no(bo, forBo, "close_account", {}); assert.equal(ran(), 5);
    say("Cleo cannot cancel, Bo cannot see the list, neither can use what the other has, and nobody but Ana can ask to close the account.");
    await ana.go(`${w.S}/agent/delegates`, { form: { id: forBo.id } }); const denied = await bo.actFor(forBo.id, "cancel_charger", { reservation: "R-5" }); assert.equal(denied.status, "refused"); assert.equal(ran(), 5); await w.until("the provider ends it", async () => (await P.list("bo")).find(d => d.id === forBo.id).state === "ended");
    assert.equal((await cleo.actFor(forCleo.id, "list_reservations", {})).status, "sent"); assert.equal((await ana.act("cancel_charger", { reservation: "R-5" })).status, "sent"); assert.equal(ran(), 4);
    say("Ana ends Bo's at the site. He approves one more, and it does not run. Cleo's goes on, and Ana cancels the reservation herself.");

    part("The end of everything");
    const final = await ana.mandate(car, { max_uses: 5, total: 5 }); assert.equal((await w.drive(car)).state, "answered"); assert.equal(ran(), 5); const f = w.lastCall(), ready = await w.makeUse(car);
    await ana.go(`${w.S}/agent/disconnect`, { form: {} }); await w.until("the provider ends all", async () => (await w.state(final.id)).state === "ended" && (await P.list("cleo")).every(d => d.state === "ended"));
    assert.equal((await w.sendUse(ready)).error, "ended"); assert.equal(await w.straight(w.around(f, ready)), "401"); assert.equal(ran(), 5);
    say("Ana disconnects the site. The car's last mandate and Cleo's permission end with it, on both sides.");
    assert.deepEqual(w.errors.filter(e => !/mandate of|delegation of/.test(e)), []);
    return w.errors;
  } finally { await w.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  await play(); console.log("\nAll of it happened on this machine, over HTTP, between the two kits, with test keys.");
}
