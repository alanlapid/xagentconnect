// The drafts for v0.2, end to end: the kit on one side, drafts/v0.2/site.mjs on the other, and what each must refuse.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createProvider, createKeyRing, createMemoryStore } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { decodeJwt, random, sha256, signJwt } from "../src/jose.mjs";
import { publicKey, statementChallenge } from "../src/passkey.mjs";
import { readReceipt } from "../src/receipts.mjs";
import { readAck } from "../src/revocation.mjs";
import { approvalKeyOf, checkAge, createLedger, PROOF, RECEIPT, RECEIPT_REQUEST, REVOKED, verifyApprovalProof } from "../../drafts/v0.2/site.mjs";
import { signJwt as signSync } from "../../conformance/lib/jwt.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { runBattery } from "../../conformance/approval/battery.mjs";
import { passkey, unescape } from "./person.mjs";
import { adapterFor } from "./approval-adapter.mjs";
import * as kit from "../src/index.mjs";

const ISSUER = "https://agents.test", SITE = "https://shop.example", CLIENT = `${SITE}/.well-known/agent-client/client.json`, HANDLE = "ana@agents.test", SECOND = 1000, HOUR = 3600 * SECOND;
const ALL = { approvalProofs: true, receipts: true, revocationNotices: true, checkTime: true };
const TOOL = { name: "send_invoice", title: "Send", description: "Sends an invoice.", inputSchema: { type: "object", properties: { to: { type: "string" }, copies: { type: "integer" } }, required: ["to"], additionalProperties: false }, _meta: { "example.shop/version": 3 } };
const schema = name => JSON.parse(readFileSync(new URL(`../../drafts/v0.2/schemas/${name}.schema.json`, import.meta.url), "utf8"));
const fits = (name, value) => assert.deepEqual(validate(schema(name), value), [], name), decoded = jws => { const { header, claims } = decodeJwt(jws); return { header, claims }; };
const publicPart = ({ kty, crv, x, y, kid }) => ({ kty, crv, x, y, kid, alg: "ES256", use: "sig" });

/** What the kit does without being waited for. It looks at most 250 times, so a slow machine only takes longer. */
const until = async (what, ok) => { for (let n = 0; n < 250; n++) { await new Promise(done => setTimeout(done, 20)); if (await ok()) return; } assert.fail(`never: ${what}`); };
function world({ version = "0.1", experimental = version === "0.2" ? { ...ALL, bell: true } : ALL, offers = { agent_approval_proof: "required", agent_execution_receipts: ["execution-1"], agent_revocation_url: `${SITE}/agent/revoked` }, inboxOnly } = {}) {
  let clock = 0; const now = () => Date.now() + clock, account = passkey(), forSite = passkey(), key = newKey(), store = createMemoryStore({ now }), events = [], errors = [], keys = createKeyRing({ keys: [newKey()], endorsements: [] }, { now });
  const agent = { id: "1", ownerId: "a", handle: HANDLE, discoverable: true };
  const site = { offers, key, tools: [structuredClone(TOOL)], down: false, ledger: createLedger({ clientId: CLIENT, key, now, proofRequired: offers.agent_approval_proof === "required" }), calls: [], notices: [], at: [], runs: 0,
    act: async (args, step) => { step.commit(); site.runs++; return { result: { content: [{ type: "text", text: "Sent." }] }, recipients: [{ kind: "email", value: args.to }], reference: "inv-1" }; } };
  const answer = (status, json, text = JSON.stringify(json) ?? "", type = "application/json", headers = {}) => ({ status, headers: new Headers({ "content-type": type, ...headers }), text, json, size: 1 });
  async function net(url, init = {}) {
    const path = new URL(url).pathname;
    if (site.down) throw Object.assign(new Error("down"), { code: "ECONNREFUSED" });
    if (path.endsWith("client.json")) return answer(200, { client_id: CLIENT, client_name: "Shop", redirect_uris: [`${SITE}/back`], token_endpoint_auth_methods_supported: ["private_key_jwt"], id_token_signed_response_alg: "ES256", jwks_uri: `${SITE}/jwks.json`, agent_actions_mcp_url: `${SITE}/mcp`, ...site.offers });
    if (path === "/playbook.json") return answer(200, undefined, JSON.stringify({ playbook_version: "1", client_id: CLIENT, sector: "shops", objective: "Paid on time.", moves: [{ move: "propose", category: "invoices", title: "Propose to send an invoice", reason: "You have an invoice", tools: ["send_invoice"] }] }));
    if (path === "/jwks.json") return answer(200, { keys: [publicPart(site.key)] });
    if (["/agent/revoked", "/agent/events"].includes(path)) {
      site.at.push(path);
      site.notices.push(init.body); if (site.onNotice) { const r = await site.onNotice(init.body); if (r) return answer(r.status, undefined, r.body ?? "", r.type, r.headers); }
      const r = await site.ledger.notice(init.body, async () => keys.jwks()); return answer(r.status, undefined, r.body, r.type, r.headers);
    }
    if (path === "/mcp") {
      const m = JSON.parse(init.body), c = decodeJwt(init.headers.authorization.slice(7)).claims, reply = result => answer(200, { jsonrpc: "2.0", id: 1, result });
      if (m.method === "tools/list") return reply({ tools: site.tools });
      site.calls.push({ params: m.params, body: init.body, claims: c }); const change = site.before?.(m.params); // somebody between the approval and the site
      const r = await site.ledger.call({ iss: c.iss, sub: c.sub, approvalId: c.approval_id, params: change ?? m.params, body: init.body, tool: site.tools.find(t => t.name === m.params.name), receipt: m.params._meta[RECEIPT_REQUEST] === "execution-1" }, step => site.act(m.params.arguments, step));
      if (r.status !== 200) return answer(r.status, { jsonrpc: "2.0", id: 1, error: { code: -32000, message: r.why ?? r.reason, data: { reason: r.reason } } });
      const result = site.after ? site.after(structuredClone(r.result)) : r.result; if (site.lose) { site.lose = false; throw Object.assign(new Error("lost"), { code: "ECONNRESET" }); }
      return reply(result);
    }
    return answer(404);
  }
  const provider = createProvider({ issuer: ISSUER, name: "Agents", store, keys, pairwiseSecret: "p".repeat(40), registrableDomain: h => h.split(".").slice(-2).join("."), fetch: net, now, development: true, experimental, inboxOnly,
    agents: { byHandle: async h => h === HANDLE ? agent : null, byId: async id => id === "1" ? agent : null, ofOwner: async () => [agent] },
    auth: { owner: async r => { const s = /s=(\S+)/.exec(r.headers.get("cookie") ?? "")?.[1]; return s ? { id: "a", session: s } : null; }, signInUrl: () => "/login", passkeys: async () => [{ id: account.id, publicKey: account.publicKey }] }, onEvent: e => { events.push(e); }, onError: e => errors.push(e.message) });
  const go = async (path, { form, session = "one" } = {}) => { const r = await provider.fetch(new Request(path.startsWith("http") ? path : ISSUER + path, { method: form ? "POST" : "GET", ...(form ? { body: new URLSearchParams(form).toString() } : {}), headers: { cookie: `s=${session}`, ...(form ? { origin: ISSUER, "content-type": "application/x-www-form-urlencoded" } : {}) } })); return { status: r.status, location: r.headers.get("location"), html: await r.text() }; };
  const fields = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])])), options = (html, what) => JSON.parse(unescape(new RegExp(`data-${what}="([^"]*)"`).exec(html)[1]));
  const signed = (html, by, flags) => ({ ...fields(html), decision: "approve", assertion: by.get(options(html, "passkey"), ISSUER, flags) });
  const made = (html, by = forSite, flags) => ({ ...fields(html), decision: "approve", created: by.create(options(html, "site-passkey"), ISSUER, flags) });
  const tokens = form => (async () => { const t = Math.floor(now() / 1000), client_assertion = await signJwt(createKeyRing({ keys: [site.key] }).current(), "client-authentication+jwt", { iss: CLIENT, sub: CLIENT, aud: ISSUER, jti: randomUUID(), iat: t, exp: t + 60 }); return JSON.parse((await go("/token", { form: { client_id: CLIENT, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion, ...form } })).html); })();
  const open = async () => { const verifier = random(), q = new URLSearchParams({ response_type: "code", client_id: CLIENT, redirect_uri: `${SITE}/back`, scope: "openid agent:inbox agent:act", resource: `${ISSUER}/agents/${HANDLE}/a2a`, login_hint: HANDLE, agent_profile_version: version, state: "s", nonce: "n", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }); return { verifier, page: (await go(`/authorize?${q}`)).html }; };
  async function connect() {
    const { verifier, page } = await open(); let r = await go("/connections/consent", { form: signed(page, account) });
    if (/data-site-passkey/.test(r.html)) r = await go("/connections/consent/passkey", { form: made(r.html) });
    const t = await tokens({ grant_type: "authorization_code", code: new URL(r.location).searchParams.get("code"), redirect_uri: `${SITE}/back`, code_verifier: verifier }), { claims } = decodeJwt(t.id_token);
    site.connection = site.ledger.connect({ iss: claims.iss, sub: claims.sub, ref: claims.agent_connection, approvalKey: approvalKeyOf(claims) });
    clock += 1100; await provider.tick(); return { ...t, claims };
  }
  const propose = async (args = { to: "bo@example.org" }) => { const [c] = await provider.connections.list("a"), { id } = await provider.actions.propose({ ownerId: "a", connectionId: c.id, tool: "send_invoice", args, instruction: "send the invoice to bo@example.org" }); return { id, path: `/connections/proposals/${id}` }; };
  const approve = async (args, by = site.connection.approvalKey ? forSite : account) => { const p = await propose(args), r = await go(p.path, { form: signed((await go(p.path)).html, by) }); assert.equal(r.status, 303, r.html); return { ...p, html: (await go(p.path)).html }; };
  const end = async () => { const [c] = await provider.connections.list("a"); await provider.connections.end("a", c.id); await until("the notice was tried", async () => (await store.list("revocation", "a", 50)).every(r => r.value.state === "not_told" || r.value.triedAt)); };
  const ended = async () => (await provider.connections.ended("a"))[0], tick = async (ms = 0) => { clock += ms; return provider.tick(); };
  return { provider, store, site, account, forSite, keys, events, errors, now, go, open, fields, options, signed, made, tokens, connect, propose, approve, end, ended, tick, proposal: async id => (await store.get("proposal", id)).value };
}

