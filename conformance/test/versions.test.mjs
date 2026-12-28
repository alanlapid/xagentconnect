// The version of a connection (2.1): v0.1 and the draft 0.2 side by side. The checker is run against the starter kit, right
// and with a fault put in front of it, and against documents of sites.
// Run: node --test conformance/test/versions.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import http from "node:http";
import { startDev, HANDLE } from "../../provider-kit/dev/server.mjs";
import { browser, freePort, unescape, wayBack } from "../../provider-kit/test/person.mjs";
import { checkSite, main } from "../xac-check.mjs";

const wait = ms => new Promise(done => setTimeout(done, ms)), PLAYBOOK = { experimental: { playbook: true } };
/** Does what the checker's page asks, and skips the action, which is not about the version. */
async function follow(link, person, dev) {
  let page = await person.go(link);
  for (let n = 0; n < 400; n++) {
    const title = unescape(/<h1>(.*?)<\/h1>/.exec(page.text)?.[1] ?? "");
    if (/finished/.test(title)) return;
    if (wayBack(page)) { page = await person.go(wayBack(page)); continue; }
    if (/^Connect|^The last connection/.test(title)) { page = await person.submit(await person.submit(page)); continue; }
    if (title === "Reply to the newest message") {
      const word = /<pre>([^<]*)<\/pre>/.exec(page.text)[1], home = await person.go(`${dev.browserOrigin}/connections/`);
      for (const [, id] of home.text.matchAll(/messages\/([\w-]+)"/g)) { const m = await person.go(`${dev.browserOrigin}/connections/messages/${id}`);
        if (m.text.includes(word) && !m.text.includes("You replied")) await person.submit(await person.submit(m, { form: "review", change: { text: word } })); }
    }
    if (title === "Approve one action") { const [, turn] = /name="turn" value="(\d+)"/.exec(page.text); await person.go(`${new URL(link).origin}/skip`, { method: "POST", form: { turn } }).catch(() => {}); }
    await wait(50);
    try { page = await person.go(`${new URL(link).origin}/`); } catch { return; } // it has closed
  }
  throw new Error("the check did not finish");
}
async function run({ version, wrap, args = [], onPort, ...options } = {}) {
  const sitePort = await freePort(); onPort?.(sitePort);
  const dev = await startDev({ port: 0, sitePort, wrap, ...options }), person = browser(), log = console.log, lines = []; let walk;
  try {
    await person.submit(await person.go(`${dev.browserOrigin}/account/setup`), { change: { code: dev.code } }); console.log = l => lines.push(l);
    const code = await main(["--provider", "https://provider.test", "--handle", HANDLE, "--map", `https://provider.test=${dev.browserOrigin}`, "--connect", "--listen", String(sitePort), "--json", ...(version ? ["--profile-version", version] : []), ...args],
      { say: () => {}, hooks: { pollEvery: 100, patience: 4_000, onReady: link => { walk = follow(link, person, dev); walk.catch(() => {}); } } });
    console.log = log; await walk; const r = JSON.parse(lines.join("\n"));
    return { code, r, failed: r.results.filter(x => x.status === "FAIL").map(x => x.id), of: s => r.results.filter(x => x.section === s).map(x => `${x.status} ${x.id}`) };
  } finally { console.log = log; await dev.close(); }
}
/** Changes the answer to each message that carries a move. change(json, move): the answer that is sent instead. */
const onMoves = change => listener => async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks);
  let move; try { move = JSON.parse(raw).params.message.metadata.agent_move; } catch { /* another request */ }
  const again = Object.assign(Readable.from([raw]), { method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, socket: req.socket, httpVersion: req.httpVersion });
  if (move) { const end = res.end.bind(res); res.end = body => { if (!res.headersSent) res.removeHeader("content-length"); return end(JSON.stringify(change(JSON.parse(body), move))); }; const head = res.writeHead.bind(res); res.writeHead = (status, headers = {}) => { const h = { ...headers }; delete h["content-length"]; return head(status, h); }; }
  return listener(again, res);
};
const GOOD = "2.1/on-this-connection-a-message-with-an-agent-move-is-answered-like-any-other", BAD = "2.1/on-this-connection-a-message-with-a-malformed-agent-move-is-answered-like-any-other", LISTED = "2.1/every-version-listed-is-written-major-minor", ONCE = "2.1/no-version-is-listed-twice";

test("under 0.1 a provider with the playbook on answers a move like any other message", { timeout: 60_000 }, async () => {
  const { r, failed, of } = await run(PLAYBOOK); assert.deepEqual(failed, []); assert.equal(r.profileVersion, "0.1"); assert.equal(r.specification, "0.1");
  assert.deepEqual(of("2.1"), [`PASS ${ONCE}`, `PASS ${LISTED}`, `PASS ${GOOD}`, `PASS ${BAD}`]); assert.deepEqual(of("0007"), []);
});

