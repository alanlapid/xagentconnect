// Both real kits, over HTTP, with both modules of version 0.3 (proposals 0016 and 0014). First the story of run.mjs; then
// what can go wrong between two servers: a site that is out of reach, a lost answer, an end that meets an action, a changed tool.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHolder, fileState } from "../../../provider-kit/src/holder.mjs";
import { newKey } from "../../../site-kit/src/jose.mjs";
import { ActionNeedsPerson, createMemoryStore } from "../../../site-kit/src/index.mjs";
import { random, signJwt } from "../../../provider-kit/src/jose.mjs";
import { definitionHash } from "../../../provider-kit/src/index.mjs";
import { ACTIONS, served } from "../charger.mjs";
import { REVIEWED } from "../provider.mjs";
import { play } from "../run.mjs";
import { DAY, HOUR, startWorld, TOOL } from "../world.mjs";

const MINUTE = 60_000;
/** A world with Ana connected. fn gets it, Ana, and a car. */
async function world(options, fn) {
  const w = await startWorld(options); try { const ana = await w.person("ana"); await ana.connect(); await fn(w, ana, w.car()); } finally { await w.close(); }
}
const ran = w => w.site.reservations.size, events = (w, kind) => w.sent.filter(x => x.url === "/agent/events").map(x => JSON.parse(Buffer.from(x.body.split(".")[1], "base64url"))).filter(x => x.events[`urn:agent-handle:event:${kind}`]);
const units = async (w, id) => [(await w.state(id)).uses, (await w.listed(id)).calls.filter(c => c.unit).length], file = async (w, id) => w.provider.provider.mandates.record("ana", id);
const delegation = async (w, id, who = "ana") => (await w.provider.provider.delegations.list(who)).find(d => d.id === id);

test("the story of run.mjs, with each of its sentences checked", async () => { const lines = []; assert.deepEqual((await play({ log: l => lines.push(l) })).filter(e => !/^site, (mandate|delegation) of /.test(e)), []); assert.equal(lines.filter(l => /^\d+\. /.test(l)).length, 23); });

test("a site that is out of reach: nothing is used before it took the mandate, and it hears of an end when it is back", () => world({}, async (w, ana, car) => {
  w.down = true; const { id } = await ana.mandate(car); assert.equal((await w.state(id)).state, "pending"); await assert.rejects(w.drive(car), { code: "pending" }); assert.equal((await w.sendUse(await w.makeUse(car, {}, { mandate: id }))).error, "paused");
  w.down = false; w.skip(MINUTE); await w.until("the site takes it", async () => (await w.state(id)).state === "active"); assert.equal((await w.drive(car)).state, "answered"); assert.equal(ran(w), 1);
  w.down = true; await ana.post(await ana.go(`${w.P}/mandates/${id}`), `mandates/${id}/end`); assert.equal((await w.state(id)).state, "ended"); await assert.rejects(w.drive(car), { code: "ended" }); assert.equal((await w.listed(id)).ended, null);
  w.down = false; w.skip(HOUR); await w.until("the site hears of it", async () => (await w.listed(id)).ended?.by === "provider"); await w.until("and says so", async () => /The site says/.test((await w.state(id)).say)); assert.ok(w.site.told.some(x => x.event === "ended" && x.id === id));
}));

test("the owner disconnects while the site is out of reach, and it comes back after more than a day: it shows neither the connection nor the mandate as on", () => world({}, async (w, ana, car) => {
  const { id } = await ana.mandate(car, { days: 90 }), one = w.provider.provider; w.down = true; await ana.post(await ana.go(`${w.P}/mandates/${id}`), `mandates/${id}/end`); await one.connections.end("ana", ana.connection.id);
  const settle = async () => { for (let n = 0; n < 3; n++) { await one.tick(); await new Promise(done => setTimeout(done, 40)); } }; for (let h = 0; h < 27; h++) { w.skip(HOUR); await settle(); } assert.equal((await w.listed(id)).ended, null); assert.match((await one.connections.ended("ana"))[0].say, /did not confirm/);
  w.down = false; w.skip(6 * HOUR); await w.until("the site hears of it", async () => { await settle(); return !await w.site.agents.connection("ana"); }); assert.equal((await w.site.agents.mandates.file("ana", id)).ended.by, "connection"); assert.ok(!(await w.site.agents.mandates.list("ana")).some(m => !m.ended)); await w.until("and says so", async () => /The site says that it stopped/.test((await one.connections.ended("ana"))[0].say));
}));

