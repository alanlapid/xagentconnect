// The site reference of the drafts, for what no starter kit does: the notice of a standing permission that ended (proposal
// 0002, case 26), and a site without the button that stops the new connections of a provider (proposal 0010, case 18).
import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { readRules } from "../../provider-kit/src/field-rules.mjs";
import { readNotice } from "../../provider-kit/src/hold-notice.mjs";
import { signingKeys } from "../../provider-kit/src/jose.mjs";
import { createLedger, createProviderHolds, createStandingEnds, STANDING_ENDED } from "../../drafts/v0.2/site.mjs";
import { decodeJwt, signJwt } from "../lib/jwt.mjs";
import { schema } from "../lib/context.mjs";
import { validate } from "../lib/validate.mjs";

const SITE = "https://shop.example", CLIENT = `${SITE}/.well-known/agent-client/client.json`, ISSUER = "https://agents.example", s = () => Math.floor(Date.now() / 1000);
const newKey = kid => ({ ...generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }), kid }), publicOf = ({ kty, crv, x, y, kid }) => ({ kty, crv, x, y, kid, alg: "ES256", use: "sig" });

test("0002, 26: the notice that a permission ended is refused with a wrong aud, a wrong key or a used jti, and stored once otherwise", async () => {
  const key = newKey("p-1"), other = newKey("p-1"), connection = { iss: ISSUER, sub: "p-ana" }, hash = "a".repeat(43); let keys = async () => [publicOf(key)];
  const site = createStandingEnds({ clientId: CLIENT, connectionOf: (iss, sub) => iss === ISSUER && sub === "p-ana" ? connection : undefined });
  const make = (change = {}, { typ = "secevent+jwt", k = key } = {}) => signJwt({ typ, alg: "ES256", kid: k.kid }, { iss: ISSUER, aud: CLIENT, sub: "p-ana", iat: s(), jti: randomUUID(), events: { [STANDING_ENDED]: { s256: hash, termination_reason: "revoked" } }, ...change }, k);
  const send = async token => { const r = await site.notice(token, () => keys()); return [r.status, r.body && JSON.parse(r.body).err]; };
  for (const [what, token, err] of [["aud", make({ aud: "https://other.example/.well-known/agent-client/client.json" }), "invalid_audience"], ["key", make({}, { k: other }), "authentication_failed"], ["sub", make({ sub: "p-bo" }), "access_denied"], ["iss", make({ iss: "https://other.example" }), "access_denied"],
    ["a call token", make({}, { typ: "agent-call+jwt" }), "invalid_request"], ["two events", make({ events: { [STANDING_ENDED]: { s256: hash, termination_reason: "revoked" }, "urn:x": {} } }), "invalid_request"], ["no jti", make({ jti: undefined }), "invalid_request"], ["no token", "x", "invalid_request"]]) {
    assert.deepEqual(await send(token), [400, err], what); assert.equal(site.ended(connection, hash), undefined, `${what} changed nothing`);
  }
  keys = async () => { throw new Error("down"); }; const good = make(); assert.equal((await send(good))[0], 503, "it cannot tell now, so the provider comes back"); keys = async () => [publicOf(key)];
  assert.deepEqual(await send(good), [202, ""]); assert.equal(site.ended(connection, hash), "revoked"); assert.deepEqual(await send(good), [400, "invalid_request"], "the same token again");
  assert.equal((await send(make({ events: { [STANDING_ENDED]: { s256: hash, termination_reason: "expired" } } })))[0], 202, "a new token about the same one"); assert.equal(site.ended(connection, hash), "revoked", "an end is final");
  assert.equal(site.ended(connection, "b".repeat(43)), undefined, "and no other permission ended");
  // It is good for nothing else: the ledger, which takes the notice of 0003, does not take it.
  const ledger = createLedger({ clientId: CLIENT, key: newKey("s-1") }); ledger.connect({ iss: ISSUER, sub: "p-ana", ref: "g-1" }); assert.equal((await ledger.notice(make(), () => keys())).status, 400);
});