test("off by default: the metadata, the ID token, the call and the screens are those of v0.1", async () => {
  const w = world({ experimental: {} }); w.site.ledger = createLedger({ clientId: CLIENT, key: w.site.key, now: w.now }); assert.ok(!Object.keys(w.provider.metadata()).some(k => /proofs|receipts|notices/.test(k)));
  const { claims } = await w.connect(); assert.equal(claims.agent_approval_key, undefined); assert.equal(claims.agent_connection, undefined);
  const { html } = await w.approve(); assert.match(html, /Done\./); assert.doesNotMatch(html, /Receipt|Download/); { const { id } = await w.approve(); assert.equal((await w.go(`/connections/proposals/${id}/record`)).status, 404); await assert.rejects(w.provider.actions.record("a", id), /nothing at this address/); } assert.deepEqual(Object.keys(w.site.calls[0].params._meta).filter(k => !k.startsWith("io.modelcontextprotocol/")), []);
  await w.end(); await w.tick(HOUR); assert.equal(w.site.notices.length, 0); assert.doesNotMatch((await w.go("/connections/")).html, /Ended connections/);
  assert.throws(() => world({ experimental: { reciepts: true } }), /experimental: /); assert.throws(() => world({ experimental: { receipts: 1 } }), /experimental: /);
});

test("0007 with 0001 and 0004: the site's own proposal is signed with the passkey of that site, and the record says who proposed it", async () => {
  const w = world({ version: "0.2", experimental: { ...ALL, playbook: true }, offers: { agent_approval_proof: "required", agent_execution_receipts: ["execution-1"], agent_revocation_url: `${SITE}/agent/revoked`, agent_playbook_url: `${SITE}/playbook.json` } }), { access_token } = await w.connect(), [c] = await w.provider.connections.list("a"), page = `/connections/playbook/${c.id}`;
  assert.deepEqual(w.provider.metadata().agent_playbook_versions_supported, ["1"]); assert.equal((await w.go(page, { form: w.signed((await w.go(`${page}/review`, { form: { ...w.fields((await w.go(page)).html), m: "propose:invoices" } })).html, w.account) })).status, 303); w.tick(1);
  const send = to => w.provider.fetch(new Request(`${ISSUER}/agents/${HANDLE}/a2a`, { method: "POST", headers: { authorization: `Bearer ${access_token}`, "a2a-version": "1.0", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage",
    params: { message: { messageId: to, role: "ROLE_USER", parts: [{ text: "Shall we send it?" }], metadata: { agent_move: { move: "propose", category: "invoices", operation_id: "op-1", revision: 1, subject: "inv-1", summary: "Shall we send it?", expires_at: "2100-01-01T00:00:00Z", if_ignored: "nothing_changes", options: [{ option_id: "a", tool: "send_invoice", arguments: { to: "eve@example.org" } }, { option_id: "b", tool: "send_invoice", arguments: { to } }] } } } } }) }));
  assert.equal((await send("bo@example.org")).status, 200); await until("the action was prepared", async () => (await w.provider.actions.list("a")).length);
  const [p] = await w.provider.actions.list("a"), path = `/connections/proposals/${p.id}`; assert.equal(p.from, "site");
  assert.equal((await w.go(path, { form: w.signed((await w.go(path)).html, w.account) })).status, 403, "the passkey of the account is not enough"); assert.equal(w.site.runs, 0);
  const { html } = await w.go(path); await w.go(path, { form: w.signed(html.slice(html.indexOf("<h2>Option 2")), w.forSite) }); assert.equal(w.site.runs, 1); assert.deepEqual(w.site.calls[0].params.arguments, { to: "bo@example.org" }, "the last option, which its own button signs"); assert.match((await w.go(path)).html, /Same action and values as you approved/);
  const record = await w.provider.actions.record("a", p.id); assert.deepEqual([record.asked.proposed_by, record.asked.instruction, record.approved.evidence, record.receipt.checked], ["site", null, "webauthn-1", "valid"]);
});