test("a site that never says that a mandate ended: the next one waits an hour at most, and the owner is told why before signing", () => world({}, async (w, ana, car) => {
  const { id } = await ana.mandate(car); w.lose = (req, text) => req.url === "/agent/events" && Buffer.from(text.split(".")[1], "base64url").includes("mandate-ended"); await ana.post(await ana.go(`${w.P}/mandates/${id}`), `mandates/${id}/end`);
  const other = w.car(), next = await ana.mandate(other); assert.ok(next.review.text.includes(`has not said that it ended ${id.slice(0, 8)}`)); assert.equal((await w.state(next.id)).state, "pending"); await assert.rejects(w.drive(other), { code: "pending" }); assert.equal(events(w, "mandate-created").length, 1);
  w.skip(50 * MINUTE); await new Promise(done => setTimeout(done, 400)); assert.equal((await w.state(next.id)).state, "pending"); w.skip(11 * MINUTE); await w.until("the next one starts", async () => (await w.state(next.id)).state === "active"); assert.equal((await w.drive(other)).state, "answered"); assert.equal(ran(w), 1);
  assert.equal((await w.sendUse(await w.makeUse(car, {}, { mandate: id }))).error, "ended"); assert.equal(ran(w), 1);
}));

test("a lost answer: the same use is asked for again, runs once and costs one unit", () => world({}, async (w, ana, car) => {
  const { id } = await ana.mandate(car, { max_uses: 3 }); let lost = 0; w.lose = req => req.headers["mcp-method"] === "tools/call" && lost++ < 2;
  const first = await w.drive(car, {}, "today"); assert.ok(["pending", "answered"].includes(first.state)); await w.until("an answer", async () => { w.skip(2000); return (await car.resume({ patience: 0 })).state === "answered"; });
  assert.equal(ran(w), 1); assert.ok(lost >= 3); assert.deepEqual(await units(w, id), [1, 1]); assert.equal((await w.state(id)).state, "active"); assert.equal((await file(w, id)).uses[0].receipt.checked, "valid");
}));

test("an end that meets an action: before its effect it does not run, and after it the site says so", async () => {
  for (const when of ["before", "after"]) {
    let go, reached; const wait = new Promise(done => { go = done; }), there = new Promise(done => { reached = done; });
    await world({ site: { [when]: async name => { if (name === TOOL) { reached(); await wait; } } } }, async (w, ana, car) => {
      const { id } = await ana.mandate(car), use = w.drive(car); await there; await ana.post(await ana.go(`${w.P}/mandates/${id}`), `mandates/${id}/end`);
      await w.until("the site hears of it", async () => (await w.listed(id)).ended?.by === "provider"); assert.equal(ran(w), when === "before" ? 0 : 1); go(); await use.catch(() => {});
      w.skip(HOUR); await w.until("the last word of the site", async () => (await file(w, id)).ended.notice.state !== "received"); assert.equal((await file(w, id)).ended.notice.state, when === "before" ? "stopped" : "already_executed"); assert.equal(ran(w), when === "before" ? 0 : 1);
      const x = await w.until("the receipt of the late answer", async () => (await file(w, id)).uses[0].receipt); assert.equal(x.checked, "valid");
    });
  }
});

test("the site changes the tool: the mandate ends on both sides, and does not come back with the old tool", () => world({}, async (w, ana, car) => {
  const { id } = await ana.mandate(car, { max_uses: 5 }); assert.equal((await w.drive(car)).state, "answered"); const before = w.lastCall(), made = await w.makeUse(car);
  await w.restart({ actions: ACTIONS.map(a => a.name === TOOL ? { ...a, description: "Reserves a charger. It may cost something." } : a) });
  assert.equal(await w.straight(w.around(before, made)), "ended"); assert.equal((await w.listed(id)).ended.by, "changed"); assert.equal((await w.sendUse(await w.makeUse(car))).error, "ended"); assert.equal(ran(w), 0); assert.match((await w.state(id)).say, /^Ended/);
  await w.restart(); await assert.rejects(w.drive(car), { code: "ended" }); assert.equal(await w.straight(w.around(before, await w.makeUse(car, {}, { mandate: id }))), "ended");
  // The provider reads the list again by itself, and then the owner can sign a new one.
  await w.until("the old tool is offered again", async () => { w.skip(HOUR); return (await w.provider.provider.actions.tools("ana", ana.connection.id)).some(t => t.name === TOOL && !/cost/.test(t.description)) && !!await ana.mandate(car).catch(() => null); }); assert.equal((await car.status()).state, "active"); assert.equal((await w.drive(car)).state, "answered");
}));

