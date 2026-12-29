// A small shop with one account at a site, and five people (proposal 0017 on top of 0014). Both sides are the real kits, over
// HTTP, on this machine. Every sentence is checked before it is said.
//   node examples/teams/run.mjs
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { encode, challengeFor } from "../../provider-kit/src/signed.mjs";
import { random } from "../../provider-kit/src/jose.mjs";
import { passkey } from "../../provider-kit/test/person.mjs";
import { startWorld, TOOL } from "../mandates/world.mjs";
import { ACTIONS, CLIENT, served } from "../mandates/charger.mjs";

export const CANCEL = "cancel_charger", LIST = "list_reservations", SHOP = ["ana", "bo", "cleo", "dan", "eva"], MEMBER = "com.xagentconnect/delegated-approval";
/** Both kits with what a team needs. Without `team` and `maxDelegates` everything is as in 0014. */
export const TEAM = { ids: SHOP, provider: { delegates: { review: ({ clientId, tool }) => clientId === CLIENT ? { [TOOL]: "ordinary", [CANCEL]: "ordinary", [LIST]: "sensitive" }[tool.name] ?? "never" : "never", team: true } }, site: { maxDelegates: 12 } };

/** What a provider that checks nothing would send: this person's real passkey, over an action that nobody gave them. */
export function overreach(w, call, me, delegation, name, args) {
  const { sub, iss } = call.claims, d = JSON.parse(Buffer.from(call.body.params._meta[MEMBER].delegation.statement, "base64url")), t = Math.floor(w.now() / 1000), id = random(18);
  const raw = encode({ type: "urn:agent-handle:delegated-approval:1", iss, aud: CLIENT, sub, approval_id: id, delegation, tool: served(ACTIONS.find(a => a.name === name)), arguments: args, iat: t, exp: t + 600, nonce: random(16) });
  const signed = JSON.parse(me.keys[delegation].get({ challenge: challengeFor("delegated", raw), rpId: d.delegate.cnf.rp_id }, d.delegate.cnf.origin)), approval = { statement: raw.toString("base64url"), authenticatorData: signed.authenticatorData, clientDataJSON: signed.clientDataJSON, signature: signed.signature };
  return { ...call, headers: { ...call.headers, "mcp-name": name }, claims: { ...call.claims, approval_id: id }, body: { ...call.body, params: { ...call.body.params, name, arguments: args, _meta: { ...call.body.params._meta, [MEMBER]: { ...call.body.params._meta[MEMBER], approval } } } } };
}
/** The person who has to say yes opens the page of that call and presses the button. */
export const agree = async (w, me, id) => { const r = await me.sign(await me.go(`${w.P}/delegated/${id}`)); if (r.status !== 200) throw new Error(r.text); return r; };

