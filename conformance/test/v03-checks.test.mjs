// What xac-check sees of mandates (0016) and delegated approvers (0014) at a site: the website kit passes, and a site that
// leaves out a part fails for it. Run: node --test conformance/test/v03-checks.test.mjs
import test from "node:test";
import http from "node:http";
import assert from "node:assert/strict";
import { runSite } from "../xac-check.mjs";
import { exitCode, report } from "../lib/report.mjs";
import { decodeJwt } from "../lib/jwt.mjs";
import { site03 } from "../../site-kit/test/v03-world.mjs";

const seconds = () => Math.floor(Date.now() / 1000);
/** A run against the kit, on the clock of this machine. front(req, res, raw): answers a request in place of the site, if it returns true. file: changes the connection file. */
async function check({ front, file = {}, call = "reserve_charger", args = { station: "MAD-014", minutes: 30 }, connection, ...site } = {}) {
  const w = await site03({ start: seconds(), ...site }), clock = setInterval(() => { w.t = seconds(); }, 100); let at = w.at, server;
  if (front) {
    server = http.createServer(async (req, res) => { const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks); if (await front(req, res, raw.toString(), w)) return;
      const r = await fetch(w.at + req.url, { method: req.method, headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["host", "connection", "content-length"].includes(k))), ...(raw.length ? { body: raw } : {}), redirect: "manual" });
      res.writeHead(r.status, Object.fromEntries([...r.headers].filter(([k]) => !["connection", "content-length", "transfer-encoding"].includes(k)))).end(Buffer.from(await r.arrayBuffer())); });
    await new Promise(done => server.listen(0, "127.0.0.1", done)); at = `http://127.0.0.1:${server.address().port}`;
  }
  try {
    const conn = connection === null ? undefined : { iss: w.held.iss, sub: w.held.sub, connection: w.held.ref, privateJwk: w.pk, approvalKey: { credential_id: "AAAA", rp_id: "provider.example", origin: "https://provider.example", privateJwk: w.owner }, ...file }, map = { [w.origin]: at };
    const made = await runSite(w.client, { map, connection: conn, call: conn && call, args }), r = report({ kind: "site", target: w.client, results: made.results, missing: made.missing, notChecked: [], map, startedAt: Date.now() });
    return { w, r, code: exitCode(r), failed: r.results.filter(x => x.status === "FAIL").map(x => `${x.id}: ${x.detail}`), of: s => r.results.filter(x => x.section === s) };
  } finally { clearInterval(clock); server?.closeAllConnections(); server?.close(); w.close(); }
}
const kindOf = raw => { try { return Object.keys(decodeJwt(raw).claims.events)[0].split(":").at(-1); } catch { return undefined; } };
const typOf = req => { try { return decodeJwt(req.headers.authorization.slice(7)).header.typ; } catch { return undefined; } };

test("the website kit passes with both modules, and nothing stays on", { timeout: 60_000 }, async () => {
  const { w, r, failed, of } = await check(); assert.deepEqual([failed, r.verdict, r.missing], [[], "pass", []]);
  for (const s of ["0014", "0016"]) { assert.ok(of(s).length > 15, s); assert.deepEqual(of(s).filter(x => x.status !== "PASS"), []); }
  // One ordinary call, one use and one delegated call ran. No fault did.
  assert.deepEqual(w.runs.map(([, , x]) => x.approval), ["webauthn-1", "mandate-1", "delegated-webauthn-1"]);
  for (const k of ["mandates", "delegates"]) { const list = await w.kit[k].list("ann"); assert.equal(list.length, k === "mandates" ? 1 : 5); assert.ok(list.every(x => x.ended)); } // three at once, one after an end, and the one of the rest of the module
});

test("each module alone, and a site with neither, which gets no check of 0.3", { timeout: 60_000 }, async () => {
  const one = await check({ delegates: false }); assert.deepEqual([one.failed, one.r.verdict, one.of("0014").length], [[], "pass", 0]); assert.ok(one.of("0016").length > 15);
  const two = await check({ mandates: false, tools: [{ name: "reserve_charger", description: "Reserves.", inputSchema: { type: "object", properties: { station: { type: "string" }, minutes: { type: "integer" } }, required: ["station", "minutes"], additionalProperties: false } }, { name: "cancel_charger", description: "Cancels.", inputSchema: { type: "object", properties: {}, additionalProperties: false } }] });
  assert.deepEqual([two.failed, two.r.verdict, two.of("0016").length], [[], "pass", 0]); assert.ok(two.of("0014").length > 15);
});

