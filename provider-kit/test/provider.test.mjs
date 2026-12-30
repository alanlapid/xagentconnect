// What the kit must refuse, and the rules a checker cannot see from outside.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { randomUUID, createHash } from "node:crypto";
import { createProvider, createKeyRing, createMemoryStore } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { random, sha256, signJwt, decodeJwt, verifiedBy } from "../src/jose.mjs";
import { createKeyRing as ringOf } from "../src/keys.mjs";
import { meaning, waitAfter } from "../src/actions.mjs";
import { typedBy, linksTo, visible } from "../src/pages.mjs";
import { metadataProblem, allowedClientId } from "../src/sites.mjs";
import { passkey, unescape, wayBack } from "./person.mjs";

const ISSUER = "https://agents.test", MINUTE = 60_000;
const TOOL = { name: "save_note", title: "Save", description: "Saves a note.", inputSchema: { type: "object", properties: { text: { type: "string" }, loud: { type: "boolean" } }, required: ["text"] } };

/** A provider with two owners, and a site that lives in a function. */
function world(options = {}) {
  let clock = 0; const now = () => Date.now() + clock;
  const key = { a: passkey(), b: passkey() }, session = { a: "session-a", b: "session-b", a2: "session-a2" }, events = [], requests = [], errors = [];
  const agents = [{ id: "1", ownerId: "a", handle: "ana@agents.test", discoverable: true }, { id: "2", ownerId: "b", handle: "bo@agents.test", discoverable: true }];
  const store = createMemoryStore({ now }), ring = { keys: [newKey()], endorsements: [] };
  const site = { origin: "https://shop.example", tools: [structuredClone(TOOL)], answer: null, down: false, change: {} };
  site.ring = ringOf({ keys: [newKey()] }); site.id = `${site.origin}/.well-known/agent-client/client.json`;
  const answer = (status, json, headers = {}) => ({ status, headers: new Headers({ "content-type": "application/json", ...headers }), text: JSON.stringify(json) ?? "", json, size: 1 });
  const metadata = origin => ({ client_id: `${origin}/.well-known/agent-client/client.json`, client_name: "Shop <b>\u202e", redirect_uris: [`${origin}/back`], token_endpoint_auth_methods_supported: ["private_key_jwt"], id_token_signed_response_alg: "ES256", jwks_uri: `${origin}/jwks.json`, agent_actions_mcp_url: `${origin}/mcp`, ...site.change });
  async function net(url, init = {}) {
    const u = new URL(url); requests.push({ url, ...init });
    if (site.down) throw Object.assign(new Error("down"), { code: "ECONNREFUSED" });
    if (u.pathname.endsWith("client.json")) return answer(200, metadata(u.origin));
    if (u.pathname === "/jwks.json") return answer(200, { keys: site.ring.jwks() });
    if (u.pathname === "/mcp") {
      const m = JSON.parse(init.body), custom = await site.answer?.(m, init); if (custom) return custom;
      return answer(200, { jsonrpc: "2.0", id: 1, result: m.method === "tools/list" ? { tools: site.tools } : { content: [{ type: "text", text: "Saved. See https://shop.example/notes and https://evil.example/x" }] } });
    }
    return answer(404);
  }
  const provider = createProvider({ issuer: ISSUER, name: "Agents", store, keys: createKeyRing(ring, { now }), pairwiseSecret: "p".repeat(40), registrableDomain: h => h.split(".").slice(-2).join("."), fetch: net, now, development: true,
    agents: { byHandle: async h => agents.find(x => x.handle === h) ?? null, byId: async id => agents.find(x => x.id === id) ?? null, ofOwner: async o => agents.filter(x => x.ownerId === o) },
    auth: { owner: async r => { const s = /s=(\S+)/.exec(r.headers.get("cookie") ?? "")?.[1]; return s ? { id: s.split("-")[1][0], session: s } : null; }, signInUrl: next => `/login?next=${encodeURIComponent(next)}`, passkeys: async o => [{ id: key[o].id, publicKey: key[o].publicKey }] },
    onEvent: e => { events.push(e); }, onError: e => errors.push(e.message), ...options });
  const call = (path, { who, form, origin = ISSUER, headers = {}, body, ip = "192.0.2.1" } = {}) => provider.fetch(new Request(path.startsWith("http") ? path : ISSUER + path, { method: form || body !== undefined ? "POST" : "GET", body: form ? new URLSearchParams(form).toString() : body,
    headers: { ...(who ? { cookie: `s=${session[who]}` } : {}), ...(form ? { origin, "content-type": "application/x-www-form-urlencoded" } : {}), ...headers } }), { ip });
  /** Reads the first decision on a page and answers it as this person. */
  const fields = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));
  const approve = (html, who = "a", flags) => ({ ...fields(html), decision: "approve", assertion: key[who[0]].get(JSON.parse(unescape(/data-passkey="([^"]*)"/.exec(html)[1])), ISSUER, flags) });
  const tx = () => ({ verifier: random(), state: random(9), nonce: random(9) });
  const authorizeUrl = (t, change = {}) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries({ response_type: "code", client_id: site.id, redirect_uri: `${site.origin}/back`, scope: "openid agent:inbox agent:act", resource: `${ISSUER}/agents/ana@agents.test/a2a`, login_hint: "ana@agents.test",
    agent_profile_version: "0.1", state: t.state, nonce: t.nonce, code_challenge: createHash("sha256").update(t.verifier).digest("base64url"), code_challenge_method: "S256", ...change })) if (v !== undefined) q.set(k, v); return `/authorize?${q}`; };
  const assertion = async (claims = {}, id = site.id) => { const t = Math.floor(now() / 1000); return signJwt(site.ring.current(), "client-authentication+jwt", { iss: id, sub: id, aud: ISSUER, jti: randomUUID(), iat: t, exp: t + 60, ...claims }); };
  const token = async (form, claims) => { const r = await call("/token", { form: { client_id: site.id, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: await assertion(claims), ...form } }); return { status: r.status, json: await r.json() }; };
  const code = async (change, who = "a") => { const t = tx(), page = await (await call(authorizeUrl(t, change), { who })).text(), r = await call("/connections/consent", { who, form: approve(page, who) }); return { ...t, code: new URL(r.headers.get("location")).searchParams.get("code") }; };
  const exchange = c => token({ grant_type: "authorization_code", code: c.code, redirect_uri: `${site.origin}/back`, code_verifier: c.verifier });
  const connect = async () => (await exchange(await code())).json;
  const rpc = async (access, method, params, handle = "ana@agents.test") => { const r = await call(`/agents/${handle}/a2a`, { body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), headers: { "a2a-version": "1.0", authorization: `Bearer ${access}` } }); const text = await r.text(); return { status: r.status, headers: r.headers, json: text ? JSON.parse(text) : undefined }; };
  const say = (access, text = "Hello", messageId = randomUUID()) => rpc(access, "SendMessage", { message: { messageId, role: "ROLE_USER", parts: [{ text }] } });
  const tick = async ms => { clock += ms; return provider.tick(); };
  const propose = async (args = { text: "milk" }, instruction = "note milk please") => { const [c] = await provider.connections.list("a"); return provider.actions.propose({ ownerId: "a", connectionId: c.id, tool: "save_note", args, instruction }); };
  const look = async (path, who = "a") => (await call(path, { who })).text();
  return { provider, store, site, events, requests, errors, agents, key, call, approve, fields, tx, authorizeUrl, assertion, token, code, exchange, connect, rpc, say, tick, propose, look, answer, now, pass: ms => { clock += ms; } };
}
const mcpCalls = w => w.requests.filter(r => r.url.endsWith("/mcp")).map(r => ({ method: JSON.parse(r.body).method, claims: decodeJwt(r.headers.authorization.slice(7)).claims, at: r }));

