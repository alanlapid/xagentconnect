// Proposal 0016 at the provider: registering a holder, signing, uses, what comes back, signals, and the end. The numbers in
// brackets are the attack cases of the threat model that the proposal was reviewed with.
import test from "node:test";
import assert from "node:assert/strict";
import { sign as signBytes } from "node:crypto";
import { createProvider } from "../src/index.mjs";
import { decodeJwt, random, signJwt } from "../src/jose.mjs";
import { newKey } from "../src/keys.mjs";
import { softwareKey, createHolder } from "../src/holder.mjs";
import { encode, useInput } from "../src/signed.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { schemas } from "../../conformance/test/v03-reader.mjs";
import { passkey } from "./person.mjs";
import { ARGS, CANCEL, CLIENT, DAY, EXPERIMENTAL, HOUR, ISSUER, MINUTE, RECORD, RESERVE, REVIEW, s256, v03 } from "./v03-world.mjs";

const TOOL = "reserve_charger", b64 = v => Buffer.from(v).toString("base64url"), FREE = { max_uses: "50", hours: "24", total: "100" };
const go = (device, args = ARGS, more = {}) => device.use({ tool: TOOL, arguments: args, purpose: random(6), patience: 0, ...more });
/** A holder without the care of the client: it signs what it is told. */
async function raw(w, store) {
  const key = softwareKey(store.v.secret), body = await w.provider.mandates.holder.status(await jwt(key, { typ: "agent-holder-status+jwt" }, { iss: store.v.holderId, aud: ISSUER, iat: sec(w), exp: sec(w) + 60, jti: random() })).then(r => r.body);
  const make = async (change = {}, by = key) => { const u = { type: "urn:agent-handle:mandate-use:1", mandate: body.mandate, aud: CLIENT, use_id: random(18), seq: ((store.seq = (store.seq ?? 0) + 1)), tool: TOOL, arguments: ARGS, iat: sec(w), exp: sec(w) + 300, ...change }, bytes = encode(u); return { u, input: { use: b64(bytes), signature: b64(await by.sign(useInput(bytes))) } }; };
  return { key, body, make, send: async (input, type = "application/json") => post(w, "uses", typeof input === "string" ? input : JSON.stringify(input), type), use: async (change, by) => { const { u, input } = await make(change, by); return { u, input, ...await post(w, "uses", JSON.stringify(input)) }; } };
}
const sec = w => Math.floor(w.now() / 1000);
async function jwt(key, header, claims) { const input = `${b64(JSON.stringify({ alg: "ES256", ...header }))}.${b64(JSON.stringify(claims))}`; return `${input}.${b64(await key.sign(Buffer.from(input)))}`; }
let addresses = 0;
async function post(w, what, body, type = what === "uses" ? "application/json" : "application/jwt") { const r = await w.provider.fetch(new Request(`${ISSUER}/mandates/${what}`, { method: "POST", headers: { "content-type": type }, body }), { ip: `198.51.${addresses++ % 200}.9` }), text = await r.text(); return { status: r.status, headers: r.headers, json: JSON.parse(text), text }; }
const register = async (w, code, key = softwareKey(), change = {}, header = {}) => post(w, "holders", await jwt(key, { typ: "agent-holder-key+jwt", jwk: key.jwk, ...header }, { aud: ISSUER, iat: sec(w), jti: random(), code, ...change }));
const wait = async (w, id, state) => { for (let n = 0; n < 50 && (await w.state(id)).state !== state; n++) await w.tick(MINUTE / 4); return w.state(id); };
const MANDATES = { tools: [RECORD], wait: 5000 }, told = (w, kind) => w.site.events.filter(e => e.kind === kind);
/** What is not awaited by a request, done. */
const calm = async w => { for (let n = 0; n < 5; n++) { await new Promise(done => setTimeout(done, 5)); await w.tick(); } };
async function ready(choice, options) { const w = v03(options), store = {}, device = w.device(store), m = await w.mandate({ device, choice }); return { w, store, device, id: m.id, page: m.page, h: await raw(w, store) }; }

test("off unless asked for: nothing of 0.3 is announced or answered, and the option needs the modules it stands on", async () => {
  const plain = v03({ mandates: false }), meta = plain.provider.metadata();
  assert.ok(!Object.keys(meta).some(k => /mandate|delegate/.test(k))); assert.deepEqual(meta.agent_profile_versions_supported, ["0.1", "0.2"]);
  assert.equal(await plain.provider.fetch(new Request(`${ISSUER}/mandates/uses`, { method: "POST", body: "{}" })), null); assert.equal(plain.provider.mandates, undefined);
  assert.equal((await plain.go("/connections/mandates")).status, 404); assert.ok(!(await plain.go("/connections/")).html.includes("mandates"));
  assert.deepEqual(v03({ mandates: false, experimental: {} }).provider.metadata().agent_profile_versions_supported, ["0.1"]);
  const on = v03().provider.metadata(); assert.deepEqual(on.agent_profile_versions_supported, ["0.1", "0.2", "0.3"]); assert.deepEqual([on.agent_mandates_supported, on.agent_mandate_endpoint], [["mandate-1"], `${ISSUER}/mandates`]);
  for (const k of ["approvalProofs", "receipts", "revocationNotices", "bell", "field"]) assert.throws(() => v03({ experimental: { ...EXPERIMENTAL, [k]: false } }), new RegExp(`mandates: turn on experimental ${k}`));
  const bad = change => () => v03({ mandates: { tools: [{ ...RECORD, ...change }] } });
  assert.throws(bad({ review: { ...REVIEW, money: true } }), /cannot be delegated/); assert.throws(bad({ review: { money: false } }), /review/); assert.throws(bad({ values: { station: { anything: true } } }), /values/); assert.throws(bad({ hash: "x" }), /hash/);
});

test("the whole way: code, digits, signature, a use and its receipt; and what each side is told", async () => {
  const { w, device, id, page, h, store } = await ready(); assert.deepEqual(w.errors, []);
  // What the owner reads before signing (6.2).
  for (const words of ["shop", "My car", "Reserve a charger", "&quot;MAD-014&quot;", "15 to 45", "without asking you again", "You answer for what it does", "At most 1 time in any 1 day", "The site learns that a machine", "cancel_charger"]) assert.ok(page.html.includes(words), words);
  const e = told(w, "mandate-created"); assert.equal(e.length, 1); const m = JSON.parse(Buffer.from(e[0].event.mandate.statement, "base64url"));
  assert.deepEqual(validate(schemas.mandate, m), []); assert.equal(m.connection, w.connection.ref); assert.ok(!JSON.stringify(m).includes("My car")); assert.match(m.summary, /reserve_charger/);
  assert.deepEqual(m.actions[0].arguments, { station: { equals: "MAD-014" }, minutes: { integer_between: [15, 45] } });
  const s = await device.status(); assert.deepEqual(validate(schemas["holder-status"], s), []); assert.equal(s.state, "active"); assert.ok(!JSON.stringify(s).includes("description"));
  assert.equal((await go(device)).state, "answered"); assert.deepEqual(w.site.runs, [ARGS]);
  const call = w.site.calls[0]; assert.equal(call.typ, "agent-mandate-call+jwt"); assert.equal(call.act, undefined); assert.equal(call.id, JSON.parse(Buffer.from(store.v.last.use, "base64url")).use_id);
  const shown = (await w.go(`/connections/mandates/${id}`)).html; assert.ok(shown.includes("The site answered.") && shown.includes("It was done.") && shown.includes(id.slice(0, 8)));
  const file = JSON.parse((await w.go(`/connections/mandates/${id}/record`)).html); assert.equal(file.uses[0].receipt.checked, "valid"); assert.deepEqual(file.mandate, e[0].event.mandate); assert.equal(file.uses[0].receipt.jws, w.site.records.get(call.id).answer.json.result._meta["com.xagentconnect/receipt"]);
  assert.equal(h.body.last_seq, 0); assert.equal((await device.status()).last_seq, 1); // no answer to a holder has a word of the site's result
  assert.ok(!JSON.stringify(await go(device)).includes("IGNORE")); assert.deepEqual(w.errors, []);
  const other = await w.go(`/connections/mandates/${id}`, { as: "b" }); assert.equal(other.status, 404); assert.equal((await w.go(`/connections/mandates/${id}/end`, { as: "b", form: { csrf: w.fields((await w.go("/connections/mandates", { as: "b" })).html).csrf ?? "" } })).status, 403); assert.equal((await w.state(id)).state, "active");
});