test("a provider that applies 0007 on a connection of 0.1 fails, by what it says to a good move or to a bad one", { timeout: 90_000 }, async () => {
  const marks = await run({ inboxOnly: true, wrap: onMoves((j, m) => { if (m.move === "inform") j.result.task.metadata.agent_move_state = "received"; return j; }) }); assert.deepEqual([marks.code, marks.failed], [1, [GOOD]]);
  const refuses = await run({ inboxOnly: true, wrap: onMoves((j, m) => m.move === "inform" ? j : { jsonrpc: "2.0", id: j.id, error: { code: -32602, message: "agent_move" } }) }); assert.deepEqual([refuses.code, refuses.failed], [1, [BAD]]);
});

test("under 0.2 the answers are those of 0007 if the provider announces it, and those of v0.1 if not", { timeout: 90_000 }, async () => {
  const on = await run({ version: "0.2", ...PLAYBOOK }); assert.deepEqual(on.failed, []); assert.equal(on.r.profileVersion, "0.2"); assert.equal(on.of("0007").length, 3); assert.ok(on.of("0007").every(x => x.startsWith("PASS"))); assert.deepEqual(on.of("2.1"), [`PASS ${ONCE}`, `PASS ${LISTED}`]);
  const off = await run({ version: "0.2", experimental: { bell: true } }); assert.deepEqual(off.failed, []); assert.deepEqual(off.of("2.1"), [`PASS ${ONCE}`, `PASS ${LISTED}`, `PASS ${GOOD}`, `PASS ${BAD}`]);
  const silent = await run({ version: "0.2", ...PLAYBOOK, wrap: onMoves(j => { if (j.result) delete j.result.task.metadata.agent_move_state; return j; }) }); assert.deepEqual(silent.failed, ["0007/a-message-with-a-well-formed-agent-move-is-answered-with-agent-move-state-received"]);
});

test("one option at a provider that does not say that it takes one, and one refused at a provider that says so, fail (0007, 5)", { timeout: 90_000 }, async () => {
  const ONE = "0007/a-proposal-with-one-option-is-taken-only-if-the-metadata-says-so", quiet = listener => (req, res) => { if (!req.url.includes("openid-configuration")) return listener(req, res); const end = res.end.bind(res), head = res.writeHead.bind(res); res.writeHead = (st, h = {}) => { const x = { ...h }; delete x["content-length"]; return head(st, x); }; res.end = b => { const { agent_playbook_single_option_supported: _, ...m } = JSON.parse(b); return end(JSON.stringify(m)); }; return listener(req, res); };
  const refuse = onMoves((j, m) => m.options?.length === 1 ? { jsonrpc: "2.0", id: j.id, error: { code: -32602, message: "agent_move" } } : j);
  assert.deepEqual((await run({ version: "0.2", ...PLAYBOOK, wrap: quiet })).failed, [ONE]); assert.deepEqual((await run({ version: "0.2", ...PLAYBOOK, wrap: refuse })).failed, [ONE]);
  assert.deepEqual((await run({ version: "0.2", ...PLAYBOOK, wrap: l => quiet(refuse(l)) })).failed, [], "a provider of before");
});

test("under 0.2 a wrong message proof is refused by a provider that says that it checks them (0011)", { timeout: 90_000 }, async () => {
  const on = { experimental: { playbook: true, messageProofs: true } }, name = "0011/a-message-with-a-wrong-agent-message-proof-gets-32602";
  const good = await run({ version: "0.2", ...on }); assert.deepEqual(good.failed, []); assert.ok(good.of("0011").includes(`PASS ${name}`), good.of("0011").join()); assert.equal(good.of("0011").length, 2);
  const lax = await run({ version: "0.2", ...PLAYBOOK, wrap: listener => (req, res) => { if (!req.url.includes("openid-configuration")) return listener(req, res); const end = res.end.bind(res), head = res.writeHead.bind(res); res.writeHead = (st, h = {}) => { const x = { ...h }; delete x["content-length"]; return head(st, x); }; res.end = b => end(JSON.stringify({ ...JSON.parse(b), agent_message_proofs_supported: ["message-1"] })); return listener(req, res); } });
  assert.deepEqual(lax.failed, [name], "it says so and does not look");
});