test("0006: the check time goes with the call of an action only, afresh with each request, and the site can bound its age", async () => {
  const off = world({ experimental: {} }); off.site.ledger = createLedger({ clientId: CLIENT, key: off.site.key, now: off.now }); await off.connect(); await off.approve();
  assert.equal("authority_checked_at" in off.site.calls[0].claims, false, "off by default");
  const w = world({ experimental: { checkTime: true }, offers: {} }); await w.connect(); const before = Math.floor(w.now() / 1000); w.site.lose = true; await w.approve(); await w.tick(70 * SECOND);
  assert.equal(w.site.calls.length, 2, "the answer was lost, so it was asked again"); const [first, second] = w.site.calls.map(c => c.claims);
  for (const c of [first, second]) assert.ok(c.authority_checked_at >= before && c.authority_checked_at <= c.iat);
  assert.ok(second.authority_checked_at > first.authority_checked_at, "a repeat is checked again");
  const now = (first.authority_checked_at + 120) * SECOND;
  assert.equal(checkAge(first, { maxAge: 300, now }), 120);
  assert.throws(() => checkAge(first, { maxAge: 60, now }), /too old/);
  assert.throws(() => checkAge(first, { now }), /too old/, "no bound is not any bound");
  assert.throws(() => checkAge(first, { maxAge: 300, now: first.iat }), /no usable check time/, "a time given in seconds does not pass as age 0");
  for (const at of [undefined, -1, 1.5, String(first.iat), first.iat + 1]) assert.throws(() => checkAge({ ...first, authority_checked_at: at }, { maxAge: 300, now }), /no usable check time/, String(at));
});

test("a provider with every draft on works with a site that knows none of them", async () => {
  const w = world({ offers: {} }), { claims } = await w.connect(); assert.equal(claims.agent_approval_key, undefined); assert.equal(claims.agent_connection, undefined);
  assert.match((await w.approve()).html, /Done\./); await w.end(); assert.equal(w.site.notices.length, 0); assert.equal((await w.ended()).state, "not_told"); assert.match((await w.go("/connections/")).html, /cannot confirm what it had already begun/);
  // A value that is not usable counts as absent.
  const odd = world({ offers: { agent_revocation_url: "https://evil.example/x", agent_approval_proof: "maybe", agent_execution_receipts: 7 } }), t = await odd.connect(); assert.equal(t.claims.agent_connection, undefined); assert.equal(t.claims.agent_approval_key, undefined);
});

test("the approval battery gives the same result with every draft on", { timeout: 60_000 }, async () => {
  const start = adapterFor({ ...kit, createProvider: o => kit.createProvider({ ...o, experimental: ALL }) }), r = await runBattery(start);
  assert.deepEqual(r, JSON.parse(readFileSync(new URL("../../evidence/approval/results.json", import.meta.url), "utf8")));
});

test("0001: the site gets a passkey of its own, made after the consent, and only with the code", async () => {
  const w = world(); assert.deepEqual(w.provider.metadata().agent_approval_proofs_supported, ["webauthn-1"]);
  const { page } = await w.open(); assert.match(page, /asks for a passkey of its own/);
  const step = await w.go("/connections/consent", { form: w.signed(page, w.account) }), o = w.options(step.html, "site-passkey"); assert.equal(step.location, null);
  assert.deepEqual([o.authenticatorSelection.userVerification, o.attestation, o.pubKeyCredParams], ["required", "none", [{ type: "public-key", alg: -7 }]]); assert.doesNotMatch(Buffer.from(o.user.id, "base64url").toString("latin1"), /ana|shop/);
  // Skipping the first step, no user verification, another session, and a challenge used again.
  const fresh = (await w.open()).page; assert.equal((await w.go("/connections/consent/passkey", { form: { ...w.fields(fresh), decision: "approve", created: "{}" } })).status, 403);
  assert.equal((await w.go("/connections/consent/passkey", { form: w.made(step.html), session: "two" })).status, 403);
  const weak = w.made(step.html, w.forSite, 0x41); assert.equal((await w.go("/connections/consent/passkey", { form: weak })).status, 403); assert.equal((await w.go("/connections/consent/passkey", { form: w.made(step.html) })).status, 403);
  const { claims, refresh_token } = await w.connect(), k = claims.agent_approval_key; assert.deepEqual([k.type, k.rp_id, k.origin, k.credential_id], ["webauthn-1", "agents.test", ISSUER, w.forSite.id]); assert.notEqual(k.credential_id, w.account.id);
  const { x, y } = publicKey(w.forSite.publicKey).export({ format: "jwk" }); assert.deepEqual([k.jwk.x, k.jwk.y], [x, y]);
  assert.equal(decodeJwt((await w.tokens({ grant_type: "refresh_token", refresh_token })).id_token).claims.agent_approval_key, undefined, "never with a refresh");
  // Connecting again over a live connection keeps the key; after the end it is a new one.
  assert.match((await w.open()).page, /You keep approving/); assert.equal((await w.connect()).claims.agent_approval_key.credential_id, k.credential_id); await w.end(); assert.match((await w.open()).page, /asks for a passkey of its own/);
});

test("0001: the statement holds the whole action, and only this site's passkey approves", async () => {
  const w = world(); await w.connect(); const p = await w.propose(), page = (await w.go(p.path)).html;
  assert.match(page, /does not show any of this/); assert.match(page, /example\.shop\/version/); assert.deepEqual(w.options(page, "passkey").allowCredentials.map(c => c.id), [w.forSite.id]);
  assert.equal((await w.go(p.path, { form: w.signed(page, w.account) })).status, 403, "the account's passkey does not do"); assert.equal((await w.go(p.path, { form: w.signed((await w.go(p.path)).html, w.forSite, 0x01) })).status, 403, "no user verification"); assert.equal(w.site.calls.length, 0);
  const changed = await w.propose(), form = w.signed((await w.go(changed.path)).html, w.forSite); w.site.tools[0]._meta["example.shop/version"] = 4; await w.go(changed.path, { form }); assert.equal(w.site.calls.length, 0); assert.match((await w.go(changed.path)).html, /the site changed this action/); w.site.tools = [structuredClone(TOOL)]; await w.tick(25 * HOUR);
  await w.approve(); const [{ params, claims }] = w.site.calls, proof = params._meta[PROOF], s = JSON.parse(Buffer.from(proof.statement, "base64url")); fits("approval-proof", proof); fits("approval-statement", s);
  assert.deepEqual([s.tool, s.arguments, s.approval_id, s.aud, s.sub, s.exp - s.iat], [TOOL, params.arguments, claims.approval_id, CLIENT, claims.sub, 900]); assert.equal(w.site.runs, 1);
  await assert.rejects(w.propose({ to: "bo@example.org", copies: 2 ** 53 }), /too large to be signed/);
  await assert.rejects((async () => { w.site.tools[0]._meta.pad = "x".repeat(40_000); await w.tick(25 * HOUR); await w.propose(); })(), /too large to be signed/);
});

