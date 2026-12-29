// Proposal 0011 with both kits over HTTP, and the shared files of both kits.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeJwt, newKey, publicPart, sha256, signJwt, verifiedBy } from "../src/jose.mjs";
import { canonical, isIJson, messageContent, parseIJson } from "../src/i-json.mjs";
import { CLIENT, HOUR, ISSUER, MINUTE, SITE, proposal, world } from "./world.mjs";
import { contentOf, readProof, signerOf } from "../../provider-kit/src/message-proof.mjs";
import { signingKeys } from "../../provider-kit/src/jose.mjs";

const BOTH = { playbook: true, bell: false, messageProofs: true }, PROMISE = { playbook: true, bell: false, messageProofs: "promise" };
/** site: what the site does. Its key is known here, so that a test can sign in its name. */
async function signed({ provider = BOTH, site = PROMISE, allow = true, ...more } = {}) {
  const key = newKey(), w = await world({ provider, site, siteMore: { keys: { keys: [key] } }, ...more }); await w.connect(); if (allow) await w.allow(); const sub = await w.sub();
  w.message = (metadata, text = "Hello.") => ({ messageId: `m-${Math.random()}`, role: "ROLE_USER", parts: [{ text }], ...(metadata ? { metadata } : {}) });
  /** change: other claims. header: another typ, or another key. */
  w.sign = (m, change = {}, { typ = "agent-message+jwt", by = key } = {}) => ({ ...m, metadata: { ...m.metadata, agent_message_proof: signJwt(by, typ, { iss: CLIENT, aud: ISSUER, sub, iat: Math.floor(w.now() / 1000), message_id: m.messageId, content_sha256: sha256(messageContent(m)), ...change }) } });
  w.put = m => w.rpc("SendMessage", { message: m }); w.task = async r => (await w.store.get("task", r.result.task.id)).value; w.keyOf = key;
  /** The site's keys cannot be read, and the provider has no copy. */
  w.keysGone = async () => { w.fault = (to, init, x) => to === "/agent/jwks.json" ? { ...x, status: 500 } : x; const id = sha256(CLIENT), held = await w.store.get("site", id); await w.store.replace("site", id, held.version, { ...held.value, keys: null, keysAt: 0 }, { expiresAt: w.now() + HOUR }); };
  return w;
}
const refused = r => { assert.equal(r.http, 200); assert.equal(r.error?.code, -32602, JSON.stringify(r)); };
const NEWS = { agent_move: { move: "inform", category: "orders", subject: "R-1" } };