test("what the site wants a person for, and an action that gives no account of itself, pause the mandate", async () => {
  for (const [what, more, signals, back] of [
    ["the action asks for the person", { before: n => { if (n === TOOL) throw new ActionNeedsPerson("Come in person."); } }, ["needs_person"], true],
    ["it would wait for a confirmation", { before: (n, c) => { if (n === TOOL) { c.ran({ status: "awaiting_confirmation", arguments: {}, recipients: [] }); return "Confirm it on our page."; } } }, ["needs_person"], true],
    ["it breaks half way", { before: n => { if (n === TOOL) throw new Error("the database is gone"); } }, null, false]]) await world({ site: more }, async (w, ana, car) => {
    const { id } = await ana.mandate(car, { max_uses: 5 }), r = await w.drive(car); assert.equal(ran(w), 0, what);
    if (signals) { assert.equal(r.state, "not_run", what); const m = await w.state(id); assert.deepEqual([m.state, m.signals], ["paused", signals], what); assert.deepEqual(await units(w, id), back ? [0, 0] : [1, 1], what); }
    else { w.skip(20 * MINUTE); await w.until("it is not known", async () => (await w.state(id)).state === "paused"); assert.deepEqual((await w.state(id)).signals, ["unknown"]); assert.deepEqual(await units(w, id), [1, 1], what); }
  });
});

test("a full charger costs no unit on either side, and five of them ask for the owner", async () => {
  const { ActionRefused } = await import("../../../site-kit/src/index.mjs");
  await world({ site: { before: n => { if (n === TOOL) throw new ActionRefused("That charger is taken."); } } }, async (w, ana, car) => {
    const { id } = await ana.mandate(car, { max_uses: 1 }); for (let n = 0; n < 5; n++) assert.equal((await w.drive(car)).state, "answered_with_error"); assert.deepEqual(await units(w, id), [0, 0]); assert.deepEqual((await w.state(id)).signals, ["refused"]);
  });
});

test("the person refuses all at the site: nothing new is taken until they allow it, also with a good signature", () => world({}, async (w, ana, car) => {
  const one = await ana.mandate(car), bo = await w.person("bo"); await ana.go(`${w.S}/agent/mandates`, { form: { all: "refuse" } }); assert.equal((await w.listed(one.id)).ended.by, "person"); await assert.rejects(async () => { const r = await w.drive(car); if (r.state === "not_run") throw new Error("not run"); });
  const two = await ana.mandate(car), s = await w.state(two.id); assert.equal(s.state, "ended"); assert.match(s.say, /did not take it/); assert.equal(await w.listed(two.id), undefined);
  const d = await ana.delegate(bo, ["reserve_charger"]); assert.equal((await delegation(w, d.id)).state, "active"); // one kind is not the other
  await ana.go(`${w.S}/agent/mandates`, { form: { all: "allow" } }); assert.equal((await w.state((await ana.mandate(car)).id)).state, "active"); assert.equal((await w.drive(car)).state, "answered"); assert.equal(ran(w), 1);
}));

test("three at a time on both sides; the total ends one on both, and no event is needed", () => world({}, async (w, ana) => {
  const cars = [w.car(), w.car(), w.car(), w.car()], ids = []; for (const c of cars.slice(0, 3)) ids.push((await ana.mandate(c, { max_uses: 1, total: 1 })).id); await assert.rejects(ana.mandate(cars[3]), /three|3/i);
  assert.equal((await w.drive(cars[0])).state, "answered"); assert.equal((await w.state(ids[0])).state, "ended"); assert.equal((await w.listed(ids[0])).ended.by, "total"); assert.equal(events(w, "mandate-ended").length, 0);
  assert.equal((await w.state((await ana.mandate(cars[3])).id)).state, "active"); assert.equal((await w.drive(cars[3])).state, "answered"); assert.equal(ran(w), 2);
}));