test("a mandate exists only on a connection of 0.3, and what 0.2 has goes on there [1]", async () => {
  const w = v03(); await w.connect({ version: "0.2" }); const page = await w.go("/connections/mandates"); assert.ok(page.html.includes("None of your sites"));
  const r = await w.go("/connections/mandates/new", { form: { csrf: w.fields((await w.go("/connections/")).html).csrf, connection: w.connection.id, kind: "machine", name: "x" } }); assert.equal(r.status, 409);
  for (const lacks of [{ agent_approval_proof: "requested" }, { agent_execution_receipts: [] }, { agent_rules_url: undefined }, { agent_mandates: ["mandate-2"] }, { agent_events_accepted: ["urn:agent-handle:event:connection-revoked"] }]) { const v = v03({ accepts: lacks }); await v.connect(); assert.equal((await v.code()).status, 409, JSON.stringify(lacks)); }
  const { allows } = await import("../src/versions.mjs"); const x = v03(); await x.connect(); assert.ok(allows((await x.store.get("connection", x.connection.id)).value, "playbook")); for (const m of ["playbook", "bell", "standing", "starts", "messageProofs"]) for (const [version, may] of [["0.3", true], ["0.2", true], ["0.1", false], ["0.4", false], [undefined, false]]) assert.equal(allows({ version }, m), may, `${m} ${version}`); for (const v of ["0.1", "0.2", "0.4", undefined]) assert.ok(!allows({ version: v }, "mandates") && !allows({ version: v }, "delegates"));
});

test("registration: one key for a code, a key of its own, three tries for the digits, ten minutes [8, 9]", async () => {
  const w = v03(); await w.connect(); await w.tick(1000);
  const { code, id } = await w.code(), VOID = [400, '{"error":"invalid_registration"}'], is = async r => { const x = await r; assert.deepEqual([x.status, x.text], VOID); };
  const site = softwareKey((({ kid, ...k }) => k)(w.site.key)), jwk = k => k.jwk, one = softwareKey();
  await is(register(w, "ABCDEFGH")); await is(register(w, code, one, { aud: SHOP_OTHER })); await is(register(w, code, one, { iat: sec(w) - 301 })); await is(register(w, code, one, { iat: sec(w) + 301 })); await is(register(w, code, one, { extra: 1 }));
  await is(register(w, code, one, {}, { jwk: one.secret })); await is(register(w, code, one, {}, { typ: "agent-holder-status+jwt" })); await is(register(w, code, one, {}, { jwk: jwk(softwareKey()) })); await is(register(w, code, site)); // the private half in it, another object, another's key, the site's key
  const taken = await register(w, code, one); assert.equal(taken.status, 201); assert.deepEqual(validate(schemas["holder-registered"], taken.json), []); await is(register(w, code)); // the first good one used it up
  const again = await w.code(); await is(register(w, again.code, one)); // a key serves once, for ever
  const page = await w.go(`/connections/mandates/${id}`); assert.ok(!page.html.includes(taken.json.check)); // the provider does not show them
  const wrong = String((Number(taken.json.check) + 1) % 1e6).padStart(6, "0"); assert.equal((await w.checked(id, wrong)).status, 200); await w.checked(id, wrong); await w.checked(id, wrong); assert.ok((await w.go(`/connections/mandates/${id}`)).html.includes("is over"));
  const late = await w.code(); w.skip(10 * MINUTE + 1000); await is(register(w, late.code));
  const slow = await w.code(), key = softwareKey(), r = await register(w, slow.code, key), st = () => jwt(key, { typ: "agent-holder-status+jwt" }, { iss: r.json.holder_id, aud: ISSUER, iat: sec(w), exp: sec(w) + 60, jti: random() }).then(b => post(w, "status", b));
  assert.deepEqual((await st()).json, { state: "pending" }); w.skip(10 * MINUTE + 1000); assert.equal((await st()).status, 401); assert.ok((await w.go(`/connections/mandates/${slow.id}`)).html.includes("is over"));
  });

test("codes that nobody was given stop their own network, and never the owner of a code that waits", async () => {
  const w = v03(); await w.connect(); await w.tick(1000); const from = async (ip, code, key = softwareKey()) => (await w.provider.fetch(new Request(`${ISSUER}/mandates/holders`, { method: "POST", headers: { "content-type": "application/jwt" }, body: typeof code === "string" ? await jwt(key, { typ: "agent-holder-key+jwt", jwk: key.jwk }, { aud: ISSUER, iat: sec(w), jti: random(), code }) : "junk" }), { ip })).status;
  const before = await w.code(); for (let n = 0; n < 100; n++) assert.equal(await from("203.0.113.5", n % 2 ? "ZZZZZZZZ" : undefined), 400); assert.equal(await from("203.0.113.5", "ZZZZZZZZ"), 429); assert.equal(await from("203.0.113.6", "ZZZZZZZZ"), 400);
  for (let n = 0; n < 700; n++) await from(`198.51.${n % 100}.7`, n % 5 ? undefined : "ZZZZZZZZ"); // from many networks, more than all callers together may send elsewhere
  assert.equal(await from("192.0.2.9", before.code), 201); assert.equal(await from("203.0.113.5", (await w.code()).code), 201, "also from the network of whoever sends them");
  assert.ok((await w.mandate({ choice: FREE })).id); assert.equal((await post(w, "uses", "{}")).status, 400, "and the devices that are there go on");
  // Whoever has a code cannot try it without end, and that holds up nobody else.
  const { code } = await w.code(), bad = softwareKey(); let last; for (let n = 0; n < 21; n++) last = await register(w, code, bad, {}, { jwk: softwareKey().jwk }); assert.equal(last.status, 429); assert.equal(await from("192.0.2.9", (await w.code()).code), 201);
});

test("one network cannot use up what all callers together may send", async () => {
  const { w, h } = await ready(FREE); let last; for (let n = 0; n < 700; n++) last = await w.provider.fetch(new Request(`${ISSUER}/mandates/uses`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }), { ip: "203.0.113.5" }); assert.equal(last.status, 429);
  assert.equal((await h.use()).json.state, "answered");
});
const SHOP_OTHER = "https://other.example";

test("what is signed has only values that the record allows and the schema admits [5, 7]", async () => {
  const w = v03(); await w.connect(); await w.tick(1000); const id = await w.registered(w.device());
  const bad = async (change, status = 400) => { const r = await w.review(id, { ...w.CHOICE, ...change }); assert.equal(r.status, status, JSON.stringify(change)); assert.ok(!r.html.includes("data-passkey")); };
  await bad({ "v0.1.b": "61" }); await bad({ "v0.1.a": "45.5" }); await bad({ "v0.1.a": "4e1" }); await bad({ "v0.0": "7" }); await bad({ "v0.1.a": "", "v0.1.b": "" }); await bad({ "v0.2": "DROP TABLE" }); await bad({ max_uses: "0" }); await bad({ max_uses: "101", total: "200" }); await bad({ max_uses: "3", total: "2" }); await bad({ total: "1001" }); await bad({ hours: "721" }); await bad({ days: "101" }); await bad({ hours: "0" }); await bad({ a0: undefined, a9: "1" });
  const good = await w.review(id, { ...w.CHOICE, "v0.2": "by the door\nin the shade" }); assert.equal(good.status, 200); assert.ok(good.html.includes("by the door"));
  // A tool with another definition than the one that was reviewed, without the opt-in, or whose undo is no exit, is not on offer.
  for (const change of [t => { t.description += "!"; }, t => { delete t._meta; }]) { const tools = [structuredClone(RESERVE), CANCEL]; change(tools[0]); const v = v03({ tools }); await v.connect(); await v.tick(1000); assert.equal((await v.code()).status, 409); }
  const v = v03(); v.site.exits = []; await v.connect(); await v.tick(1000); assert.equal((await v.code()).status, 409);
});

