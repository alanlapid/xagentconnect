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
  for (const k of ["mandates", "delegates"]) { const list = await w.kit[k].list("ann"); assert.equal(list.length, 1); assert.ok(list[0].ended); }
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