test("a version the provider does not list makes no connection, and versions listed wrong fail", { timeout: 60_000 }, async () => {
  const lists = versions => listener => (req, res) => { const end = res.end.bind(res), head = res.writeHead.bind(res); res.writeHead = (s, h = {}) => { const x = { ...h }; if (req.url.includes("openid-configuration")) delete x["content-length"]; return head(s, x); };
    res.end = body => { if (!req.url.includes("openid-configuration")) return end(body); const j = JSON.parse(body); j.agent_profile_versions_supported = versions; return end(JSON.stringify(j)); }; return listener(req, res); };
  const none = await run({ version: "0.2" }); assert.deepEqual([none.r.verdict, none.r.missing, none.failed], ["incomplete", ["connection"], []], "the kit without modules of 0.2 does not list it");
  const old = await run({ version: "0.2", wrap: lists(["0.1"]) }); assert.deepEqual([old.r.verdict, old.r.missing, old.failed], ["incomplete", ["connection"], []]);
  for (const versions of [["0.1", "0.02"], ["0.1", "latest"], ["0.1", 0.2]]) { const { failed } = await run({ version: "0.2", wrap: lists(versions) }); assert.deepEqual(failed, [LISTED], JSON.stringify(versions)); }
  // v0.1 does not say that each is listed once, so twice is worth a word and no more.
  const twice = await run({ inboxOnly: true, wrap: lists(["0.1", "0.1"]) }); assert.deepEqual([twice.failed, twice.r.results.filter(x => x.status === "WARN").map(x => x.id)], [[], ["2.1/no-version-is-listed-twice"]]);
});

test("a connection of 0.2 whose ID token does not say so fails (0013, 4)", { timeout: 60_000 }, async () => {
  const older = listener => (req, res) => { if (req.url.startsWith("/authorize")) req.url = req.url.replace("agent_profile_version=0.2", "agent_profile_version=0.1"); return listener(req, res); };
  const { r } = await run({ version: "0.2", inboxOnly: true, experimental: { bell: true }, wrap: older }), of = s => r.results.filter(x => x.id === "0013/the-id-token-names-the-version-of-the-connection").map(x => x.status);
  assert.ok(of().length > 0 && of().every(s => s === "FAIL"), JSON.stringify(of()));
  const good = await run({ version: "0.2", inboxOnly: true, experimental: { bell: true } }); assert.ok(good.r.results.filter(x => x.section === "0013").every(x => x.status === (x.id === "0013/a-deleted-address-is-answered-as-one-that-never-was" ? "SKIP" : "PASS")) && good.of("0013").length > 0);
});

test("a connection of 0.1 that somebody on the way made one of 0.2 fails (0013, 4)", { timeout: 60_000 }, async () => {
  const newer = listener => (req, res) => { if (req.url.startsWith("/authorize")) req.url = req.url.replace("agent_profile_version=0.1", "agent_profile_version=0.2"); return listener(req, res); };
  const { of } = await run({ version: "0.1", inboxOnly: true, experimental: { bell: true }, wrap: newer }); assert.ok(of("0013").includes("FAIL 0013/the-id-token-of-a-connection-of-0-1-names-no-other-version"), of("0013").join());
});

test("a provider that rings and one that names each grant pass, and each fault has its name (0009, 4 and 5; 0003, 4)", { timeout: 120_000 }, async () => {
  const both = { inboxOnly: true, experimental: { bell: true, revocationNotices: true } }, bad = ({ r }) => r.results.filter(x => ["FAIL", "WARN"].includes(x.status)).map(x => `${x.status} ${x.section} ${x.name}`);
  const right = await run({ version: "0.2", ...both }); assert.deepEqual([bad(right), right.r.verdict, right.r.missing], [[], "pass", []]); assert.equal(right.of("0009").filter(x => x.startsWith("PASS")).length, 3, right.of("0009").join()); assert.ok(right.of("0003").includes("PASS 0003/the-id-token-of-each-code-exchange-has-an-agent-connection-of-its-own"), right.of("0003").join());
  assert.ok(right.of("0003").includes("PASS 0003/every-notice-that-a-connection-ended-is-one-signed-event-new-and-in-form"), "the reuse of a refresh token ended one");
  const older = await run({ version: "0.1", ...both }); assert.deepEqual([bad(older), older.r.verdict], [[], "pass"]); assert.deepEqual(older.of("0009"), ["PASS 0009/a-connection-of-0-1-gets-no-ring"]);
  // The way to the site is not the provider's: what it changes looks here like a fault of the provider.
  const between = async (change, at = "/agent/events") => {
    const s = http.createServer(async (q, a) => { if (q.url.startsWith("/agent/callback")) return void a.writeHead(303, { location: `http://localhost:${port}${q.url}` }).end(); // the person
      const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks), headers = { ...q.headers }; delete headers.host; delete headers.connection; delete headers["content-length"];
      const send = () => fetch(`http://localhost:${port}${q.url}`, { method: q.method, headers, redirect: "manual", ...(body.length ? { body } : {}) }), r = q.url === at ? await change(send) : await send(); a.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "text/plain" }).end(await r.text()); });
    await new Promise(done => s.listen(0, "127.0.0.1", done)); let port;
    try { return bad(await run({ version: "0.2", ...both, onPort: p => { port = p; }, sites: { "https://site.test": `http://localhost:${s.address().port}` } })); } finally { s.closeAllConnections(); s.close(); }
  };
  assert.deepEqual(await between(async send => { await send(); return send(); }), ["FAIL 0009 every ring is one signed event for this site, new and in form"], "the same token twice");
  assert.deepEqual(await between(async () => new Response("", { status: 202 })), ["WARN 0009 the reply rings at agent_events_url"]);
  assert.deepEqual(await between(async send => { await send(); return send(); }, "/agent/ended"), ["FAIL 0003 every notice that a connection ended is one signed event, new and in form"]);
  const says = members => listener => (req, res) => { if (req.url !== "/.well-known/openid-configuration") return listener(req, res); const end = res.end.bind(res), head = res.writeHead.bind(res); let h; res.writeHead = (status, headers) => { h = [status, headers]; return res; }; res.end = b => { const { "content-length": _, ...headers } = h[1] ?? {}; head(h[0], headers); return end(JSON.stringify({ ...JSON.parse(String(b)), ...members })); }; return listener(req, res); };
  assert.deepEqual([...new Set(bad(await run({ inboxOnly: true, wrap: says({ agent_revocation_notices_supported: true }) })))], ["FAIL 0003 the ID token of each code exchange has an agent_connection of its own"]);
  const newer = listener => (req, res) => { if (req.url.startsWith("/authorize")) req.url = req.url.replace("agent_profile_version=0.1", "agent_profile_version=0.2"); return listener(req, res); };
  assert.ok(bad(await run({ version: "0.1", ...both, wrap: newer })).includes("FAIL 0009 a connection of 0.1 gets no ring"));
});

