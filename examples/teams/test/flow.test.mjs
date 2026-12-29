// Both real kits, over HTTP, with a small team (proposal 0017): the story of run.mjs, and what can go wrong.
import test from "node:test";
import assert from "node:assert/strict";
import { DAY, startWorld, TOOL } from "../../mandates/world.mjs";
import { agree, CANCEL, play, TEAM } from "../run.mjs";

const R = { reservation: "R-1" }, args = w => ({ station: "MAD-014", minutes: 30, start: w.start() });
/** A world with Ana connected, and as many others as fn takes. */
async function world(options, fn) { const w = await startWorld({ ...TEAM, ...options }); try { const all = []; for (const id of TEAM.ids) all.push(await w.person(id)); await all[0].connect(); await fn(w, w.provider.provider.delegations, ...all); } finally { await w.close(); } }

test("the story of run.mjs, with each of its sentences checked", async () => { const lines = []; assert.deepEqual((await play({ log: l => lines.push(l) })).filter(e => !/^site, delegation of /.test(e)), []); assert.equal(lines.length, 6); });

test("without maxDelegates at the site, or without team at the provider, the fourth is refused before anything is signed for the site", async () => {
  for (const options of [{ site: {} }, { provider: { delegates: { review: TEAM.provider.delegates.review } } }]) await world(options, async (w, team, ana, ...others) => {
    for (const p of others.slice(0, 3)) await ana.delegate(p, [TOOL]); await assert.rejects(ana.delegate(others[3], [TOOL]), /three already/); assert.equal((await w.site.agents.delegates.list("ana")).length, 3);
  });
});

test("the site takes fewer than before: who is there stays, and nobody new comes until there is room", () => world({ site: { maxDelegates: 4 } }, async (w, team, ana, bo, cleo, dan, eva) => {
  const all = []; for (const p of [bo, cleo, dan, eva]) all.push(await ana.delegate(p, [TOOL])); await w.restart({ maxDelegates: undefined }); w.skip(DAY); assert.equal((await eva.actFor(all[3].id, TOOL, args(w))).status, "sent");
  await assert.rejects(ana.delegate(bo, [CANCEL]), /three already/); await team.remove("ana", all[0].id); await assert.rejects(ana.delegate(bo, [CANCEL]), /three already/); await team.remove("ana", all[1].id); await w.until("both ends are known", async () => (await w.site.agents.delegates.list("ana")).filter(d => d.ended).length === 2); const d = await ana.delegate(bo, [CANCEL]); assert.equal((await team.list("ana")).find(x => x.id === d.id).state, "active");
}));

test("the second person is somebody else, may do the same, and still may when the first one signs", () => world({}, async (w, team, ana, bo, cleo, dan) => {
  const forBo = await ana.delegate(bo, [TOOL, CANCEL], { second: [CANCEL] }), forDan = await ana.delegate(dan, [CANCEL]); await ana.delegate(cleo, [TOOL]); await bo.actFor(forBo.id, TOOL, args(w)); const size = () => w.site.reservations.size, ask = async () => (await team.propose("bo", forBo.id, { tool: CANCEL, args: R, instruction: "cancel R-1" })).id;
  const one = await ask(), at = `${w.P}/delegated/${one}`; await assert.rejects(agree(w, bo, one)); assert.equal((await bo.go(at, { form: { csrf: /name="csrf" value="([^"]*)"/.exec((await bo.go(`${w.P}/delegations/${forBo.id}`)).text)[1], decision: "approve", assertion: "{}" } })).status, 409); assert.deepEqual(await team.toAgree("bo"), []); assert.deepEqual(await team.toAgree("cleo"), []); assert.equal(size(), 1);
  // Dan agrees, and leaves before Bo signs. His yes does not count any more, and Ana can give hers.
  await agree(w, dan, one); const screen = await bo.go(at); assert.match(screen.text, /Second person: <b translate="no">dan@/); await team.remove("dan", forDan.id); assert.equal((await team.list("ana")).find(d => d.id === forDan.id).why, "left"); const no = await bo.sign(screen, bo.keys[forBo.id]); assert.equal(no.status, 409); assert.equal(size(), 1);
  assert.deepEqual((await team.toAgree("ana")).map(x => [x.id, x.args]), [[one, R]]); assert.match((await ana.go(at)).text, /prepared it for you/); await agree(w, ana, one); assert.equal(size(), 1); await bo.sign(await bo.go(at), bo.keys[forBo.id]); await w.until("it ran", () => size() === 0); assert.equal((await team.log("ana"))[0].second.handle, "ana@provider.example"); assert.equal((await team.record("ana", forBo.id)).calls[0].second_person.handle, "ana@provider.example");
  // A no of the second person is the end of that one.
  const two = await ask(), page = await ana.go(`${w.P}/delegated/${two}`); await ana.sign(page, undefined, { decision: "refuse" }); assert.equal((await team.calls("bo", forBo.id)).find(c => c.id === two).status, "cancelled");
}));

test("somebody is taken out while the site is out of reach: nothing more is sent at once, and the site hears of each when it is back", () => world({}, async (w, team, ana, bo, cleo) => {
  const a = await ana.delegate(bo, [TOOL]), b = await ana.delegate(bo, [CANCEL]), c = await ana.delegate(cleo, [TOOL]); w.down = true; assert.equal(await team.remove("ana", a.id), 2); await assert.rejects(bo.actFor(a.id, TOOL, args(w)), /ended/); assert.equal((await w.listed(a.id, "delegates")).ended, null);
  w.down = false; w.skip(60 * 60_000); await w.until("the site hears of both", async () => (await w.listed(a.id, "delegates")).ended && (await w.listed(b.id, "delegates")).ended); assert.equal((await cleo.actFor(c.id, TOOL, args(w))).status, "sent"); assert.equal((await team.people("ana")).length, 1);
}));