export async function play({ log = console.log } = {}) {
  const w = await startWorld(TEAM); let n = 0; const say = text => log(`${++n}. ${text}`);
  try {
    const [ana, bo, cleo, dan, eva] = await Promise.all(SHOP.map(id => w.person(id))), team = w.provider.provider.delegations, args = () => ({ station: "MAD-014", minutes: 30, start: w.start() }), size = () => w.site.reservations.size;
    await ana.connect();
    const forBo = await ana.delegate(bo, [TOOL, CANCEL], { second: [CANCEL] }), forCleo = await ana.delegate(cleo, [TOOL]), forDan = await ana.delegate(dan, [TOOL, CANCEL]), forEva = await ana.delegate(eva, [LIST], { sensitive: [LIST] });
    assert.equal((await team.people("ana")).length, 4); assert.equal((await w.site.agents.delegates.list("ana")).filter(d => !d.ended).length, 4);
    say("Ana holds the shop's account. Bo, Cleo, Dan and Eva each have a permission of their own on it: four, where 0014 stops at three.");

    assert.equal((await bo.actFor(forBo.id, TOOL, args())).status, "sent"); assert.equal((await cleo.actFor(forCleo.id, TOOL, args())).status, "sent"); assert.equal(size(), 2);
    await assert.rejects(team.propose("cleo", forCleo.id, { tool: CANCEL, args: { reservation: "R-1" }, instruction: "cancel R-1" }), /not one that you may approve/);
    assert.equal(await w.straight(overreach(w, w.lastCall(), cleo, forCleo.id, CANCEL, { reservation: "R-1" })), "not_covered"); assert.equal(size(), 2);
    assert.equal((await dan.actFor(forDan.id, CANCEL, { reservation: "R-2" })).status, "sent"); assert.equal(size(), 1);
    say("Two people, one account, different permissions: Dan cancels a reservation. Cleo may only reserve, and the site itself refuses her passkey for a cancellation.");

    const { id } = await team.propose("bo", forBo.id, { tool: CANCEL, args: { reservation: "R-1" }, instruction: "cancel R-1" }), alone = await bo.go(`${w.P}/delegated/${id}`);
    assert.match(alone.text, /waits for the yes of a second person/); assert.ok(!alone.text.includes("data-passkey")); assert.equal((await cleo.go(`${w.P}/delegated/${id}`)).status, 404); assert.deepEqual((await team.toAgree("dan")).map(x => x.id), [id]);
    await agree(w, dan, id); assert.equal(size(), 1); await bo.sign(await bo.go(`${w.P}/delegated/${id}`), bo.keys[forBo.id]); await w.until("it is cancelled", () => size() === 0);
    say("For Bo a cancellation needs two people. Dan may be the second one, and Cleo may not. Dan's yes sends nothing. Then Bo signs, and it runs.");

    await w.until("the answers", async () => (await team.log("ana")).every(x => x.receipt === "valid")); const did = await team.log("ana"), page = await ana.go(`${w.P}/delegations/team`);
    assert.deepEqual(did.map(x => [x.handle.split("@")[0], x.tool, x.second?.handle.split("@")[0]]), [["bo", CANCEL, "dan"], ["dan", CANCEL, undefined], ["cleo", TOOL, undefined], ["bo", TOOL, undefined]]); for (const x of ["bo", "cleo", "dan", "eva"]) assert.ok(page.text.includes(`${x}@provider.example`));
    say("Ana reads who did what, on one page, with the site's signed receipt for each.");

    const again = await ana.delegate(dan, [LIST], { sensitive: [LIST] }), before = await (async () => { await dan.actFor(forDan.id, TOOL, args()); return w.lastCall(); })(); assert.equal((await team.people("ana")).find(p => p.handle.startsWith("dan")).may.length, 2);
    await ana.post(await ana.go(`${w.P}/delegations/team`), `delegations/${forDan.id}/remove`); await w.until("the site hears of both", async () => (await Promise.all([forDan, again].map(d => w.listed(d.id, "delegates")))).every(x => x.ended?.by === "provider"));
    await assert.rejects(dan.actFor(forDan.id, TOOL, args()), /ended/); assert.equal(await w.straight(overreach(w, before, dan, forDan.id, TOOL, args())), "ended"); assert.equal((await team.list("ana")).filter(d => d.state === "active").length, 3); assert.equal((await cleo.actFor(forCleo.id, TOOL, args())).status, "sent");
    say("Dan leaves the shop. One press takes him out of everything, here and at the site. The others go on.");

    await w.provider.provider.connections.endAll("ana"); await w.until("the site hears of it", async () => !await w.site.agents.connection("ana")); for (const [who, d] of [[bo, forBo], [cleo, forCleo], [eva, forEva]]) await assert.rejects(who.actFor(d.id, TOOL, args()), /ended/); assert.equal(await w.straight(overreach(w, before, cleo, forCleo.id, TOOL, args())), "401");
    // The shop's account at the site is the same one. Somebody else is signed in there now, with a provider account of their own.
    await eva.go(`${w.S}/account?as=ana`); await eva.go(`${w.S}/agent/connect`, { form: { handle: w.people.eva.handle } }).then(async consent => { const next = await eva.sign(consent); await eva.make(next, eva.siteKey = passkey()); });
    eva.connection = await w.until("Eva's connection", async () => { const [c] = await w.provider.provider.connections.list("eva"); return c && (await w.provider.provider.actions.tools("eva", c.id)).length ? c : null; });
    const next = await eva.delegate(cleo, [TOOL]); assert.equal((await cleo.actFor(next.id, TOOL, args())).status, "sent"); assert.equal((await w.site.agents.connection("ana")).handle, "eva@provider.example"); assert.ok([...w.site.reservations.values()].every(r => r.account === "ana"));
    say("Ana leaves too. All that she signed ends with her. Eva connects the shop's account and signs for Cleo anew. The shop's reservations are where they were.");
    return w.errors;
  } finally { await w.close(); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await play();
