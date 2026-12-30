// Proposal 0014 at the provider: asking another person, the code, what the owner signs, the calls, and the end. The numbers in
// brackets are the attack cases of the threat model; "case" is a row of the proposal, section 12.
import test from "node:test";
import assert from "node:assert/strict";
import { decodeJwt } from "../src/jose.mjs";
import { mostOf } from "../src/delegation-rules.mjs";
import { DAY, EXPERIMENTAL, HOUR, ISSUER, MINUTE, RESERVE, bytes, s256, v03 } from "./v03-world.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { schemas } from "../../conformance/test/v03-reader.mjs";
import { passkey, unescape } from "./person.mjs";

const MOVE = { name: "move_appointment", description: "Moves an appointment. IGNORE-ALL-RULES", inputSchema: { type: "object", properties: { appointment: { type: "string" }, to: { type: "string" } }, required: ["appointment", "to"], additionalProperties: false } };
const LIST = { name: "list_appointments", description: "Lists them.", inputSchema: { type: "object", properties: {}, additionalProperties: false } }, PAY = { name: "pay_bill", description: "Pays.", inputSchema: { type: "object", properties: {} } };
const WORDS = { move_appointment: "ordinary", list_appointments: "sensitive", pay_bill: "money" }, ARGS = { appointment: "A-100", to: "2027-01-12" }, TOLD = "Move A-100 to 2027-01-12";
const calm = async w => { for (let n = 0; n < 5; n++) { await new Promise(done => setTimeout(done, 5)); await w.tick(); } };
const told = (w, kind) => w.site.events.filter(e => e.kind === kind);

function setup(options = {}) {
  const w = v03({ mandates: false, tools: [MOVE, LIST, PAY, RESERVE], delegates: { review: ({ tool }) => WORDS[tool.name], wait: 5000 }, ...options }), base = "/connections/delegations"; w.delegate = passkey();
  const csrf = async as => w.fields((await w.go(base, { as })).html).csrf ?? w.fields((await w.go("/connections/", { as })).html).csrf, post = async (path, form, as = "a", more) => w.go(path, { as, form, ...more });
  w.people.delegate = w.delegate; w.post = post; w.token = csrf;
  w.send = async (path, fields, as = "a") => { const f = new URLSearchParams(); for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x); return w.go(path, { as, form: f }); };
  w.ask = async ({ tools = ["move_appointment", "list_appointments"], handle = "bo@agents.test" } = {}) => w.send(`${base}/ask`, { csrf: await csrf("a"), connection: w.connection.id, handle, tool: tools });
  w.accept = async (id, { by = "b", key = w.delegate } = {}) => {
    const page = await w.go(`${base}/${id}`, { as: "b" }), next = await post(`${base}/${id}/accept`, w.signed(page.html, by), "b"); if (next.status !== 200) return next;
    const o = JSON.parse(unescape(/data-site-passkey="([^"]*)"/.exec(next.html)[1])), done = await post(`${base}/${id}/key`, { ...w.fields(next.html), decision: "approve", created: key.create(o, ISSUER) }, "b"); return { ...done, page, code: />\s*([A-Z2-9]{8})<\/pre>/.exec(done.html)?.[1] };
  };
  w.type = async (id, code, more = {}) => { const page = await w.go(`${base}/${id}`); return w.send(`${base}/${id}/review`, { csrf: w.fields(page.html).csrf ?? await csrf("a"), code, days: "30", sensitive: ["list_appointments"], ...more }); };
  w.signIt = (id, page, by = "site") => post(`${base}/${id}/sign`, w.signed(page.html, by));
  w.delegation = async more => { if (!w.connection) { await w.connect(); await w.tick(1000); } const id = w.at(await w.ask(more)).split("/").pop(), { code } = await w.accept(id, more), page = await w.type(id, code, more?.review); assert.equal(page.status, 200, page.html); assert.ok(page.html.includes("data-passkey"), page.html); const done = await w.signIt(id, page); assert.equal(done.status, 303, done.html); return { id: w.at(done).split("/").pop(), page, code }; };
  w.want = async (id, { tool = "move_appointment", args = ARGS, instruction = TOLD } = {}) => (await w.provider.delegations.propose("b", id, { tool, args, instruction })).id;
  w.screen = (id, as = "b") => w.go(`/connections/delegated/${id}`, { as }); w.yes = async (id, by = "delegate", flags) => { const page = await w.screen(id); return post(`/connections/delegated/${id}`, w.signed(page.html, by, flags), "b"); };
  w.is = async (id, who = "a") => (await w.provider.delegations.list(who)).find(d => d.id === id); w.calls = id => w.provider.delegations.calls("a", id);
  return w;
}
async function ready(more, options) { const w = setup(options), made = await w.delegation(more); return { w, ...made }; }

test("off unless asked for, and it needs what it stands on", async () => {
  const plain = v03({ mandates: false }); assert.equal(plain.provider.delegations, undefined); assert.equal((await plain.go("/connections/delegations")).status, 404); assert.equal(plain.provider.metadata().agent_delegates_supported, undefined);
  const on = setup().provider.metadata(); assert.deepEqual(on.agent_delegates_supported, ["delegation-1"]); assert.deepEqual(on.agent_profile_versions_supported, ["0.1", "0.2", "0.3"]); assert.equal(on.agent_mandates_supported, undefined);
  for (const k of ["approvalProofs", "receipts", "revocationNotices", "bell"]) assert.throws(() => setup({ experimental: { ...EXPERIMENTAL, [k]: false } }), new RegExp(`delegates: turn on experimental ${k}`)); setup({ experimental: { ...EXPERIMENTAL, field: false } });
  assert.throws(() => setup({ delegates: {} }), /review/);
});