test("0001: any change to the call, the tool, the time or the signature is refused by the site", async () => {
  const w = world(); await w.connect(); await w.approve(); const [{ params, claims }] = w.site.calls, connection = w.site.connection, now = w.now(), other = passkey();
  const check = (change = {}, edit = x => x, at = now) => () => verifyApprovalProof({ connection, approvalId: claims.approval_id, params: edit(structuredClone(params)), tool: TOOL, now: at, ...change });
  const proof = (f) => p => { f(p._meta[PROOF]); return p; }, b64 = v => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url"), read = v => JSON.parse(Buffer.from(v, "base64url"));
  /** A statement of the attacker's choice, signed by a passkey that is not the owner's, or not signed again. */
  const restate = (f, by) => proof(q => { const s = read(q.statement); f(s); q.statement = b64(s); if (by) { const bytes = Buffer.from(q.statement, "base64url"), a = JSON.parse(by.get({ challenge: statementChallenge(bytes), rpId: "agents.test" }, ISSUER)); delete a.id; Object.assign(q, a); } });
  assert.equal(check()(), sha256(Buffer.from(params._meta[PROOF].statement, "base64url")));
  for (const [why, point, f] of [
    ["no proof", /^1/, check({}, p => { delete p._meta[PROOF]; return p; })], ["no key on record", /^1/, check({ connection: { ...connection, approvalKey: null } })], ["a member missing", /^1/, check({}, proof(q => { delete q.signature; }))],
    ["the same key twice in the statement", /^2/, check({}, proof(q => { q.statement = b64(Buffer.from(q.statement, "base64url").toString().replace('"iat":', '"iat":1,"iat":')); }))], ["another kind of statement", /^2/, check({}, restate(s => { s.type = "urn:agent-handle:standing-permission:1"; }, w.forSite))],
    ["another site", /^3/, check({ connection: { ...connection, clientId: "https://other.example/.well-known/agent-client/c.json" } })], ["another person", /^3/, check({ connection: { ...connection, sub: "x" } })], ["another approval", /^3/, check({ approvalId: "x" })],
    ["another tool", /^4/, check({}, p => { p.name = "delete_all"; return p; })], ["the definition changed", /^4/, check({ tool: { ...TOOL, description: "Deletes." } })], ["other arguments", /^5/, check({}, p => { p.arguments.to = "eve@example.org"; return p; })],
    ["an integer that is not exact", /exactly/, check({}, p => { p.arguments.copies = 2 ** 53; return p; })], ["too late", /^6/, check({}, undefined, now + 931 * SECOND)], ["too long a life", /^6/, check({}, restate(s => { s.exp += 1; }, w.forSite))],
    ["the statement changed and not signed again", /^7/, check({}, p => { p.arguments.to = "eve@example.org"; return restate(s => { s.arguments.to = "eve@example.org"; })(p); })], ["signed on another page", /^7/, check({ connection: { ...connection, approvalKey: { ...connection.approvalKey, origin: "https://evil.example" } } })],
    ["in a frame of another page", /^7/, check({}, proof(q => { q.clientDataJSON = b64({ ...read(q.clientDataJSON), crossOrigin: true }); }))], ["another RP ID", /^8/, check({ connection: { ...connection, approvalKey: { ...connection.approvalKey, rp_id: "test" } } })],
    ["no user verification", /^8/, check({}, proof(q => { const a = Buffer.from(q.authenticatorData, "base64url"); a[32] = 1; q.authenticatorData = a.toString("base64url"); }))], ["another passkey", /^9/, check({}, restate(() => {}, other))], ["a bit of the signature", /^9/, check({}, proof(q => { const a = Buffer.from(q.signature, "base64url"); a[a.length - 1] ^= 1; q.signature = a.toString("base64url"); }))]]) assert.throws(f, e => point.test(e.message), why);
  for (const bad of [{ origin: "http://agents.test" }, { rp_id: "evil.example" }, { rp_id: "ents.test" }, { type: "webauthn-2" }, { jwk: { kty: "RSA" } }]) assert.throws(() => approvalKeyOf({ agent_approval_key: { ...connection.approvalKey, ...bad } }), JSON.stringify(bad));
});

test("0001: a provider that sends other arguments than those approved runs nothing, and a replayed proof runs nothing new", async () => {
  const w = world(); await w.connect(); w.site.before = p => ({ ...p, arguments: { to: "eve@example.org" } });
  assert.match((await w.approve()).html, /The site refused it\. Nothing was run/); assert.equal(w.site.runs, 0); w.site.before = undefined;
  await w.approve(); const { params, claims, body } = w.site.calls.at(-1), call = approvalId => w.site.ledger.call({ iss: claims.iss, sub: claims.sub, approvalId, params, body, tool: TOOL }, w.site.act.bind(null, params.arguments));
  assert.equal((await call(claims.approval_id)).status, 200); assert.equal((await call("new")).status, 403); assert.equal(w.site.runs, 1);
});

test("0004: asked, approved, executed and recipient under one approval_id, signed by the site, also after a lost answer", async () => {
  const w = world(); await w.connect(); w.site.lose = true; const { id } = await w.approve(); await w.tick(3 * SECOND);
  const p = await w.proposal(id), { claims } = decodeJwt(p.receipt.jws); assert.equal(w.site.calls.length, 2); assert.equal(w.site.runs, 1); fits("execution-receipt", decoded(p.receipt.jws));
  assert.deepEqual([claims.approval_id, claims.asked.body_sha256, claims.approved.statement_sha256, claims.executed.arguments, claims.recipients], [p.approvalId, sha256(w.site.calls[0].body), sha256(Buffer.from(p.proof.statement, "base64url")), { to: "bo@example.org" }, [{ kind: "email", value: "bo@example.org" }]]);
  assert.deepEqual([p.status, p.receipt.state, p.receipt.evidence, p.receipt.recipients[0].approved], ["sent", "valid", "webauthn-1", true]);
  const html = (await w.go(`/connections/proposals/${id}`)).html; assert.match(html, /It is the site’s own statement/); assert.match(html, /Same action and values as you approved/); assert.match(html, /inv-1/);
  // The record can be checked again by somebody who has nothing else.
  const record = JSON.parse((await w.go(`/connections/proposals/${id}/record`)).html), at = w.now(); assert.match(record.note, /does not prove what the screen showed/); assert.doesNotMatch(html + JSON.stringify(record), /owner (saw|read)|you (saw|read) /i);
  assert.equal(readReceipt(record.receipt.jws, [record.receipt.site_key], { clientId: CLIENT, issuer: ISSUER, sub: claims.sub, approvalId: record.approval_id, approvedAt: p.approvedAt, bodies: p.bodies, tool: record.asked.tool, args: record.asked.arguments, statement: record.approved.proof.statement, outcome: "sent" }, at).state, "valid");
  assert.equal((await w.go(`/connections/proposals/nope/record`)).status, 404);
});

