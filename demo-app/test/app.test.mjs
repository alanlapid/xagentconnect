import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp, SEND_COOLDOWN_MS, SEND_PER_SESSION } from "../src/app.mjs";
import { configFromEnv } from "../src/config.mjs";
import { CLIENT_ID, CLIENT_SECRET, fakeIssuer } from "./fake-issuer.mjs";

const ORIGIN = "https://xagentconnect.com";

function setup({ act = false, env = {} } = {}) {
  const issuer = fakeIssuer();
  const clock = { t: Date.now() };
  const logs = [];
  const app = createApp(configFromEnv({ SITE_ORIGIN: ORIGIN, TWOYOO_CLIENT_ID: CLIENT_ID, TWOYOO_CLIENT_SECRET: CLIENT_SECRET, DEMO_ACT: act ? "on" : "", ...env }), {
    fetch: issuer.fetch,
    now: () => clock.t,
    log: (e) => logs.push(e),
  });
  const browser = () => {
    const jar = { cookie: "" };
    const call = async (path, { json, headers = {}, method } = {}) => {
      const h = { ...(jar.cookie ? { cookie: jar.cookie } : {}), ...(json !== undefined ? { origin: ORIGIN, "content-type": "application/json" } : {}), ...headers };
      const res = await app.handler(new Request(ORIGIN + path, { method: method ?? (json !== undefined ? "POST" : "GET"), headers: h, body: json !== undefined ? JSON.stringify(json) : undefined }));
      const set = res.headers.getSetCookie()[0];
      if (set) jar.cookie = set.split(";")[0];
      const text = await res.text();
      return { status: res.status, headers: res.headers, text, json: (res.headers.get("content-type") ?? "").startsWith("application/json") ? JSON.parse(text) : null };
    };
    const session = async () => (await call("/api/demo/session")).json;
    /** press the button: what twoyoo would be asked */
    const start = async (from = "site") => {
      const q = new URL((await call("/api/demo/start", { json: { from } })).json.url).searchParams;
      return { q, state: q.get("state"), ask: { redirectUri: q.get("redirect_uri"), codeChallenge: q.get("code_challenge"), nonce: q.get("nonce"), scopes: q.get("scope") } };
    };
    /** twoyoo sending the visitor back */
    const back = (code, state, iss = "https://twoyoo.com") => call(`/twoyoo/callback?${new URLSearchParams({ code, state, iss })}`);
    const connect = async (user, from) => {
      const s = await start(from);
      return back(issuer.authorize(s.ask, user), s.state);
    };
    return { call, session, start, back, connect, jar };
  };
  return { issuer, app, clock, logs, browser };
}