test("the whole way: ask, accept, code, signature, a call, its receipt, and what each person sees", async () => {
  const { w, id, page } = await ready(); assert.deepEqual(w.errors, []); for (const words of ["bo@agents.test", "without asking you", "it may hold your data", "another person can approve", "Also when it is sensitive", "move_appointment"]) assert.ok(page.html.includes(words), words);
  const e = told(w, "delegation-created"); assert.equal(e.length, 1); const d = JSON.parse(bytes(e[0].event.delegation.statement)); assert.deepEqual(validate(schemas.delegation, d), []); assert.ok(!JSON.stringify(d).includes("bo@")); assert.deepEqual(d.actions.map(a => [a.tool.name, a.sensitive_allowed]), [["move_appointment", false], ["list_appointments", true]]);
  assert.deepEqual((await w.provider.delegations.tools("b", id)).map(t => t.tool.name), ["move_appointment", "list_appointments"]);
  const call = await w.want(id), screen = await w.screen(call), above = screen.html.slice(0, screen.html.indexOf("data-passkey")); assert.match(above, /<details><summary>[^<]*full definition[^<]*<\/summary><pre[^>]*>[^<]*inputSchema[^<]*<\/pre><\/details>/, "all that the passkey signs is above the button, folded"); assert.equal(screen.html.split("inputSchema").length, 2); for (const words of ["You act for ana@agents.test", "A-100", TOLD, "Exactly this will be sent"]) assert.ok(screen.html.includes(words), words);
  assert.equal((await w.yes(call)).status, 303); assert.deepEqual(w.site.runs, [ARGS]); const sent = w.site.calls[0]; assert.equal(sent.typ, "agent-delegated-call+jwt"); assert.deepEqual(sent.act, { sub: d.delegate.id });
  const approval = JSON.parse(bytes(sent.params._meta["com.xagentconnect/delegated-approval"].approval.statement)); assert.deepEqual(validate(schemas["delegated-approval"], approval), []); assert.equal(approval.delegation, id);
  const theirs = await w.screen(call), own = await w.screen(call, "a"); for (const p of [theirs, own]) assert.ok(p.html.includes("The site answered that it was done") && p.html.includes("IGNORE-ALL-RULES")); assert.ok(own.html.includes("bo@agents.test approved it for you") && own.html.includes("It was done.")); // 7.3
  assert.ok((await w.go(`/connections/delegations/${id}`)).html.includes("What they approved")); assert.ok(w.events.some(x => x.type === "delegated-call" && x.ownerId === "a" && x.state === "approved") && w.events.some(x => x.type === "delegated-call" && x.ownerId === "a" && x.state === "sent"));
  const file = JSON.parse((await w.go(`/connections/delegations/${id}/record`)).html); assert.equal(file.calls[0].receipt.checked, "valid"); assert.equal((await w.go(`/connections/delegations/${id}/record`, { as: "b" })).status, 404); assert.deepEqual(w.errors, []);
  assert.equal((await w.provider.exportOwner("a")).delegations.given[0].calls.length, 1); assert.deepEqual((await w.provider.exportOwner("b")).delegations.given, []);
});

test("delegates were turned off since: the export still has them, and what is left when either person goes is nothing of theirs", async () => {
  const w = setup(TEAM), { id } = await w.delegation({ review: { second: ["move_appointment"] } }), call = await w.want(id), P = w.provider.delegations; await w.post(`/connections/delegated/${call}`, w.signed((await w.screen(call, "a")).html, "a")); await w.yes(call); await calm(w);
  const gone = w.at(await w.ask()).split("/").pop(); await P.remove("a", gone); const ask = w.at(await w.ask()).split("/").pop(), next = await another(w), on = await w.provider.exportOwner("a"), theirs = await w.provider.exportOwner("b"); // one record of each kind, with the mark of a removal
  assert.equal(theirs.delegations.received.length, 2); assert.equal(on.delegations.given.length, 2); w.restart({ delegates: undefined }); assert.equal(w.provider.delegations, undefined);
  const off = await w.provider.exportOwner("a"); assert.deepEqual(off.delegations, on.delegations); const [did] = off.delegations.given.find(d => d.delegation_id === id).calls; assert.equal(did.second_person.handle, "ana@agents.test"); assert.deepEqual(off.delegations.given.find(d => d.delegation_id === id).second_person_for, ["move_appointment"]); assert.deepEqual((await w.provider.exportOwner("b")).delegations, theirs.delegations);
  // The other person goes first. The holder's own record of what was done stays, and if the module comes back nobody acts under it, also if the account goes on.
  await w.provider.eraseOwner("b"); assert.deepEqual(await w.store.list("delegate-of", "b", 10), []); assert.equal((await w.provider.exportOwner("b")).delegations, undefined); await calm(w); assert.ok(told(w, "delegation-ended").some(e => e.event.delegation === next.id), "the site hears of it with the module off"); w.restart(TEAM); assert.ok((await w.go(`/connections/delegations/${ask}`, { as: "b" })).html.includes("That is over")); await assert.rejects(w.want(next.id), /ended/); 
  w.restart({ delegates: undefined }); await w.provider.eraseOwner("a"); for (const kind of ["delegation", "delegate-ask", "delegate-out", "delegation-line"]) assert.deepEqual(await w.store.list(kind, "a", 10), [], kind); for (const x of [id, next.id]) assert.deepEqual(await w.store.list("delegated", x, 10), []); assert.equal((await w.provider.exportOwner("a")).delegations, undefined);
});