test("the signature: 300 seconds, one use, this passkey, this session, and never during a recovery", async () => {
  const w = v03(); let recovering = false; w.config.auth.recovering = async () => recovering; w.restart(); await w.connect(); await w.tick(1000); const id = await w.registered(w.device()), sign = (page, by = "site", more = {}) => w.go(`/connections/mandates/${id}/sign`, { form: w.signed(page.html, by), ...more });
  let page = await w.review(id); assert.equal((await sign(page, "a")).status, 403); // a passkey of the account is not the one of the site
  page = await w.review(id); assert.equal((await w.go(`/connections/mandates/${id}/sign`, { form: w.signed(page.html, "site", 0x01) })).status, 403); // nobody was verified
  page = await w.review(id); w.skip(301_000); assert.equal((await sign(page)).status, 403);
  page = await w.review(id); assert.equal((await sign(page, "site", { session: "two" })).status, 403);
  page = await w.review(id); recovering = true; assert.equal((await sign(page)).status, 403); assert.equal((await w.review(id)).status, 403); recovering = false;
  page = await w.review(id); const form = w.signed(page.html, "site"); assert.equal((await w.go(`/connections/mandates/${id}/sign`, { form: { ...form, mandate: "A".repeat(43) } })).status, 403);
  page = await w.review(id); assert.equal((await w.go(`/connections/mandates/${id}/sign`, { form: { ...w.signed(page.html, "site"), decision: "" } })).status, 303); assert.deepEqual(await w.provider.mandates.list("a"), []); // "Do not sign"
  page = await w.review(id); w.site.tools[0].description = "Changed."; await w.tick(25 * HOUR).catch(() => {}); assert.notEqual((await sign(page)).status, 303);
});

test("without a good signature every answer is the same, and nothing changes [9, 20]", async () => {
  const { w, id, h, store } = await ready(FREE), stranger = softwareKey(), SAME = [401, '{"error":"invalid_signature"}'], is = async r => assert.deepEqual([r.status, r.text], SAME);
  const all = async () => { await is(await h.use({}, stranger)); await is(await h.use({ mandate: "A".repeat(43) })); await is(await h.use({ seq: 900 }, stranger)); };
  const before = async () => { const { units, lastSeq, noted, state, signals } = (await w.store.get("mandate", id)).value; return { units, lastSeq, noted, state, signals }; }, was = await before();
  await all(); assert.deepEqual(await before(), was);
  // DER, 63 and 65 bytes, and a signature of another object of the holder.
  const { u, input } = await h.make(), bytes = encode(u), der = b64(signBytes("sha256", useInput(bytes), { key: { ...store.v.secret }, format: "jwk" })), s = Buffer.from(input.signature, "base64url");
  for (const signature of [der, b64(s.subarray(0, 63)), b64(Buffer.concat([s, Buffer.from([0])])), `${input.signature}=`]) assert.equal((await h.send({ ...input, signature })).json.error, "invalid_request");
  await is(await h.send({ ...input, signature: b64(await h.key.sign(bytes)) })); // without the prefix
  assert.equal((await h.send(input)).status, 200); // the wrong ones took nothing from it
  const proof = await jwt(h.key, { typ: "agent-holder-key+jwt", jwk: h.key.jwk }, { aud: ISSUER, iat: sec(w), jti: "j", code: "ABCDEFGH" }), [a, b, c] = proof.split("."); await is({ ...await h.send({ use: input.use, signature: c }) }); assert.equal((await h.send({ use: b64(`${a}.${b}`), signature: c })).status, 400);
  // The status: one jti, one minute, this provider.
  const ask = async (change = {}, key = h.key, header = {}) => post(w, "status", await jwt(key, { typ: "agent-holder-status+jwt", ...header }, { iss: store.v.holderId, aud: ISSUER, iat: sec(w), exp: sec(w) + 60, jti: random(), ...change }));
  assert.equal((await ask({ jti: "once" })).status, 200); for (const r of [ask({ jti: "once" }), ask({ iss: "h_nobody_nobody_nobody" }), ask({}, stranger), ask({ aud: CLIENT }), ask({ exp: sec(w) + 61 }), ask({ iat: sec(w) - 100, exp: sec(w) - 40 }), ask({}, h.key, { typ: "agent-holder-key+jwt" })]) await is(await r);
  await w.end(id); await all(); assert.equal((await h.use()).json.error, "ended"); assert.equal((await ask()).json.state, "ended");
  const get = await w.provider.fetch(new Request(`${ISSUER}/mandates/uses`)); assert.equal(get.status, 405); assert.equal(get.headers.get("access-control-allow-origin"), null); assert.equal((await ask()).headers.get("cache-control"), "no-store");
  assert.equal((await h.send(`{"use":"${input.use}","use":"${input.use}","signature":"${input.signature}"}`)).status, 400); assert.equal((await h.send({ ...input, more: 1 })).status, 400); assert.equal((await h.send("x".repeat(9000))).status, 400); assert.equal((await h.send(input, "text/plain")).status, 400);
});

test("strangers cannot keep out a holder: the signature first, then its own count; what does not hold counts against its network", async () => {
  const { w, device, store } = await ready(FREE); w.errors.length = 0; // the car speaks from 192.0.2.7
  const send = async (ip, what, body, type = "application/json") => { const r = await w.provider.fetch(new Request(`${ISSUER}/mandates/${what}`, { method: "POST", headers: { "content-type": type }, body }), { ip }); return [r.status, r.headers.get("retry-after"), await r.text()]; };
  const forged = await jwt(softwareKey(), { typ: "agent-holder-status+jwt" }, { iss: store.v.holderId, aud: ISSUER, iat: sec(w), exp: sec(w) + 60, jti: "x" }); let last;
  for (let n = 0; n < 700; n++) await send(`203.0.${n % 10}.1`, n % 3 ? "uses" : "status", n % 3 ? "{}" : forged, n % 3 ? undefined : "application/jwt"); // ten networks
  for (let n = 0; n < 700; n++) last = await send("192.0.2.7", n % 3 ? "uses" : "status", n % 3 ? "{}" : forged, n % 3 ? undefined : "application/jwt"); // and the car's own
  assert.deepEqual(last, [429, "60", '{"error":"slow_down"}']); assert.equal((await send("192.0.2.8", "uses", "{}"))[0], 400, "another network has its own count");
  assert.equal((await device.status()).state, "active"); assert.equal((await go(device)).state, "answered"); assert.equal(w.site.runs.length, 1);
  assert.equal(w.errors.length, 1, "the operator hears of it once a minute"); assert.match(String(w.errors[0]?.message ?? w.errors[0]), /more than 600 requests/);
});

test("a holder is limited by itself, after its signature: neither a wrong signature nor the count of others is its own", async () => {
  const quiet = await ready(FREE, { mandates: { tools: [RECORD], perMinute: 0, wait: 5000 } }); assert.equal((await quiet.h.use()).json.state, "answered"); assert.equal((await post(quiet.w, "uses", "{}")).status, 400); // perMinute only says when the operator is told
  const { h } = await ready(FREE); let r; for (let n = 0; n < 31; n++) r = await h.use({ tool: "other", seq: 1 }, n < 1 ? undefined : softwareKey()); assert.equal(r.status, 401); for (let n = 0; n < 31; n++) r = await h.send((await h.make({ aud: SHOP_OTHER })).input); assert.equal(r.json.error, "slow_down");
});

test("the values of a use: exact names, types and texts [6]", async () => {
  const time = { ...RECORD, tool: "plan", values: { at: { time_within_seconds: 86400 }, eco: { equals: true }, note: { text: "[a-z]+" } } }, plan = { name: "plan", description: "Plans.", inputSchema: { type: "object", properties: { at: { type: "string" }, eco: { type: "boolean" }, note: { type: "string" } }, required: ["at"] }, _meta: RESERVE._meta }, { definitionHash } = await import("../src/index.mjs");
  const w = v03({ tools: [plan, CANCEL], mandates: { tools: [{ ...time, hash: definitionHash(plan) }], wait: 5000 } }), store = {}; const { id } = await w.mandate({ device: w.device(store), choice: { "v0.0": "24", "v0.1": "0", "v0.2": "door", ...FREE, "v0.1.a": undefined, "v0.1.b": undefined } }), h = await raw(w, store);
  const at = d => `${new Date(w.now() + d * 1000).toISOString().slice(0, 19)}Z`, use = args => h.use({ tool: "plan", arguments: args }), good = { at: at(3600), eco: true, note: "door" };
  assert.equal((await use(good)).json.state, "answered");
  for (const bad of [{ ...good, at: at(3600).replace("Z", "+00:00") }, { ...good, at: at(3600).replace("Z", ".5Z") }, { ...good, at: at(-10) }, { ...good, at: at(90_000) }, { ...good, eco: "true" }, { ...good, eco: 1 }, { ...good, note: "Door" }, { ...good, note: { a: 1 } }, { at: good.at, eco: true }, { ...good, more: 1 }]) {
    assert.equal((await use(bad)).json.error, "not_covered", JSON.stringify(bad)); await w.store.get("mandate", id).then(v => w.store.replace("mandate", id, v.version, { ...v.value, row: { refusals: 0, noEffect: 0 } }, { group: "a" })); // this test is about values, not about the count of refusals
  }
  // Numbers are written in one way: any other bytes are not a use at all.
  const { u } = await h.make({ tool: "plan", arguments: { ...good, eco: 45 } }), text = encode(u).toString(); for (const n of ["45.0", "4.5e1", "045"]) { const b = Buffer.from(text.replace('"eco":45', `"eco":${n}`)); assert.equal((await h.send({ use: b64(b), signature: b64(await h.key.sign(useInput(b))) })).json.error, "invalid_request", n); }
  assert.equal(w.site.calls.length, 1);
});