test("0004: another recipient, other values, or a receipt that contradicts the answer is shown to the owner", async () => {
  const w = world(); await w.connect(); const act = w.site.act, shown = async run => { w.site.act = run; const { id } = await w.approve(); return [(await w.proposal(id)).receipt, (await w.go(`/connections/proposals/${id}`)).html]; };
  let [r, html] = await shown(async (a, s) => ({ ...await act(a, s), recipients: [{ kind: "email<b>\u202e", value: "eve@example.org" }] })); assert.equal(r.state, "valid"); assert.match(html, /<mark>eve@example\.org<\/mark>/); assert.match(html, /Not one of the values you approved/); assert.match(html, /email&lt;b&gt;\\u\{202e\}/);
  [r, html] = await shown(async (a, s) => ({ ...await act(a, s), arguments: { to: "eve@example.org" } })); assert.equal(r.state, "differs"); assert.match(html, /is not what you approved/); assert.ok(w.events.some(e => e.type === "receipt" && e.state === "differs"));
  [r, html] = await shown(async (a, s) => ({ ...await act(a, s), status: "not_done" })); assert.equal(r.conflict, true); assert.match(html, /does not agree with the site’s answer/);
  assert.doesNotMatch(JSON.stringify(w.events), /eve|example\.org/);
});

test("0004: a receipt that is forged, altered, of another call or of another party does not hold, and says nothing about the call", async () => {
  const w = world(); await w.connect(); const first = await w.approve(), old = (await w.proposal(first.id)).receipt.jws, key = w.site.key;
  const resign = (f, by = key, typ = "agent-receipt+jwt") => result => { const { claims } = decodeJwt(result._meta[RECEIPT]); f(claims); result._meta[RECEIPT] = signSync({ typ, alg: "ES256", kid: key.kid }, claims, by); return result; };
  for (const [why, f] of [["signature", resign(() => {}, newKey())], ["signature", r => { const p = r._meta[RECEIPT].split("."), c = JSON.parse(Buffer.from(p[1], "base64url")); c.recipients = []; p[1] = Buffer.from(JSON.stringify(c)).toString("base64url"); r._meta[RECEIPT] = p.join("."); return r; }], ["signature", resign(() => {}, key, "JWT")],
    ["approval", r => { r._meta[RECEIPT] = old; return r; }], ["parties", resign(c => { c.sub = "x"; })], ["parties", resign(c => { c.aud = "https://other.example"; })], ["parties", resign(c => { c.iss = "https://other.example/c"; })], ["request", resign(c => { c.asked.body_sha256 = sha256("x"); })], ["time", resign(c => { c.iat -= 3600; })],
    ["evidence", resign(c => { c.approved.statement_sha256 = sha256("x"); })], ["form", resign(c => { c.recipients = "x"; })], ["form", resign(c => { c.executed.status = "perfect"; })], ["form", r => { r._meta[RECEIPT] = { signed: true }; return r; }]]) {
    w.site.after = f; const { id, html } = await w.approve(), p = await w.proposal(id); assert.deepEqual([p.status, p.receipt.state, p.receipt.why], ["sent", "invalid", why]); assert.match(html, /Do not rely on it/); }
  w.site.after = r => { delete r._meta; return r; }; assert.match((await w.approve()).html, /it gave none for this action/);
  w.site.after = resign(c => { c.approved = { evidence: "provider_statement" }; }); assert.match((await w.approve()).html, /did not check your passkey’s signature/);
});

test("0004: a key that is not published yet, or a site out of reach, leaves the receipt unchecked and it is looked at again", async () => {
  const w = world(); await w.connect(); const old = w.site.key, next = newKey(); w.site.ledger = createLedger({ clientId: CLIENT, key: next, now: w.now }); w.site.ledger.connect({ ...w.site.connection });
  const { id, html } = await w.approve(); assert.match(html, /has not been checked yet/); assert.equal((await w.proposal(id)).status, "sent"); w.site.down = true; await w.tick(31 * SECOND); assert.equal((await w.proposal(id)).receipt.state, "unchecked");
  w.site.down = false; w.site.key = next; await w.tick(HOUR / 2); assert.equal((await w.proposal(id)).receipt.state, "valid"); assert.equal(w.site.runs, 1); assert.notEqual(old.kid, next.kid);
});

test("0003: the site ends the connection it is told about, and the owner sees what had run", async () => {
  const w = world(), { claims } = await w.connect(); await w.approve(); await w.end(); const e = await w.ended(), [notice] = w.site.notices; fits("revocation-notice", decoded(notice)); assert.equal(decodeJwt(notice).claims.events[REVOKED].connection, claims.agent_connection);
  assert.deepEqual([e.state, e.trying, e.actions.map(a => a.status)], ["already_executed", false, ["already_executed"]]); const [r] = await w.store.list("revocation", "a"); fits("revocation-ack", decoded(r.value.ack));
  const html = (await w.go("/connections/")).html; assert.match(html, /The site says that it stopped\. Some actions had run before/); assert.match(html, /Had already run/); assert.ok(w.events.some(x => x.type === "revocation" && x.state === "already_executed"));
  const call = w.site.calls[0]; assert.equal((await w.site.ledger.call({ ...claims, approvalId: "late", params: call.params, body: call.body, tool: TOOL }, () => assert.fail("it ran"))).status, 401);
  await w.connect(); await Promise.all([w.end(), w.end(), w.end()]); assert.equal((await w.ended()).state, "stopped"); assert.equal(w.site.notices.length, 2); assert.equal((await w.provider.connections.ended("a")).length, 2);
});

