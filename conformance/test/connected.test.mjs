// The checker with a test connection against the website kit with the modules of 0.2 on: the kit as it is, which must pass, and
// the same with one fault each. The two kits run here, so the connection is a real one.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { rulesFile } from "../../site-kit/src/index.mjs";
import { decodeJwt, newKey, sha256, signJwt } from "../../site-kit/src/jose.mjs";
import { createKeyRing, newKey as providerKey } from "../../provider-kit/src/keys.mjs";
import { passkey, unescape } from "../../provider-kit/test/person.mjs";
import { CLIENT, HOUR, ISSUER, SITE, world } from "../../site-kit/test/world.mjs";
import { checkSite } from "../xac-check.mjs";

const RULE = { id: "respect", kind: "conduct", tools: ["hold_order"], text: "No holds made only to keep others out.", then: "hold", max_hold_hours: 72 };
const rules = (rule = {}) => rulesFile({ origin: SITE, draft: { rules: [{ ...RULE, ...rule }], exit_tools: ["cancel_order"], exit_url: `${SITE}/orders` } });
const bad = r => r.filter(x => !x.startsWith("PASS") && !x.startsWith("SKIP")), MODULES = ["0001", "0003", "0009", "0010", "0012"];
const listen = async handler => { const s = http.createServer(handler); await new Promise(done => s.listen(0, "127.0.0.1", done)); return { at: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections(); s.close(); } }; };
/**
 * site: experimental of the site. change({ path, body, query, headers }, { status, headers, text }): what is answered in place
 * of what the kit says; it may be nothing. Answers "STATUS section name", of the modules or of all, and what was asked.
 */
async function check({ site = {}, siteMore = {}, change, call, before, all, provider = {} } = {}) {
  const key = providerKey(), w = await world({ provider, site, siteMore, providerMore: { keys: createKeyRing({ keys: [key], endorsements: [] }) } }), asked = [];
  const front = await listen(async (q, a) => {
    const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks), u = new URL(q.url, SITE), headers = { ...q.headers }; delete headers["content-length"]; delete headers.host; delete headers.connection;
    const r = await fetch(w.siteAt + q.url, { method: q.method, headers, redirect: "manual", ...(body.length ? { body } : {}) }); let out = { status: r.status, headers: Object.fromEntries(r.headers), text: await r.text() }; if (u.pathname === "/orders") out = { status: 200, headers: {}, text: "Your orders" };
    const said = { path: u.pathname, query: u.search, headers: q.headers, body: body.toString(), method: q.method }; asked.push(said); out = { ...out, ...await change?.(said, out, w) };
    for (const h of ["content-length", "transfer-encoding", "connection", "keep-alive"]) delete out.headers[h]; a.writeHead(out.status, out.headers).end(out.text);
  });
  try {
    await (site.approvalProofs ? withPasskey(w) : w.connect()); await before?.(w);
    const found = await checkSite(CLIENT, { map: { [SITE]: front.at }, connection: { iss: ISSUER, sub: await w.sub(), privateJwk: key }, ...(call ? { call, args: { order_id: "A-1" } } : {}) });
    return { r: found.filter(x => all || MODULES.includes(x.section)).map(x => `${x.status} ${x.section} ${x.name}`), details: found.filter(x => x.status === "FAIL").map(x => x.detail).join("; "), asked, w };
  } finally { front.close(); w.close(); }
}
/** The person makes a passkey of this site while connecting (proposal 0001). */
async function withPasskey(w) {
  const s = await w.start(), page = await w.go(s.headers.get("location")), next = await w.go("/connections/consent", { form: w.signed(page.html) }), create = JSON.parse(unescape(/data-site-passkey="([^"]*)"/.exec(next.html)[1]));
  const { location } = await w.go(/<form[^>]*action="([^"]*)"/.exec(next.html)[1], { form: { ...w.fields(next.html), decision: "approve", created: passkey().create(create, ISSUER) } });
  await fetch(`${w.siteAt}/agent/callback${new URL(location).search}`, { redirect: "manual", headers: { cookie: s.headers.get("set-cookie").split(";")[0], "x-account": "me" } });
  w.skip(1100); await w.provider.tick(); w.id = (await w.provider.connections.list("a"))[0].id;
}
const json = (out, change) => ({ text: JSON.stringify({ ...JSON.parse(out.text), ...change }) });