test("dates, count and limits: who refuses, and what stays noted [10, 21]", async () => {
  const { w, id, h } = await ready({ max_uses: "2", hours: "1", total: "3" }), e = async change => (await h.use(change)).json.error;
  assert.equal(await e({ iat: sec(w) + 31, exp: sec(w) + 100 }), "not_valid_now"); assert.equal(await e({ iat: sec(w) - 400, exp: sec(w) - 1 }), "not_valid_now"); assert.equal(await e({ exp: sec(w) + 901 }), "invalid_request"); assert.equal(await e({ aud: SHOP_OTHER }), "invalid_request"); assert.equal((await w.store.get("mandate", id)).value.lastSeq, 0);
  const first = await h.use({ seq: 10 }); assert.equal(first.json.state, "answered");
  // The same bytes: the same answer, one unit, also after their end. The other signature of the same bytes counts as the same.
  assert.deepEqual((await h.send(first.input)).json, first.json); w.skip(600_000); assert.deepEqual((await h.send({ ...first.input, signature: b64(await h.key.sign(useInput(Buffer.from(first.input.use, "base64url")))) })).json, first.json); assert.equal((await w.state(id)).uses, 1); assert.equal(w.site.runs.length, 1);
  assert.equal((await h.use({ seq: 11, iat: sec(w) - 30, exp: sec(w) + 200 })).json.state, "answered"); const full = await h.use({ seq: 12 }); assert.deepEqual([full.status, full.json.error], [429, "limit"]); assert.ok(Number(full.headers.get("retry-after")) > 2300 && Number(full.headers.get("retry-after")) <= 3600);
  assert.equal((await w.state(id)).state, "active"); w.skip(Number(full.headers.get("retry-after")) * 1000); assert.equal((await h.send(full.input)).json.error, "not_valid_now"); assert.equal((await h.use({ seq: 13 })).json.state, "answered");
  const r = await w.state(id); assert.deepEqual([r.state, r.why], ["ended", "total"]); await calm(w); assert.equal(told(w, "mandate-ended").length, 0); assert.equal((await h.send(first.input)).json.state, "answered"); // the site counts too, so it knows
});

test("the holder cannot put two windows into one with the iat: this side counts by its own clock too, and a repeat never counts again (6.5)", async () => {
  const { w, id, h } = await ready({ max_uses: "2", hours: "1", total: "9" }); w.skip(20 * MINUTE); const start = w.now(), early = () => ({ iat: sec(w) - 890, exp: sec(w) + 10 }), ahead = () => ({ iat: sec(w) + 30, exp: sec(w) + 330 });
  const one = await h.use(early()); assert.equal(one.json.state, "answered"); assert.equal((await h.use(early())).json.state, "answered"); w.skip(3600_000 - 920_000); // by the iat alone there is room now
  const no = await h.use(ahead()), after = Number(no.headers.get("retry-after")); assert.deepEqual([no.status, no.json.error], [429, "limit"]); assert.ok(after > 850 && after <= 921, String(after)); assert.equal(w.site.runs.length, 2);
  for (let n = 0; n < 5; n++) assert.equal((await h.send(one.input)).json.state, "answered"); assert.equal((await w.state(id)).uses, 2); assert.equal((await w.state(id)).state, "active");
  w.skip(after * 1000); assert.ok(w.now() - start >= HOUR); assert.equal((await h.use()).json.state, "answered"); assert.equal((await h.use()).json.state, "answered"); assert.equal((await h.use()).json.error, "limit"); assert.equal(w.site.runs.length, 4);
  // An answer that was lost, and the same use again and again: one unit, and the next one has its place.
  const p = await ready({ max_uses: "2", hours: "1", total: "9" }); let lost = 0; p.w.site.mute = () => lost++ < 2; const x = await p.h.use(); for (let n = 0; n < 12; n++) { await p.w.tick(20_000); await calm(p.w); await p.h.send(x.input); } p.w.site.mute = undefined; assert.equal((await p.h.send(x.input)).json.state, "answered"); assert.equal((await p.h.use()).json.state, "answered"); assert.equal((await p.w.state(p.id)).uses, 2);
});

test("a copied key: another use with a number that is not higher pauses, a repeat never does [21]", async () => {
  for (const how of ["seq", "bytes"]) {
    const { w, id, h } = await ready(FREE), one = await h.use({ seq: 5 }), again = how === "seq" ? { seq: 5 } : { seq: 6, use_id: one.u.use_id };
    assert.equal((await h.use({ ...again, iat: sec(w) - 800, exp: sec(w) - 5 })).json.error, how === "seq" ? "not_valid_now" : "use_conflict"); assert.equal((await w.state(id)).state, "active"); // too late: no signal
    const r = await h.use(again); assert.deepEqual([r.status, r.json.error], [409, "use_conflict"]); assert.deepEqual((await w.state(id)).signals, ["sequence"]); assert.equal((await h.use({ seq: 9 })).json.error, "paused"); assert.equal(w.site.runs.length, 1);
    assert.ok(w.events.some(e => e.type === "mandate" && e.state === "paused" && e.mandateId === id));
  }
});

test("two uses at once, in two processes with one store: one runs [11]", async () => {
  const { w, id, h } = await ready({ total: "50" }), two = createProvider(w.config), a = await h.make({ seq: 1 }), b = await h.make({ seq: 2 });
  const rs = await Promise.all([w.provider.mandates.holder.use(a.input), two.mandates.holder.use(b.input), two.mandates.holder.use(a.input)]); await calm(w);
  assert.equal(w.site.runs.length, 1, JSON.stringify(rs)); assert.equal((await w.state(id)).uses, 1); assert.ok(rs.every(r => r.status === 200 || ["busy", "limit", "use_conflict", "paused"].includes(r.body.error)));
});

test("the process stops after the use was taken: it runs once, and the owner's record has it [12]", async () => {
  const { w, id, h } = await ready(), create = w.store.create; let broken = true;
  w.store.create = async (kind, ...rest) => { if (broken && kind === "mandate-use") { broken = false; throw new Error("stopped"); } return create(kind, ...rest); };
  const m = await h.make(); const r = await h.send(m.input); assert.ok([200, 503].includes(r.status)); w.restart(); assert.equal((await w.store.get("mandate", id)).value.units.length, 1);
  assert.equal((await h.send(m.input)).status, 200); await w.tick(2 * MINUTE); await w.tick(2 * MINUTE); assert.equal((await h.send(m.input)).json.state, "answered"); assert.equal(w.site.runs.length, 1); assert.equal((await w.state(id)).uses, 1);
});

test("a stop after each write of a use, and a new process: at most one unit, one execution, and nothing over the limits [12]", async () => {
  for (let stop = 1; stop < 60; stop++) {
    let writes = 0, on = false, dead = false; const { w, id, h } = await ready({ total: "9" }), inner = w.store, dies = Object.fromEntries(Object.entries(inner).map(([k, f]) => [k, typeof f !== "function" ? f : async (...a) => { if (dead) throw new Error("the process is gone"); const out = await f.apply(inner, a); if (on && ["create", "replace", "take"].includes(k) && ++writes === stop) dead = true; return out; }]));
    w.restart({ store: dies }); const m = await h.make(); on = true; const r = await h.send(m.input).catch(() => null), done = !dead; on = false; w.restart(); // with the store as it is
    if (done) { assert.equal(r.json.state, "answered"); assert.ok(stop > 5); return; }
    let state; for (let n = 0; n < 12 && !["answered", "unknown"].includes(state); n++) { state = (await h.send(m.input)).json.state; await w.tick(MINUTE); }
    assert.equal(state, "answered", `write ${stop}`); assert.equal(w.site.runs.length, 1, `write ${stop}`); assert.equal((await w.state(id)).uses, 1, `write ${stop}`); assert.equal((await w.state(id)).state, "active");
    for (let n = 0; n < 4; n++) await w.tick(MINUTE); // the turn of whoever stopped is over
    assert.equal((await h.use()).json.error, "limit", `write ${stop}`); assert.equal((await w.provider.mandates.record("a", id)).uses.length, 1); assert.equal(w.site.runs.length, 1);
  }
  assert.fail("it never got to the end");
});