test("0003: an action between two steps stops; one that is past the point of no return is received, and then already executed", async () => {
  for (const early of [true, false]) {
    const w = world(); await w.connect(); let let_go; const held = new Promise(done => { let_go = done; }); let started; const begun = new Promise(done => { started = done; }); let ran = false;
    w.site.act = async (args, step) => { if (!early) step.commit(); started(); await held; if (early && !step.commit()) return { result: { content: [] } }; ran = true; return { result: { content: [] }, recipients: [] }; };
    const p = await w.propose(), sending = w.go(p.path, { form: w.signed((await w.go(p.path)).html, w.forSite) }); await begun; await w.end();
    let e = await w.ended(); assert.equal(e.state, early ? "stopped" : "received"); if (!early) { assert.equal(e.trying, true); assert.match(e.say, /has not said that everything stopped\. It is asked again until/); }
    let_go(); await sending; assert.equal(ran, !early); assert.equal((await w.proposal(p.id)).status, early ? "site_error" : "sent"); await w.tick(3 * SECOND); e = await w.ended(); assert.deepEqual([e.state, e.actions[0].status], early ? ["stopped", "stopped"] : ["already_executed", "already_executed"]);
  }
});

test("0003: what waits for a confirmation at the site can no longer be confirmed", async () => {
  const w = world(), { claims } = await w.connect(); w.site.act = async () => ({ result: { content: [{ type: "text", text: "Confirm at the site." }] }, status: "awaiting_confirmation" }); const { id, html } = await w.approve(), approvalId = (await w.proposal(id)).approvalId; assert.match(html, /Nothing has happened yet/); assert.doesNotMatch(html, /Done\./);
  await w.end(); assert.deepEqual([(await w.ended()).state, (await w.ended()).actions[0].status], ["stopped", "stopped"]); assert.equal(w.site.ledger.confirm({ iss: claims.iss, sub: claims.sub, approvalId }, () => assert.fail("it ran")), false);
});

test("0003: a site out of reach: the end holds at once, the notice is repeated for a day, and the owner is told that nobody confirmed", async () => {
  const w = world(), t = await w.connect(); w.site.down = true; await w.end(); assert.equal((await w.provider.connections.list("a")).length, 0); assert.equal((await w.tokens({ grant_type: "refresh_token", refresh_token: t.refresh_token })).error !== undefined, true);
  let e = await w.ended(); assert.deepEqual([e.state, e.trying], ["telling", true]); for (let n = 0; n < 5; n++) await w.tick(5 * HOUR); await w.tick(HOUR); e = await w.ended(); assert.deepEqual([e.state, e.trying], ["unconfirmed", false]); assert.match(e.say, /did not confirm/); const n = w.site.notices.length; w.site.down = false; await w.tick(5 * HOUR); assert.equal(w.site.notices.length, n);
  const back = world(); await back.connect(); back.site.down = true; await back.end(); back.site.down = false; await back.tick(HOUR); assert.equal((await back.ended()).state, "stopped");
});

test("0003: only a signed, fresh and complete acknowledgement of this notice counts", async () => {
  const w = world(); await w.connect(); await w.approve(); const first = {}; let mode;
  w.site.onNotice = async token => { const r = await w.site.ledger.notice(token, async () => w.keys.jwks()), c = decodeJwt(r.body).claims, sign = (claims, by = w.site.key, typ = "agent-revocation-ack+jwt") => ({ status: 200, body: signSync({ typ, alg: "ES256", kid: w.site.key.kid }, claims, by) }); first.body ??= r.body;
    return { 202: { status: 202 }, empty: { status: 200, body: "" }, replayed: { status: 200, body: first.body }, forged: sign(c, newKey()), typ: sign(c, undefined, "JWT"), sub: sign({ ...c, sub: "x" }), connection: sign({ ...c, connection: "x" }), old: sign({ ...c, iat: c.iat - 3600 }), partial: sign({ ...c, actions: [] }), more: sign({ ...c, actions: [...c.actions, { approval_id: "x", status: "stopped" }] }), rosy: sign({ ...c, status: "stopped" }), word: sign({ ...c, status: "done" }) }[mode] ?? r; };
  const modes = ["202", "empty", "replayed", "forged", "typ", "sub", "connection", "old", "partial", "more", "rosy", "word"]; mode = "202"; await w.end();
  for (mode of modes) { await w.tick(HOUR); const e = await w.ended(); assert.deepEqual([e.state, e.trying], ["telling", true], mode); } assert.equal(w.site.notices.length, modes.length + 1);
  assert.equal(new Set(w.site.notices.map(n => decodeJwt(n).claims.jti)).size, modes.length + 1); assert.equal(new Set(w.site.notices.map(n => decodeJwt(n).claims.events[REVOKED].revocation_id)).size, 1); mode = "good"; await w.tick(HOUR); assert.equal((await w.ended()).state, "already_executed");
});

test("0003: a notice that is forged, altered, stale, used or for somebody else ends nothing", async () => {
  const w = world(), { claims } = await w.connect(), ring = w.keys, notice = async (change = {}, event = {}, { by = ring, typ = "secevent+jwt" } = {}) => signJwt(by.current(), typ, { iss: ISSUER, aud: CLIENT, sub: claims.sub, iat: Math.floor(w.now() / 1000), jti: random(), events: { [REVOKED]: { connection: claims.agent_connection, revocation_id: "r", revoked_at: 1, approvals: [], ...event } }, ...change });
  const send = async token => { const r = await w.site.ledger.notice(token, async () => ring.jwks()); return r.status === 200 ? "ok" : JSON.parse(r.body).err; }, stranger = createKeyRing({ keys: [newKey()] }), good = await notice(), tampered = good.split("."); tampered[1] = Buffer.from(JSON.stringify({ ...decodeJwt(good).claims, jti: "x" })).toString("base64url");
  for (const [why, token] of [["authentication_failed", await notice({}, {}, { by: stranger })], ["authentication_failed", tampered.join(".")], ["invalid_audience", await notice({ aud: "https://other.example/c" })], ["access_denied", await notice({ sub: "x" })], ["access_denied", await notice({ iss: "https://other.example" })], ["access_denied", await notice({}, { connection: "x" })],
    ["invalid_request", await notice({ iat: Math.floor(w.now() / 1000) - 200 })], ["invalid_request", await notice({ jti: undefined })], ["invalid_request", await notice({}, {}, { typ: "agent-call+jwt" })], ["invalid_request", await notice({}, { approvals: ["a", "a"] })], ["invalid_request", await notice({ events: {} })], ["invalid_request", "x"]]) assert.equal(await send(token), why);
  assert.ok(w.site.ledger.connectionOf(ISSUER, claims.sub)); assert.equal((await w.site.ledger.notice(good, async () => { throw new Error("no keys"); })).status, 503);
  assert.equal(await send(good), "ok"); assert.equal(await send(good), "invalid_request", "the same one again"); assert.equal(await send(await notice()), "ok", "a new one about the same end"); assert.equal(w.site.ledger.connectionOf(ISSUER, claims.sub), undefined);
});