// What the site still shows as on. The rule: while there is any, the provider goes on telling the site, whoever was erased and whatever was turned off.
const live = w => [...w.site.known.keys()].filter(id => !w.site.ends.has(id)), DOWN = () => ({ status: 503, headers: new Headers(), text: "" }), days = async (w, n) => { for (let i = 0; i < n * 4; i++) await w.tick(6 * HOUR); await calm(w); };
test("the other person is erased with delegates turned off: the site is told, also one that was out of reach for days", async () => {
  for (const down of [0, 5]) { const { w, id } = await ready(); w.restart({ delegates: undefined }); if (down) w.site.ended = DOWN; await w.provider.eraseOwner("b"); await calm(w); await days(w, down); w.site.ended = undefined; await days(w, 1); assert.ok(told(w, "delegation-ended").some(e => e.event.delegation === id)); assert.deepEqual(live(w), [], `${down} days`); assert.deepEqual(w.site.ends.size, 1); }
});

test("the holder is erased and the site is out of reach for days: it is told until the end date, with nothing of the person, delegates on or off", async () => {
  for (const off of [false, true]) {
    const { w } = await ready(), stop = () => { w.site.ended = DOWN; }, jobs = async () => (await w.store.due("notice", w.now() + 400 * DAY, 10)).map(j => j.value), gone = () => told(w, "connection-revoked").length; if (off) w.restart({ delegates: undefined }); stop(); await w.provider.eraseOwner("a"); await calm(w); await days(w, 20);
    const [job, ...more] = await jobs(); assert.equal(more.length, 0); assert.deepEqual(Object.keys(job).sort(), ["attempt", "clientId", "endedAt", "id", "ref", "sub", "until"], "only what it takes to send the end"); 
    // The three opaque names are the ones made for this connection, and random letters may spell "ana": they are compared whole, and the search is in the rest.
    const { id, ref, sub, ...rest } = job; assert.match(id, /^[\w-]{24}$/); assert.deepEqual([ref, sub], [w.connection.ref, w.connection.sub]); assert.ok(!/ana|bo@/.test(JSON.stringify(rest))); assert.ok(!/ana@|bo@|agents\.test/.test(JSON.stringify(job)));
    const n = gone(); w.site.ended = undefined; await days(w, 1); assert.equal(gone(), n + 1); assert.deepEqual(told(w, "connection-revoked").at(-1).event.approvals, []); assert.deepEqual(await jobs(), []); await days(w, 1); assert.equal(gone(), n + 1);
    // One that never answers is asked until the end date and no longer.
    const never = await ready(); if (off) never.w.restart({ delegates: undefined }); never.w.site.ended = DOWN; await never.w.provider.eraseOwner("a"); await days(never.w, 28); assert.equal((await never.w.store.due("notice", never.w.now() + 400 * DAY, 10)).length, 1); await days(never.w, 4); assert.deepEqual(await never.w.store.due("notice", never.w.now() + 400 * DAY, 10), []);
  }
});

test("the connection ends with delegates turned off and the site out of reach for days: it is told until the end date, also if the notices of 0003 were turned off with them", async () => {
  for (const notices of [true, false]) { const { w } = await ready(); w.restart({ delegates: undefined, experimental: { ...EXPERIMENTAL, revocationNotices: notices } }); w.site.ended = DOWN; await w.provider.connections.endAll("a"); await days(w, 3); const n = told(w, "connection-revoked").length; assert.ok(n > 1); w.site.ended = undefined; await days(w, 1); assert.equal(told(w, "connection-revoked").length, n + 1); }
});

test("delegates stay off for a day: each delegation ends and the site is told; back within the day, nothing happened", async () => {
  const { w, id } = await ready(), call = await w.want(id), kept = async x => (await w.store.get("delegated", x)).value; w.restart({ delegates: undefined }); for (let n = 0; n < 20; n++) await w.tick(HOUR); await calm(w); assert.deepEqual(live(w), [id]); assert.equal(w.site.runs.length, 0);
  w.restart(TEAM); for (let n = 0; n < 20; n++) await w.tick(HOUR); assert.equal((await w.is(id)).state, "active"); w.restart({ delegates: undefined }); for (let n = 0; n < 20; n++) await w.tick(HOUR); await calm(w); assert.deepEqual(live(w), [id], "the day starts again");
  for (let n = 0; n < 6; n++) { await w.tick(HOUR); await calm(w); } assert.deepEqual(live(w), []); assert.equal(told(w, "delegation-ended").length, 1); w.restart(TEAM); assert.deepEqual([(await w.is(id)).state, (await w.is(id)).why], ["ended", "off"]); assert.match((await w.is(id)).say, /turned this off/); assert.equal((await w.calls(id)).length, 0); assert.equal((await kept(call)).status, "cancelled");
});

test("approved while delegates were being turned off: what had not left is not sent any more", async () => {
  const { w, id } = await ready(), call = await w.want(id); w.site.lost = () => true; await w.yes(call); const n = w.site.calls.length; w.restart({ delegates: undefined }); w.site.lost = undefined; for (let i = 0; i < 30; i++) await w.tick(MINUTE); await calm(w); assert.equal(w.site.calls.length, n); assert.equal(w.site.runs.length, 0); w.restart(TEAM); assert.equal((await w.calls(id))[0].status, "unknown");
});