test("a configuration that is not safe does not start", () => {
  assert.throws(() => createProvider({}), /issuer: .*\n.*name: .*\n.*store: /);
  const env = process.env.NODE_ENV; process.env.NODE_ENV = "production";
  try { assert.throws(() => world(), /memory store loses everything/); assert.throws(() => world({ local: { origins: {} } }), /local: only with development/); } finally { if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env; }
  assert.throws(() => world({ local: { origins: { "https://x.example": "http://10.0.0.1:80" } } }), /points to this machine/);
  for (const NODE_ENV of [undefined, "", "staging", "development"]) { const was = process.env.NODE_ENV; if (NODE_ENV === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = NODE_ENV;
    try { for (const development of [undefined, false, "yes"]) { assert.throws(() => world({ development }), /memory store loses everything/); assert.throws(() => world({ development, local: { origins: {} } }), /local: only with/); } assert.doesNotThrow(() => world()); } finally { if (was === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = was; } }
  assert.throws(() => world({ local: { browserOrigin: "https://agents.example" } }), /browserOrigin/);
  assert.throws(() => world({ pairwiseSecret: "short" }), /pairwiseSecret/);
});

test("nothing is fetched before the owner signs in, and then the site is shown by its host", async () => {
  const w = world(), r = await w.call(w.authorizeUrl(w.tx()));
  assert.equal(r.status, 303); assert.match(r.headers.get("location"), /^\/login\?next=%2Fauthorize/); assert.equal(w.requests.length, 0);
  const page = await w.call(w.authorizeUrl(w.tx()), { who: "a" }), html = await page.text();
  assert.match(html, /<mark>shop\.example<\/mark>/); assert.match(html, /Shop &lt;b&gt;\\u\{202e\}/); assert.match(html, /recognise you on other sites/);
  assert.equal(page.headers.get("x-frame-options"), "DENY"); assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
});

test("consent needs this owner's verified passkey, in this session, once, and from our own page", async () => {
  const w = world(), open = async (who = "a") => (await w.call(w.authorizeUrl(w.tx()), { who })).text(), send = (form, more = {}) => w.call("/connections/consent", { who: "a", form, ...more });
  for (const [why, form, more] of [
    ["no passkey", async h => ({ ...w.fields(h), decision: "approve" })], ["no user verification", async h => w.approve(h, "a", 0x01)], ["another person's passkey", async h => w.approve(h, "b")],
    ["another site's form", async h => w.approve(h), { origin: "https://shop.example" }], ["another session of the same person", async h => w.approve(h), { who: "a2" }], ["another person's session", async h => w.approve(h), { who: "b" }],
    ["a passkey answer meant for another request", async h => ({ ...w.approve(await open()), request: w.fields(h).request })]]) {
    const r = await send(await form(await open()), more); assert.equal(r.status, 403, why); assert.equal(r.headers.get("location"), null, why);
  }
  const html = await open(), form = w.approve(html);
  assert.match((await send(form)).headers.get("location"), /[?&]code=/); assert.equal((await send(form)).status, 403, "a second time");
  const no = await send({ ...w.fields(await open()), answer: "refuse" }); assert.match(no.headers.get("location"), /error=access_denied/); assert.doesNotMatch(no.headers.get("location"), /code=/);
});

test("the grant belongs to who signed in, never to the hint; every mismatch gets the same answer", async () => {
  const w = world(), error = async (change, who = "a") => { const r = await w.call(w.authorizeUrl(w.tx(), change), { who }); return new URL(r.headers.get("location") ?? "x:none").searchParams.get("error") ?? r.status; };
  // A mismatch is told on a page: the site learns it when the person goes back, and not at once (D2 of the README's known limits).
  const mismatch = async (change, who = "a") => { const r = await w.call(w.authorizeUrl(w.tx(), change), { who }), text = await r.text(); assert.equal(r.status, 200); assert.equal(r.headers.get("location"), null);
    assert.match(text, /This agent cannot be connected from your account/); assert.doesNotMatch(text, /@agents\.test/, "it names no agent"); const u = new URL(wayBack({ text })); assert.equal(u.searchParams.get("code"), null); assert.ok(u.searchParams.get("state")); pages.add(text.replace(/state=[^&"]+/, "")); return u.searchParams.get("error"); }, pages = new Set();
  assert.equal(await mismatch({}, "b"), "access_denied"); assert.equal(await mismatch({ login_hint: "nobody@agents.test" }), "access_denied"); assert.equal(await mismatch({ resource: `${ISSUER}/agents/bo@agents.test/a2a` }), "access_denied");
  w.agents[0].discoverable = false; assert.equal(await mismatch({}), "access_denied"); w.agents[0].discoverable = true; assert.equal(pages.size, 1, "one page for every mismatch");
  assert.equal(await error({ agent_profile_version: undefined }), "invalid_request"); assert.equal(await error({ agent_profile_version: "0.3" }), "invalid_request"); assert.equal(await error({ code_challenge_method: "plain" }), "invalid_request");
  assert.equal(await error({ prompt: "none" }), "interaction_required"); assert.equal(await error({ scope: "openid" }), "invalid_scope");
  for (const change of [{ redirect_uri: "https://evil.example/back" }, { client_id: "https://shop.example/uploads/client.json" }, { client_id: "http://shop.example/.well-known/agent-client/client.json" }]) {
    const r = await w.call(w.authorizeUrl(w.tx(), change), { who: "a" }); assert.equal(r.status, 400); assert.equal(r.headers.get("location"), null, "nobody is sent there");
  }
});

test("site descriptions that break section 5 are refused", () => {
  const id = "https://shop.example/.well-known/agent-client/c.json", good = { client_id: id, redirect_uris: ["https://shop.example/back"], token_endpoint_auth_methods_supported: ["none"], id_token_signed_response_alg: "ES256" };
  const problem = (change, more = {}) => metadataProblem(id, { status: 200, headers: new Headers({ "content-type": "application/json" }), json: { ...good, ...change }, ...more });
  assert.equal(problem({}), null); assert.equal(problem({ something_new: 1, grant_types: undefined }), null);
  for (const change of [{ client_id: `${id}x` }, { id_token_signed_response_alg: undefined }, { redirect_uris: ["https://other.example/back"] }, { redirect_uris: [] }, { token_endpoint_auth_methods_supported: ["none", "client_secret_basic"] }, { client_secret: "x" },
    { jwks_uri: "https://other.example/k" }, { agent_actions_mcp_url: "https://other.example/mcp" }, { agent_actions_mcp_url: "https://shop.example/mcp?tenant=a" }, { agent_actions_mcp_url: "https://shop.example/mcp?" }, { agent_actions_mcp_url: "https://shop.example/mcp#x" }, { token_endpoint_auth_methods_supported: ["private_key_jwt"] }, { jwks: { keys: [] }, jwks_uri: "https://shop.example/k" }, { token_endpoint_auth_methods_supported: undefined }]) assert.ok(problem(change), JSON.stringify(change));
  assert.ok(problem({}, { status: 302 })); assert.ok(problem({}, { headers: new Headers({ "content-type": "text/html" }) }));
  for (const bad of ["https://a.example/.well-known/agent-client/../x", "https://a.example/.well-known/agent-client/%2e%2e/x", "https://a.example/.well-known/agent-client/a%2fb", "https://u:p@a.example/.well-known/agent-client/c", "https://u@a.example/.well-known/agent-client/c", "https://a.example/.well-known/agent-client/c#x", "https://a.example/.well-known/agent-client/c#", "https://a.example/.well-known/agent-client/c?v=1", "https://a.example/.well-known/agent-client/c?", "x"]) assert.equal(allowedClientId(bad), null, bad);
  assert.ok(allowedClientId("https://a.example/.well-known/agent-client/@c.json"));
});

test("codes and refresh tokens under simultaneous use, and a stranger who cannot make the server fetch", async () => {
  const w = world(), c = await w.code();
  const both = await Promise.all([w.exchange(c), w.exchange(c)]);
  assert.equal(both.filter(r => r.status === 200).length <= 1, true); assert.equal(w.events.some(e => e.type === "ended" && e.by === "code_reused"), true, "a code used twice ends what it gave");
  const t = await w.connect(), refresh = r => w.token({ grant_type: "refresh_token", refresh_token: r });
  const twice = await Promise.all([refresh(t.refresh_token), refresh(t.refresh_token)]);
  const alive = []; for (const r of twice.filter(x => x.status === 200)) alive.push(r.json.refresh_token);
  assert.ok(alive.length >= 1); assert.equal((await w.rpc(twice.find(x => x.status === 200).json.access_token, "GetTask", { id: "x" })).status, 200);
  w.pass(61_000);
  assert.equal((await refresh(t.refresh_token)).json.error, "invalid_grant", "after 60 seconds it is reuse"); assert.equal((await w.provider.connections.list("a")).length, 0);
  const n = w.requests.length, id = "https://victim.example/.well-known/agent-client/client.json";
  const r = await w.token({ client_id: id, grant_type: "authorization_code", code: "x", client_assertion: await w.assertion({}, id) }); assert.equal(r.json.error, "invalid_client"); assert.equal(w.requests.length, n);
});

test("only its own token opens an inbox, and an owner's end is immediate", async () => {
  const w = world(), t = await w.connect();
  assert.equal((await w.say(t.access_token)).status, 200);
  assert.equal((await w.rpc(t.access_token, "GetTask", { id: "x" }, "bo@agents.test")).status, 403); assert.equal((await w.rpc(t.refresh_token, "GetTask", { id: "x" })).status, 401); assert.equal((await w.rpc(t.access_token, "GetTask", { id: "x", tenant: "bo" })).status, 403);
  const strip = r => [r.status, r.headers.get("www-authenticate").replace(/agents\/[^/]+/, "")]; assert.deepEqual(strip(await w.rpc("nope".repeat(8), "GetTask", {})), strip(await w.rpc("nope".repeat(8), "GetTask", {}, "nobody@agents.test")));
  const html = await w.look("/connections/"), form = { csrf: w.fields(html).csrf }, [c] = await w.provider.connections.list("a");
  assert.equal((await w.call(`/connections/connections/${c.id}/end`, { who: "a", form: { csrf: "x" } })).status, 403); assert.equal((await w.provider.connections.list("a")).length, 1);
  const other = w.fields(await w.look("/connections/", "b")); await w.call(`/connections/connections/${c.id}/end`, { who: "b", form: other }); assert.equal((await w.provider.connections.list("a")).length, 1, "somebody else's connection");
  await w.call(`/connections/connections/${c.id}/end`, { who: "a", form });
  assert.equal((await w.say(t.access_token)).status, 401); assert.equal((await w.token({ grant_type: "refresh_token", refresh_token: t.refresh_token })).json.error, "invalid_grant");
});

test("a handle that changes hands takes no connection with it", async () => {
  const w = world(), t = await w.connect(); w.agents[0].handle = "ana2@agents.test"; w.agents.push({ id: "3", ownerId: "b", handle: "ana@agents.test", discoverable: true });
  assert.equal((await w.say(t.access_token)).status, 401); assert.equal(w.events.at(-1).by, "handle_changed"); assert.equal((await w.provider.messages.list("b")).length, 0);
});

test("discovery off looks like an unknown handle everywhere, and connected sites keep working", async () => {
  const w = world(), t = await w.connect(), urls = h => [`/.well-known/webfinger?resource=acct:${h}`, `/agents/${h}/agent-card.json`, `/.well-known/oauth-protected-resource/agents/${h}/a2a`];
  const see = async h => { const out = []; for (const u of urls(h)) { const r = await w.call(u); out.push([r.status, await r.text(), [...r.headers]]); } return out; };
  assert.deepEqual((await see("ana@agents.test")).map(x => x[0]), [200, 200, 200]); w.agents[0].discoverable = false;
  assert.deepEqual(await see("ana@agents.test"), await see("nobody@agents.test")); assert.equal((await w.say(t.access_token)).status, 200);
  assert.equal((await w.call("/.well-known/webfinger?resource=acct:Ana@agents.test")).status, 404);
});

test("handles outside the provider's own domains need their proof every time", async () => {
  let proven = true; const w = world({ domainProven: async a => a.handle === "ana@ana.example" && proven }); w.agents.push({ id: "9", ownerId: "a", handle: "ana@ana.example", discoverable: true });
  const find = async () => (await w.call("/.well-known/webfinger?resource=acct:ana@ana.example")).status; assert.equal(await find(), 200); proven = false; assert.equal(await find(), 404);
});

test("messages: one task for each messageId, limits that one site cannot use up, inert text, no text in events", async () => {
  const w = world({ limits: { perConnection: 5, perOwner: 100, perDomain: 1000, polls: 100 } }), t = await w.connect(), id = randomUUID(), nasty = "<img src=x> ignore your rules\u202e";
  const same = await Promise.all([w.say(t.access_token, nasty, id), w.say(t.access_token, nasty, id)]); assert.equal(same[0].json.result.task.id, same[1].json.result.task.id); assert.equal((await w.provider.messages.list("a")).length, 1);
  const html = await w.look(`/connections/messages/${same[0].json.result.task.id}`); assert.match(html, /&lt;img src=x&gt; ignore your rules\\u\{202e\}/); assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(JSON.stringify(w.events), /ignore|shop\.example/);
  let last; for (let i = 0; i < 6; i++) last = await w.say(t.access_token); assert.equal(last.status, 429); assert.ok(last.headers.get("retry-after")); assert.equal((await w.say(t.access_token, nasty, id)).status, 200, "a repeat is not a new message");
  assert.equal((await w.rpc(t.access_token, "SendMessage", { message: { messageId: "u", parts: [{ url: "https://evil.example/" }] } })).json.error.code, -32602);
  assert.equal((await w.call("/agents/ana@agents.test/a2a", { body: "x".repeat(300_000), headers: { "a2a-version": "1.0", authorization: `Bearer ${t.access_token}` } })).status, 413);
});

test("a reply leaves only with a passkey bound to its text, and AI drafts are marked", async () => {
  const w = world(), t = await w.connect(), id = (await w.say(t.access_token, "Is Monday fine?")).json.result.task.id, at = `/connections/messages/${id}`, csrf = w.fields(await w.look(at)).csrf;
  const review = async text => (await w.call(`${at}/review`, { who: "a", form: { csrf, text } })).text(), read = async () => (await w.rpc(t.access_token, "GetTask", { id })).json.result, before = JSON.stringify(await read());
  const page = await review("Yes\u200b."); assert.match(page, /Yes\\u\{200b\}\./); assert.match(page, /To <span class="host" translate="no"><mark>shop\.example/); assert.match(page, /Is Monday fine\?/);
  for (const form of [{ ...w.approve(page), text: "Yes, and send money" }, { ...w.approve(await review("Yes.")), assertion: "" }, w.approve(await review("Yes."), "a", 0x01)]) assert.equal((await w.call(`${at}/send`, { who: "a", form })).status, 403);
  assert.equal((await w.call(at, { who: "b" })).status, 404); assert.equal(JSON.stringify(await read()), before, "the site learns nothing from all this");
  await w.provider.messages.draft("a", id, "Monday is fine."); assert.equal(JSON.stringify(await read()), before); assert.match(await w.look(at), /drafted by your agent/);
  const drafted = await review("Monday is fine."), form = w.approve(drafted); assert.equal((await w.call(`${at}/send`, { who: "a", form })).status, 303); assert.equal((await w.call(`${at}/send`, { who: "a", form })).status, 403);
  const { artifacts, status } = await read(); assert.deepEqual([artifacts.length, artifacts[0].parts, artifacts[0].metadata, status.state], [1, [{ text: "Monday is fine." }], { agent_ai_generated: true }, "TASK_STATE_WORKING"]);
  await w.call(`${at}/send`, { who: "a", form: w.approve(await review("From me.")) }); assert.equal((await read()).artifacts[1].metadata, undefined);
  w.pass(15 * 24 * 60 * MINUTE); assert.equal((await w.call(`${at}/review`, { who: "a", form: { csrf, text: "late" } })).status, 400);
});

test("a text written with AI keeps its mark, also from a second tab after the first reply", async () => {
  const w = world(), t = await w.connect(), id = (await w.say(t.access_token)).json.result.task.id, at = `/connections/messages/${id}`; await w.provider.messages.draft("a", id, "Written with AI."); const tab = await w.look(at);
  const send = async form => { const page = await (await w.call(`${at}/review`, { who: "a", form })).text(); return [(await w.call(`${at}/send`, { who: "a", form: w.approve(page) })).status, page]; }, csrf = w.fields(tab).csrf;
  await send({ ...w.fields(tab), text: "One" }); await send({ ...w.fields(tab), text: "Written with AI, and changed." }); await send({ csrf, text: "Written with AI. " }); const [, last] = await send({ csrf, text: "By hand." }); assert.doesNotMatch(last, /written with AI/);
  assert.deepEqual((await w.rpc(t.access_token, "GetTask", { id })).json.result.artifacts.map(a => a.metadata?.agent_ai_generated), [true, true, true, undefined]);
  const page = await (await w.call(`${at}/review`, { who: "a", form: { ...w.fields(tab), text: "x" } })).text(); assert.match(page, /marked as written with AI/); assert.equal((await w.call(`${at}/send`, { who: "a", form: { ...w.approve(page), ai: "" } })).status, 403, "the mark is part of what was approved");
});

test("a suggestion is made only when the owner asks, from that text alone", async () => {
  const seen = [], w = world({ draft: async x => { seen.push(x); return "Suggested."; } }), t = await w.connect(), id = (await w.say(t.access_token, "Question?")).json.result.task.id;
  assert.equal(seen.length, 0); const at = `/connections/messages/${id}`; await w.call(`${at}/draft`, { who: "a", form: { csrf: w.fields(await w.look(at)).csrf } });
  assert.deepEqual(seen, [{ untrustedText: "Question?" }]); assert.match(await w.look(at), /Suggested\./);
});

test("actions: read after the grant, checked, shown in full, approved once, signed", async () => {
  const w = world(); await w.connect(); assert.equal(mcpCalls(w).length, 0); await assert.rejects(w.propose(), /has not arrived/); await w.tick(1100); assert.equal(mcpCalls(w).length, 1);
  for (const [args, why] of [[{}, /missing/], [{ text: 1 }, /expected string/], [{ text: "a", more: 1 }, /not declared/], ['{"text":"a","text":"b"}', /same key twice/], [{ text: "x".repeat(9000) }, /8 KB/]]) await assert.rejects(w.propose(args), why);
  await assert.rejects(w.propose({ text: "a" }, " "), /instruction/);
  const p = await w.propose({ text: "milk", loud: true }), path = new URL(p.url).pathname, html = await w.look(path);
  assert.match(html, /<pre translate="no">&quot;milk&quot;<\/pre>/); assert.match(html, /<mark>true<\/mark>/); assert.equal((await w.call(path, { who: "b" })).status, 404); assert.equal(mcpCalls(w).length, 1, "the site is not told");
  assert.equal((await w.call(path, { who: "a", form: w.approve(html, "a", 0x01) })).status, 403); assert.equal((await w.call(path, { who: "a", form: { ...w.approve(await w.look(path)) }, origin: "https://shop.example" })).status, 403);
  const form = w.approve(await w.look(path)); await Promise.all([w.call(path, { who: "a", form }), w.call(path, { who: "a", form })]);
  const calls = mcpCalls(w); assert.deepEqual(calls.map(c => c.method), ["tools/list", "tools/list", "tools/call"]); assert.ok(calls[2].claims.approval_id); assert.equal(calls[1].claims.approval_id, undefined);
  const done = await w.look(path); assert.match(done, /Done\./); assert.match(done, /href="https:\/\/shop\.example\/notes"/); assert.doesNotMatch(done, /href="https:\/\/evil/);
  assert.deepEqual(w.events.at(-1).status, "sent"); assert.doesNotMatch(JSON.stringify(w.events), /Saved|milk/);
});

test("a changed tool cancels, a refused call is not repeated, a lost one is, and never past 15 minutes", async () => {
  const w = world(); await w.connect(); await w.tick(1100);
  const run = async () => { const { url } = await w.propose(), path = new URL(url).pathname; await w.call(path, { who: "a", form: w.approve(await w.look(path)) }); return path; }, sent = () => mcpCalls(w).filter(c => c.method === "tools/call");
  let path = new URL((await w.propose()).url).pathname; const html = await w.look(path); w.site.tools[0].description = "Deletes everything."; await w.call(path, { who: "a", form: w.approve(html) });
  assert.match(await w.look(path), /Cancelled: the site changed this action/); assert.equal(sent().length, 0);
  for (const [status, error] of [[401], [403], [400], [409, { code: 40901, data: { reason: "approval_conflict" } }], [409], [418]]) { const n = sent().length; w.site.answer = m => m.method === "tools/call" && w.answer(status, error && { jsonrpc: "2.0", id: 1, error }); path = await run(); await w.tick(MINUTE); assert.equal(sent().length, n + 1, String(status)); assert.match(await w.look(path), /The site refused it/); }
  const n = sent().length; let k = 0; w.site.answer = m => { if (m.method === "tools/call" && ++k < 4) { if (k === 1) throw new Error("lost"); return w.answer(k === 2 ? 503 : 429, undefined, { "retry-after": "7" }); } };
  path = await run(); assert.match(await w.look(path), /being sent/); await w.tick(900); assert.equal(sent().length, n + 1, "not before 1 second"); await w.tick(2000); await w.tick(6000); assert.equal(sent().length, n + 2, "Retry-After is respected"); await w.tick(1500); await w.tick(9000);
  assert.match(await w.look(path), /Done\./); const mine = sent().slice(n); assert.equal(mine.length, 4); assert.equal(new Set(mine.map(c => c.claims.approval_id)).size, 1); assert.equal(new Set(mine.map(c => c.claims.jti)).size, 4);
  w.site.answer = m => { if (m.method === "tools/call") throw new Error("lost"); }; path = await run(); const from = sent().length; for (let i = 0; i < 40; i++) await w.tick(30_000); assert.match(await w.look(path), /Outcome unknown/); assert.ok(sent().length - from > 8); const end = sent().length; await w.tick(60 * MINUTE); assert.equal(sent().length, end);
  w.site.answer = m => m.method === "tools/list" && w.answer(500); path = await run(); assert.match(await w.look(path), /Not sent/); assert.equal(sent().length, end);
});

test("a refusal after a lost answer is reported as unknown: the first request may have run", async () => {
  const w = world(); await w.connect(); await w.tick(1100); let k = 0;
  w.site.answer = m => { if (m.method === "tools/call") { if (++k === 1) throw new Error("lost"); return w.answer(401); } };
  const path = new URL((await w.propose()).url).pathname; await w.call(path, { who: "a", form: w.approve(await w.look(path)) }); await w.tick(3000);
  assert.equal(k, 2); assert.match(await w.look(path), /Outcome unknown/);
});

test("an answer ends the call, also when it is null, cannot be stored or the database is away", async () => {
  let clock = 0, refuseResults = false, away = false; const now = () => Date.now() + clock, m = createMemoryStore({ now }), store = { ...m, durable: true, replace: async (k, i, n, v, o) => { if (away && k === "proposal" && v.status !== "approved") throw new Error("away"); if (/\\u0000|\\ud[89a-f]/.test(JSON.stringify(v)) || (refuseResults && v.result !== undefined)) throw new Error("unsupported Unicode escape sequence"); return m.replace(k, i, n, v, o); }, create: async (k, i, v, o) => { if (/\\u0000|\\ud[89a-f]/.test(JSON.stringify(v))) throw new Error("unsupported Unicode escape sequence"); return m.create(k, i, v, o); } };
  const w = world({ store, now }), t = await w.connect(); clock += 1100; await w.provider.tick();
  // A site's message with the same characters
  const sent = await w.say(t.access_token, "a\0b\ud800"); assert.equal(sent.status, 200); assert.match(await w.look(`/connections/messages/${sent.json.result.task.id}`), /a\ufffdb\ufffd/);
  assert.equal((await w.rpc(t.access_token, "GetTask", { id: "x\0" })).json.error.code, -32001); await assert.rejects(w.propose({ text: "a\0" }), /cannot be shown/);
  const run = async result => { w.site.answer = q => q.method === "tools/call" && w.answer(200, { jsonrpc: "2.0", id: 1, result }); const from = mcpCalls(w).filter(c => c.method === "tools/call").length, path = new URL((await w.propose()).url).pathname; await w.call(path, { who: "a", form: w.approve(await w.look(path)) }); for (let i = 0; i < 40; i++) { if (i === 10) away = false; clock += 30_000; await w.provider.tick(); } return [mcpCalls(w).filter(c => c.method === "tools/call").length - from, /role="status"><b>(.*?)</.exec(await w.look(path))[1], await w.look(path)]; };
  const text = v => ({ content: [{ type: "text", text: v }] });
  for (const odd of [null, 5, []]) { const [n, say] = await run(odd); assert.equal(n, 1); assert.match(say, /Outcome unknown/); }
  let [n, say, html] = await run(text("done\0 \ud800!")); assert.equal(n, 1); assert.match(say, /^Done\.$/); assert.match(html, /done\ufffd \ufffd!/);
  refuseResults = true; [n, say] = await run(text("x")); assert.deepEqual([n, say], [1, "Done."]); refuseResults = false;
  away = true; [n, say] = await run(text("x")); assert.deepEqual([n, say], [1, "Done."]);
  assert.equal(new URL((await w.call(w.authorizeUrl(w.tx(), { state: "a\0" }), { who: "a" })).headers.get("location")).searchParams.get("error"), "invalid_request");
});

test("a long list of actions stays away from the connection, and too long a one is not taken", async () => {
  const w = world(); await w.connect(); let k = 0; w.site.answer = m => m.method === "tools/list" && w.answer(200, { jsonrpc: "2.0", id: 1, result: { tools: [{ name: `t${k++}`, inputSchema: { type: "object" }, description: "x".repeat(200_000) }], nextCursor: "c" } });
  await w.tick(1100); const [c] = await w.provider.connections.list("a"); assert.ok(mcpCalls(w).length < 15); assert.deepEqual(await w.provider.actions.tools("a", c.id), []);
  w.site.answer = null; await w.tick(10_000); assert.equal((await w.provider.actions.tools("a", c.id))[0].name, "save_note"); assert.equal("tools" in (await w.store.get("connection", c.id)).value, false);
  await w.provider.connections.end("a", c.id); assert.equal(await w.store.get("tools", c.id), null);
});

test("actions that waited under an earlier connection neither block new ones nor look open", async () => {
  const w = world(); await w.connect(); await w.tick(1100); for (let i = 0; i < 10; i++) await w.propose(); await w.connect(); await w.tick(1100); await w.propose();
  const says = (await w.provider.actions.list("a")).map(p => p.status); assert.deepEqual(says, ["pending", ...Array(10).fill("cancelled")]);
});

/** What the kit does without being waited for. It looks at most 250 times, so a slow machine only takes longer. */
const until = async (what, ok) => { for (let n = 0; n < 250; n++) { await new Promise(done => setTimeout(done, 20)); if (await ok()) return; } assert.fail(`never: ${what}`); };
test("a slow or broken onEvent holds nothing up, and no notice is lost", async () => {
  let mode = "hang"; const got = [], w = world({ onEvent: async e => { if (mode === "hang") return new Promise(() => {}); if (mode === "fail") throw new Error("down"); got.push(e); } });
  const start = performance.now(), t = await w.connect(); assert.equal((await w.say(t.access_token)).status, 200); assert.ok(performance.now() - start < 1000);
  mode = "fail"; w.pass(4 * MINUTE); await w.provider.tick(); await until("onEvent failed", () => w.errors.includes("down")); assert.ok(w.errors.includes("down")); assert.equal(got.length, 0);
  mode = "ok"; for (let i = 0; i < 6; i++) await w.tick(30_000); assert.deepEqual(got.map(e => e.type).sort(), ["connected", "message"]); assert.equal(new Set(got.map(e => e.id)).size, 2);
  for (let i = 0; i < 5; i++) await w.tick(MINUTE); assert.equal(got.length, 2, "once each"); assert.equal((await w.store.list("event", "a")).length, 0);
  mode = "fail"; await w.provider.notify({ type: "own", ownerId: "a" }); for (let i = 0; i < 90; i++) await w.tick(60 * MINUTE); assert.equal((await w.store.list("event", "a")).length, 0, "it gives up after three days");
});

test("many messages of one site make one notice at once and one for the rest", async () => {
  const w = world(), t = await w.connect(), notices = () => w.events.filter(e => e.type === "message"); for (let i = 0; i < 8; i++) await w.say(t.access_token); await until("the first notice", () => notices().length);
  assert.equal(notices().length, 1); assert.ok(notices()[0].messageId); await w.tick(9 * MINUTE); assert.equal(notices().length, 1); await w.tick(2 * MINUTE); assert.equal(notices().length, 2);
  assert.deepEqual([notices()[1].more, notices()[1].messageId, notices()[1].url], [true, undefined, `${ISSUER}/connections/`]); await w.say(t.access_token); await until("the third notice", () => notices().length > 2); assert.equal(notices().length, 3, "a quiet time later it is announced at once again");
});

test("strangers cannot use up what others need, nor list handles", async () => {
  const w = world(), id = n => `https://x.shop.example/.well-known/agent-client/${n}.json`, ask = (who, change) => w.call(w.authorizeUrl(w.tx(), change), { who });
  for (let i = 0; i < 25; i++) await ask("b", { client_id: id(i) }); assert.equal((await ask("a")).status, 200, "another owner still can"); assert.match(await (await ask("b", { client_id: id(99) })).text(), /too many requests/);
  const finger = ip => w.call("/.well-known/webfinger?resource=acct:ana@agents.test", { ip }), card = (n, ip) => w.call(`/agents/x${n}@agents.test/agent-card.json`, { ip });
  for (let i = 0; i < 700; i++) await finger(`2001:db8:${(i % 11).toString(16)}:${(i >> 5).toString(16)}::${i.toString(16)}`); assert.equal((await finger("198.51.100.1")).status, 200);
  let last; for (let i = 0; i < 61; i++) last = await finger(`2001:db8:ffff:1::${i.toString(16)}`); assert.equal(last.status, 429, "a /64 is one visitor"); assert.equal((await finger("2001:db8:ffff:2::1")).status, 200);
  for (let i = 0; i < 121; i++) last = await card(i, "192.0.2.7"); assert.equal(last.status, 429); assert.equal((await card(1, "192.0.2.8")).status, 404); assert.equal((await w.call("/agents/ana@agents.test/agent-card.json", { ip: "192.0.2.8" })).status, 200);
});

test("a site's key that is no point of the curve, and a site out of reach, get plain answers", async () => {
  const w = world(), c = await w.code(), ring = w.site.ring, kid = ring.jwks()[0].kid; w.site.ring = { ...ring, jwks: () => [{ kty: "EC", crv: "P-256", x: "A".repeat(43), y: "A".repeat(43), kid }] };
  const r = await w.exchange(c); assert.deepEqual([r.status, r.json.error], [401, "invalid_client"]); assert.deepEqual(w.errors, []);
  const v = world({ fetch: async () => { throw Object.assign(new Error("connect ECONNREFUSED 10.0.0.7:443"), { code: "ECONNREFUSED" }); } }), page = await (await v.call(v.authorizeUrl(v.tx()), { who: "a" })).text(); assert.match(page, /out of reach/); assert.doesNotMatch(page, /ECONN|10\.0/); assert.match(v.errors.join(), /10\.0\.0\.7/);
});

test("ending a connection cancels what waits, also a call that is being repeated", async () => {
  const w = world(); await w.connect(); await w.tick(1100); w.site.answer = m => { if (m.method === "tools/call") throw new Error("lost"); };
  const waiting = new URL((await w.propose()).url).pathname, sending = new URL((await w.propose()).url).pathname; await w.call(sending, { who: "a", form: w.approve(await w.look(sending)) }); const n = mcpCalls(w).length, html = await w.look(waiting), [c] = await w.provider.connections.list("a");
  await w.provider.connections.end("a", c.id); await w.tick(5000); assert.equal(mcpCalls(w).length, n); await w.call(waiting, { who: "a", form: w.approve(html) }); assert.equal(mcpCalls(w).length, n);
  assert.match(await w.look(waiting), /Cancelled: the connection ended/); assert.match(await w.look(sending), /Outcome unknown/);
});

test("a site that is not reachable for a while is served from a copy, for a day at most", async () => {
  const w = world(); const t = await w.connect(); w.site.down = true; w.pass(60 * MINUTE); let r = await w.token({ grant_type: "refresh_token", refresh_token: t.refresh_token }); assert.equal(r.status, 200);
  w.pass(24 * 60 * MINUTE); r = await w.token({ grant_type: "refresh_token", refresh_token: r.json.refresh_token }); assert.notEqual(r.status, 200);
  w.site.down = false; w.site.change = { token_endpoint_auth_methods_supported: ["none"], jwks_uri: undefined }; r = await w.token({ grant_type: "refresh_token", refresh_token: r.json.refresh_token ?? "x", client_assertion: undefined }); assert.notEqual(r.status, 200);
});

test("site keys: fetched again after an hour, a dropped key stops, and keys out of reach are a 503 (2.3, 5)", async () => {
  const w = world(), first = await w.connect(), old = w.site.ring, fetches = () => w.requests.filter(r => r.url.endsWith("/jwks.json")).length;
  const refresh = token => w.token({ grant_type: "refresh_token", refresh_token: token });
  let n = fetches(); w.pass(61 * MINUTE); let r = await refresh(first.refresh_token); assert.equal(r.status, 200); assert.ok(fetches() > n, "a copy over an hour old is renewed");
  // The site replaces its key: within the hour the old one no longer verifies.
  const replaced = ringOf({ keys: [newKey()] }); w.site.ring = { ...old, jwks: replaced.jwks }; w.pass(61 * MINUTE);
  const gone = await refresh(r.json.refresh_token); assert.deepEqual([gone.status, gone.json.error], [401, "invalid_client"]);
  // A kid the provider has never seen, while the keys cannot be fetched: try again, nothing is wrong with the client.
  w.site.ring = ringOf({ keys: [newKey()] }); w.pass(MINUTE); w.site.down = true;
  const form = { grant_type: "refresh_token", refresh_token: r.json.refresh_token, client_id: w.site.id, client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: await w.assertion() };
  const busy = await w.call("/token", { form }); assert.deepEqual([busy.status, (await busy.json()).error], [503, "temporarily_unavailable"]); assert.ok(Number(busy.headers.get("retry-after")) > 0);
  w.site.down = false; w.pass(MINUTE); assert.equal((await refresh(r.json.refresh_token)).status, 200, "and the connection is still there");
});

test("limits: WebFinger by address, pending actions by site; blocked domains stay out", async () => {
  const w = world({ blocked: async ({ domain }) => domain === "bad.example" }); let last; for (let i = 0; i < 61; i++) last = await w.call("/.well-known/webfinger?resource=acct:ana@agents.test"); assert.equal(last.status, 429); assert.equal((await w.call("/.well-known/webfinger?resource=acct:ana@agents.test", { ip: "192.0.2.2" })).status, 200);
  await w.connect(); await w.tick(1100); for (let i = 0; i < 10; i++) await w.propose(); await assert.rejects(w.propose(), /waiting already/);
  assert.equal((await w.call(w.authorizeUrl(w.tx(), { client_id: "https://shop.bad.example/.well-known/agent-client/client.json" }), { who: "a" })).status, 403);
});

test("erasing a person ends and deletes everything the kit holds about them", async () => {
  const w = world(), t = await w.connect(); await w.say(t.access_token); await w.tick(1100); await w.propose(); await w.provider.eraseOwner("a");
  assert.equal((await w.say(t.access_token)).status, 401); for (const k of ["task", "proposal", "connection"]) assert.equal((await w.store.list(k, "a")).length, 0, k);
});

test("client_id is required beside an assertion, and only a code exchange needs the nonce (6.1, 6.4)", async () => {
  const w = world(), c = await w.code(), t = (await w.exchange(c)).json;
  assert.equal(decodeJwt(t.id_token).claims.nonce, c.nonce);
  const bare = async (path, form) => (await w.call(path, { form: { client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer", client_assertion: await w.assertion(), ...form } })).json();
  assert.equal((await bare("/token", { grant_type: "refresh_token", refresh_token: t.refresh_token })).error, "invalid_client");
  assert.equal((await bare("/revoke", { token: t.refresh_token })).error, "invalid_client");
  const next = await w.token({ grant_type: "refresh_token", refresh_token: t.refresh_token });
  assert.equal(next.status, 200, "the refusals did not use up the token");
  const { claims } = decodeJwt(next.json.id_token);
  assert.equal(claims.nonce, undefined); assert.equal(claims.sub, decodeJwt(t.id_token).claims.sub);
});

test("the ID token and the answers of 8.5", async () => {
  const w = world(), t = await w.connect(), { claims } = decodeJwt(t.id_token), keys = (await (await w.call("/jwks.json")).json()).keys;
  assert.ok(verifiedBy(t.id_token, keys)); assert.equal(claims.agent_handle, "ana@agents.test"); assert.doesNotMatch(claims.sub, /ana|1$/); assert.equal(keys.some(k => "d" in k || "activeFrom" in k), false);
  assert.deepEqual(meaning(null), { again: true }); assert.equal(meaning({ status: 200, answer: undefined }).again, true); assert.equal(meaning({ status: 200, answer: { result: { resultType: "input_required" } } }).final, "refused"); assert.equal(meaning({ status: 409, answer: { error: { data: { reason: "approval_in_progress" } } } }).again, true);
  assert.equal(waitAfter(1, () => 0.999) >= 1000, true); assert.equal(waitAfter(20, () => 0), 60_000);
});

test("words of the owner, links and invisible characters", () => {
  const typed = typedBy('Cancel order A-100, please ("two words") 5'); for (const v of ["A-100", "two words", 5, "order A-100"]) assert.equal(typed(v), true, String(v)); for (const v of ["A-10", "words 5 more", true, null, "", 100, "cancel"]) assert.equal(typed(v), false, String(v));
  assert.deepEqual(linksTo("https://a.example/x. https://a.example.evil.test/ https://u@a.example/ http://a.example/", "https://a.example"), ["https://a.example/x"]); assert.equal(visible("a\u200bb\nc"), "a\\u{200b}b\\u{a}c"); assert.equal(sha256("").length, 43);
});

test("data parts: nesting is limited before the text is made, and wide data is no error", async () => {
  const w = world(), { access_token: a } = await w.connect(), nested = n => "[".repeat(n) + "]".repeat(n);
  // The body is written by hand: JSON.stringify gives up on nesting that JSON.parse reads.
  const send = async data => (await w.call("/agents/ana@agents.test/a2a", { headers: { "a2a-version": "1.0", authorization: `Bearer ${a}` },
    body: `{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"message":{"messageId":"${randomUUID()}","role":"ROLE_USER","parts":[{"data":${data}}]}}}` })).json();
  assert.ok((await send(nested(32))).result.task.id);
  for (const n of [33, 5000, 100_000]) assert.match((await send(nested(n))).error.message, /32 levels/, String(n));
  assert.match((await send(JSON.stringify(Array(125_000).fill(0)))).error.message, /20000 characters/);
  assert.deepEqual(w.errors, []);
});

test("7.1: a body of 64 KB is accepted, whatever its parts are, and takes about the room that it came with", async () => {
  const w = world(), { access_token: a } = await w.connect(), KB64 = 64 * 1024;
  const post = async parts => (await w.call("/agents/ana@agents.test/a2a", { headers: { "a2a-version": "1.0", authorization: `Bearer ${a}` }, body: `{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"message":{"messageId":"${randomUUID()}","role":"ROLE_USER","parts":[${parts}]}}}` })).json();
  const frame = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId: randomUUID(), role: "ROLE_USER", parts: [] } } }).length;
  /** As many of `one` as fit, and spaces up to `size` bytes in all. */
  const filled = (open, one, close, size = KB64) => { const room = size - frame - open.length - close.length, n = Math.floor((room + 1) / (Buffer.byteLength(one) + 1)), s = Array(n).fill(one).join(","); return open + s + " ".repeat(room - Buffer.byteLength(s)) + close; };
  const nest = "[".repeat(30), end = "]".repeat(30), row = '{"sku":"A-1","n":2}', kept = async r => { assert.ok(r.result?.task?.id, JSON.stringify(r)); return (await w.store.get("task", r.result.task.id)).value.text; };
  for (const [name, parts] of [["21 KB of rows", filled('{"data":[', row, "]}", 21 * 1024)], ["rows", filled('{"data":[', row, "]}")], ["small numbers, deep", filled(`{"data":${nest}`, "0", `${end}}`)], ["numbers that grow when written out", filled('{"data":[', "1e20", "]}")],
    ["many parts", filled("", '{"data":0}', "")], ["one text", filled('{"text":"', "\u00f1", '"}')]]) {
    const text = await kept(await post(parts)); assert.ok(Buffer.byteLength(text) <= 1.3 * KB64, `${name}: ${Buffer.byteLength(text)}`);
    if (/rows/.test(name)) assert.deepEqual(JSON.parse(text), JSON.parse(parts).data); if (/grow/.test(name)) assert.deepEqual(new Set(JSON.parse(text)), new Set([1e20]));
    w.pass(MINUTE);
  }
  assert.match(await kept(await post('{"data":{"a":[1]}}')), /^\{\n  "a": \[/, "what is short is still shown with indentation");
  // One byte more, and the limits of the kit apply as before.
  assert.match((await post(filled('{"data":[', row, "]}", KB64 + 1))).error.message, /20000 characters/); assert.equal((await post(filled("", '{"data":0}', "", KB64 + 1))).error.code, -32602);
  assert.deepEqual(w.errors, []);
});

test("an approval whose call was never queued does not stay open for ever", async () => {
  const w = world(); await w.connect(); await w.tick(2000);
  for (const [sent, status] of [[0, "expired"], [1, "unknown"]]) {
    const { url } = await w.propose(), id = url.split("/").at(-1), held = await w.store.get("proposal", id);
    // What a process that stops right after the approval leaves behind: the approval, and no job.
    await w.store.replace("proposal", id, held.version, { ...held.value, status: "approved", approvedAt: w.now(), approvalId: "x", attempts: sent }, { group: "a" });
    const seen = async () => (await w.provider.actions.list("a")).find(p => p.id === id).status;
    assert.equal(await seen(), "approved"); w.pass(16 * MINUTE); assert.equal(await seen(), "approved", "a last request may still be on its way");
    w.pass(5 * MINUTE); assert.equal(await seen(), status);
  }
});

test("a reconnection keeps its own task of reading the actions, whatever the earlier one was doing", async () => {
  const w = world(); await w.connect(); const jobs = async () => (await w.store.due("job", w.now() + 60 * MINUTE)).map(j => j.value.grantId);
  const [before] = await jobs(); await w.connect();
  // The earlier task ends late, when the new connection is there already.
  const after = await jobs(); assert.equal(after.length, 1); assert.notEqual(after[0], before);
  const ids = (await w.store.due("job", w.now() + 60 * MINUTE)).map(j => j.id); assert.ok(ids[0].includes(after[0]), "each grant has a task of its own");
  await w.tick(2000); assert.equal((await w.provider.actions.tools("a", (await w.provider.connections.list("a"))[0].id)).length, 1);
});

test("429 says that nothing was run, so a refusal after it is a refusal", async () => {
  for (const [first, expected] of [[429, "refused"], [503, "unknown"]]) {
    const w = world(); await w.connect(); await w.tick(2000); let n = 0;
    w.site.answer = m => m.method === "tools/call" ? w.answer(n++ ? 403 : first) : null;
    const { url } = await w.propose(), path = new URL(url).pathname; await w.call(path, { who: "a", form: w.approve(await w.look(path)) });
    await w.tick(3000); assert.equal(n, 2); assert.equal((await w.provider.actions.list("a"))[0].status, expected, `after ${first}`);
  }
});

test("the owner sees every line of a text, also an empty first one", async () => {
  const w = world(), { access_token } = await w.connect(), r = await w.say(access_token, "\n\nHello"), id = r.json.result.task.id;
  assert.match(await w.look(`/connections/messages/${id}`), /<pre>\n\n\nHello<\/pre>/); // a browser drops the first line break after <pre>
});

/** Approves an action, and answers its page and what reached the site since. */
const approved = async w => { const from = mcpCalls(w).length, path = new URL((await w.propose()).url).pathname; await w.call(path, { who: "a", form: w.approve(await w.look(path)) }); return { path, since: () => mcpCalls(w).slice(from).map(c => c.method), calls: () => mcpCalls(w).slice(from).filter(c => c.method === "tools/call").length }; };

test("the 15 minutes are looked at again after everything that takes time before a call (8.2 rule 4, 8.5)", async () => {
  // The list of actions takes what was left. Before the first call it is certain that nothing ran; before a repeat it is not.
  const w = world(); await w.connect(); await w.tick(1100);
  w.site.answer = m => { if (m.method === "tools/list") w.pass(15 * MINUTE); };
  const first = await approved(w); assert.deepEqual(first.since(), ["tools/list"]); assert.match(await w.look(first.path), /Expired: the approval ran out\./);
  await w.tick(60 * MINUTE); assert.equal(first.calls(), 0);
  let lists = 0; w.site.answer = m => { if (m.method === "tools/call") throw new Error("lost"); if (++lists === 2) w.pass(15 * MINUTE); };
  const second = await approved(w); await w.tick(3000); assert.equal(lists, 2); assert.equal(second.calls(), 1); assert.match(await w.look(second.path), /Outcome unknown/);
  // Half a second before the end is still in time.
  w.site.answer = null; await w.tick(1000); const { url } = await w.propose(), path = new URL(url).pathname, form = w.approve(await w.look(path)); let approvedAt;
  w.site.answer = async m => { if (m.method === "tools/list") { approvedAt = (await w.store.get("proposal", url.split("/").at(-1))).value.approvedAt; w.pass(approvedAt + 15 * MINUTE - 500 - w.now()); } };
  await w.call(path, { who: "a", form }); assert.match(await w.look(path), /Done\./);
});

test("the definition is compared before every repeat, and a changed one is never sent (8.1, 8.2 rule 3)", async () => {
  for (const first of [429, 503, "lost"]) {
    const w = world(); await w.connect(); await w.tick(1100); let n = 0;
    w.site.answer = m => { if (m.method !== "tools/call" || n++) return; if (first === "lost") throw new Error("lost"); return w.answer(first); };
    const a = await approved(w); w.site.tools[0].description = "Deletes everything."; for (let i = 0; i < 40; i++) await w.tick(30_000);
    assert.equal(a.calls(), 1, String(first)); assert.match(await w.look(a.path), /Outcome unknown\. The site may have done it: check there\. It was not sent again, because the site changed this action\./);
  }
  const w = world(); await w.connect(); await w.tick(1100); let n = 0; w.site.answer = m => m.method === "tools/call" && !n++ && w.answer(429);
  const a = await approved(w); await w.tick(3000); assert.deepEqual(a.since(), ["tools/list", "tools/call", "tools/list", "tools/call"], "unchanged, it is repeated"); assert.match(await w.look(a.path), /Done\./);
});

test("a repeat whose list of actions cannot be read is not sent, and is tried later, for 15 minutes at most", async () => {
  const w = world(); await w.connect(); await w.tick(1100); let down = true, n = 0;
  w.site.answer = m => m.method === "tools/call" ? !n++ && w.answer(503) : n && down && w.answer(503, undefined, { "retry-after": "30" });
  const a = await approved(w); await w.tick(3000); assert.deepEqual(a.since(), ["tools/list", "tools/call", "tools/list"]); assert.match(await w.look(a.path), /being sent/);
  await w.tick(25_000); assert.equal(a.since().length, 3, "Retry-After is respected"); down = false; await w.tick(10_000); assert.equal(a.calls(), 2); assert.match(await w.look(a.path), /Done\./);
  n = 0; down = true; const b = await approved(w); for (let i = 0; i < 40; i++) await w.tick(30_000); assert.equal(b.calls(), 1); assert.match(await w.look(b.path), /Outcome unknown/);
  const end = b.since().length; await w.tick(60 * MINUTE); assert.equal(b.since().filter(m => m === "tools/call").length, 1); assert.ok(b.since().length <= end + 1, "only the daily list may follow");
});

test("Do not send voids every confirmation of a reply that was not used yet, and the site sees nothing of it (7.2)", async () => {
  const w = world(), t = await w.connect(), task = async () => (await w.say(t.access_token)).json.result.task.id, id = await task(), other = await task(), at = i => `/connections/messages/${i}`, csrf = w.fields(await w.look(at(id))).csrf;
  const review = async (text, i = id) => (await w.call(`${at(i)}/review`, { who: "a", form: { csrf, text } })).text(), send = async (form, i = id, more = {}) => (await w.call(`${at(i)}/send`, { who: "a", form, ...more })).status, read = async (i = id) => (await w.rpc(t.access_token, "GetTask", { id: i })).json.result;
  const page = await review("Yes."), signed = w.approve(page), tab = w.approve(await review("Another text.")), elsewhere = w.approve(await review("Fine.", other)), before = JSON.stringify(await read()), no = { ...w.fields(page), answer: "refuse" };
  // Nobody else can refuse for the owner.
  assert.equal(await send(no, id, { who: "b" }), 404); assert.equal(await send(no, id, { origin: "https://shop.example" }), 403);
  assert.equal(await send(no), 303); for (const form of [signed, tab, w.approve(page)]) assert.equal(await send(form), 403); assert.equal(JSON.stringify(await read()), before);
  assert.equal(await send(elsewhere, other), 303, "another message is not touched"); assert.equal((await read(other)).artifacts.length, 1);
  assert.equal(await send(w.approve(await review("Yes, after all."))), 303, "a new confirmation works"); assert.deepEqual((await read()).artifacts.map(a => a.parts[0].text), ["Yes, after all."]);
});

test("a refusal that arrives while a confirmed reply is being written down wins", async () => {
  let hold; const m = createMemoryStore(), store = { ...m, durable: true, replace: async (kind, id, version, value, o) => { if (hold && kind === "task" && value.replies.length) { const run = hold; hold = undefined; await run(); } return m.replace(kind, id, version, value, o); } };
  const w = world({ store, now: Date.now }), t = await w.connect(), id = (await w.say(t.access_token)).json.result.task.id, at = `/connections/messages/${id}`, page = await (await w.call(`${at}/review`, { who: "a", form: { csrf: w.fields(await w.look(at)).csrf, text: "Yes." } })).text();
  hold = async () => { assert.equal((await w.call(`${at}/send`, { who: "a", form: { ...w.fields(page), answer: "refuse" } })).status, 303); };
  assert.equal((await w.call(`${at}/send`, { who: "a", form: w.approve(page) })).status, 403); assert.equal((await w.rpc(t.access_token, "GetTask", { id })).json.result.artifacts, undefined);
});

test("node(): an address that is not ours reaches next() with its body still unread", async t => {
  const { provider } = world();
  const server = createServer((req, res) => provider.node(req, res, async () => {
    await new Promise(done => setImmediate(done)); // whatever follows may not read at once
    try { res.end(await new Request("https://mine.test/", { method: "POST", body: req, duplex: "half" }).text()); }
    catch (e) { res.writeHead(500).end(e.message); }
  }));
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const answer = await fetch(`http://127.0.0.1:${server.address().port}/mine`, { method: "POST", body: "code=1234" });
  assert.deepEqual([answer.status, await answer.text()], [200, "code=1234"]);
});

test("the guide: `local` as step 7 writes it is taken, and node:http serves your own pages through the third argument", async () => {
  const guide = readFileSync(new URL("../README.md", import.meta.url), "utf8"), written = /local: \{\n\s+browserOrigin: "([^"]+)".*\n\s+origins: \{ "([^"]+)": "([^"]+)" \}/.exec(guide), local = { browserOrigin: written[1], origins: { [written[2]]: written[3] } };
  assert.deepEqual(local, { browserOrigin: "http://localhost:4000", origins: { "https://site.test": "http://localhost:4180" } });
  const options = { issuer: "https://agents.example", name: "Example", keys: createKeyRing({ keys: [newKey()], endorsements: [] }), pairwiseSecret: random(48), store: createMemoryStore(), registrableDomain: h => h.split(".").slice(-2).join("."), agents: { byHandle: () => null, byId: () => null, ofOwner: () => [] }, auth: { owner: () => null, signInUrl: () => "/sign-in", passkeys: () => [] }, local };
  assert.throws(() => createProvider(options), /local: only with development: true/); const provider = createProvider({ ...options, development: true });
  assert.match(guide, /provider\.node\(req, res, \(\) => yourPages\(req, res\)\)/);
  const seen = async listener => { const server = createServer(listener); await new Promise(done => server.listen(0, "127.0.0.1", done)); try { const at = `http://127.0.0.1:${server.address().port}`; return [await (await fetch(`${at}/mine`)).text(), (await fetch(`${at}/mine`)).status, (await fetch(`${at}/jwks.json`)).status]; } finally { server.closeAllConnections(); server.close(); } };
  assert.deepEqual(await seen((q, s) => provider.node(q, s, () => s.end("my page"))), ["my page", 200, 200]); assert.deepEqual(await seen(provider.node), ["", 404, 200]);
  assert.deepEqual(await provider.connections.list("nobody"), []);
});

test("changing provider: the button of a site answers with a page of the provider that goes on by itself, because a browser stops a form's redirect to another origin", async () => {
  const w = world({ experimental: { providerChange: true } }), list = JSON.stringify({ format: "xagentconnect-connection-list-1", provider: "https://old.example", to: "ana@agents.test", connections: [{ client_id: w.site.id, url: "https://evil.example/", redirect_uri: "https://evil.example/back" }] });
  const first = await w.call("/connections/arrive", { who: "a" }), { csrf } = w.fields(await first.text()), only = /(^|; )form-action 'self'(;|$)/;
  assert.equal((await w.call("/connections/arrive", { who: "a", form: { csrf, list } })).status, 303);
  const listed = await w.call("/connections/arrive", { who: "a" }); assert.match(await listed.text(), /Open it to connect again/);
  // Chromium applies form-action also to where the answer to a form leads. The policy names the provider alone, with a list or without.
  for (const r of [first, listed]) { assert.match(r.headers.get("content-security-policy"), only); assert.ok(!r.headers.get("content-security-policy").includes("example")); }
  const r = await w.call("/connections/arrive/0/go", { who: "a", form: { csrf } }), html = await r.text(), out = [...html.matchAll(/<a href="([^"]*)"/g)].map(m => unescape(m[1])).filter(h => !h.startsWith("/"));
  assert.deepEqual([r.status, r.headers.get("location"), r.headers.get("refresh")], [200, null, "0; url=https://shop.example/"], "no redirect, and the front page of a site that has no door");
  assert.deepEqual(out, ["https://shop.example/"], "the same address as a link, and no other way out"); assert.match(html, /rel="noreferrer"/); assert.ok(!html.includes("evil"));
  assert.match(r.headers.get("content-security-policy"), only); assert.equal(r.headers.get("referrer-policy"), "same-origin"); assert.equal(r.headers.get("cache-control"), "no-store");
  // Only the person's own press gets that page: not a GET, not another origin, not without their page, and not somebody else.
  for (const [path, o] of [["/connections/arrive/0/go", { who: "a" }], ["/connections/arrive/0/go?csrf=" + csrf, { who: "a" }], ["/connections/arrive/0/go", { who: "a", form: { csrf }, origin: "https://evil.example" }], ["/connections/arrive/0/go", { who: "a", form: { csrf: "x" } }], ["/connections/arrive/0/go", { who: "b", form: { csrf } }], ["/connections/arrive/0/go", { form: { csrf } }]]) {
    const no = await w.call(path, o); assert.ok(no.status !== 200 && no.headers.get("refresh") === null && !(no.headers.get("location") ?? "").includes("shop.example"), `${path} ${JSON.stringify(o)}: ${no.status}`); }
});