test("two uses at once: one runs. And a device that was switched off goes on from its file, with no number twice", () => world({}, async (w, ana, car) => {
  const { id } = await ana.mandate(car, { max_uses: 1 }), [a, b] = [await w.makeUse(car), await w.makeUse(car)], r = await Promise.all([w.sendUse(a), w.sendUse(b)]); assert.equal(r.filter(x => x.state === "answered").length, 1); assert.equal(ran(w), 1); assert.deepEqual(await units(w, id), [1, 1]);
  const dir = await mkdtemp(join(tmpdir(), "car-")); try {
    const disk = fileState(join(dir, "holder.json")), on = () => createHolder({ now: w.now, state: disk, send: async (url, init) => { const x = await fetch(url.replace("https://provider.example", w.provider.browserOrigin), init); return { status: x.status, headers: x.headers, text: await x.text() }; }, sleep: async () => {} });
    const first = Object.assign(on(), { disk: {} }), m = await ana.mandate(first, { max_uses: 5 }); assert.equal((await w.drive(first)).state, "answered"); assert.equal((await w.drive(on())).state, "answered"); assert.equal((await on().status()).last_seq, 2); assert.deepEqual((await w.state(m.id)).signals, []); assert.equal(ran(w), 3);
  } finally { await rm(dir, { recursive: true, force: true }); }
}));

test("an account recovery, a month without use and new keys of the site stop it; only the passkey starts it again", () => world({}, async (w, ana, car) => {
  const { id } = await ana.mandate(car, { max_uses: 5, days: 90 }), stopped = async signal => { assert.equal((await w.sendUse(await w.makeUse(car))).error, "paused", signal); assert.deepEqual((await w.state(id)).signals, [signal]); }, resume = async () => { const page = await ana.go(`${w.P}/mandates/${id}/resume`); if (page.text.includes("data-passkey")) await ana.sign(page, ana.siteKey); return (await w.state(id)).state; };
  w.people.ana.recovering = true; await stopped("recovery"); assert.equal(await resume(), "paused"); w.people.ana.recovering = false; assert.equal(await resume(), "active"); assert.equal((await w.drive(car)).state, "answered");
  await w.days(31); await stopped("idle"); assert.equal(await resume(), "active"); assert.equal((await w.drive(car)).state, "answered"); // counted from resuming, not from the last use
  await w.restart({ keys: [newKey()] }); w.skip(2 * HOUR); await w.until("the new keys are seen", async () => { w.skip(HOUR); await w.sendUse(await w.makeUse(car)); return (await w.state(id)).signals.includes("site_changed"); }); assert.equal(await resume(), "paused"); w.skip(25 * HOUR); assert.equal(await resume(), "active"); assert.equal((await w.drive(car)).state, "answered"); assert.equal(ran(w), 1);
}));

test("a delegate who leaves, a date that passes, and a call that was approved before the end", () => world({}, async (w, ana) => {
  const bo = await w.person("bo"), cleo = await w.person("cleo"), a = await ana.delegate(bo, ["reserve_charger"]), args = { station: "BCN-001", minutes: 60, start: w.start() }; assert.equal((await bo.actFor(a.id, TOOL, args)).status, "sent"); const call = w.lastCall();
  assert.equal(call.typ, "agent-delegated-call+jwt"); assert.equal(await w.straight(call), "runs"); assert.equal(ran(w), 1); assert.equal(await w.straight(call, { claims: { act: { sub: "d_somebody_else_entirely_1" } } }), "runs"); assert.equal(ran(w), 1); // the same call again, by whom ever, is its old answer
  assert.equal(await w.straight(call, { claims: { approval_id: "another-approval-of-the-same-call" } }), "403"); assert.equal(await w.straight(call, { typ: "agent-call+jwt" }), "403"); assert.equal(await w.straight(call, { typ: "agent-mandate-call+jwt" }), "403");
  await bo.post(await bo.go(`${w.P}/delegations/${a.id}`), `delegations/${a.id}/end`); assert.equal((await delegation(w, a.id)).state, "ended"); await w.until("the site hears of it", async () => (await w.listed(a.id, "delegates")).ended?.by === "provider"); await assert.rejects(bo.actFor(a.id, TOOL, args));
  const b = await ana.delegate(cleo, ["reserve_charger"], { days: 1 }); assert.equal((await cleo.actFor(b.id, TOOL, args)).status, "sent"); w.skip(DAY + MINUTE); await assert.rejects(cleo.actFor(b.id, TOOL, args)); assert.equal((await delegation(w, b.id)).state, "ended"); assert.equal((await w.listed(b.id, "delegates")).ended.by, "date"); assert.equal(ran(w), 2); assert.equal(events(w, "delegation-ended").length, 1);
}));