test("no answer: the same call again until the use ends, then unknown and a pause", async () => {
  const lost = await ready(); let n = 0; lost.w.site.mute = () => ++n < 3; let r = await lost.h.use(); assert.equal(r.json.state, "pending"); assert.equal((await lost.h.use()).json.error, "busy");
  for (let i = 0; i < 20 && r.json.state === "pending"; i++) { await lost.w.tick(5000); r = await lost.h.send(r.input ?? lost.last); lost.last ??= r.input; r.input = lost.last; }
  await calm(lost.w); assert.equal(lost.w.site.runs.length, 1); assert.ok(lost.w.site.calls.length > 1); assert.equal(new Set(lost.w.site.calls.map(c => String(c.body))).size, 1); assert.equal(new Set(lost.w.site.calls.map(c => c.id)).size, 1);
  const gone = await ready(); gone.w.site.lost = () => true; const u = await gone.h.use(); for (let i = 0; i < 12; i++) await gone.w.tick(MINUTE); const calls = gone.w.site.calls; assert.ok(calls.every(c => c.at < u.u.exp * 1000)); assert.equal((await gone.h.send(u.input)).json.state, "unknown");
  const s = await gone.w.state(gone.id); assert.deepEqual([s.state, s.signals, s.uses], ["paused", ["unknown"], 1]);
});

const TABLE = [
  ["done", x => x.say("done"), "answered", 1, []],
  ["not_done", x => x.say("not_done"), "answered_with_error", 0, []],
  ["limit", x => x.say("not_done", { code: "limit" }), "not_run", 1, []],
  ["ended", x => x.say("not_done", { code: "ended" }), "not_run", 0, null, "site"],
  ["needs_person", x => x.say("not_done", { code: "needs_person" }), "not_run", 0, ["needs_person"]],
  ["not_covered", x => x.say("not_done", { code: "not_covered" }), "not_run", 0, []],
  ["awaiting", async x => x.say("awaiting_confirmation", { isError: false }), "answered", 1, ["needs_person"]],
  ["a hold", x => x.say("not_done", { meta: { "com.xagentconnect/hold": "x.y.z" } }), "not_run", 0, []],
  ["403", x => x.refusal("mandate"), "not_run", 1, []],
  ["401", x => x.answer(401), "not_run", 1, []],
  ["conflict", x => x.answer(409, { jsonrpc: "2.0", id: 1, error: { code: -1, message: "", data: { reason: "approval_conflict" } } }), "not_run", 1, []],
  ["no receipt", x => x.say("done", { receipt: null }), "answered", 1, ["receipt"]],
  ["error without one", x => x.say("not_done", { receipt: null }), "answered_with_error", 1, ["receipt"]],
  ["ended without one", x => x.say("not_done", { code: "ended", receipt: null }), "not_run", 1, null, "site"],
  ["says the opposite", async x => x.say("done", { isError: true }), "answered_with_error", 1, ["receipt"]],
  ["another action", async x => x.say("done", { receipt: await x.receipt("done", { executed: { status: "done", tool: TOOL, arguments: { ...ARGS, minutes: 31 } } }) }), "answered", 1, ["receipt"]],
  ["another evidence", async x => x.say("done", { receipt: await x.receipt("done", { approved: { evidence: "webauthn-1", statement_sha256: s256("x") } }) }), "answered", 1, ["receipt"]],
  ["another use", async x => { const r = decodeJwt(await x.receipt("done")).claims; return x.say("done", { receipt: await x.receipt("done", { approved: { ...r.approved, use_sha256: s256("x") } }) }); }, "answered", 1, ["receipt"]],
  ["unknown", x => x.say("unknown", { isError: false }), "answered", 1, ["receipt"]],
  ["no result", x => x.reply("text"), "unknown", 1, ["unknown"]],
];
test("what each answer of the site does to the use, the unit and the mandate (8.3) [16, 17]", async () => {
  for (const [name, bend, state, units, signals, why] of TABLE) {
    const { w, id, h } = await ready(FREE); w.site.bend = bend; const r = await h.use(), s = await w.state(id);
    assert.deepEqual([r.json.state, s.uses, s.state], [state, units, why ? "ended" : signals.length ? "paused" : "active"], name); if (why) assert.equal(s.why, why); else assert.deepEqual(s.signals, signals, name);
    if (why) { await calm(w); assert.equal(told(w, "mandate-ended").length, 0, "the site knows"); }
    assert.ok(!r.text.includes("Nothing was done"));
  }
});

test("a receipt that cannot be checked yet decides nothing", async () => {
  const { w, id, h } = await ready(FREE), other = newKey(), { createKeyRing } = await import("../src/keys.mjs"); let jws;
  w.site.bend = async x => { const { iat, iss, aud, jti, ...claims } = decodeJwt(await x.receipt("done")).claims; jws = await signJwt(createKeyRing({ keys: [other] }).current(), "agent-receipt+jwt", { iss, aud, iat, jti, ...claims }); return x.say("done", { receipt: jws }); };
  const r = await h.use(); assert.equal(r.json.state, "pending"); assert.equal((await h.use()).json.error, "busy"); w.site.moreKeys = [other]; await w.tick(40_000); await w.tick(40_000); assert.equal((await h.send(r.input)).json.state, "answered"); assert.equal((await w.state(id)).state, "active");
});

test("refusals: two in a row, or five without effect; one that was answered begins again", async () => {
  const no = x => x.say("not_done"), refuse = x => x.refusal("mandate"), limit = x => x.say("not_done", { code: "limit" });
  const run = async steps => { const { w, id, h } = await ready(FREE); for (const s of steps) { w.site.bend = typeof s === "function" ? s : undefined; await h.use(s === "bad" ? { arguments: { ...ARGS, minutes: 99 } } : {}); } return (await w.state(id)).signals; };
  assert.deepEqual(await run([refuse, refuse]), ["refused"]); assert.deepEqual(await run(["bad", "bad"]), ["refused"]); assert.deepEqual(await run([refuse, null, refuse]), []); assert.deepEqual(await run([no, no, no, no]), []); assert.deepEqual(await run([no, limit, no, limit, no]), ["refused"]); assert.deepEqual(await run([refuse, no, "bad"]), ["refused"]);
  const { w, id, h } = await ready(FREE), bad = await h.make({ arguments: { ...ARGS, minutes: 99 } }); for (let n = 0; n < 3; n++) assert.equal((await h.send(bad.input)).json.error, "not_covered"); assert.equal((await w.state(id)).state, "active"); // the same bytes count once
});

test("signals of time and place: not used for 30 days, a site that changed, a recovery", async () => {
  const idle = await ready({ days: "60", total: "9" }); await idle.w.tick(30 * DAY + HOUR); assert.deepEqual((await idle.w.state(idle.id)).signals, ["idle"]); assert.equal((await idle.h.use()).json.error, "paused"); assert.equal((await idle.w.resume(idle.id)).status, 303); assert.equal((await idle.h.use()).json.state, "answered");
  for (const change of [s => { s.client = { client_name: "Other" }; }, s => { s.client = { redirect_uris: ["https://shop.example/new"] }; }, s => { s.moreKeys = [newKey()]; }]) {
    const { w, id, h } = await ready(FREE); change(w.site); await w.tick(25 * HOUR); await w.tick(2 * HOUR); const r = await h.use(); assert.equal(r.json.error, "paused"); assert.deepEqual((await w.state(id)).signals, ["site_changed"]); assert.equal(w.site.calls.length, 0);
    assert.equal((await w.resume(id)).status, 409); w.skip(25 * HOUR); assert.equal((await w.resume(id)).status, 303); assert.equal((await h.use()).json.state, "answered");
  }
  const { w, id, h } = await ready(FREE); let on = true; w.config.auth.recovering = async () => on; w.restart(); assert.equal((await h.use()).json.error, "paused"); assert.equal((await w.resume(id)).status, 409); on = false; assert.equal((await w.resume(id)).status, 303); assert.equal((await h.use()).json.state, "answered");
  const late = await ready(FREE); late.w.config.auth.passkeys = async o => [{ id: "x", publicKey: passkey().publicKey, usableFrom: late.w.now() + DAY }, { id: late.w.people[o].id, publicKey: late.w.people[o].publicKey }]; assert.equal((await late.h.use()).json.error, "paused"); // without auth.recovering, in doubt it stops
});