test("what this run could not sign is named as missing, and is no pass", { timeout: 60_000 }, async () => {
  const bare = await check({ connection: null }); assert.deepEqual(bare.failed, []); assert.equal(bare.r.verdict, "incomplete"); assert.ok(bare.of("0016").some(x => /publishes-everything/.test(x.id)));
  const old = await check({ file: { connection: undefined } }); assert.deepEqual([old.failed, old.r.verdict, old.r.missing, old.code], [[], "incomplete", ["mandates", "delegates"], 3]); assert.match(old.of("0016").at(-1).detail, /agent_connection/);
  const other = await check({ call: "cancel_charger", args: { reservation: "R-1" } }); assert.deepEqual([other.failed, other.r.missing], [[], ["mandates"]]); assert.match(other.of("0016").at(-1).detail, /cannot be in a mandate/);
  const person = await check({ call: "pay_bill", args: { bill: "B-1" } }); assert.deepEqual([person.failed, person.r.missing], [[], ["mandates", "delegates"]]);
});

test("a site that publishes a module and not what it needs fails", { timeout: 60_000 }, async () => {
  const { failed } = await check({ connection: null, front: async (req, res, raw, w) => { if (!req.url.endsWith("client.json")) return false; const m = await (await fetch(w.at + req.url)).json(); delete m.agent_rules_url; m.agent_events_accepted = m.agent_events_accepted.filter(x => !x.endsWith("delegation-ended")); res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(m)); return true; } });
  assert.deepEqual(failed.map(x => x.split(":")[0]).sort(), ["0014/a-site-that-takes-delegation-1-publishes-everything-that-it-needs", "0016/a-site-that-takes-mandate-1-publishes-everything-that-it-needs"]);
});

test("a site that takes whatever it is told of fails, and so does one that goes on after the end", { timeout: 60_000 }, async () => {
  const yes = await check({ delegates: false, front: (req, res, raw) => req.url === "/agent/events" && kindOf(raw) === "mandate-created" && (res.writeHead(202).end(), true) });
  assert.ok(yes.failed.some(x => /^0016\/agent-events-url-refuses-a-mandate-with-one-fault: .*another passkey: status 202/.test(x)), yes.failed.join("\n")); assert.ok(yes.failed.some(x => x.startsWith("0016/a-call-inside-a-mandate-is-taken")), "it took the notice and kept nothing");
  const deaf = await check({ delegates: false, front: (req, res, raw) => req.url === "/agent/events" && kindOf(raw) === "mandate-ended" && (res.writeHead(202).end(), true) }), names = deaf.failed.map(x => x.split(":")[0]);
  for (const n of ["0016/a-call-after-the-end-gets-ended", "0016/the-same-end-again-is-answered-in-the-same-way"]) assert.ok(names.includes(n), `${n}\n${names.join("\n")}`);
});

test("a site that runs every call with the new types fails, at each module", { timeout: 60_000 }, async () => {
  const { failed } = await check({ front: (req, res, raw) => { if (!["agent-mandate-call+jwt", "agent-delegated-call+jwt"].includes(typOf(req))) return false; res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(raw).id, result: { resultType: "complete", content: [{ type: "text", text: "Done." }] } })); return true; } }), names = failed.map(x => x.split(":")[0]);
  for (const [s, what] of [["0016", "a-mandate"], ["0014", "a-delegation"]]) for (const n of [`a-call-with-${what}-and-one-fault-is-refused-with-403`, "the-answer-carries-a-signed-receipt", "another-call-with-the-same-approval-id-gets-409-with-reason-approval-conflict", "a-call-after-the-end-gets-ended"]) assert.ok(names.includes(`${s}/${n}`), `${s}/${n}`);
  assert.ok(names.includes("0016/a-use-with-a-value-that-the-mandate-does-not-have-gets-not-covered"));
});

test("an action that is refused by the site itself leaves the module incomplete, and is no fault", { timeout: 60_000 }, async () => {
  const { ActionRefused } = await import("../../site-kit/src/index.mjs");
  const { r, failed } = await check({ delegates: false, run: () => { throw new ActionRefused("That charger is taken."); } });
  assert.deepEqual(failed, []); assert.equal(r.verdict, "incomplete"); assert.ok(r.missing.includes("mandates"));
});