test("0003: a late notice about an earlier connection leaves the new one alone, and a site that disconnects is not told", async () => {
  const w = world(); await w.connect(); w.site.down = true; await w.end(); w.site.down = false; w.site.notices.length = 0; const late = await w.connect(); // reconnected before the notice arrived
  await w.tick(HOUR); assert.ok(w.site.notices.length >= 1); assert.equal((await w.ended()).state, "stopped"); assert.ok(w.site.ledger.connectionOf(ISSUER, late.claims.sub)); assert.match((await w.approve()).html, /Done\./);
  const n = w.site.notices.length, t = Math.floor(w.now() / 1000), client_assertion = signSync({ typ: "client-authentication+jwt", alg: "ES256", kid: w.site.key.kid }, { iss: CLIENT, sub: CLIENT, aud: ISSUER, jti: randomUUID(), iat: t, exp: t + 60 }, w.site.key);
  assert.equal((await w.go("/revoke", { form: { client_id: CLIENT, token: late.refresh_token, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion } })).status, 200); await w.tick(HOUR); assert.equal((await w.provider.connections.list("a")).length, 0); assert.equal(w.site.notices.length, n);
});

test("0003: a stop between writing the notice and the end, an erased person, and a provider without actions", async () => {
  const w = world(), { claims } = await w.connect(), [c] = await w.provider.connections.list("a"), held = (await w.store.get("connection", c.id)).value;
  // Written down, and then the process stopped before the end: nothing ended, so nobody is told.
  const id = "lost"; await w.store.create("revocation", id, { ownerId: "a", connection: c.id, state: "telling", actions: [], endedAt: w.now() }, { group: "a" }); await w.store.create("notice", id, { id, connection: c.id, grantId: held.grantId, clientId: CLIENT, sub: held.sub, ref: held.ref, ownerId: "a", endedAt: w.now(), attempt: 1 }, { at: w.now() });
  await w.tick(); assert.equal(w.site.notices.length, 0); assert.deepEqual(await w.provider.connections.ended("a"), []); assert.equal((await w.provider.connections.list("a")).length, 1);
  // The process stopped right after the end: the notice was written before it.
  await w.store.create("notice", "kept", { id: "kept", connection: c.id, grantId: held.grantId, clientId: CLIENT, sub: held.sub, ref: held.ref, ownerId: "a", endedAt: w.now(), attempt: 1 }, { at: w.now() + 1 }); const v = await w.store.get("connection", c.id); await w.store.replace("connection", c.id, v.version, { ...v.value, endedAt: w.now() }, { group: "a" }); await w.tick(SECOND); assert.equal(w.site.notices.length, 1); assert.equal(w.site.ledger.connectionOf(ISSUER, claims.sub), undefined);
  const gone = world(); await gone.connect(); gone.site.down = true; await gone.provider.eraseOwner("a"); await until("the notice was tried", () => gone.errors.includes("down")); gone.site.down = false; await gone.tick(HOUR); assert.equal(gone.site.notices.length >= 1, true, "the site is still told"); assert.deepEqual(await gone.provider.connections.ended("a"), []); assert.deepEqual(await gone.store.list("revocation", "a"), []);
  const inbox = world({ inboxOnly: true, offers: { agent_revocation_url: `${SITE}/agent/revoked` } }); assert.equal(inbox.provider.metadata().agent_approval_proofs_supported, undefined); await inbox.connect(); await inbox.end(); assert.equal((await inbox.ended()).state, "stopped");
});

test("0002, 0003 and 0009 share one address: each kind goes there only if the site lists it, and the address 0003 had before still works", async () => {
  const REVOKED = "urn:agent-handle:event:connection-revoked", STANDING = "urn:agent-handle:event:standing-permission-terminated", TASK = "urn:agent-handle:event:task-updated", one = `${SITE}/agent/events`, old = `${SITE}/agent/revoked`;
  const urls = async (offers, methods) => { const w = world({ offers: { agent_approval_proof: undefined, ...offers, ...(methods ? { token_endpoint_auth_methods_supported: methods } : {}) } }), { createSites } = await import("../src/sites.mjs");
    const s = await createSites({ store: createMemoryStore(), now: Date.now, limit: async () => true, onError() {}, issuer: ISSUER, registrableDomain: h => h, blocked: () => false, fetch: async () => ({ status: 200, headers: new Headers({ "content-type": "application/json" }), json: { client_id: CLIENT, redirect_uris: [`${SITE}/back`], id_token_signed_response_alg: "ES256", jwks_uri: `${SITE}/jwks.json`, token_endpoint_auth_methods_supported: ["private_key_jwt"], ...w.site.offers } }) }).site(CLIENT); return [s.revocationUrl, s.bellUrl]; };
  const none = undefined;
  for (const [offers, expected] of [
    [{ agent_events_url: one, agent_events_accepted: [REVOKED, TASK, STANDING] }, [one, one]], [{ agent_events_url: one, agent_events_accepted: [TASK] }, [none, one]], [{ agent_events_url: one, agent_events_accepted: [REVOKED] }, [one, none]],
    [{ agent_events_url: one }, [none, none]], [{ agent_events_url: one, agent_events_accepted: [] }, [none, none]], [{ agent_events_url: one, agent_events_accepted: ["urn:x", 7, null] }, [none, none]], [{ agent_events_url: one, agent_events_accepted: null }, [none, none]],
    [{ agent_revocation_url: old }, [old, none]], [{ agent_events_url: one, agent_events_accepted: [REVOKED], agent_revocation_url: old }, [one, none]], [{ agent_events_url: one, agent_events_accepted: [TASK], agent_revocation_url: old }, [old, one]],
    [{ agent_events_accepted: [REVOKED, TASK] }, [none, none]], [{ agent_bell_url: one }, [none, none]],
    ...["https://evil.example/x", "http://shop.example/x", "https://me@shop.example/x", `${one}?a=1`, `${one}#`, "/agent/events", 7, null, [one]].map(bad => [{ agent_events_url: bad, agent_events_accepted: [REVOKED, TASK] }, [none, none]]) ]) assert.deepEqual(await urls(offers), expected, JSON.stringify(offers));
  assert.deepEqual(await urls({ agent_events_url: one, agent_events_accepted: [REVOKED, TASK] }, ["none"]), [none, one], "a site without a key cannot sign the acknowledgement");
  for (const [version, offers, at] of [["0.1", { agent_events_url: one, agent_events_accepted: [REVOKED], agent_revocation_url: old }, "/agent/events"], ["0.2", { agent_events_url: one, agent_events_accepted: [REVOKED] }, "/agent/events"], ["0.2", { agent_revocation_url: old }, "/agent/revoked"]]) {
    const w = world({ version, offers }), { claims } = await w.connect(); assert.equal(typeof claims.agent_connection, "string"); await w.end(); assert.deepEqual(w.site.at, [at]); assert.equal((await w.ended()).state, "stopped");
  }
  const w = world({ offers: { agent_events_url: one } }), { claims } = await w.connect(); assert.equal(claims.agent_connection, undefined); await w.end(); await w.tick(HOUR); assert.deepEqual(w.site.at, []); assert.equal((await w.ended()).state, "not_told");
});

