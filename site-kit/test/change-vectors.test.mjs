// The vectors of proposal 0017 (drafts/later), run by the code of the kit and by a small reader written from the text,
// and the two schemas against what both kits really make.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createPublicKey, verify } from "node:crypto";
import { validate } from "../../conformance/lib/validate.mjs";
import { createMemoryStore } from "../src/index.mjs";
import { connectionId } from "../src/connections.mjs";
import { createChange } from "../src/change.mjs";
import { decodeJwt, sha256 } from "../src/jose.mjs";
import { AT_A, changeWorld } from "./change-world.mjs";

const json = p => JSON.parse(readFileSync(new URL(`../../drafts/later/${p}`, import.meta.url), "utf8"));
const vectors = json("vectors/provider-change-cases.json"), schema = { statement: json("schemas/provider-change-statement.schema.json"), list: json("schemas/connection-list.schema.json") };
const givenOf = c => ({ ...vectors.given, ...c.given, account_connection: { ...vectors.given.account_connection, ...c.given?.account_connection } });

/** Section 7 from the text, in the order of the steps, with nothing of the kit but base64url. Answers the word of the vectors, or null. */
function reader(jws, g) {
  let h, c; const parts = String(jws).split(".");
  try { if (parts.length !== 3 || jws.length > 4096) throw 0; [h, c] = parts.slice(0, 2).map(p => JSON.parse(Buffer.from(p, "base64url"))); if (!h || !c || typeof h !== "object" || typeof c !== "object") throw 0; } catch { return "form"; }
  const text = v => typeof v === "string" && v.length > 0 && v.length <= 255, whole = v => Number.isSafeInteger(v);
  if (h.typ !== "agent-provider-change+jwt" || h.alg !== "ES256" || !text(h.kid) || "crit" in h) return "type";
  if (!text(c.iss) || !/^https:\/\/[^/?#@]+$/.test(c.iss) || !text(c.sub) || !text(c.jti)) return "form";
  if (c.aud !== g.client_id) return "audience";
  if (c.iss === g.new_connection.iss) return "same_provider";
  if (c.to !== g.new_connection.agent_handle) return "address";
  if (!whole(c.iat) || !whole(c.exp) || c.exp <= c.iat || c.exp - c.iat > 7 * 86400 || c.iat > g.now + 30) return "time";
  if (c.exp <= g.now) return "expired";
  const old = g.account_connection;
  if (c.iss !== old.iss || c.sub !== old.sub || c.iat < old.connected_at - 30) return "connection";
  const key = old.pinned.find(k => k.kid === h.kid);
  if (!key || !verify("sha256", Buffer.from(`${parts[0]}.${parts[1]}`), { key: createPublicKey({ key, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(parts[2], "base64url"))) return "signature";
  if (g.used.some(([iss, jti]) => iss === c.iss && jti === c.jti)) return "used";
  return null;
}

/** The same question to the code of the kit, with a store that holds what `given` says. */
async function kit(jws, g) {
  const now = () => g.now * 1000, store = createMemoryStore({ now }), old = g.account_connection, id = connectionId(old.iss, old.sub);
  for (const [iss, jti] of g.used) await store.create("change", sha256(JSON.stringify([iss, jti])), {});
  const connections = { ofAccount: async account => account === "me" ? { id, value: { account, iss: old.iss, sub: old.sub, connectedAt: old.connected_at * 1000, pinned: old.pinned } } : null };
  const r = await createChange({ store, connections, now, clientId: g.client_id }).accept(jws, { issuer: g.new_connection.iss, handle: g.new_connection.agent_handle, account: "me" });
  return r.refused ?? null;
}

test("0017: each case of a statement, by the kit and by a reader written from the text", async () => {
  assert.equal(vectors.module, "0017"); assert.equal(new Set(vectors.cases.map(c => c.id)).size, vectors.cases.length);
  for (const c of vectors.cases) {
    const g = givenOf(c), want = c.expected.taken ? null : c.expected.why;
    assert.equal(reader(c.input.statement, g), want, `${c.id} ${c.name}: the reader`); assert.equal(await kit(c.input.statement, g), want, `${c.id} ${c.name}: the kit`);
    if (c.expected.taken) { const { header, claims } = decodeJwt(c.input.statement); assert.deepEqual(validate(schema.statement, { header, claims }), [], c.id); }
  }
  const words = new Set(vectors.cases.map(c => c.expected.why)); for (const w of ["form", "type", "audience", "same_provider", "address", "time", "expired", "connection", "signature", "used"]) assert.ok(words.has(w), `no case for ${w}`);
  assert.ok(!JSON.stringify(vectors).includes('"d"'), "no private key in the file");
});

test("0017: a statement counts for the account that has the connection and for no other, and only once", async () => {
  const g = vectors.given, good = vectors.cases[0].input.statement, now = () => g.now * 1000, store = createMemoryStore({ now }), old = g.account_connection, id = connectionId(old.iss, old.sub);
  const held = { id, value: { account: "me", connectedAt: old.connected_at * 1000, pinned: old.pinned } }, connections = { ofAccount: async account => account === "me" ? held : account === "other" ? { id: "another", value: held.value } : null };
  const change = createChange({ store, connections, now, clientId: g.client_id }), to = { issuer: g.new_connection.iss, handle: g.new_connection.agent_handle };
  assert.deepEqual(await change.accept(good, { ...to, account: "nobody" }), { refused: "connection" }); assert.deepEqual(await change.accept(good, { ...to, account: "other" }), { refused: "connection" });
  assert.deepEqual(await change.accept(good, { ...to, account: "me" }), { from: old.iss, id }, "a refusal before did not use it up");
  assert.deepEqual(await change.accept(good, { ...to, account: "me" }), { refused: "used" });
  // Twelve at the same moment: one is taken.
  const again = vectors.cases.find(c => c.name.startsWith("signed 30 seconds ahead")).input.statement;
  assert.equal((await Promise.all(Array.from({ length: 12 }, () => change.accept(again, { ...to, account: "me" })))).filter(r => r.from).length, 1);
});

test("0017: what the kits make fits the schemas, and the list has nothing that opens anything", async () => {
  const w = await changeWorld(); try {
    assert.equal((await w.connect(w.a, AT_A)).status, 303);
    const r = await w.a.leave(), list = JSON.parse(r.text); assert.equal(r.status, 200, r.text);
    assert.deepEqual(validate(schema.list, list), []); const { header, claims } = decodeJwt(list.connections[0].statement); assert.deepEqual(validate(schema.statement, { header, claims }), []);
    const held = (await w.siteStore.get("connection", connectionId(claims.iss, claims.sub))).value;
    for (const secret of [held.access, held.refresh]) { assert.ok(secret); assert.ok(!r.text.includes(secret)); }
    assert.notDeepEqual(validate(schema.list, { ...list, format: "xagentconnect-export-1" }), []); assert.notDeepEqual(validate(schema.statement, { header: { ...header, typ: "JWT" }, claims }), []);
    const meta = async at => (await fetch(at)).json();
    assert.deepEqual((await w.a.provider.metadata()).agent_provider_change_supported, ["change-1"]); assert.deepEqual((await meta(`${w.siteAt}/.well-known/agent-client/client.json`)).agent_provider_change, ["change-1"]);
  } finally { w.close(); }
  const off = await changeWorld({ site: { door: true }, a: {}, b: {} }); try {
    assert.equal((await off.a.provider.metadata()).agent_provider_change_supported, undefined); assert.equal((await (await fetch(`${off.siteAt}/.well-known/agent-client/client.json`)).json()).agent_provider_change, undefined);
    assert.equal(off.a.provider.change, undefined); for (const p of ["/connections/leave", "/connections/arrive"]) assert.equal((await off.a.go(p)).status, 404);
  } finally { off.close(); }
});