test("an action that opts in without a right undo fails", { timeout: 60_000 }, async () => {
  const { failed } = await check({ delegates: false, front: async (req, res, raw, w) => { if (req.headers["mcp-method"] !== "tools/list") return false; const r = await fetch(w.at + req.url, { method: "POST", headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["host", "connection", "content-length"].includes(k))), body: raw }), text = await r.text();
    res.writeHead(r.status, { "content-type": "application/json", ...(r.status === 401 ? { "www-authenticate": r.headers.get("www-authenticate") } : {}) }).end(text.replace('"undo":"cancel_charger"', '"undo":"pay_bill"')); return true; } });
  assert.ok(failed.some(x => x.startsWith("0016/every-action-that-can-be-in-a-mandate-names-as-undo")), failed.join("\n"));
});

// --- several people on one connection (0014, and 0019, which lets a site take more) ---
const plain = { mandates: false, tools: [{ name: "reserve_charger", description: "Reserves.", inputSchema: { type: "object", properties: { station: { type: "string" }, minutes: { type: "integer" } }, required: ["station", "minutes"], additionalProperties: false } }, { name: "cancel_charger", description: "Cancels.", inputSchema: { type: "object", properties: {}, additionalProperties: false } }] };
test("a site that says how many it takes passes 0019 with that number, and without the member it is 3", { timeout: 60_000 }, async () => {
  const team = await check({ ...plain, more: { maxDelegates: 5 } }); assert.deepEqual([team.failed, team.r.verdict], [[], "pass"]);
  assert.deepEqual(team.of("0019").map(x => [x.id, x.status]), ["agent-delegates-max-is-an-integer-from-4-to-20-beside-agent-delegates-with-delegation-1", "a-connection-takes-5-delegations-that-have-not-ended-as-many-as-the-site-says", "one-delegation-more-than-that-is-refused", "with-no-room-left-one-that-the-site-has-already-still-gets-202", "a-person-who-asks-for-an-action-that-only-others-were-given-gets-not-covered", "the-end-of-one-delegation-does-not-end-those-of-the-others", "an-end-makes-room-for-another-delegation", "the-end-of-one-delegation-makes-room-for-one-and-no-more", "each-delegation-of-the-team-can-be-ended"].map(x => [`0019/${x}`, "PASS"]));
  const list = await team.w.kit.delegates.list("ann"); assert.equal(list.length, 7); assert.ok(list.every(x => x.ended)); assert.equal(team.w.runs.length, 2, "the ordinary call and the one delegated call: the team ran nothing");
  const three = await check(plain); assert.deepEqual([three.failed, three.of("0019").length], [[], 0]); assert.ok(three.of("0014").some(x => x.id === "0014/a-connection-takes-3-delegations-that-have-not-ended-as-many-as-the-site-says"));
});
/** Changes what the site publishes. */
const publishes = change => async (req, res, raw, w) => { if (!req.url.endsWith("client.json")) return false; const m = await (await fetch(w.at + req.url)).json(); change(m); res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(m)); return true; };
test("a site that takes another number than it says fails, and so does a number that 0019 does not have", { timeout: 60_000 }, async () => {
  const few = await check({ ...plain, front: publishes(m => { m.agent_delegates_max = 6; }) }); assert.deepEqual(few.failed.map(x => x.split(":")[0]), ["0019/a-connection-takes-6-delegations-that-have-not-ended-as-many-as-the-site-says"]);
  const many = await check({ ...plain, more: { maxDelegates: 9 }, front: publishes(m => { delete m.agent_delegates_max; }) }); assert.deepEqual(many.failed.map(x => x.split(":")[0]), ["0014/one-delegation-more-than-that-is-refused"]);
  for (const v of [3, 21, "12"]) { const { failed } = await check({ ...plain, front: publishes(m => { m.agent_delegates_max = v; }) }); assert.deepEqual(failed.map(x => x.split(":")[0]), ["0019/agent-delegates-max-is-an-integer-from-4-to-20-beside-agent-delegates-with-delegation-1"], String(v)); }
});
test("a site that lets everybody of a team do what only one may, or ends all with one, fails 0019", { timeout: 60_000 }, async () => {
  const actOf = req => { try { return decodeJwt(req.headers.authorization.slice(7)).claims.act; } catch { return undefined; } };
  // A site that looks at who the delegate is, and not at what was signed for them.
  const answer = (res, raw, result) => (res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(raw).id, result })), true), refusal = v => ({ resultType: "complete", isError: true, content: [{ type: "text", text: "No." }], _meta: { "com.xagentconnect/delegation-refused": v } });
  const other = raw => { try { return !Buffer.from(JSON.parse(raw).params._meta["com.xagentconnect/delegated-approval"].delegation.statement, "base64url").toString().includes('"name":"reserve_charger"'); } catch { return false; } };
  const loose = await check({ ...plain, more: { maxDelegates: 4 }, front: (req, res, raw) => !!actOf(req) && other(raw) && answer(res, raw, { resultType: "complete", content: [{ type: "text", text: "Reserved." }] }) });
  assert.deepEqual(loose.failed.map(x => x.split(":")[0]), ["0019/a-person-who-asks-for-an-action-that-only-others-were-given-gets-not-covered", "0019/the-end-of-one-delegation-does-not-end-those-of-the-others"]);
  let asked = 0; const all = await check({ ...plain, more: { maxDelegates: 4 }, front: (req, res, raw) => !!actOf(req) && other(raw) && ++asked > 1 && answer(res, raw, refusal("ended")) });
  assert.deepEqual(all.failed.map(x => x.split(":")[0]), ["0019/the-end-of-one-delegation-does-not-end-those-of-the-others"]);
});
test("0008: policy_uri has to be https, or a provider gives no data: a warning, and the report says that the rest is for the vectors", async () => {
  for (const [uri, status] of [["https://charge.example/privacy", "PASS"], ["http://charge.example/privacy", "WARN"]]) { const made = await check({ ...plain, connection: null, front: publishes(m => { m.policy_uri = uri; }) }); assert.deepEqual([made.failed, made.of("0008").map(x => x.status)], [[], [status]]); }
});