const mcpCall = async (app, issuer, sub, { token, args = {}, key = "act_12345678" } = {}) => {
  const body = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "claim_early_builder_badge", arguments: args, _meta: { "twoyoo/idempotencyKey": key } } };
  const bearer = token ?? issuer.actToken(sub, "tools/call", { tool: "claim_early_builder_badge", args });
  const res = await app.handler(new Request(`${ORIGIN}/api/twoyoo`, { method: "POST", headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json" }, body: JSON.stringify(body) }));
  return { status: res.status, json: await res.json() };
};

test("looking sets nothing; the press sets a locked-down cookie and a PKCE challenge", async () => {
  const b = setup().browser();
  const look = await b.call("/api/demo/session");
  assert.deepEqual([look.headers.getSetCookie(), look.json.connected], [[], false]);
  const r = await b.call("/api/demo/start", { json: {} });
  const cookie = r.headers.getSetCookie()[0];
  for (const part of ["__Host-xac_demo=", "Path=/", "HttpOnly", "SameSite=Lax", "Secure"]) assert.ok(cookie.includes(part), part);
  const url = new URL(r.json.url);
  assert.equal(url.origin + url.pathname, "https://twoyoo.com/oauth2/authorize");
  assert.equal(url.searchParams.get("redirect_uri"), `${ORIGIN}/twoyoo/callback`);
  assert.equal(url.searchParams.get("scope"), "openid twoyoo:handle agent:inbox");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok(!r.text.includes("verifier") && !r.text.includes(CLIENT_SECRET));
});

test("connect, the welcome note goes out, send and disconnect", async () => {
  const { issuer, browser, clock, logs } = setup();
  const b = browser();
  const done = await b.connect();
  assert.deepEqual([done.status, done.headers.get("location")], [303, "/developers/quickstart#connected"]);
  assert.deepEqual(issuer.state.messages, [{ sub: "sub_marta", type: "connect_agent_demo", data: { message: "Hello from xagentconnect.com. Your agent is connected. To build with your AI, open xagentconnect.com/developers and paste its prompt into your coding assistant." } }]);
  const s = await b.session();
  assert.deepEqual([s.connected, s.handle, s.sent], [true, "@marta", 1]);
  assert.ok(!JSON.stringify(s).includes("sub_marta"));
  clock.t += SEND_COOLDOWN_MS;
  assert.equal((await b.call("/api/demo/send", { json: { message: "ignored: visitors can't choose the text" } })).json.sent, 2);
  assert.equal(issuer.state.messages[1].data.message, issuer.state.messages[0].data.message);
  const off = await b.call("/api/demo/disconnect", { json: {} });
  assert.equal(off.json.connected, false);
  assert.equal((await b.call("/api/demo/send", { json: {} })).status, 401);
  assert.equal((await browser().connect(undefined, "demo")).headers.get("location"), "/demo#connected");
  assert.deepEqual(logs, []);
});

test("state, issuer and nonce: a wrong or reused answer does not connect", async () => {
  const { issuer, browser, logs } = setup();
  const b = browser();
  const failed = "/developers/quickstart#connect-failed";
  let s = await b.start();
  assert.equal((await b.back(issuer.authorize(s.ask), "other")).headers.get("location"), failed);
  assert.equal((await b.back(issuer.authorize(s.ask), s.state, "https://evil.example")).headers.get("location"), failed);
  assert.equal(issuer.state.tokenCalls, 0);
  assert.equal((await b.back(issuer.authorize({ ...s.ask, nonce: "attacker" }), s.state)).headers.get("location"), failed);
  assert.equal((await b.back(issuer.authorize(s.ask), s.state)).headers.get("location"), failed, "one try per challenge");
  assert.equal((await b.session()).connected, false);
  assert.deepEqual(logs, ["exchange_failed"], "fixed event names only, nothing personal");
});

test("a code obtained with another visitor's challenge does not connect", async () => {
  const { issuer, browser } = setup();
  const victim = browser();
  const theirs = await browser().start();
  const mine = await victim.start();
  const code = issuer.authorize(theirs.ask, { sub: "sub_attacker", handle: "@mallory" });
  assert.equal((await victim.back(code, mine.state)).headers.get("location"), "/developers/quickstart#connect-failed");
  assert.equal((await victim.session()).connected, false);
});

test("CSRF: POSTs need this origin and JSON; a tampered cookie is nothing", async () => {
  const { browser, issuer } = setup();
  const b = browser();
  await b.connect();
  for (const headers of [{ origin: "https://evil.example" }, { origin: "" }, { "content-type": "text/plain" }, { "sec-fetch-site": "cross-site" }]) {
    assert.equal((await b.call("/api/demo/send", { json: {}, headers })).status, 400, JSON.stringify(headers));
  }
  assert.equal((await b.call("/api/demo/send", { method: "GET" })).status, 404);
  b.jar.cookie = b.jar.cookie.slice(0, -4) + (b.jar.cookie.endsWith("AAAA") ? "BBBB" : "AAAA");
  assert.equal((await b.call("/api/demo/send", { json: {} })).status, 401);
  assert.equal(issuer.state.messages.length, 1, "only the welcome note");
});

test("no open redirect: only the two fixed pages, and the query is never repeated", async () => {
  const b = setup().browser();
  for (const path of ["/twoyoo/callback?code=abc&next=https://evil.example/<script>", "/api/demo/session?redirect_uri=https://evil.example", "/api/demo/x?url=//evil.example"]) {
    const r = await b.call(path);
    assert.ok(!r.text.includes("evil.example") && !(r.headers.get("location") ?? "").includes("evil"), path);
  }
  const r = await b.call("/api/demo/start", { json: { from: "https://evil.example" } });
  assert.ok(!r.json.url.includes("evil"));
});

test("sending is rate limited, also when an old cookie is replayed", async () => {
  const { browser, clock, issuer } = setup();
  const b = browser();
  await b.connect(); // the welcome note is the first send
  const before = b.jar.cookie;
  clock.t += SEND_COOLDOWN_MS;
  assert.equal((await b.call("/api/demo/send", { json: {} })).status, 200);
  assert.equal((await b.call("/api/demo/send", { json: {} })).status, 429, "cooldown");
  b.jar.cookie = before;
  assert.equal((await b.call("/api/demo/send", { json: {} })).status, 429, "replayed cookie");
  // the fake issuer's tokens live ten real minutes: stay inside them
  for (let i = 0; i < 18; i++) {
    clock.t += SEND_COOLDOWN_MS;
    b.jar.cookie = before;
    await b.call("/api/demo/send", { json: {} });
  }
  assert.equal(issuer.state.messages.length, SEND_PER_SESSION, "hourly cap per identity");
  // a second browser of the same person does not get a fresh allowance
  const other = browser();
  await other.connect();
  assert.equal((await other.call("/api/demo/send", { json: {} })).status, 429);
});

test("a muted or removed connection is reported without details", async () => {
  const { browser, issuer, clock, logs } = setup();
  const b = browser();
  await b.connect();
  clock.t += SEND_COOLDOWN_MS;
  issuer.state.notifyError = "inbox_muted";
  const r = await b.call("/api/demo/send", { json: {} });
  assert.deepEqual([r.status, r.json], [409, { error: "not_accepted" }]);
  assert.deepEqual(logs, ["notify_failed"]);
});

test("domain proof and MCP: only a twoyoo-signed call bound to this site runs", async () => {
  const { app, issuer, browser } = setup({ act: true });
  const b = browser();
  assert.deepEqual((await b.call("/.well-known/twoyoo-client.json")).json, { client_id: CLIENT_ID });
  const none = await mcpCall(app, issuer, "sub_marta", { token: "x.y.z" });
  assert.equal(none.status, 401);
  const wrongAud = issuer.actToken("sub_marta", "tools/call", { tool: "claim_early_builder_badge" }, { aud: "tyc_zzzzzzzzzzzzzzzz" });
  assert.equal((await mcpCall(app, issuer, "sub_marta", { token: wrongAud })).status, 401);
  const token = issuer.actToken("sub_marta", "tools/call", { tool: "claim_early_builder_badge", args: {} });
  assert.equal((await mcpCall(app, issuer, "sub_marta", { token })).status, 200);
  assert.equal((await mcpCall(app, issuer, "sub_marta", { token })).status, 401, "single use");
});

test("step 3: the page sees the approved claim; the confirmation works only for its owner", async () => {
  const { app, issuer, browser } = setup({ act: true });
  const b = browser();
  assert.ok((await b.start()).ask.scopes.endsWith(" agent:act"));
  await b.connect();
  assert.equal((await b.session()).canAct, true);
  assert.equal((await b.session()).badge, false);
  const r = await mcpCall(app, issuer, "sub_marta");
  const { confirmation } = r.json.result.structuredContent;
  assert.match(confirmation, /^EB-[A-Z2-7]{10}$/);
  assert.equal((await b.session()).badge, true);

  // another instance (empty memory): the pasted confirmation is enough
  const two = setup({ act: true });
  const c = two.browser();
  await c.connect();
  assert.equal((await c.session()).badge, false);
  assert.equal((await c.call("/api/demo/badge", { json: { confirmation: ` ${confirmation.toLowerCase()} ` } })).json.badge, true);
  const eve = two.browser();
  await eve.connect({ sub: "sub_eve", handle: "@eve" });
  assert.equal((await eve.call("/api/demo/badge", { json: { confirmation } })).status, 400);
});

test("switching step 3 on asks an earlier connection to connect again", async () => {
  const off = setup();
  const b = off.browser();
  await b.connect();
  const on = setup({ act: true }).browser();
  on.jar.cookie = b.jar.cookie;
  const s = await on.session();
  assert.deepEqual([s.connected, s.canAct], [true, false]);
  assert.ok((await on.start()).ask.scopes.includes("agent:act"));

});

test("without credentials the page is told so and nothing else works", async () => {
  const b = setup({ env: { TWOYOO_CLIENT_ID: "", TWOYOO_CLIENT_SECRET: "" } }).browser();
  assert.deepEqual((await b.call("/api/demo/session")).json, { configured: false });
  assert.equal((await b.call("/.well-known/twoyoo-client.json")).status, 503);
});

test("the site's address: SITE_ORIGIN, else Vercel's production address; a mismatch is named, not hidden", async () => {
  assert.equal(configFromEnv({}).origin, "https://xagentconnect.com");
  assert.equal(configFromEnv({ VERCEL_PROJECT_PRODUCTION_URL: "x-test.vercel.app" }).origin, "https://x-test.vercel.app");
  assert.equal(configFromEnv({ SITE_ORIGIN: "https://a.example/", VERCEL_PROJECT_PRODUCTION_URL: "x-test.vercel.app" }).origin, "https://a.example");
  const r = await setup({ env: { SITE_ORIGIN: "https://other.example" } }).browser().call("/api/demo/start", { json: {} });
  assert.deepEqual([r.status, r.json], [400, { error: "wrong_origin" }]);
});