test("the website kit with every module on passes, with a connection and a call", async () => {
  const { r, details } = await check({ site: { door: true, bell: true, field: true, receipts: true }, siteMore: { field: { rules: [rules()], staff: () => null }, onUpdate() {} }, call: "hold_order", all: true });
  assert.deepEqual(bad(r), [], details); for (const s of ["0009", "0010", "0012"]) assert.ok(r.some(x => x.startsWith(`PASS ${s} `)), `${s}\n${r.join("\n")}`);
});

test("without the modules nothing is said about them, whatever is at the address of a door", async () => {
  for (const [status, type, text] of [[404, "text/plain", ""], [200, "text/html", "<h1>Shop</h1>"], [200, "application/json", '{"page":"home"}'], [200, "application/json", "[]"], [200, "application/json", '"x"'], [302, "text/plain", ""], [500, "application/json", '{"error":"x"}']])
    assert.deepEqual((await check({ change: q => q.path.startsWith("/.well-known/agent-client/") && q.path !== new URL(CLIENT).pathname ? { status, headers: { "content-type": type }, text } : undefined })).r, [], `${status} ${text}`);
});

test("a site with a playbook passes too, and so do an older provider connection and a site without actions of its own on hold", async () => {
  const { r, details } = await check({ site: { playbook: true, bell: true }, provider: { playbook: true, bell: true }, all: true, call: "hold_order" }); assert.deepEqual(bad(r), [], details); assert.ok(!r.some(x => x.includes(" 0012 ") || x.includes(" 0010 ")));
});

test("a tool outside the common set of 0013 is a warning that names it, and never a failure", async () => {
  const list = change => (q, out) => q.path === "/mcp" && q.body.includes("tools/list") && out.status === 200 ? { text: JSON.stringify((v => { v.result.tools[0] = change(v.result.tools[0]); return v; })(JSON.parse(out.text))) } : undefined, line = "WARN 0013 every tool is in the common set that each provider of 0.2 takes";
  const props = more => t => ({ ...t, inputSchema: { ...t.inputSchema, ...more } });
  assert.deepEqual(bad((await check({ all: true, change: list(props({ patternProperties: { "^x": { type: "string" } } })) })).r), [line]); assert.deepEqual(bad((await check({ all: true, change: list(props({ if: true, then: true })) })).r), [line]);
  const fine = await check({ all: true, change: list(props({ $defs: { a: { type: "string", pattern: "^a{1,3}$" } } })) }); assert.deepEqual(bad(fine.r), []); assert.ok(fine.r.includes(line.replace("WARN", "PASS")));
  // One nested very deep is a finding too, and not an exception: said by the limit of 8.1 and here, or, past what can be read at all, by the shape of the answer.
  for (const [n, said] of [[100, line], [2000, line], [20_000, "FAIL 5 every answer has a shape that can be read"]]) {
    const deep = await check({ all: true, change: (q, out) => q.path === "/mcp" && q.body.includes("tools/list") && out.status === 200 ? { text: out.text.replace('"inputSchema":{', () => `"inputSchema":{"$defs":{"d":${'{"items":'.repeat(n)}{}${"}".repeat(n)}},`) } : undefined });
    assert.ok(deep.r.includes(said), `${n}: ${bad(deep.r).join("\n")}`);
  }
});