/** The statement of the delegation in an event. */
const inner = raw => Buffer.from(Object.values(decodeJwt(raw).claims.events)[0].delegation.statement, "base64url").toString();
const no = (res, status, body, headers = {}) => (res.writeHead(status, { "content-type": "application/json", ...headers }).end(body), true), names = x => x.failed.map(y => y.split(":")[0]);
test("0019: a site with one action for others whose end of one ends all fails, although there is no second action to ask for", { timeout: 60_000 }, async () => {
  const x = await check({ ...plain, more: { maxDelegates: 5 }, front: async (req, res, raw, w) => {
    if (kindOf(raw) === "delegation-created" && inner(raw).includes("cancel_charger")) return no(res, 400, '{"err":"invalid_request"}');
    if (kindOf(raw) === "delegation-ended") { const on = (await w.kit.delegates.list("ann")).filter(d => !d.ended); if (on.length >= 5) for (const d of on.slice(1)) await w.kit.delegates.end("ann", d.id); }
    return false; } });
  assert.deepEqual(names(x), ["0019/the-end-of-one-delegation-makes-room-for-one-and-no-more"]); assert.equal(x.of("0019").find(r => r.id.includes("only-others-were-given")).status, "SKIP");
});
test("0019: a site that does not take the ends fails, and the report says how many may still be on; one that cannot tell now is no fault", { timeout: 60_000 }, async () => {
  const ends = (status, headers, last = Infinity) => { let n = 0; return async (req, res, raw, w) => kindOf(raw) === "delegation-ended" && (n || (await w.kit.delegates.list("ann")).filter(d => !d.ended).length >= 5) && ++n > 1 && n <= last && no(res, status, "", headers); };
  const bad = await check({ ...plain, more: { maxDelegates: 5 }, front: ends(500) }); assert.deepEqual(names(bad), ["0019/each-delegation-of-the-team-can-be-ended"]); assert.match(bad.failed[0], /5 of 5 may still be on.*account page.*status 500/);
  const busy = await check({ ...plain, more: { maxDelegates: 5 }, front: ends(503, { "retry-after": "0" }) }); assert.deepEqual([busy.failed, busy.r.verdict, busy.r.missing], [[], "incomplete", ["delegates"]]);
  const once = await check({ ...plain, more: { maxDelegates: 5 }, front: ends(503, { "retry-after": "0" }, 2) }); assert.deepEqual([once.failed, once.r.verdict], [[], "pass"]); assert.ok((await once.w.kit.delegates.list("ann")).every(d => d.ended));
});
test("0019: of a site with many actions that others cannot do, a few are tried and not all", { timeout: 60_000 }, async () => {
  const more = Array.from({ length: 30 }, (_, i) => ({ ...plain.tools[1], name: `t${i}` })); const asked = new Set();
  const x = await check({ ...plain, tools: [...plain.tools, ...more], more: { maxDelegates: 4 }, front: (req, res, raw) => { const name = kindOf(raw) === "delegation-created" && /"name":"(cancel_charger|t\d+)"/.exec(inner(raw))?.[1]; if (!name) return false; asked.add(name); return no(res, 400, '{"err":"invalid_request"}'); } });
  assert.deepEqual([x.failed, x.r.verdict, asked.size], [[], "pass", 4]);
});