test("only the owner's passkey for this connection resumes it, over these signals and this mandate [18]", async () => {
  const { w, id, h } = await ready(FREE); const pause = async () => { await h.use({ seq: 1 }); await h.use({ seq: 1 }); assert.equal((await w.state(id)).state, "paused"); }; await pause();
  assert.ok(!Object.keys(w.provider.mandates).some(k => /resume|create|sign/.test(k)));
  const page = () => w.go(`/connections/mandates/${id}/resume`), send = async form => (await w.go(`/connections/mandates/${id}/resume`, { form })).status, first = await page(); assert.ok(first.html.includes("copy of its key"));
  assert.equal(await send(w.signed(first.html, "a")), 403); assert.equal(await send(w.signed((await page()).html, "b")), 403); assert.equal(await send(w.signed((await page()).html, "site", 0x01)), 403); assert.equal(await send({ ...w.fields((await page()).html), decision: "approve", assertion: "{}" }), 403);
  const old = await page(); w.skip(301_000); assert.equal(await send(w.signed(old.html, "site")), 403); assert.equal((await w.state(id)).state, "paused");
  // A new signal while the owner was reading.
  const reading = await page(), held = await w.store.get("mandate", id); await w.store.replace("mandate", id, held.version, { ...held.value, signals: ["receipt", "sequence"] }, { group: "a" }); assert.equal(await send(w.signed(reading.html, "site")), 409); assert.equal((await w.state(id)).state, "paused");
  const good = w.signed((await page()).html, "site"); assert.equal(await send(good), 303); assert.equal((await w.state(id)).state, "active"); await calm(w); assert.equal(await send(good), 403); // once
  const { resumed } = await w.provider.mandates.record("a", id), said = JSON.parse(Buffer.from(resumed[0].statement, "base64url")); assert.deepEqual(validate(schemas["mandate-resume"], said), []); assert.deepEqual([said.mandate, said.signals], [id, ["receipt", "sequence"]]);
  assert.equal((await h.use({ seq: 8 })).json.state, "answered"); assert.ok(!w.site.events.some(e => /pause|resume/.test(JSON.stringify(e)))); // the site is not told
  const two = await w.mandate({ choice: FREE }), mine = await page().catch(() => null); assert.ok(two.id !== id && mine);
});

test("a definition that changes and comes back, or an undo that is gone: ended for good [15]", async () => {
  for (const [why, change, back] of [["definition", s => { s.tools[0].description = "B"; }, s => { s.tools[0].description = RESERVE.description; }], ["definition", s => { s.kept = s.tools.shift(); }, s => { s.tools.unshift(s.kept); }], ["undo", s => { s.tools.splice(1, 1); }, s => { s.tools.push(CANCEL); }], ["undo", s => { s.exits = []; s.rules = 2; }, s => { s.exits = ["cancel_charger"]; s.rules = 3; }]]) {
    const { w, id, h } = await ready(FREE); change(w.site); w.skip(2 * MINUTE); const r = await h.use(); assert.deepEqual([r.status, r.json.error], [410, "ended"], why); back(w.site); w.skip(2 * MINUTE); assert.equal((await h.use()).json.error, "ended"); const s = await w.state(id); assert.deepEqual([s.state, s.why, s.uses], ["ended", why, 0]); assert.equal(w.site.runs.length, 0); await calm(w); assert.equal(told(w, "mandate-ended").length, 1);
  }
  // In any list that is read, not only in that of a use.
  const { w, id } = await ready(FREE); w.site.tools[0].description = "B"; await w.tick(25 * HOUR); w.site.tools[0].description = RESERVE.description; assert.equal((await w.state(id)).why, "definition");
});

test("a list or rules out of reach, a site that lacks something, a hold: refused for now, and nothing is noted against it", async () => {
  const { w, id, h } = await ready(FREE); w.site.listed = () => ({ status: 500, headers: new Headers(), text: "" }); let r = await h.use(); assert.deepEqual([r.status, r.json.error], [503, "temporarily_unavailable"]); assert.ok(Number(r.headers.get("retry-after")) > 0); w.site.listed = undefined; assert.equal((await h.send(r.input)).json.state, "answered"); // the same bytes, once it is back
  w.site.client = { agent_mandates: [] }; w.skip(25 * HOUR); assert.equal((await h.use()).json.error, "held"); w.site.client = {}; w.skip(25 * HOUR); assert.equal((await h.use()).json.state, "answered"); assert.equal((await w.state(id)).state, "active");
});

test("one step ends it, whatever is out of reach: nothing more is sent, and the site is told until it answers [14]", async () => {
  const { w, id, h } = await ready(FREE); await h.use(); w.site.down = true; assert.equal((await w.end(id)).status, 303); const s = await w.state(id); assert.deepEqual([s.state, s.why], ["ended", "owner"]); assert.match(s.say, /being told/); assert.equal((await h.use()).json.error, "ended"); await calm(w);
  w.site.down = false; await w.tick(5 * MINUTE); await calm(w); const told1 = told(w, "mandate-ended"); assert.equal(told1.length, 1); assert.equal(told1[0].event.approvals.length, 1); assert.ok(!/why|reason/.test(JSON.stringify(told1[0].event))); assert.match((await w.state(id)).say, /The site says that it stopped. Some actions had run before/);
  assert.equal((await w.provider.connections.list("a")).length, 1); // the connection stays
  const file = await w.provider.mandates.record("a", id); assert.ok(file.ended.notice.acknowledgement && file.ended.notice.event);
  for (const bad of [() => ({ status: 202, headers: new Headers(), text: "" }), async () => ({ status: 200, headers: new Headers({ "content-type": "application/agent-mandate-ack+jwt" }), text: "a.b.c" })]) { const x = await ready(); x.w.site.ended = bad; await x.w.end(x.id); await calm(x.w); assert.match((await x.w.state(x.id)).say, /being told/); await x.w.tick(MINUTE); await calm(x.w); const ids = told(x.w, "mandate-ended").map(e => e.event.notice_id); assert.ok(ids.length > 1 && new Set(ids).size === 1); await x.w.tick(25 * HOUR); await calm(x.w); await x.w.tick(HOUR); assert.match((await x.w.state(x.id)).say, /did not confirm/); }
});

test("an end that the site did not confirm is told until the old end date, with no new mandate and no hurry (6.4, 9.3)", async () => {
  const { w, id, h } = await ready({ ...FREE, days: "30" }); await h.use(); w.site.down = true; await w.end(id); for (let n = 0; n < 5; n++) { await w.tick(DAY); await calm(w); } const s = await w.state(id); assert.match(s.say, /did not confirm.*asked again until/);
  assert.equal(w.events.filter(e => e.mandateId === id && e.site === "unconfirmed").length, 1); w.restart(); w.site.down = false; await w.tick(6 * HOUR); await calm(w); const [e] = told(w, "mandate-ended"); assert.equal(e.event.approvals.length, 1); assert.match((await w.state(id)).say, /The site says/); assert.doesNotMatch((await w.state(id)).say, /asked again/);
  await w.tick(DAY); await calm(w); assert.equal(told(w, "mandate-ended").length, 1, "and once it answered, no more");
  // One that never answers: not more than every six hours after the first day, and nothing after its date.
  const never = await ready({ ...FREE, days: "10" }); never.w.site.ended = () => ({ status: 503, headers: new Headers(), text: "" }); await never.w.end(never.id); for (let n = 0; n < 24; n++) await never.w.tick(HOUR); await calm(never.w); const first = told(never.w, "mandate-ended").length; for (let n = 0; n < 48; n++) await never.w.tick(HOUR); const later = told(never.w, "mandate-ended").length - first; assert.ok(later >= 7 && later <= 9, String(later));
  await never.w.tick(8 * DAY); await calm(never.w); const last = told(never.w, "mandate-ended").length; for (let n = 0; n < 5; n++) await never.w.tick(DAY); assert.equal(told(never.w, "mandate-ended").length, last); assert.match((await never.w.state(never.id)).say, /did not confirm/);
});