const RULE = { id: "fake-accounts", kind: "conduct", tools: ["book"], per: "provider", text: "No accounts made by programs.", then: "hold", max_hold_hours: 240 };
const file = (rule = {}) => JSON.stringify({ rules_version: 1, client_id: CLIENT, valid_from: new Date(Date.now() - 30 * 86400_000).toISOString(), rules: [{ ...RULE, ...rule }], exit_tools: ["cancel"], exit_url: `${SITE}/bookings`, appeal_url: `${SITE}/agent/appeals` });

test("0010, 18: without the button a site stops the new connections of a provider with a notice without sub, and those that exist go on", async () => {
  let clock = 0; const key = newKey("s-1"), rules = file(), now = () => Date.now() + clock, make = more => createProviderHolds({ clientId: CLIENT, key, rules, showsButton: false, now, ...more });
  const ledger = createLedger({ clientId: CLIENT, key, now, proofRequired: false }), door = make(), OTHER = "https://other.example";
  /** A new connection, as this site takes it. */
  const connect = (iss, sub) => { const may = door.mayConnect(iss); if (may.allowed) ledger.connect({ iss, sub, ref: randomUUID() }); return may; };
  const call = async (iss, sub) => (await ledger.call({ iss, sub, approvalId: randomUUID(), params: { name: "book", arguments: {} }, body: "{}", tool: { name: "book" } }, async step => { step.commit(); return { result: { content: [{ type: "text", text: "Booked." }] } }; })).result?.content[0].text;
  assert.equal(connect(ISSUER, "p-ana").allowed, true); assert.equal(await call(ISSUER, "p-ana"), "Booked.");
  const facts = { from: s() - 3600, to: s() - 60 }, notice = door.hold(ISSUER, { rule: "fake-accounts", facts, evidence: [{ kind: "own_record" }], decidedBy: "person", hours: 240 }), { header, claims } = decodeJwt(notice);
  assert.deepEqual([claims.scope, "sub" in claims, "tools" in claims], ["new_connections", false, false]); assert.deepEqual(validate(schema("../drafts/v0.2/schemas/hold-notice"), { header, claims }), []);
  const { doc, problem } = readRules(rules, CLIENT); assert.equal(problem, undefined);
  const read = (jws, d = doc) => readNotice(jws, { clientId: CLIENT, issuer: ISSUER, sub: "p-ana", keys: signingKeys([publicOf(key)]), rules: { doc: d }, now: now() }).state;
  assert.equal(read(notice), "shown", "the provider kit reads it, and finds its reason");
  const turned = connect(ISSUER, "p-new"); assert.deepEqual([turned.allowed, turned.provider, turned.until, turned.appealUrl], [false, ISSUER, claims.until, `${SITE}/agent/appeals`]); assert.equal(ledger.connectionOf(ISSUER, "p-new"), undefined);
  assert.equal(await call(ISSUER, "p-ana"), "Booked.", "the connection that exists goes on"); assert.equal(connect(OTHER, "p-x").allowed, true, "and another provider works");
  clock = 240 * 3600_000 + 1000; assert.equal(connect(ISSUER, "p-new").allowed, true, "it ends by itself");
  // What it may not do: longer than its rule or than 14 days, without a person, or under a rule for each connection.
  for (const [rule, change] of [[{}, { hours: 241 }], [{ max_hold_hours: 336 }, { hours: 337 }], [{}, { hours: 1, decidedBy: "rule" }], [{ per: "connection" }, { hours: 1 }]]) assert.throws(() => make({ rules: file(rule) }).hold(ISSUER, { rule: "fake-accounts", facts, decidedBy: "person", ...change }));
  assert.throws(() => make({ showsButton: true }), /takes every provider/); assert.throws(() => make({ showsButton: undefined }));
});