test("a stranger's event: one answer for every reason, and one that differs fails", async () => {
  const site = { bell: true }, one = /0009 agent_events_url gives one answer to whatever/;
  assert.ok((await check({ site })).r.some(x => x.startsWith("PASS") && one.test(x)));
  for (const [text, status] of [['{"err":"invalid_request","description":"No such token."}', 400], ['{"err":"invalid_request"}', 415]]) {
    const { r } = await check({ site, change: q => q.path === "/agent/events" && !q.body.includes(".") ? { status, text } : undefined }); assert.equal(bad(r).length, 1, r.join("\n")); assert.match(bad(r)[0], /^FAIL/); assert.match(bad(r)[0], one);
  }
  const { r } = await check({ site, change: q => q.path === "/agent/events" && q.headers["content-type"] === "application/json" ? { status: 429 } : undefined }); assert.equal(bad(r).length, 1); assert.match(bad(r)[0], /^WARN/);
});

test("an event of the test connection with one fault: a site that takes it fails, by name", async () => {
  const events = { site: { bell: true } }, is = fault => q => { if (q.path !== "/agent/events") return; let t; try { t = decodeJwt(q.body); } catch { return; } return t.claims.iss === ISSUER && fault(t) ? { status: 202, text: "" } : undefined; };
  const now = () => Date.now() / 1000;
  for (const [what, fault] of [["typ", t => t.header.typ !== "secevent+jwt"], ["aud", t => t.claims.aud !== CLIENT], ["iat", t => t.claims.iat < now() - 100], ["iat ahead", t => t.claims.iat > now() + 60]]) {
    const { r, details } = await check({ ...events, change: is(fault) }); assert.ok(bad(r).length >= 1 && bad(r).every(x => /^FAIL (0003|0009) agent_events_url refuses an event of the test connection/.test(x)), `${what}: ${bad(r)}`); assert.ok(details.includes(`${what}: status 202`), details);
  }
  // The kit does not take the notice of 0003, so a site that does is made of it: it refuses each, or takes what it does not know.
  const E = "urn:agent-handle:event:connection-revoked", ends = took => check({ ...events, change: (q, out) => q.path === new URL(CLIENT).pathname ? json(out, { agent_events_accepted: [E] }) : q.path === "/agent/events" ? took(q) ? { status: 202, text: "" } : { status: 400, headers: { "content-type": "application/json" }, text: '{"err":"authentication_failed"}' } : undefined });
  assert.deepEqual(bad((await ends(() => false)).r), []); const unknown = await ends(q => { const { header, claims: c } = decodeJwt(q.body); return c.iss === ISSUER && header.typ === "secevent+jwt" && c.aud === CLIENT && Math.abs(c.iat - now()) < 60 && c.events[E]; });
  assert.deepEqual(bad(unknown.r), ["FAIL 0003 agent_events_url refuses an event of the test connection with a wrong typ, aud, sub or iat, or about a connection that was never made"]); assert.match(unknown.details, /connection: status 202/);
  let sub; const { r } = await check({ ...events, before: async w => { sub = await w.sub(); }, change: q => is(t => t.claims.sub !== sub)(q) }); assert.match(bad(r).join(), /refuses an event of the test connection/);
});

test("an event or a request of an agent as a call token: a site that takes one fails", async () => {
  for (const [typ, name] of [["secevent+jwt", "rejects an event token as a call token"], ["agent-proposal-request+jwt", "rejects a request of an agent as a call token"]]) {
    const { r } = await check({ all: true, change: (q, out) => { const t = q.path === "/mcp" && /^Bearer (.+)$/.exec(q.headers.authorization ?? "")?.[1]; try { if (decodeJwt(t).header.typ === typ) return { status: 200, headers: { "content-type": "application/json" }, text: '{"jsonrpc":"2.0","id":1,"result":{"tools":[]}}' }; } catch { /* no token */ } } });
    assert.deepEqual(bad(r), [`FAIL 8.3 ${name}`]);
  }
});