test("what version 0.2 has works on a connection of 0.3 between the two kits: the bell", async () => {
  const rung = []; await world({ site: { extra: { bell: true }, onUpdate: x => { rung.push(x); } } }, async (w, ana) => {
    const { id } = await w.site.agents.send("ana", "Is Tuesday good?"), box = w.provider.provider.messages, [m] = await w.until("the message", async () => { const l = await box.list("ana"); return l.length ? l : null; }), home = await ana.go(`${w.P}/messages/${m.id}`);
    const review = await ana.go(new URL(home.forms.find(f => /name="text"/.test(f.inner)).action, home.url).href, { form: { ...Object.fromEntries([...home.text.matchAll(/type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(x => [x[1], x[2]])), text: "Yes." } }); await ana.sign(review).catch(() => {});
    await w.until("the ring", async () => rung.length); assert.equal(rung[0].id, id); assert.equal(rung[0].replies.at(-1).text, "Yes.");
  });
});

test("a tool with a description of 4,000 characters, close to the most that every provider takes, goes through both kits, whole", async () => {
  const long = { ...ACTIONS[0], description: `Reserves a charger. ${"\u00e9\u20ac ".repeat(1300)}`.trim() }, actions = [long, ...ACTIONS.slice(1)];
  await world({ site: { actions }, provider: { mandates: { tools: [{ ...REVIEWED, hash: definitionHash(served(long)) }] } } }, async (w, ana, car) => {
    const { id } = await ana.mandate(car); assert.equal((await w.drive(car)).state, "answered"); assert.ok(w.lastCall().raw.length > 10_000); assert.deepEqual(await units(w, id), [1, 1]); assert.equal((await file(w, id)).uses[0].receipt.checked, "valid");
  });
});

test("a site that was out of reach for days: it hears of the end when it is back, with nobody signing anything", () => world({}, async (w, ana, car) => {
  const { id } = await ana.mandate(car); w.down = true; await ana.post(await ana.go(`${w.P}/mandates/${id}`), `mandates/${id}/end`); for (let n = 0; n < 5; n++) { w.skip(6 * HOUR); await w.provider.provider.tick(); } assert.match((await w.state(id)).say, /did not confirm/);
  w.down = false; assert.equal((await w.listed(id)).ended, null); await w.days(1); await w.until("the site hears of it", async () => (await w.listed(id)).ended?.by === "provider"); await w.until("and says so", async () => /The site says/.test((await w.state(id)).say));
}));

test("dates that a holder chooses do not put two windows into one", () => world({}, async (w, ana, car) => {
  const { id } = await ana.mandate(car, { max_uses: 1, hours: 1 }), at = d => { const t = Math.floor(w.now() / 1000); return { iat: t + d, exp: t + d + 900, arguments: { station: "MAD-014", minutes: 30, start: w.start(1) } }; }; w.skip(20 * MINUTE);
  assert.equal((await w.sendUse(await w.makeUse(car, at(-890)))).state, "answered"); w.skip(HOUR - 920_000); const r = await w.sendUse(await w.makeUse(car, at(30))); assert.equal(r.error, "limit"); assert.equal(ran(w), 1);
  w.skip(r.after * 1000); assert.equal((await w.drive(car)).state, "answered"); assert.deepEqual(await units(w, id), [2, 2]);
}));

test("two accounts at one site: each sees, uses and ends only its own", () => world({}, async (w, ana, car) => {
  const bo = await w.person("bo"), van = w.car(); await bo.connect(); assert.match((await bo.go(`${w.S}/account`)).text, /bo@provider\.example/); assert.match((await ana.go(`${w.S}/account`)).text, /ana@provider\.example/);
  const a = await ana.mandate(car, { max_uses: 3 }), b = await bo.mandate(van, { max_uses: 3 }), of = who => [...w.site.reservations.values()].filter(r => r.account === who).length, live = async (id, who) => [(await w.state(id, who))?.state, (await w.listed(id, "mandates", who))?.ended];
  assert.deepEqual([await w.listed(a.id, "mandates", "bo"), await w.listed(b.id)], [undefined, undefined]); assert.deepEqual([await w.state(a.id, "bo"), await w.state(b.id)], [undefined, undefined]);
  assert.equal((await w.drive(car)).state, "answered"); const hers = w.lastCall(); assert.deepEqual([of("ana"), of("bo")], [1, 0]); assert.equal((await w.drive(van)).state, "answered"); const his = w.lastCall(); assert.deepEqual([of("ana"), of("bo")], [1, 1]); assert.notEqual(hers.claims.sub, his.claims.sub);
  // A good use of one, under the call token of the other; and a mandate of one, told for the connection of the other.
  const next = w.around(hers, await w.makeUse(car)); assert.equal(await w.straight(next, { claims: { sub: his.claims.sub } }), "403"); assert.equal(await w.straight({ ...next, claims: { ...his.claims, approval_id: next.claims.approval_id } }), "403"); assert.deepEqual([of("ana"), of("bo")], [1, 1]);
  const sent = events(w, "mandate-created"), mine = sent.find(e => e.sub === hers.claims.sub), other = sent.find(e => e.sub === his.claims.sub), key = "urn:agent-handle:event:mandate-ended", end = async (claims, ref, id) => (await fetch(`${w.S}/agent/events`, { method: "POST", headers: { "content-type": "application/secevent+jwt" }, body: await signJwt(w.provider.keys.current(), "secevent+jwt", { iss: claims.iss, aud: claims.aud, sub: claims.sub, iat: Math.floor(w.now() / 1000), jti: random(18), events: { [key]: { connection: ref, mandate: id, exp: Math.floor(w.now() / 1000) + 3600, notice_id: `mn_${random(18)}`, approvals: [] } } }) })).status;
  const ref = e => Object.values(e.events)[0].connection; assert.equal(await end(other, ref(mine), a.id), 400); assert.equal(await end(other, ref(other), a.id), 200, "for him it is one that nobody knows"); assert.deepEqual(await live(a.id, "ana"), ["active", null]);
  // By the pages of each side, and by the functions behind them.
  assert.equal((await bo.go(`${w.S}/agent/mandates`, { form: { id: a.id } })).status, 404); assert.equal((await bo.go(`${w.P}/mandates/${a.id}`)).status, 404); assert.equal(await w.provider.provider.mandates.end("bo", a.id), false); assert.equal(await w.site.agents.mandates.file("bo", a.id), null); assert.deepEqual(await live(a.id, "ana"), ["active", null]);
  await bo.go(`${w.S}/agent/mandates`, { form: { all: "refuse" } }); assert.equal((await live(b.id, "bo"))[1].by, "person"); assert.deepEqual(await live(a.id, "ana"), ["active", null]); assert.equal((await w.drive(car)).state, "answered"); assert.deepEqual([of("ana"), of("bo")], [2, 1]);
  await w.site.agents.disconnect("bo"); assert.equal(await w.site.agents.connection("bo"), null); assert.equal((await w.drive(car)).state, "answered"); assert.deepEqual([of("ana"), of("bo")], [3, 1]); assert.deepEqual(await units(w, a.id), [3, 3]);
}));

test("the site stops after each write of a use, and starts again: at most one execution, one unit on each side, and nothing over the limits", { timeout: 300_000 }, async () => {
  for (let stop = 1; stop < 40; stop++) {
    const inner = createMemoryStore({ now: () => world_.now() }); let world_ = { now: Date.now }, writes = 0, on = false, dead = false, done = false;
    const dies = { ...Object.fromEntries(Object.entries(inner).map(([k, f]) => [k, typeof f !== "function" ? f : async (...a) => { if (dead) throw new Error("the process is gone"); const out = await f(...a); if (on && ["create", "replace", "take"].includes(k) && ++writes === stop) dead = true; return out; }])) };
    await world({ site: { store: dies } }, async (w, ana, car) => {
      world_ = w; const { id } = await ana.mandate(car, { max_uses: 1 }), before = w.site.reservations; on = true; const said = await w.drive(car, {}, "today"); on = false; done = !dead; const all = () => before.size + (w.site.reservations === before ? 0 : w.site.reservations.size);
      if (done) { assert.equal(said.state, "answered"); return; }
      await w.restart({ store: inner }); const r = await w.until("a last word", async () => { w.skip(20_000); const x = await car.resume({ patience: 0 }); return x.state === "pending" ? null : x; });
      // Once the record of the call exists nobody can tell whether it ran: then it is not done again, and the owner is asked.
      assert.ok(["answered", "unknown"].includes(r.state), `write ${stop}: ${r.state}`); assert.ok(all() <= 1, `write ${stop}`); if (r.state === "answered") assert.equal(all(), 1); assert.deepEqual(await units(w, id), [1, 1], `write ${stop}`); assert.equal((await w.state(id)).state, r.state === "unknown" ? "paused" : "active");
      assert.ok(["limit", "paused"].includes((await w.sendUse(await w.makeUse(car))).error)); assert.ok(all() <= 1);
    });
    if (done) return assert.ok(stop > 5);
  }
  assert.fail("it never got to the end");
});