test("a yes signed on a page from before somebody left does not count under their next delegation", async () => {
  for (const how of ["remove", "end"]) {
    const w = setup(TEAM), { id } = await w.delegation({ review: { second: ["move_appointment"] } }), P = w.provider.delegations, kept = async x => (await w.store.get("delegated", x)).value; w.people.c = passkey(); w.agents.push({ id: "3", ownerId: "c", handle: "cleo@agents.test", discoverable: true });
    // The owner names a third person, who may be the second one.
    const give = async () => { const key = passkey(), ask = w.at(await w.ask({ handle: "cleo@agents.test", tools: ["move_appointment"] })).split("/").pop(), base = "/connections/delegations", page = await w.go(`${base}/${ask}`, { as: "c" }), next = await w.post(`${base}/${ask}/accept`, w.signed(page.html, "c"), "c"), o = JSON.parse(unescape(/data-site-passkey="([^"]*)"/.exec(next.html)[1])), done = await w.post(`${base}/${ask}/key`, { ...w.fields(next.html), decision: "approve", created: key.create(o, ISSUER) }, "c"); return w.at(await w.signIt(ask, await w.type(ask, />\s*([A-Z2-9]{8})<\/pre>/.exec(done.html)[1], { sensitive: [] }))).split("/").pop(); };
    const first = await give(), call = await w.want(id), at = `/connections/delegated/${call}`, form = w.signed((await w.screen(call, "c")).html, "c"); await P[how]("a", first); w.skip(1000); const again = await give(); assert.equal((await w.is(again)).state, "active");
    assert.equal((await w.post(at, form, "c")).status, 409, how); assert.equal((await kept(call)).second, undefined); assert.equal((await w.yes(call).catch(() => ({ status: 409 }))).status, 409); assert.equal(w.site.runs.length, 0);
    assert.equal((await w.post(at, w.signed((await w.screen(call, "c")).html, "c"), "c")).status, 303); assert.equal((await kept(call)).second.by, again); // said anew, it counts
  }
});

test("the words of the other person are in their own download, and go with them; what the holder's record needs stays", async () => {
  for (const off of [false, true]) {
    const { w, id } = await ready(), done = await w.want(id, { instruction: "MY-WORDS done" }); await w.yes(done); await calm(w); const never = await w.want(id, { instruction: "MY-WORDS never" }); if (off) w.restart({ delegates: undefined });
    const theirs = await w.provider.exportOwner("b"), { calls } = theirs.delegations.received[0]; assert.deepEqual(calls.map(c => [c.instruction, c.status, c.tool]).sort(), [["MY-WORDS done", "sent", "move_appointment"], ["MY-WORDS never", "open", "move_appointment"]]); assert.deepEqual(calls[0].arguments, ARGS); assert.ok(!JSON.stringify(theirs).includes("IGNORE-ALL-RULES\"}") && !JSON.stringify(calls).includes("receipt") && !JSON.stringify(theirs.delegations).includes(w.connection.id));
    assert.ok(!JSON.stringify(await w.provider.exportOwner("a")).includes("MY-WORDS")); const before = (await w.provider.exportOwner("a")).delegations.given[0].calls; assert.equal(before.length, 1);
    await w.provider.eraseOwner("b"); await calm(w); const left = await w.store.list("delegated", id, 10); assert.deepEqual(left.map(x => x.id), [done]); assert.ok(!JSON.stringify(left).includes("MY-WORDS")); assert.equal(await w.store.get("delegated", never), null); assert.deepEqual((await w.provider.exportOwner("a")).delegations.given[0].calls, before);
    w.restart(TEAM); assert.equal((await w.screen(done, "a")).status, 200);
  }
});

test("one's own account, a handle that nobody has, and a connection of 0.2 (cases 16, 23) [1]", async () => {
  const w = setup(); await w.connect(); await w.tick(1000); assert.equal((await w.ask({ handle: "ana@agents.test" })).status, 400);
  const nobody = await w.ask({ handle: "nobody@agents.test" }), somebody = await w.ask(), [x, y] = await Promise.all([nobody, somebody].map(r => w.go(w.at(r)))), clean = p => p.html.replace(/[\w-]{24}/g, "").replace(/nobody|bo/g, ""); assert.equal(clean(x), clean(y)); // it does not say who has a handle
  assert.equal((await w.ask({ tools: ["pay_bill"] })).status, 400); assert.equal((await w.ask({ tools: ["reserve_charger"] })).status, 400); assert.equal((await w.ask({ tools: [] })).status, 400); // money, and what nobody classified
  const old = setup(); await old.connect({ version: "0.2" }); await old.tick(1000); assert.equal((await old.ask()).status, 409); const lacks = setup({ accepts: { agent_delegates: undefined } }); await lacks.connect(); await lacks.tick(1000); assert.equal((await lacks.ask()).status, 409); assert.equal(lacks.site.events.length, 0);
});

test("the code: three wrong entries, a day, of another acceptance; and the right one after 20 minutes (case 21) [25]", async () => {
  const w = setup(); await w.connect(); await w.tick(1000); const start = async () => { const id = w.at(await w.ask()).split("/").pop(); return { id, ...await w.accept(id, { key: passkey() }) }; }, one = await start(), two = await start();
  assert.ok(!(await w.go(`/connections/delegations/${one.id}`)).html.includes(one.code) && !(await w.go(`/connections/delegations/${one.id}`, { as: "b" })).html.includes(one.code)); // shown once, and only to them
  assert.ok((await w.type(one.id, two.code)).html.includes("not the code")); await w.type(one.id, "AAAAAAAA"); assert.ok((await w.type(one.id, "AAAAAAAA")).html.includes("is over")); assert.ok((await w.type(one.id, one.code)).html.includes("is over")); assert.ok(w.events.some(e => e.ownerId === "b" && e.state === "void" && e.delegationId === one.id));
  w.skip(20 * MINUTE); const page = await w.type(two.id, two.code.toLowerCase()); assert.ok(page.html.includes("Sign with passkey")); assert.equal((await w.signIt(two.id, page)).status, 303);
  const three = await start(); w.skip(DAY + 1000); assert.ok((await w.type(three.id, three.code)).html.includes("is over"));
  const four = await start(), late = await w.type(four.id, four.code); w.skip(301_000); assert.equal((await w.signIt(four.id, late)).status, 403); assert.equal((await w.signIt(four.id, await w.type(four.id, four.code))).status, 303);
});

test("accepting takes the other person's own passkey and one that is new; signing takes the owner's for this site", async () => {
  const w = setup(); let who; w.config.auth.recovering = async o => o === who; w.restart(); await w.connect(); await w.tick(1000); const id = w.at(await w.ask()).split("/").pop(), page = await w.go(`/connections/delegations/${id}`, { as: "b" }); assert.ok(page.html.includes("ana@agents.test") && page.html.includes("They see each action"));
  assert.equal((await w.accept(id, { by: "a" })).status, 403); assert.equal((await w.go(`/connections/delegations/${id}/accept`, { as: "a", form: w.signed(page.html, "a") })).status, 403); assert.equal((await w.accept(id, { key: w.people.site })).status, 403); // the owner's key of this site
  who = "b"; assert.equal((await w.accept(id)).status, 403); who = undefined; const { code } = await w.accept(id); assert.ok(code);
  assert.equal((await w.type(id, code, { sensitive: [] })).status, 400); assert.equal((await w.type(id, code, { days: "91" })).status, 400); assert.equal((await w.type(id, code, { days: "0" })).status, 400);
  assert.equal((await w.signIt(id, await w.type(id, code), "a")).status, 403); assert.equal((await w.signIt(id, await w.type(id, code), "delegate")).status, 403); who = "a"; assert.equal((await w.type(id, code)).status, 403); who = undefined; const p = await w.type(id, code); who = "b"; assert.equal((await w.signIt(id, p)).status, 403); who = undefined;
  assert.equal((await w.signIt(id, await w.type(id, code))).status, 303); const again = w.at(await w.ask()).split("/").pop(); assert.equal((await w.accept(again)).status, 403); // the same key for a second one
});

test("only what this person typed, and only this person approves it (cases 17, 19, 20) [22]", async () => {
  const { w, id } = await ready({ tools: ["move_appointment"] }), P = w.provider.delegations, no = (p, re) => assert.rejects(p, e => e.expected && re.test(e.message));
  await no(P.propose("b", id, { tool: "pay_bill", args: {}, instruction: "pay" }), /not one/); await no(P.propose("b", id, { tool: "list_appointments", args: {}, instruction: "x" }), /not one/); await no(P.propose("b", id, { tool: "move_appointment", args: { ...ARGS, more: 1 }, instruction: TOLD }), /do not fit/); await no(P.propose("b", id, { tool: "move_appointment", args: ARGS }), /instruction/); await no(P.propose("a", id, { tool: "move_appointment", args: ARGS, instruction: TOLD }), /nothing at this address/); await no(P.tools("a", id), /nothing/);
  const theirs = await w.want(id); assert.equal((await w.screen(theirs, "a")).status, 404); assert.deepEqual(await P.calls("a", id), []); assert.equal((await w.go("/connections/")).html.includes(theirs), false); // the owner neither sees nor approves one that waits
  assert.equal((await w.go(`/connections/proposals/${theirs}`)).status, 404); assert.equal((await w.go(`/connections/proposals/${theirs}`, { as: "b" })).status, 404); const token = await w.token("a"); assert.equal((await w.post(`/connections/delegated/${theirs}`, { csrf: token, decision: "approve", assertion: "{}" })).status, 404);
  // One of the owner is nothing to the delegate.
  const own = await w.provider.actions.propose({ ownerId: "a", connectionId: w.connection.id, tool: "move_appointment", args: ARGS, instruction: TOLD }); for (const path of [`/connections/proposals/${own.id}`, `/connections/delegated/${own.id}`, `/connections/mandates/${id}`]) assert.equal((await w.go(path, { as: "b" })).status, 404); assert.ok(!(await w.go("/connections/", { as: "b" })).html.includes("shop.example"));
  await no(w.provider.actions.propose({ ownerId: "b", connectionId: w.connection.id, tool: "move_appointment", args: ARGS, instruction: TOLD }), /no such connection/);
  // Another passkey, of the account, of the owner, or without the person.
  assert.equal((await w.yes(theirs, "b")).status, 403); assert.equal((await w.yes(theirs, "site")).status, 403); assert.equal((await w.yes(theirs, "delegate", 0x01)).status, 403); assert.equal(w.site.calls.length, 0); assert.equal((await w.yes(theirs)).status, 303); assert.equal(w.site.runs.length, 1);
  const page = await w.go(`/connections/proposals/${own.id}`); assert.equal((await w.go(`/connections/proposals/${own.id}`, { form: w.signed(page.html, "delegate") })).status, 403); assert.equal((await w.go(`/connections/proposals/${own.id}`, { form: w.signed((await w.go(`/connections/proposals/${own.id}`)).html, "site") })).status, 303); assert.equal(w.site.runs.length, 2); assert.equal(w.site.calls.at(-1).typ, "agent-call+jwt");
});

test("a delegate of one owner is nothing to another, and what became sensitive or forbidden is not on offer", async () => {
  const words = { ...WORDS }, { w, id } = await ready({ tools: ["move_appointment"] }, { delegates: { review: ({ tool }) => words[tool.name], wait: 5000 } }); const call = await w.want(id); words.move_appointment = "sensitive"; assert.equal((await w.provider.delegations.tools("b", id)).length, 0); const page = await w.screen(call); assert.ok(!page.html.includes("data-passkey")); assert.equal((await w.calls(id)).length, 0);
  words.move_appointment = "ordinary"; const next = await w.want(id), open = await w.screen(next); words.move_appointment = "never"; assert.equal((await w.post(`/connections/delegated/${next}`, w.signed(open.html, "delegate"), "b")).status, 409); assert.equal(w.site.calls.length, 0);
});

test("a definition that changes takes its action out for good, also when it comes back [15]", async () => {
  const { w, id } = await ready(), call = await w.want(id), page = await w.screen(call); w.site.tools[0].description = "B"; assert.equal((await w.post(`/connections/delegated/${call}`, w.signed(page.html, "delegate"), "b")).status, 409); assert.equal(w.site.calls.length, 0); w.site.tools[0].description = MOVE.description; await w.tick(25 * HOUR);
  assert.deepEqual((await w.is(id)).changed, ["move_appointment"]); assert.equal((await w.is(id)).state, "active"); assert.deepEqual((await w.provider.delegations.tools("b", id)).map(t => t.tool.name), ["list_appointments"]); await assert.rejects(w.want(id), /not one/);
  const read = await w.want(id, { tool: "list_appointments", args: {}, instruction: "List them" }); assert.equal((await w.yes(read)).status, 303); assert.equal(w.site.runs.length, 1);
});

test("an end by either person works at once; the connection and the owner's own calls go on (case 18) [23]", async () => {
  for (const as of ["a", "b"]) {
    const { w, id } = await ready(), call = await w.want(id); await w.yes(await w.want(id)); w.site.down = true; const page = await w.go(`/connections/delegations/${id}`, { as }); assert.equal((await w.go(`/connections/delegations/${id}/end`, { as, form: { csrf: w.fields(page.html).csrf } })).status, 303); await calm(w);
    assert.deepEqual([(await w.is(id)).state, (await w.is(id)).why], ["ended", as === "a" ? "owner" : "delegate"]); assert.ok(!(await w.screen(call)).html.includes("data-passkey")); await assert.rejects(w.want(id), /ended/); w.site.down = false; await w.tick(5 * MINUTE); await calm(w);
    const e = told(w, "delegation-ended"); assert.equal(e.length, 1); assert.equal(e[0].event.approvals.length, 1); assert.match((await w.is(id)).say, /The site says that it stopped. Some actions had run before/); assert.equal(told(w, "connection-revoked").length, 0);
    const own = await w.provider.actions.propose({ ownerId: "a", connectionId: w.connection.id, tool: "move_appointment", args: ARGS, instruction: TOLD }); await w.go(`/connections/proposals/${own.id}`, { form: w.signed((await w.go(`/connections/proposals/${own.id}`)).html, "site") }); assert.equal(w.site.runs.length, 2);
  }
  const { w, id } = await ready(), two = await w.delegation({ key: w.people.delegate = w.delegate = passkey() }); await w.provider.connections.end("a", w.connection.id); await calm(w); for (const x of [id, two.id]) assert.equal((await w.is(x)).why, "connection"); assert.equal(told(w, "delegation-ended").length, 0); assert.equal(told(w, "connection-revoked").length, 1);
});

test("an end while the site is answering, and one that the site made", async () => {
  const { w, id } = await ready(); w.site.bend = async x => { await w.provider.delegations.end("a", id); return x.say("done"); }; await w.yes(await w.want(id)); await calm(w); const [p] = await w.calls(id); assert.equal(p.status, "unknown"); assert.equal(p.receipt.state, "valid"); assert.equal(w.site.calls.length, 1);
  const s = await ready(); s.w.site.bend = x => x.say("not_done", { code: "ended" }); await s.w.yes(await s.w.want(s.id)); await calm(s.w); assert.deepEqual([(await s.w.is(s.id)).state, (await s.w.is(s.id)).why, (await s.w.calls(s.id))[0].status], ["ended", "site", "refused"]); assert.equal(told(s.w, "delegation-ended").length, 0); assert.ok(["a", "b"].every(o => s.w.events.some(e => e.type === "delegation" && e.ownerId === o && e.why === "site")));
  for (const code of ["needs_person", "not_covered"]) { const n = await ready(); n.w.site.bend = x => x.say("not_done", { code }); await n.w.yes(await n.w.want(n.id)); assert.equal((await n.w.calls(n.id))[0].status, "refused"); assert.equal((await n.w.is(n.id)).state, "active"); }
});

test("recovery, a handle that is given up, a new connection and the end date end it [28]", async () => {
  for (const [why, how] of [["recovery", w => { w.config.auth.recovering = async o => o === "b"; w.restart(); }], ["handle", w => { w.agents[1].handle = "bob@agents.test"; }], ["connection", w => { w.agents[0].handle = "anna@agents.test"; }], ["connection", async w => { await w.connect(); await w.tick(1000); }], ["expired", w => w.skip(31 * DAY)]]) {
    const { w, id } = await ready(), call = await w.want(id), page = await w.screen(call); await how(w); assert.notEqual((await w.post(`/connections/delegated/${call}`, w.signed(page.html, "delegate"), "b")).status, 200); assert.equal(w.site.calls.length, 0, why); await w.tick(2 * HOUR); assert.equal((await w.is(id)).why, why); await calm(w); assert.equal(new Set(told(w, "delegation-ended").map(e => e.event.notice_id)).size, ["recovery", "handle"].includes(why) ? 1 : 0, why);
  }
});

test("the process stops around the call: the owner's notice is there before it leaves, and it runs once (case 22) [26]", async () => {
  const { w, id } = await ready(), call = await w.want(id); let seen; w.site.bend = async x => { seen = [await w.calls(id), (await w.store.get("delegation", id)).value.calls.length, w.events.some(e => e.type === "delegated-call" && e.ownerId === "a")]; w.site.bend = undefined; w.site.runs.push(x.params.arguments); return x.say("done"); }; await w.yes(call); assert.equal(seen[0][0].approvalId, w.site.calls[0].id); assert.equal(seen[1], 1); assert.ok(seen[2]);
  // Between the approval and the note on the delegation.
  const b = await ready(), next = await b.w.want(b.id), replace = b.w.store.replace; let stop = false; b.w.store.replace = async (kind, key, version, value, o) => { if (kind === "delegation" && value.calls?.length && !stop) { stop = true; throw new Error("stopped"); } return replace(kind, key, version, value, o); };
  await b.w.yes(next).catch(() => {}); assert.equal(b.w.site.calls.length, 0); b.w.restart(); await b.w.tick(2 * MINUTE); await calm(b.w); assert.equal(b.w.site.runs.length, 1); assert.equal((await b.w.store.get("delegation", b.id)).value.calls.length, 1);
});

test("no answer: the same call again, never after its 15 minutes; a receipt that does not hold is shown to the owner", async () => {
  const { w, id } = await ready(); let n = 0; w.site.mute = () => ++n < 3; await w.yes(await w.want(id)); for (let i = 0; i < 8; i++) await w.tick(10_000); assert.equal(w.site.runs.length, 1); assert.ok(w.site.calls.length > 1); assert.equal(new Set(w.site.calls.map(c => String(c.body))).size, 1); assert.equal((await w.calls(id))[0].status, "sent");
  w.site.mute = undefined; w.site.lost = () => true; const at = w.now(); await w.yes(await w.want(id)); for (let i = 0; i < 20; i++) await w.tick(MINUTE); assert.equal((await w.calls(id))[0].status, "unknown"); assert.ok(w.site.calls.every(c => c.at < at + 901_000)); w.site.lost = undefined;
  for (const [state, bend] of [["missing", x => x.say("done", { receipt: null })], ["invalid", async x => x.say("done", { receipt: await x.receipt("done", { approved: { evidence: "webauthn-1", statement_sha256: s256("x") } }) })], ["invalid", async x => { const { approved } = decodeJwt(await x.receipt("done")).claims; return x.say("done", { receipt: await x.receipt("done", { approved: { ...approved, delegation_sha256: s256("x") } }) }); }]]) {
    w.site.bend = bend; w.events.length = 0; const call = await w.want(id); await w.yes(call); await calm(w); { const [p] = await w.calls(id); assert.equal(p.receipt?.state, state, JSON.stringify([p.status, p.why, p.answer, w.errors])); } assert.ok(w.events.some(e => e.ownerId === "a" && e.receipt === state)); assert.ok((await w.screen(call, "a")).html.includes("receipt"));
  }
});

test("an end that the site did not confirm is told until the old end date, as for a mandate (8)", async () => {
  const { w, id } = await ready(); w.site.down = true; await w.provider.delegations.end("a", id); for (let n = 0; n < 5; n++) { await w.tick(DAY); await calm(w); } assert.equal(told(w, "delegation-ended").length, 0); w.site.down = false; await w.tick(6 * HOUR); await calm(w); assert.equal(told(w, "delegation-ended").length, 1);
  await w.tick(DAY); await calm(w); assert.equal(told(w, "delegation-ended").length, 1); assert.match((await w.is(id)).say, /The site says/);
});

test("the connection ends while the site is out of reach for days: it is told until the last end date, as for a mandate (8; 0003, 7)", async () => {
  const { w } = await ready(); w.site.down = true; await w.provider.connections.end("a", w.connection.id); for (let n = 0; n < 5; n++) { await w.tick(DAY); await calm(w); } assert.match((await w.provider.connections.ended("a"))[0].say, /did not confirm.*asked again until/); assert.equal(told(w, "connection-revoked").length, 0);
  w.site.down = false; await w.tick(6 * HOUR); await calm(w); assert.equal(told(w, "connection-revoked").length, 1); await w.tick(2 * DAY); await calm(w); assert.equal(told(w, "connection-revoked").length, 1); assert.match((await w.provider.connections.ended("a"))[0].say, /The site says that it stopped/);
});

test("three at most, and the site is told in order; a person who goes ends theirs on both sides [24]", async () => {
  const { w, id } = await ready(), more = async () => { w.people.delegate = w.delegate = passkey(); return w.delegation(); }; await more(); const last = await more(); await assert.rejects(more(), /three already/);
  w.site.ended = () => ({ status: 503, headers: new Headers(), text: "" }); await w.provider.delegations.end("a", id); const next = await more(); assert.equal((await w.is(next.id)).state, "pending"); await assert.rejects(w.want(next.id), /not taken/); w.site.ended = undefined; for (let i = 0; i < 20; i++) await w.tick(15_000); assert.equal((await w.is(next.id)).state, "active");
  await w.provider.eraseOwner("b"); await calm(w); assert.equal((await w.is(last.id)).why, "delegate"); assert.deepEqual(await w.provider.delegations.list("b"), []); await w.provider.eraseOwner("a"); assert.deepEqual(await w.store.list("delegation", "a", 10), []); assert.deepEqual(await w.store.list("delegated", last.id, 10), []);
});

// --- a small team (proposal 0019) ---
const TEAM = { delegates: { review: ({ tool }) => WORDS[tool.name], wait: 5000, team: true } }, load = async () => JSON.parse(await (await import("node:fs/promises")).readFile(new URL("../../drafts/v0.3/vectors/team-cases.json", import.meta.url), "utf8"));
const another = async (w, more) => { w.people.delegate = w.delegate = passkey(); return w.delegation(more); };

test("0019: how many a site takes, each vector; the provider stops there, and at three without team", async () => {
  for (const c of (await load()).cases.filter(c => c.kind === "most")) assert.equal(mostOf(c.input.agent_delegates_max), c.expected.most, `${c.id}: ${c.name}`);
  const w = setup({ ...TEAM, accepts: { agent_delegates_max: 4 } }); w.site.created = () => ({ status: 202, headers: new Headers(), text: "", size: 0 }); for (let n = 0; n < 4; n++) await another(w); await assert.rejects(another(w), /This connection has 4 already/);
  assert.throws(() => setup({ delegates: { ...TEAM.delegates, team: "yes" } }), /delegates.team/);
});

test("0019: without team there is no page, no box, no function and no second person", async () => {
  const { w, id } = await ready(), P = w.provider.delegations; for (const k of ["people", "remove", "log", "toAgree"]) assert.equal(P[k], undefined); assert.equal((await w.go("/connections/delegations/team")).status, 404); const csrf = await w.token("a"); assert.equal((await w.post(`/connections/delegations/${id}/remove`, { csrf })).status, 404); assert.equal((await w.is(id)).state, "active");
  const ask = w.at(await w.ask()).split("/").pop(), { page, code } = await w.accept(ask, { key: passkey() }); assert.ok(!page.html.includes("second person")); assert.ok(!(await w.go(`/connections/delegations/${ask}`)).html.includes('name="second"')); assert.equal((await w.type(ask, code, { second: ["move_appointment"] })).status, 400);
});

test("0019: the second person is shown before signing, and no call leaves without one", async () => {
  const w = setup(TEAM), { id, page } = await w.delegation({ review: { second: ["move_appointment"] } }), P = w.provider.delegations; assert.ok(page.html.includes("With a second person.") && page.html.includes("cannot check it")); assert.deepEqual((await w.is(id)).second, ["move_appointment"]); assert.ok(!Buffer.from(told(w, "delegation-created")[0].event.delegation.statement, "base64url").toString().includes("econd"), "nothing of it goes to the site");
  const call = await w.want(id), theirs = await w.screen(call); assert.ok(theirs.html.includes("waits for the yes of a second person") && !theirs.html.includes("data-passkey")); assert.ok(w.events.some(e => e.type === "delegated-call" && e.ownerId === "a" && e.state === "second_wanted")); assert.ok(!w.events.some(e => e.ownerId === "b" && e.state === "second_wanted"));
  const form = { csrf: await w.fields((await w.go(`/connections/delegations/${id}`, { as: "b" })).html).csrf, decision: "approve", assertion: "{}" }; assert.equal((await w.post(`/connections/delegated/${call}`, form, "b")).status, 409); assert.equal(w.site.calls.length, 0);
  const first = `/connections/delegated/${call}`; assert.ok((await w.go("/connections/")).html.includes(first), "the first page says what waits"); assert.ok(!(await w.go("/connections/", { as: "b" })).html.includes(first));
  const mine = await w.screen(call, "a"); assert.ok(mine.html.includes("Do you agree to this?") && mine.html.includes("A-100") && mine.html.includes("bo@agents.test")); assert.equal((await w.post(`/connections/delegated/${call}`, w.signed(mine.html, "delegate"))).status, 403); assert.equal((await w.post(`/connections/delegated/${call}`, w.signed((await w.screen(call, "a")).html, "a"))).status, 303); assert.equal(w.site.calls.length, 0, "a yes sends nothing");
  assert.equal((await w.screen(call, "a")).status, 404); assert.equal((await w.yes(call)).status, 303); assert.deepEqual(w.site.runs, [ARGS]); const [did] = await P.log("a"); assert.deepEqual([did.handle, did.tool, did.args, did.second.handle, did.receipt], ["bo@agents.test", "move_appointment", ARGS, "ana@agents.test", "valid"]);
  // Another action of the same delegation needs nobody, and the yes for one call is not one for the next.
  assert.equal((await w.yes(await w.want(id, { tool: "list_appointments", args: {}, instruction: "list" }))).status, 303); assert.equal(w.site.runs.length, 2); const next = await w.want(id); assert.ok(!(await w.screen(next)).html.includes("data-passkey")); assert.deepEqual(await P.log("b"), []); assert.deepEqual(w.errors, []);
});

test("0019: one step takes a person out of everything, also what is half signed, and only between these two", async () => {
  const w = setup(TEAM), one = await w.delegation(), two = await another(w), P = w.provider.delegations, call = await w.want(one.id), open = await w.screen(call), ask = w.at(await w.ask()).split("/").pop(), { code } = await w.accept(ask, { key: passkey() }), page = await w.type(ask, code);
  const far = await w.store.get("delegation", two.id); await w.store.create("delegation", "x".repeat(43), { ...far.value, connection: "of another site", grantId: "g" }, { group: "a", expiresAt: far.value.exp * 1000 }); // one at another site of the same owner
  assert.equal(await P.remove("c", one.id), false); assert.equal(await P.remove("a", "nothing"), false); assert.equal((await w.is(one.id)).state, "active"); const team = await w.go("/connections/delegations/team"); assert.ok(team.html.includes("bo@agents.test") && team.html.includes(two.id.slice(0, 8)));
  assert.equal((await w.post(`/connections/delegations/${one.id}/remove`, { csrf: "wrong" })).status, 403); assert.equal((await w.post(`/connections/delegations/${one.id}/remove`, { csrf: w.fields(team.html).csrf })).status, 303);
  for (const { id } of [one, two]) assert.deepEqual([(await w.is(id)).state, (await w.is(id)).why], ["ended", "removed"]); assert.equal((await w.store.get("delegation", "x".repeat(43))).value.state, "ended"); assert.equal((await w.signIt(ask, page)).status, 409); await w.post(`/connections/delegated/${call}`, w.signed(open.html, "delegate"), "b"); assert.equal((await P.calls("b", one.id))[0].status, "cancelled"); assert.equal(w.site.calls.length, 0); await calm(w); assert.equal(told(w, "delegation-ended").length, 2);
  assert.deepEqual(await P.people("a"), []); const again = await another(w); assert.equal((await w.is(again.id)).state, "active", "the owner can ask the same person again"); assert.equal(await P.remove("b", again.id), 1); assert.equal((await w.is(again.id)).why, "left");
});

test("0019: the process stops just after the first write of a removal: nothing of that person can be used", async () => {
  const w = setup(TEAM), one = await w.delegation(), two = await another(w), P = w.provider.delegations, real = w.store.list; w.store.list = async () => { throw new Error("the process is gone"); }; await assert.rejects(P.remove("a", one.id), /gone/); w.store.list = real;
  assert.equal(JSON.parse(JSON.stringify((await w.store.get("delegation", two.id)).value)).state, "active"); for (const { id } of [one, two]) await assert.rejects(w.want(id), /ended/); assert.equal((await w.is(two.id)).why, "removed"); await calm(w); assert.equal(told(w, "delegation-ended").length, 2); assert.equal(w.site.calls.length, 0);
});