test("an end while the site is answering: the use is unknown, no repeat leaves, and what came is kept for the owner [13]", async () => {
  const { w, id, h } = await ready(FREE); w.site.bend = async x => { await w.provider.mandates.end("a", id); return x.say("done"); }; const r = await h.use(); assert.equal(r.json.state, "unknown"); await calm(w); assert.equal(w.site.calls.length, 1); assert.equal((await w.provider.mandates.record("a", id)).uses[0].receipt.checked, "valid"); assert.equal((await w.state(id)).uses, 1);
  const p = await ready(FREE); p.w.site.lost = () => true; await p.h.use(); const n = p.w.site.calls.length; await p.w.end(p.id); p.w.site.lost = undefined; await p.w.tick(MINUTE); await calm(p.w); assert.equal(p.w.site.calls.length, n); // and one that was waiting for its repeat
});

test("the end of the connection ends every mandate, without a notice for each; a new one needs a new mandate [23, 28]", async () => {
  const { w, id, h } = await ready(FREE), two = await w.mandate({ choice: FREE }); await h.use(); await w.provider.connections.end("a", w.connection.id); await calm(w);
  for (const x of [id, two.id]) assert.deepEqual([(await w.state(x)).state, (await w.state(x)).why], ["ended", "connection"]); assert.equal(told(w, "mandate-ended").length, 0); const gone = told(w, "connection-revoked"); assert.equal(gone.length, 1); assert.equal(gone[0].event.approvals.length, 1);
  assert.equal((await h.use()).json.error, "ended"); await w.connect(); await w.tick(1000); assert.equal((await h.use()).json.error, "ended"); // connected again: the old one stays ended
  const again = await ready(FREE); await again.w.connect(); await again.w.tick(1000); await calm(again.w); assert.equal((await again.h.use()).json.error, "ended"); assert.equal(again.w.site.runs.length, 0); // replaced without an end in between
});

test("the connection ends while the site is out of reach for longer than a day: it is told until the last end date (9.3; 0003, 7)", async () => {
  const { w, id, h } = await ready({ ...FREE, days: "90" }); await h.use(); const ended = async () => (await w.provider.connections.ended("a"))[0], gone = () => told(w, "connection-revoked").length;
  w.site.down = true; await w.end(id); await calm(w); await w.provider.connections.end("a", w.connection.id); await calm(w); // first the mandate, and then the site altogether
  for (let n = 0; n < 27; n++) await w.tick(HOUR); await calm(w); let e = await ended(); assert.deepEqual([e.state, e.trying], ["unconfirmed", true]); assert.match(e.say, /did not confirm.*asked again until/); w.restart(); for (let n = 0; n < 40; n++) await w.tick(DAY);
  w.site.down = false; await w.tick(6 * HOUR); await calm(w); assert.equal(gone(), 1); assert.deepEqual(told(w, "connection-revoked")[0].event.approvals, [], "after a day it is not asked about single actions: it may have deleted them"); e = await ended(); assert.deepEqual([e.state, e.trying], ["stopped", false]); assert.match(e.say, /not asked about single actions/);
  await w.tick(DAY); await calm(w); assert.equal(gone(), 1); assert.deepEqual(w.events.filter(x => x.type === "revocation").map(x => x.state), ["unconfirmed", "stopped"]);
  // One that never answers: four times a day at most, and nothing after the end date. The same after the person was erased.
  for (const erased of [false, true]) {
    const p = await ready({ ...FREE, days: "10" }), n = () => told(p.w, "connection-revoked").length; p.w.site.ended = () => ({ status: 503, headers: new Headers(), text: "" }); await p.w.provider.connections.end("a", p.w.connection.id); for (let i = 0; i < 25; i++) await p.w.tick(HOUR); await calm(p.w);
    if (erased) await p.w.provider.eraseOwner("a"); const first = n(); for (let i = 0; i < 48; i++) await p.w.tick(HOUR); const more = n() - first; assert.ok(more >= 7 && more <= 9, String(more));
    await p.w.tick(8 * DAY); await calm(p.w); const last = n(); for (let i = 0; i < 5; i++) await p.w.tick(DAY); assert.equal(n(), last); assert.deepEqual(await p.w.store.due("notice", p.w.now() + 400 * DAY, 10), []); if (!erased) assert.equal((await p.w.provider.connections.ended("a"))[0].trying, false);
  }
  // The site knew of the end of its only mandate, or never heard of one: a day, as 0003 says.
  for (const known of [true, false]) { const p = v03(); if (known) { const m = await p.mandate({ choice: { ...FREE, days: "90" } }); await p.end(m.id); await calm(p); } else await p.connect(); p.site.down = true; await p.provider.connections.end("a", p.connection.id); for (let i = 0; i < 25; i++) await p.tick(HOUR); await calm(p); assert.equal((await p.provider.connections.ended("a"))[0].trying, false); }
});

test("many ends that the site did not confirm: a new mandate asks again about those that hold it back and five more, not about all (6.4)", async () => {
  const w = v03(), no = e => { w.site.ends.set(e.mandate, true); return { status: 503, headers: new Headers(), text: "" }; }, old = []; // the site ends it, and its answer is lost
  w.site.ended = no; for (let n = 0; n < 20; n++) { const m = await w.mandate({ choice: FREE }); old.push(m.id); await w.end(m.id); await calm(w); await w.tick(2 * HOUR); }
  await w.tick(2 * DAY); await calm(w); const count = () => told(w, "mandate-ended").length; let was = count(); const m = await w.mandate({ choice: FREE }); assert.equal((await w.state(m.id)).state, "active"); assert.equal(count() - was, 5); assert.deepEqual(told(w, "mandate-ended").slice(was).map(e => e.event.mandate), old.slice(-5).reverse());
  await w.end(m.id); await calm(w); was = told(w, "mandate-ended").length; const held = await w.mandate({ choice: FREE }), first = told(w, "mandate-ended").slice(was).map(e => e.event.mandate); assert.equal(first.length, 6); assert.equal(first[0], m.id); assert.equal((await w.state(held.id)).state, "pending");
  // Once the site answers, all of them are told, each at its own turn.
  w.site.ended = undefined; for (let n = 0; n < 24; n++) { await w.tick(HOUR); await calm(w); } assert.equal((await w.state(held.id)).state, "active"); for (const id of old) assert.match((await w.state(id)).say, /The site says/);
});

test("telling the site of a new one: pending until 202, any other answer ends it, three at most, ends first [24]", async () => {
  const w = v03(); let say = { status: 503, headers: new Headers({ "retry-after": "2" }), text: "" }; w.site.created = () => say; const store = {}, m = await w.mandate({ device: w.device(store), choice: FREE }); assert.equal((await w.state(m.id)).state, "pending"); assert.deepEqual(await m.device.status(), { state: "pending" }); await assert.rejects(go(m.device), /pending/);
  say = undefined; await w.tick(5000); assert.equal((await w.state(m.id)).state, "active");
  const none = v03(); none.site.created = () => ({ status: 400, headers: new Headers(), text: "" }); const n = await none.mandate(); assert.deepEqual([(await none.state(n.id)).state, (await none.state(n.id)).why], ["ended", "not_taken"]); await calm(none); assert.equal(told(none, "mandate-ended").length, 1);
  const late = v03(); late.site.created = () => ({ status: 500, headers: new Headers(), text: "" }); const l = await late.mandate(); for (let i = 0; i < 30; i++) await late.tick(HOUR); assert.equal((await late.state(l.id)).why, "not_taken"); assert.ok(late.events.some(e => e.why === "not_taken"));
  await w.mandate({ choice: FREE }); const other = await w.mandate({ choice: FREE }), id = await w.registered(w.device()), page = await w.review(id), r = await w.go(`/connections/mandates/${id}/sign`, { form: w.signed(page.html, "site") }); assert.equal(r.status, 409); assert.equal(told(w, "mandate-created").filter(e => e).length >= 3, true);
  // An end that the site did not confirm goes before the next one.
  w.site.ended = () => ({ status: 503, headers: new Headers(), text: "" }); await w.end(m.id); await calm(w); const next = await w.mandate({ choice: FREE }); assert.equal((await w.state(next.id)).state, "pending"); w.site.ended = undefined; await wait(w, next.id, "active"); assert.equal((await w.state(next.id)).state, "active");
  const order = w.site.events.map(e => [e.kind, e.event.mandate?.statement ? s256(Buffer.from(e.event.mandate.statement, "base64url")) : e.event.mandate]), created = order.findIndex(([k, x]) => k === "mandate-created" && x === next.id); assert.ok(order.slice(0, created).some(([k, x]) => k === "mandate-ended" && x === m.id));
  // One that the site never confirms holds the next one up for an hour, and no longer (6.4). The owner reads it before signing.
  await w.end(other.id); await calm(w); w.site.ended = () => ({ status: 503, headers: new Headers(), text: "" }); await w.end(next.id); await calm(w); const reg = await w.registered(w.device()), before = (await w.review(reg)).html; assert.ok(before.includes(`has not said that it ended ${next.id.slice(0, 8)}`)); assert.ok(!page.html.includes("has not said"));
  const last = await w.mandate({ choice: FREE }); for (let i = 0; i < 5; i++) await w.tick(10 * MINUTE); await calm(w); assert.equal((await w.state(last.id)).state, "pending"); await w.tick(11 * MINUTE); await wait(w, last.id, "active"); assert.deepEqual([(await w.state(last.id)).state, (await w.state(last.id)).why], ["active", undefined]); assert.equal((await w.state(next.id)).state, "ended");
  // The site still counts the one whose end it never took. With three there it says no, and nothing is on.
  const full = await w.mandate({ choice: FREE }); await w.tick(HOUR + MINUTE); await calm(w); assert.deepEqual([(await w.state(full.id)).state, (await w.state(full.id)).why], ["ended", "not_taken"]);
});