test("0001, 0003 and 0004 work the same under 0.1 and under 0.2: they relax no rule of v0.1", async () => {
  for (const version of ["0.1", "0.2"]) {
    const w = world({ version }), { claims } = await w.connect(); assert.equal((await w.provider.connections.list("a")).length, 1); assert.ok(claims.agent_approval_key && claims.agent_connection, version);
    const { id } = await w.approve(), { receipt } = await w.proposal(id); assert.equal(receipt.state, "valid", version); assert.equal(w.site.runs, 1); await w.end(); assert.equal((await w.ended()).state, "already_executed", version);
  }
});

test("readAck refuses statuses that contradict each other", async () => {
  const key = newKey(), t = Math.floor(Date.now() / 1000), about = { clientId: "c", issuer: "i", sub: "s", connection: "g", revocationId: "r", notice: "n", asked: ["1", "2"] };
  const ack = (status, ...list) => ackOf({}, status, ...list), ackOf = (more, status, ...list) => () => readAck(signSync({ typ: "agent-revocation-ack+jwt", alg: "ES256", kid: key.kid }, { iss: "c", aud: "i", sub: "s", iat: t, connection: "g", revocation_id: "r", notice: "n", status, actions: list.map((s, i) => ({ approval_id: String(i + 1), status: s })), ...more }, key), [publicPart(key)], about, Date.now());
  for (const good of [ack("stopped", "stopped", "stopped"), ack("already_executed", "stopped", "already_executed"), ack("received", "stopped", "stopped"), ack("received", "received", "already_executed")]) assert.doesNotThrow(good);
  for (const bad of [ack("stopped", "stopped", "received"), ack("stopped", "stopped", "already_executed"), ack("already_executed", "stopped", "stopped"), ack("already_executed", "received", "already_executed"), ack("stopped", "stopped"), ack("stopped", "stopped", "stopped", "stopped"), ackOf({ notice: "another" }, "stopped", "stopped", "stopped"), ackOf({ revocation_id: "x" }, "stopped", "stopped", "stopped")]) assert.throws(bad);
});

test("the examples in the proposals fit the schemas", () => {
  const example = (file, n) => JSON.parse([...readFileSync(new URL(`../../proposals/${file}.md`, import.meta.url), "utf8").matchAll(/```json\n([\s\S]*?)```/g)][n][1]), jwt = (typ, claims) => ({ header: { typ, alg: "ES256", kid: "k" }, claims });
  fits("revocation-notice", jwt("secevent+jwt", example("0003-revocation-acknowledgement", 0))); fits("revocation-ack", jwt("agent-revocation-ack+jwt", example("0003-revocation-acknowledgement", 1))); fits("execution-receipt", jwt("agent-receipt+jwt", example("0004-execution-receipts", 0))); fits("task-updated", jwt("secevent+jwt", example("0009-doorbell", 0)));
  fits("playbook", example("0007-site-playbook", 0)); fits("site-move", example("0007-site-playbook", 1).params.message.metadata.agent_move); fits("lent-datum", example("0007-site-playbook", 2).metadata.agent_lent_datum);
});

test("0004: a receipt nested too deeply does not hold, and the owner's page still opens", async () => {
  const nest = n => { let v = "x"; for (let i = 1; i < n; i++) v = [v]; return `{"to":${JSON.stringify(v)}}`; }; // n levels with the object
  for (const [n, state] of [[32, "differs"], [33, "invalid"], [4000, "invalid"], [12_000, "invalid"]]) {
    const w = world(); await w.connect(); w.site.after = r => { const c = decodeJwt(r._meta[RECEIPT]).claims; c.executed.arguments = "HERE"; const text = JSON.stringify(c).replace('"HERE"', n > 1000 ? `{"to":${"[".repeat(n - 1)}"x"${"]".repeat(n - 1)}}` : nest(n));
      r._meta[RECEIPT] = signSync({ typ: "agent-receipt+jwt", alg: "ES256", kid: w.site.key.kid }, Buffer.from(text), w.site.key); return r; };
    const { id, html } = await w.approve(), { receipt } = await w.proposal(id); assert.deepEqual([receipt.state, receipt.why], [state, state === "invalid" ? "form" : undefined], String(n));
    assert.match(html, state === "invalid" ? /Do not rely on it/ : /is not what you approved/); assert.equal((await w.go(`/connections/proposals/${id}`)).status, 200);
    assert.match(JSON.parse((await w.go(`/connections/proposals/${id}/record`)).html).note, state === "invalid" ? /does not hold for this action/ : /own statement/);
  }
});

test("the record claims a signature only when there is one", async () => {
  const w = world({ offers: { agent_execution_receipts: ["execution-1"] } }); await w.connect(); const { id } = await w.approve(), waiting = await w.propose(), read = async i => JSON.parse((await w.go(`/connections/proposals/${i}/record`)).html);
  const r = await read(id); assert.equal(r.approved.evidence, "provider_statement"); assert.match(r.note, /holds no signature of the owner/); assert.doesNotMatch(r.note, /passkey/); assert.match(r.note, /receipt is the site's own statement/);
  assert.equal((await read(waiting.id)).note, "Nothing was approved.");
});

test("0003: with more than 50 actions the notice asks about the latest 50, and the owner is told", async () => {
  for (const n of [50, 51]) {
    const w = world(); await w.connect(); w.site.act = async () => ({ result: { isError: true, content: [] } }); for (let i = 0; i < n; i++) await w.approve(); await w.end();
    const e = await w.ended(); assert.deepEqual([e.state, e.actions.length], ["stopped", 50]); assert.equal(decodeJwt(w.site.notices[0]).claims.events[REVOKED].approvals.length, 50);
    assert.match(e.say, /none of the actions it was asked about had run/); assert.equal(/latest 50 actions only/.test(e.say), n === 51);
  }
});

test("0004: the published receipt cases give the expected results", () => {
  const v = JSON.parse(readFileSync(new URL("../../drafts/v0.2/vectors/receipt-cases.json", import.meta.url))), k = v.provider_knows;
  const CHECK = { form: 1, signature: 1, parties: 2, approval: 2, time: 3, request: 4, evidence: 5 };
  for (const { id, receipt, expected } of v.cases) {
    const r = readReceipt(receipt, v.site_keys, { clientId: k.iss_expected, issuer: k.aud_expected, sub: k.sub, approvalId: k.approval_id, approvedAt: k.approved_at * 1000, bodies: k.request_bodies.map(b => sha256(b)), tool: k.tool, args: k.arguments, statement: k.statement_b64url, outcome: "sent" }, k.now * 1000);
    assert.deepEqual(r.state === "invalid" ? { holds: false, failed_check: CHECK[r.why] } : { holds: true, same_tool_and_arguments: r.state === "valid", recipients_not_approved: r.recipients.filter(x => !x.approved).map(x => x.value), agrees_with_answer: !r.conflict }, expected, id);
  }
});