test("--profile-version is 0.1 or 0.2, and only with --connect", async () => {
  const error = console.error; console.error = () => {};
  try { for (const args of [["--connect", "--profile-version", "0.3"], ["--connect", "--profile-version"], ["--profile-version", "0.2"]]) assert.equal(await main(["--provider", "https://provider.test", "--handle", HANDLE, ...args]), 2); } finally { console.error = error; }
});

test("a site that names its address for events is read for where it is and what it takes (0009, 3)", async () => {
  const SITE = "https://shop.test", id = `${SITE}/.well-known/agent-client/client.json`, REVOKED = "urn:agent-handle:event:connection-revoked", TASK = "urn:agent-handle:event:task-updated"; let more = {};
  const server = http.createServer((req, res) => req.method === "POST" ? res.writeHead(400, { "content-type": "application/json" }).end('{"err":"invalid_request"}') : res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ client_id: id, client_name: "Shop", redirect_uris: [`${SITE}/back`], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], id_token_signed_response_alg: "ES256", token_endpoint_auth_methods_supported: ["none"], ...more })));
  await new Promise(done => server.listen(0, "127.0.0.1", done));
  const of = async m => { more = m; return (await checkSite(id, { map: { [SITE]: `http://127.0.0.1:${server.address().port}` } })).filter(x => ["0003", "0009"].includes(x.section)).map(x => x.status); };
  try {
    assert.deepEqual(await of({}), []); assert.deepEqual(await of({ agent_events_url: `${SITE}/agent/events` }), ["PASS"]); assert.deepEqual(await of({ agent_events_url: `${SITE}/agent/events`, agent_events_accepted: [TASK] }), ["PASS", "PASS", "PASS", "PASS", "PASS"]);
    assert.deepEqual(await of({ agent_events_url: `${SITE}/agent/events`, agent_events_accepted: [REVOKED] }), ["PASS", "PASS", "PASS", "FAIL", "PASS"], "no key to sign the acknowledgement"); assert.deepEqual(await of({ agent_events_url: `${SITE}/e`, agent_events_accepted: ["urn:x"] }), ["PASS", "PASS", "WARN"]);
    for (const bad of ["https://evil.example/e", `${SITE}/e?x=1`, `${SITE}/e#`, "http://shop.test/e", "https://a@shop.test/e", "https://shop.test\\@evil.test/e", `${SITE}/a/../e`, 7, null]) assert.deepEqual(await of({ agent_events_url: bad }), ["FAIL"], String(bad));
    for (const bad of [TASK, [TASK, TASK], [7], [""], null, {}]) assert.deepEqual(await of({ agent_events_url: `${SITE}/e`, agent_events_accepted: bad }), ["PASS", "FAIL"], JSON.stringify(bad));
    assert.deepEqual(await of({ agent_events_accepted: [TASK] }), ["FAIL", "PASS", "PASS"], "a list without an address");
  } finally { server.closeAllConnections(); server.close(); }
});