test("a site that requires the owner's proof is right to refuse, and one that says so and takes the call is not", async () => {
  const name = "0001 a site that requires the owner's proof refuses a call without one, and one with a false proof", right = await check({ site: { approvalProofs: "required" }, provider: { approvalProofs: true }, all: true, call: "hold_order" });
  assert.deepEqual(bad(right.r), [], right.details); assert.ok(right.r.includes(`PASS ${name}`), right.r.join("\n")); assert.ok(right.r.some(x => /^SKIP 8.3 an approved tools\/call/.test(x))); assert.deepEqual(right.w.runs, [], "nothing ran");
  const { r } = await check({ change: (q, out) => q.path === new URL(CLIENT).pathname ? json(out, { agent_approval_proof: "required" }) : undefined, all: true, call: "hold_order" }); assert.deepEqual(bad(r), [`FAIL ${name}`]);
  // One that only looks whether there is a proof.
  const half = await check({ site: { approvalProofs: "required" }, provider: { approvalProofs: true }, call: "hold_order", change: q => q.headers["mcp-method"] === "tools/call" && q.body.includes("approval-proof") ? { status: 200, text: '{"jsonrpc":"2.0","id":1,"result":{"content":[]}}' } : undefined });
  assert.deepEqual(bad(half.r), [`FAIL ${name}`]); assert.match(half.details, /^false: status 200/);
});

test("the door of a site, right and with one fault each", async () => {
  const DOOR = "/.well-known/agent-client/door.json", TO = "/.well-known/agent-client/connect", site = { door: true }, on = (path, change) => (q, out) => q.path === path ? change(q, out) : undefined;
  const good = await check({ site }); assert.deepEqual(bad(good.r), []); assert.equal(good.r.filter(x => x.startsWith("PASS 0012")).length, 3); assert.ok(good.asked.every(q => q.path !== "/agent/connect"), "the page itself is not opened");
  for (const [change, name] of [
    [on(DOOR, (q, out) => json(out, { domain: "other.example" })), /has the form of a door/], [on(DOOR, (q, out) => json(out, { client_id: "https://other.example/.well-known/agent-client/client.json" })), /has the form of a door/],
    [on(DOOR, (q, out) => ({ headers: { "content-type": "text/plain" } })), /has the form of a door/], [on(DOOR, (q, out) => json(out, { note: "x".repeat(6000) })), /has the form of a door/],
    [on(DOOR, (q, out) => q.headers.cookie ? json(out, { profile_versions: ["9.9"] }) : undefined), /the same with a cookie/],
    [on(TO, () => ({ status: 302 })), /leads with 303/], [on(TO, (q, out) => ({ headers: { location: "https://other.example/" } })), /leads with 303/], [on(TO, (q, out) => ({ headers: { location: out.headers.location + q.query } })), /leads with 303/], [on(TO, () => ({ status: 200, headers: {}, text: "" })), /leads with 303/], [on(TO, () => ({ headers: { location: TO } })), /leads with 303/],
  ]) { const { r } = await check({ site, change }); assert.equal(bad(r).length, 1, `${name}: ${bad(r)}`); assert.match(bad(r)[0], /^FAIL 0012/); assert.match(bad(r)[0], name); }
});

test("a door, which leads to the button, and a rule that holds a whole provider do not go together", async () => {
  const at = async (door, per) => bad((await check({ site: { door, field: true }, siteMore: { field: { rules: [rules()], staff: () => null } }, change: (q, out) => q.path.endsWith("/rules.json") ? { text: JSON.stringify({ ...JSON.parse(out.text), rules: JSON.parse(out.text).rules.map(r => ({ ...r, per })) }) } : undefined })).r).filter(x => x.includes("whole provider"));
  assert.deepEqual(await at(true, "provider"), ["FAIL 0010 a site with the Connect Agent button has no rule that holds a whole provider"]); assert.deepEqual(await at(true, "connection"), []); assert.deepEqual(await at(false, "provider"), []);
});