test("each file that both kits have is the same", () => { for (const f of ["i-json.mjs", "field-rules.mjs", "hold-notice.mjs", "case.mjs", "data-rules.mjs"]) assert.equal(readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8"), readFileSync(new URL(`../../provider-kit/src/${f}`, import.meta.url), "utf8"), f); });

test("JSON that two readers could read differently is not signed; the canonical form is that of RFC 8785", () => {
  for (const t of ['{"a":1,"a":2}', '{"a":{"b":1,"\\u0062":2}}', '["\\ud800"]', '{"\\udc00":1}', "[9007199254740992]", "{", `${"[".repeat(70)}${"]".repeat(70)}`]) assert.throws(() => parseIJson(t), undefined, t);
  assert.deepEqual(parseIJson('{"a":["{\\"a\\":1,","]"],"b":{"a":1}}'), { a: ['{"a":1,', "]"], b: { a: 1 } });
  assert.equal(canonical({ "\u20ac": 1, "\r": 2, "1": 3, "\u0080": 4, "\ud83d\ude00": 5, "\ufb33": 6, "ö": 7 }), '{"\\r":2,"1":3,"\u0080":4,"ö":7,"\u20ac":1,"\ud83d\ude00":5,"\ufb33":6}');
  assert.equal(canonical([1e21, 1e-7, -0, 0.1, "\u2028<", null, true]), '[1e+21,1e-7,0,0.1,"\u2028<",null,true]'); assert.ok(!isIJson(undefined) && !isIJson([Infinity]) && !isIJson("\ud800"));
});

test("the vectors of the proposal, with the code of the provider kit", () => {
  const v = JSON.parse(readFileSync(new URL("../../drafts/v0.2/vectors/message-proof-cases.json", import.meta.url), "utf8")), { iss, aud, sub } = v.connection; let n = 0;
  for (const c of v.cases) {
    let ok = false; try { const m = JSON.parse(c.message), body = `{"params":{"message":${c.message}}}`, content = contentOf(m, body); if (c.canonical) assert.equal(content.text, c.canonical); m.metadata = { ...m.metadata, agent_message_proof: c.proof }; ok = !!signerOf(readProof(m, content, { clientId: iss, issuer: aud, sub, now: c.received_at * 1000 }), signingKeys(v.site_keys)); } catch (e) { if (e.code === "ERR_ASSERTION") throw e; }
    assert.equal(ok, c.expected.holds, c.name); n++;
  }
  assert.ok(n >= 10);
});

test("a signed move is taken and kept with its proof; the owner sees who signed, and can take it away", async () => {
  const w = await signed(); try {
    assert.deepEqual((await (await fetch(`${w.siteAt}/.well-known/agent-client/client.json`)).json()).agent_message_proofs, ["message-1"]); assert.deepEqual(w.provider.metadata().agent_message_proofs_supported, ["message-1"]);
    const { id, understood } = await w.shop.inform("me", { category: "orders", subject: "R-1", text: "Café Ñandú is ready 😀" }); assert.equal(understood, true);
    const before = w.toSite.length, page = (await w.go(`/connections/messages/${id}`)).html; assert.match(page, /Signed by this site/); const file = JSON.parse((await w.go(`/connections/messages/${id}/proof`)).html); assert.equal(w.toSite.length, before, "opening it asks nobody");
    assert.equal(file.message.parts[0].text, "Café Ñandú is ready 😀"); assert.equal(decodeJwt(file.proof).claims.content_sha256, sha256(canonical(file.message))); assert.ok(verifiedBy(file.proof, [file.site_key])); assert.equal(file.site_key.d, undefined); assert.match(file.note, /does not prove that it is true/);
    assert.equal((await w.go(`/connections/messages/${id}/proof`, { session: "eve" })).status, 404);
    // Nothing for a program: the lists have no proof.
    assert.ok(!JSON.stringify(await w.provider.messages.list("a")).includes("eyJ"));
    const plain = await w.shop.send("me", "Just a message."); assert.match((await w.go(`/connections/messages/${plain.id}`)).html, /Signed by this site/);
    assert.deepEqual(w.siteErrors, []); await assert.rejects(w.shop.send("me", "bad \ud800"), { code: "bad_message" });
  } finally { w.close(); }
});

test("a stolen access token cannot send a move, and the answer is the same whatever the owner allows", async () => {
  const answers = []; for (const allow of [true, false]) {
    const w = await signed({ allow }); try {
      const good = w.message(NEWS), all = [good, w.sign(good, {}, { by: newKey() }), w.sign(good, {}, { by: { ...newKey(), kid: w.keyOf.kid } }), w.sign(good, { sub: "x" }), w.sign(good, { aud: "https://other.test" }), w.sign(good, { iss: SITE }), w.sign(good, { message_id: "m" }), w.sign(good, { iat: Math.floor(w.now() / 1000) - 360 }), w.sign(good, { iat: Math.floor(w.now() / 1000) + 60 }),
        ...["client-authentication+jwt", "agent-receipt+jwt", "agent-call+jwt", "agent-hold+jwt"].map(typ => w.sign(good, {}, { typ })), { ...w.sign(good), parts: [{ text: "Hello!" }] }, (m => ({ ...m, metadata: { ...m.metadata, agent_move: { ...NEWS.agent_move, subject: "R-2" } } }))(w.sign(good)), { ...good, metadata: { ...NEWS, agent_message_proof: 7 } }], said = [];
      for (const m of all) { const r = await w.put({ ...m, messageId: good.messageId }); refused(r); said.push(r.error.message); }
      assert.equal((await w.provider.messages.list("a")).length, 0, "nothing was kept"); refused(await w.raw(proposal())); assert.equal((await w.waiting()).length, 0);
      const r = await w.put(w.sign(good)); assert.equal(r.result.task.metadata.agent_move_state, "received"); answers.push(said);
      refused(await w.put(w.sign(w.message(), { sub: "x" }))); assert.ok((await w.put(w.message())).result, "a message without a move needs none");
    } finally { w.close(); }
  }
  assert.deepEqual(answers[0], answers[1]);
});

test("a repeat is the same Task with an old or a new proof; another content under its id is refused", async () => {
  const w = await signed(); try {
    const m = w.message(NEWS), first = w.sign(m), id = (await w.put(first)).result.task.id, kept = (await w.store.get("task", id)).value.proof;
    w.skip(30 * MINUTE); assert.equal((await w.put(first)).result.task.id, id); assert.equal((await w.put(w.sign(m))).result.task.id, id); assert.equal((await w.put(w.sign(m, { sub: "x" }))).result.task.id, id); assert.deepEqual((await w.store.get("task", id)).value.proof, kept);
    refused(await w.put(w.sign({ ...m, parts: [{ text: "Other." }] }))); refused(await w.put({ ...m, metadata: { agent_move: { ...NEWS.agent_move, subject: "R-9" } } })); assert.equal((await w.store.get("task", id)).value.text, "Hello.");
  } finally { w.close(); }
  // The same with no proof at all, and from a site that does not list it.
  const plain = await signed({ site: { playbook: true } }); try {
    const m = plain.message(), id = (await plain.put(m)).result.task.id; assert.equal((await plain.put(m)).result.task.id, id);
    refused(await plain.put({ ...m, parts: [{ text: "Other." }] })); assert.equal((await plain.store.get("task", id)).value.text, "Hello.");
  } finally { plain.close(); }
});

test("only when both say so: a site that does not list it goes on as before, and one that only signs loses nothing", async () => {
  for (const site of [{ playbook: true }, { playbook: true, messageProofs: "sign" }]) {
    const w = await signed({ site }); try {
      assert.equal((await (await fetch(`${w.siteAt}/.well-known/agent-client/client.json`)).json()).agent_message_proofs, undefined);
      const a = await w.shop.inform("me", { category: "orders", subject: "R-1", text: "News." }); assert.equal(a.understood, true); assert.equal(!!(await w.store.get("task", a.id)).value.proof, !!site.messageProofs); assert.ok((await w.raw(NEWS.agent_move)).result);
    } finally { w.close(); }
  }
  const w = await signed({ provider: { playbook: true } }); try { const a = await w.shop.inform("me", { category: "orders", subject: "R-1", text: "News." }); assert.equal((await w.store.get("task", a.id)).value.proof, undefined); assert.ok((await w.raw(NEWS.agent_move)).result); } finally { w.close(); }
});

test("under 0.1 a proof decides nothing: a wrong one is an ordinary message without proof", async () => {
  const w = await signed({ site: { messageProofs: "promise" }, provider: { messageProofs: true }, allow: false }); try {
    assert.deepEqual(w.provider.metadata().agent_profile_versions_supported, ["0.1"], "it announces no version by itself"); assert.equal((await w.shop.connection("me")).version, "0.1");
    const m = w.message(NEWS), bad = await w.put(w.sign(m, { sub: "x" })); assert.equal((await w.task(bad)).proof, undefined); assert.ok(bad.result.task.metadata.agent_move_state === undefined);
    const good = w.sign(w.message(NEWS)), r = await w.put(good); assert.ok((await w.task(r)).proof); assert.equal(r.result.task.metadata.agent_move_state, undefined, "a proof turns nothing on"); assert.equal((await w.put({ ...good, parts: [{ text: "Other." }] })).result.task.id, r.result.task.id, "v0.1, 7.1: the first content stays");
    await w.keysGone(); const out = await w.put(w.sign(w.message())); assert.equal((await w.task(out)).proof, undefined, "taken as v0.1 says, and not as if it had been checked");
  } finally { w.close(); }
});

test("the site's keys out of reach: 503 and nothing kept, then it works", async () => {
  const w = await signed(); try {
    const m = w.sign(w.message(NEWS)); await w.keysGone(); const r = await w.put(m); assert.equal(r.http, 503); assert.equal((await w.provider.messages.list("a")).length, 0); w.fault = undefined; w.skip(MINUTE); assert.ok((await w.put(m)).result);
  } finally { w.close(); }
});

test("a key that is only among the retired ones signs nothing new", async () => {
  const old = newKey(), t = Math.floor(Date.now() / 1000), key = newKey(), w = await world({ provider: BOTH, site: PROMISE, siteMore: { keys: { keys: [key] }, retiredKeys: [{ key: publicPart(old), from: t - 9000, until: t - 10 }] } }); try {
    await w.connect(); const sub = await w.sub(), m = { messageId: "m-1", role: "ROLE_USER", parts: [{ text: "Hi." }], metadata: NEWS }, sign = by => ({ ...m, metadata: { ...NEWS, agent_message_proof: signJwt(by, "agent-message+jwt", { iss: CLIENT, aud: ISSUER, sub, iat: Math.floor(w.now() / 1000), message_id: "m-1", content_sha256: sha256(messageContent(m)) }) } });
    refused(await w.rpc("SendMessage", { message: sign(old) })); assert.ok((await w.rpc("SendMessage", { message: sign(key) })).result);
  } finally { w.close(); }
});

test("a message proof is no call token and no client assertion", async () => {
  const w = await signed(); try {
    const proof = w.sign(w.message(NEWS)).metadata.agent_message_proof; assert.equal((await fetch(`${w.siteAt}/mcp`, { method: "POST", headers: { authorization: `Bearer ${proof}` }, body: "{}" })).status, 401);
    assert.equal((await w.go("/revoke", { form: { token: "x", client_id: CLIENT, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: proof } })).status, 401);
  } finally { w.close(); }
});