test("its end date: no use after it, and the site is not told what it knows", async () => {
  const { w, id, h } = await ready({ days: "1", total: "9" }); w.skip(DAY - 60_000); assert.equal((await h.use({ exp: sec(w) + 300 })).json.error, "not_valid_now"); assert.equal((await h.use({ exp: sec(w) + 50 })).json.state, "answered"); await w.tick(2 * MINUTE); assert.equal((await w.state(id)).why, "expired"); await calm(w); assert.equal(told(w, "mandate-ended").length, 0);
  await w.tick(31 * DAY); assert.deepEqual(await w.provider.mandates.list("a"), []); // and 30 days later nothing is kept
});

test("the holder's client: counts before it signs, repeats the same bytes, and does nothing twice", async () => {
  const { w, id, device, store } = await ready(FREE); w.site.mute = () => true; const first = await go(device, ARGS, { purpose: "monday" }); assert.equal(first.state, "pending"); const kept = structuredClone(store.v.last);
  assert.equal(store.v.seq, 1); w.site.mute = undefined; const back = w.device(store); w.skip(20_000); await w.tick(); assert.equal((await back.resume({ patience: 30_000 })).state, "answered"); assert.equal(w.site.runs.length, 1); assert.equal(store.v.last.use, kept.use); // a restart asks with the same bytes
  await assert.rejects(back.use({ tool: TOOL, arguments: { ...ARGS, minutes: 99 }, purpose: "x" }), { code: "not_covered" }); await assert.rejects(back.use({ tool: "pay_bill", arguments: {}, purpose: "x" }), { code: "not_covered" }); assert.equal((await w.state(id)).state, "active"); // refused in the device: no signal
  store.v.seq = 0; assert.equal((await go(back)).state, "answered"); assert.equal(store.v.seq, 2); // it lost its count, and goes on from last_seq
  w.site.lost = () => true; assert.equal((await back.use({ tool: TOOL, arguments: ARGS, purpose: "gate", patience: 1000 })).state, "pending"); await assert.rejects(async () => { for (let i = 0; i < 20; i++) await w.tick(MINUTE); await back.use({ tool: TOOL, arguments: ARGS, purpose: "gate" }); await back.use({ tool: TOOL, arguments: ARGS, purpose: "gate" }); }, { code: "unsettled" }); w.site.lost = undefined;
  await w.resume(id); assert.equal((await go(back)).state, "answered"); await assert.rejects(back.use({ tool: TOOL, arguments: ARGS, purpose: "gate" }), { code: "unsettled" }); await back.settled("gate"); assert.equal((await back.use({ tool: TOOL, arguments: ARGS, purpose: "gate" })).state, "answered");
  const other = createHolder({ state: { load: async () => null, save: async () => {} }, send: async () => ({ status: 200, headers: new Headers(), text: JSON.stringify({ issuer: ISSUER, agent_mandates_supported: ["mandate-1"], agent_mandate_endpoint: "https://evil.test/mandates" }) }) }); await assert.rejects(other.register({ issuer: ISSUER, code: "ABCDEFGH" }), { code: "not_supported" });
});

test("what a person may take along, and what is left when they go", async () => {
  const { w, id, h } = await ready(FREE); await h.use(); const all = await w.provider.exportOwner("a"); assert.equal(all.mandates.length, 1); assert.equal(all.mandates[0].mandate_id, id); assert.equal(all.mandates[0].uses.length, 1);
  await w.provider.eraseOwner("a"); await calm(w); for (const kind of ["mandate", "mandate-line", "holder-draft"]) assert.deepEqual(await w.store.list(kind, "a", 10), [], kind); assert.deepEqual(await w.store.list("mandate-use", id, 10), []); assert.equal((await h.use()).status, 401);
});

test("mandates were turned off since: the export still has them, and what is left when the person goes is nothing", async () => {
  const { w, id, h } = await ready(FREE); await h.use(); await calm(w); const on = await w.provider.exportOwner("a"); assert.equal(on.mandates[0].uses.length, 1); w.restart({ mandates: undefined }); assert.equal(w.provider.mandates, undefined); assert.deepEqual((await w.provider.exportOwner("a")).mandates, on.mandates);
  await w.provider.eraseOwner("a"); for (const kind of ["mandate", "mandate-line", "holder-draft"]) assert.deepEqual(await w.store.list(kind, "a", 10), [], kind); assert.deepEqual(await w.store.list("mandate-use", id, 10), []); assert.equal((await w.provider.exportOwner("a")).mandates, undefined);
});

test("mandates stay off for a day: each one ends and the site is told; an erased person's too, until the end date", async () => {
  const { w, id } = await ready({ ...FREE, days: "30" }); w.restart({ mandates: undefined }); for (let n = 0; n < 20; n++) await w.tick(HOUR); assert.equal(told(w, "mandate-ended").length, 0); w.restart({ mandates: MANDATES }); await w.tick(HOUR); assert.equal((await w.state(id)).state, "active");
  w.restart({ mandates: undefined }); for (let n = 0; n < 27; n++) { await w.tick(HOUR); await calm(w); } assert.deepEqual(told(w, "mandate-ended").map(e => e.event.mandate), [id]); w.restart({ mandates: MANDATES }); assert.equal((await w.state(id)).why, "off");
  const p = await ready({ ...FREE, days: "30" }); p.w.restart({ mandates: undefined }); p.w.site.down = true; await p.w.provider.eraseOwner("a"); for (let n = 0; n < 40; n++) await p.w.tick(6 * HOUR); p.w.site.down = false; for (let n = 0; n < 4; n++) await p.w.tick(6 * HOUR); await calm(p.w); assert.equal(told(p.w, "connection-revoked").length, 1);
});

test("the state file of a holder is for its user alone, and the command says how it is used", async () => {
  const { mkdtempSync, rmSync, statSync, existsSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path"), { spawnSync } = await import("node:child_process"), { fileURLToPath } = await import("node:url"), { fileState } = await import("../src/holder.mjs");
  const dir = mkdtempSync(join(tmpdir(), "xac-holder-")), file = join(dir, "state.json"), run = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL("../bin/holder.mjs", import.meta.url)), "--state", file, ...args], { encoding: "utf8" });
  try {
    const state = fileState(file); await state.save({ seq: 1 }); await state.save({ seq: 2 }); assert.deepEqual(await state.load(), { seq: 2 }); if (process.platform !== "win32") assert.equal(statSync(file).mode & 0o077, 0);
    rmSync(file); assert.equal(run("--help").status, 0); assert.equal(run().status, 2); assert.equal(run("use", "x").status, 2); // no purpose
    const r = run("status"); assert.equal(r.status, 1); assert.ok(r.stderr.trim()); assert.equal(existsSync(`${file}.lock`), false);
  } finally { rmSync(dir, { recursive: true }); }
});