test("the holds that a list and an answer carry: those of the kit pass, and each fault is a FAIL", async () => {
  const text = rules(), key = newKey(), base = { site: { field: true }, siteMore: { keys: { keys: [key] }, field: { rules: [text], staff: q => q.headers["x-staff"] ?? null } }, provider: { field: true } }, H = "com.xagentconnect/holds";
  const held = await check({ ...base, before: async w => {
    await w.shop.field.hold({ method: "POST", headers: { origin: SITE, "x-staff": "p1" } }, { account: "me", rule: "respect", from: w.now() });
  }, call: "hold_order" });
  assert.deepEqual(bad(held.r), [], held.details); for (const x of ["the holds of tools/list are about this connection", "the holds of the answer to the call are about this connection", "an action on hold is answered with isError"]) assert.ok(held.r.some(y => y.startsWith(`PASS 0010 ${x}`)), `${x}\n${held.r.join("\n")}`);
  // An action for leaving works during that hold. A site that answers it with 403, or with the notice, fails (case 4).
  const hold = async w => { await w.shop.field.hold({ method: "POST", headers: { origin: SITE, "x-staff": "p1" } }, { account: "me", rule: "respect", from: w.now() }); };
  const leave = change => check({ ...base, before: hold, call: "cancel_order", all: true, change: (q, out, w) => q.headers["mcp-method"] === "tools/call" && out.status === 200 ? change(q, out, w) : undefined });
  const free = await leave(() => undefined); assert.deepEqual([bad(free.r), free.w.runs.length], [[], 1], free.details);
  assert.ok(bad((await leave(() => ({ status: 403, text: "" }))).r).includes("FAIL 8.3 accepts an approved tools/call"));
  const notice = async (w, change = {}, k = key) => { const s = Math.floor(Date.now() / 1000), d = JSON.parse(text); return signJwt(k, "agent-hold+jwt", { iss: CLIENT, aud: ISSUER, sub: await w.sub(), iat: s, jti: `${Math.random()}`, case_id: "c-000000000000000000000001", rule: { id: "respect", rules_version: d.rules_version, s256: sha256(text) }, scope: "tools", tools: ["hold_order"], facts: { kind: "conduct", from: s - 60, to: s - 5 }, evidence: [{ kind: "own_record" }], decided_by: "person", confirmed: false, until: s + 24 * 3600, appeal_url: `${SITE}/agent/appeals`, exit_url: `${SITE}/orders`, ...change }); };
  const told = await leave(async (q, out, w) => { const j = JSON.parse(out.text); if (!j.result) return; j.result._meta = { "com.xagentconnect/hold": await notice(w, { tools: ["cancel_order"] }) }; j.result.isError = true; return { text: JSON.stringify(j) }; });
  assert.ok(bad(told.r).some(x => x.startsWith("FAIL 0010 the holds of the answer to the call")), bad(told.r).join()); assert.match(told.details, /needs to leave: cancel_order/);
  const list = make => check({ ...base, change: async (q, out, w) => { if (q.path !== "/mcp" || out.status !== 200 || !q.body.includes("tools/list")) return; const j = JSON.parse(out.text); if (!j.result) return; j.result._meta = { ...j.result._meta, [H]: await make(w) }; return { text: JSON.stringify(j) }; } });
  assert.deepEqual(bad((await list(async w => [await notice(w)])).r), [], "the good one that the others change");
  const t = () => Math.floor(Date.now() / 1000);
  for (const [make, detail] of [[w => notice(w, { tools: ["cancel_order"] }), /needs to leave: cancel_order/], [w => notice(w, {}, newKey()), /signature does not verify/], [w => notice(w, { sub: "somebody" }), /not of this connection/], [w => notice(w, { aud: "https://other.example" }), /not of this connection/], [w => notice(w, { iat: t() - 2 * 86400, until: t() - HOUR / 1000 }), /not in force/], [() => "x", /cannot be read/]]) {
    const { r, details } = await list(async w => [await make(w)]); assert.equal(bad(r).length, 1, `${detail}: ${bad(r)}`); assert.match(bad(r)[0], /^FAIL 0010 the holds of tools\/list/); assert.match(details, detail);
  }
  assert.match(bad((await list(async () => "x")).r).join(), /^FAIL 0010 the holds of tools\/list are signed notices/);
});
