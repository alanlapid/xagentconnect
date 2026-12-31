// The kit against the checker, with a real connection made by a stand-in person: what `npm run dev` and `npm run check` do.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { CHECKED, DRAFTS_03, startDev, HANDLE } from "../dev/server.mjs";
import { RESERVE } from "../../conformance/lib/v03-provider.mjs";
import { createMemoryStore, definitionHash } from "../src/index.mjs";
import { main } from "../../conformance/xac-check.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { browser, freePort, passkey, unescape, wayBack } from "./person.mjs";
import { createSite, SITE } from "../../examples/demo/site.mjs";
import { createTransport } from "../../examples/demo/transport.mjs";

const wait = ms => new Promise(done => setTimeout(done, ms));
export async function signUp(dev, person) { return person.submit(await person.go(`${dev.browserOrigin}/account/setup`), { change: { code: dev.code } }); }

/** Does what the checker's page asks, until it says that it is finished. */
async function follow(link, person, dev, slow = 0) {
  let page = await person.go(link);
  for (let n = 0; n < 400; n++) {
    const title = unescape(/<h1>(.*?)<\/h1>/.exec(page.text)?.[1] ?? "");
    if (/finished/.test(title)) return;
    if (title === "Make a passkey for this site") { page = await person.submit(page, { by: follow.more.forSite }); continue; }
    if (wayBack(page)) { page = await person.go(wayBack(page)); continue; }
    if (/^Connect|^The last connection/.test(title) && !(await follow.more?.connect?.(title, page, person))) {
      if (title === "Connect a third time" && slow) { await wait(slow); follow.slowed = true; }
      page = await person.submit(page);
      assert.match(page.text, /Connect this site to your agent\?/, page.text.slice(-400));
      assert.match(page.text, /site\.<\/?|<mark>site\.test<\/mark>/);
      page = await person.submit(page);
      continue;
    }
    if (title === "Reply to the newest message") {
      const word = /<pre>([^<]*)<\/pre>/.exec(page.text)[1], home = await person.go(`${dev.browserOrigin}/connections/`);
      for (const [, id] of home.text.matchAll(/messages\/([\w-]+)"/g)) { const m = await person.go(`${dev.browserOrigin}/connections/messages/${id}`);
        if (m.text.includes(word) && !m.text.includes("You replied")) await person.submit(await person.submit(m, { form: "review", change: { text: word } })); }
    }
    if (title === "Approve one action") {
      const text = /with the text ([\w-]+)/.exec(page.text)[1], ask = await person.go(`${dev.browserOrigin}/ask`), tool = /value="([^"]+ save_note)"/.exec(ask.text)?.[1];
      if (tool && !follow.asked) { follow.asked = true;
        // A stranger finds the public address of the check. That is no evidence about the provider.
        for (const authorization of [undefined, "Bearer x.y.z"]) assert.equal((await fetch(`${new URL(link).origin}/mcp`, { method: "POST", headers: authorization ? { authorization } : {}, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "x" } }) })).status, 401);
        assert.match((await person.go(`${new URL(link).origin}/`)).text, /Approve one action/);
        const p = await person.submit(ask, { change: { instruction: `Use save_note with the text ${text}`, tool, args: JSON.stringify({ text }) } }); assert.match(p.text, /Approve this action\?/, p.text.slice(-300)); assert.doesNotMatch(p.text, /<pre><mark>/); await person.submit(p); }
    }
    await follow.more?.(title, page, person, dev);
    await wait(50);
    try { page = await person.go(`${new URL(link).origin}/`); } catch { return; } // it has closed
  }
  throw new Error("the check did not finish");
}

for (const inboxOnly of [false, true]) test(`the kit passes the whole check with a real connection${inboxOnly ? ", inbox only" : ""}`, { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "xac-kit-")), file = join(dir, "report.json"), sitePort = await freePort();
  const dev = await startDev({ port: 0, sitePort, inboxOnly }), person = browser(), log = console.log, lines = []; follow.asked = false;
  let walk;
  try {
    assert.match((await signUp(dev, person)).text, /Your account/);
    console.log = l => lines.push(l);
    const code = await main(["--provider", "provider.test", "--handle", HANDLE, "--map", `https://provider.test=${dev.browserOrigin}`, "--connect", "--listen", String(sitePort), "--json", "--report", file],
      { say: () => {}, hooks: { pollEvery: 100, patience: 20_000, onReady: link => { walk = follow(link, person, dev); walk.catch(() => {}); } } });
    console.log = log; await walk;
    const r = JSON.parse(lines.join("\n"));
    assert.deepEqual(r.results.filter(x => x.status !== "PASS").map(x => `${x.status} ${x.id}: ${x.detail}`), [
      "SKIP 8.3/key-endorsements: none published (required only after a rotation)", "SKIP 0013/a-deleted-address-is-answered-as-one-that-never-was: not checked: pass --retired-handle with an address whose account you deleted", ...(inboxOnly ? ["SKIP 8/actions: the provider does not list agent:act (inbox only)"] : [])]);
    assert.deepEqual([r.verdict, r.missing, r.environment, code], ["pass", [], "local", 0]);
    assert.deepEqual(validate(JSON.parse(readFileSync(new URL("../../conformance/report.schema.json", import.meta.url), "utf8")), r), []);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), r);
    // The names of the checks are part of the report's format: a directory may rely on them.
    if (!inboxOnly) { const file = new URL("../../conformance/checks.json", import.meta.url), ids = [...new Set(r.results.map(x => x.id))].sort(); if (process.env.UPDATE_CHECKS) writeFileSync(file, JSON.stringify({ reportVersion: 1, provider: ids }, null, 2) + "\n"); assert.deepEqual(ids, JSON.parse(readFileSync(file, "utf8")).provider); }
    assert.ok(r.counts.pass > (inboxOnly ? 75 : 90), String(r.counts.pass));
  } finally { console.log = log; await dev.close(); rmSync(dir, { recursive: true }); }
});

// Step 4 starts a wait for the provider's repeat at each call. One that fires late must not take the next step's buttons.
test("a person who is slow at the step after the action can still go on", { timeout: 60_000 }, async () => {
  const sitePort = await freePort(), dev = await startDev({ port: 0, sitePort }), person = browser(), log = console.log, lines = []; let walk; follow.asked = follow.slowed = false;
  try {
    await signUp(dev, person); console.log = l => lines.push(l);
    const code = await main(["--provider", "provider.test", "--handle", HANDLE, "--map", `https://provider.test=${dev.browserOrigin}`, "--connect", "--listen", String(sitePort), "--json"],
      { say: () => {}, hooks: { pollEvery: 100, patience: 20_000, repeatWait: 5_000, onReady: link => { walk = follow(link, person, dev, 7_000); walk.catch(() => {}); } } });
    console.log = log; await walk;
    assert.deepEqual([follow.slowed, JSON.parse(lines.join("\n")).verdict, code], [true, "pass", 0]);
  } finally { console.log = log; await dev.close(); }
});

/** A run against a provider with faults, and the ids of what failed. */
async function broken(wrap, skip) {
  const sitePort = await freePort();
  const dev = await startDev({ port: 0, sitePort, inboxOnly: true, wrap }), person = browser(), log = console.log, lines = []; let walk;
  const skipAll = async link => { await person.go(link); for (let n = 0; n < 100; n++) { try { const p = await person.go(`${new URL(link).origin}/`); if (/finished/.test(p.text)) return; if (p.forms.some(f => f.action.endsWith("/skip"))) await person.submit(p, { form: "/skip" }); } catch { return; } await wait(30); } };
  try {
    await signUp(dev, person); console.log = l => lines.push(l);
    const code = await main(["--provider", "https://provider.test", "--handle", HANDLE, "--map", `https://provider.test=${dev.browserOrigin}`, "--connect", "--listen", String(sitePort), "--json"],
      { say: () => {}, hooks: { pollEvery: 100, patience: 20_000, onReady: link => { walk = (skip ? skipAll : l => follow(l, person, dev))(link); walk.catch(() => {}); } } });
    console.log = log; await walk; const r = JSON.parse(lines.join("\n")); return { code, r, failed: [...new Set(r.results.filter(x => x.status === "FAIL").map(x => x.id))] };
  } finally { console.log = log; await dev.close(); }
}

test("a provider with faults fails, and each fault is named", { timeout: 60_000 }, async () => {
  const { code, r, failed } = await broken(listener => (req, res) => { if (req.url.startsWith("/revoke")) { req.resume(); return res.writeHead(200).end(); } return listener(req, res); }); // says yes and does nothing
  assert.deepEqual([code, r.verdict], [1, "fail"]);
  assert.deepEqual(failed.sort(), ["6.5/a-revoked-refresh-token-is-refused-with-invalid-grant", "6.5/revoking-the-refresh-token-stops-the-access-token-at-once"]);
});

/** The kit behind a change of its own requests: edit(path, body) answers another body, or [status, value] to answer at once. */
const behind = edit => listener => async (req, res) => {
  if (req.method !== "POST") return listener(req, res);
  const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks), r = edit(req.url, raw.toString("utf8"));
  if (Array.isArray(r)) return res.writeHead(r[0], { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(r[1]));
  return listener(Object.assign(Readable.from([raw]), { method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, socket: req.socket, httpVersion: req.httpVersion }), res);
};
const NO_RESOURCE = "6.1/a-refresh-without-resource-gets-tokens-for-this-inbox-or-an-oauth-error", bare = (url, body) => url.startsWith("/token") && body.includes("grant_type=refresh_token") && !body.includes("resource=");

test("a provider that counts data as text, and refuses a body that 7.1 asks for, fails", { timeout: 60_000 }, async () => {
  let sizes = []; const { code, failed } = await broken(behind((url, body) => { if (!url.endsWith("/a2a")) return; sizes.push(Buffer.byteLength(body));
    const m = JSON.parse(body); if (m.params?.message?.parts?.some(p => p.data !== undefined && JSON.stringify(p.data).length > 20_000)) return [200, { jsonrpc: "2.0", id: m.id, error: { code: -32602, message: "too long" } }]; }));
  assert.deepEqual([code, failed], [1, ["7.1/a-message-whose-body-is-almost-64-kb-most-of-it-a-data-part-is-accepted"]]);
  assert.ok(Math.max(...sizes) > 63_000 && Math.max(...sizes) <= 64_000, String(Math.max(...sizes)));
});

test("a refresh without resource: a provider may refuse it, and the report says what it did; a broken answer is a warning", { timeout: 90_000 }, async () => {
  for (const [answer, status, verdict] of [[[400, { error: "invalid_target" }], "PASS", "pass"], [[500, {}], "WARN", "pass"], [undefined, "PASS", "pass"]]) {
    let asked = 0; const { r, failed } = await broken(behind((url, body) => { if (bare(url, body)) { asked++; return answer; } })), check = r.results.find(x => x.id === NO_RESOURCE);
    assert.deepEqual([asked, check.status, r.verdict, failed], [1, status, verdict, []]); assert.match(check.detail, answer ? new RegExp(`status ${answer[0]}`) : /it gave tokens/);
  }
});

const STOPS = "6.5/revoking-the-refresh-token-stops-the-access-token-at-once";
test("a refresh without resource hides no token that outlives the revocation: neither the earlier one nor the new one", { timeout: 60_000 }, async () => {
  // It answers with a token that never worked. The revocation ends the refresh token only: the access token of before goes on.
  const ended = new Set(); let junk = 0;
  const first = await broken(behind((url, body) => { const f = new URLSearchParams(body); if (url.startsWith("/revoke")) { ended.add(f.get("token")); return [200, {}]; }
    if (url.startsWith("/token") && ended.has(f.get("refresh_token"))) return [400, { error: "invalid_grant" }]; if (bare(url, body)) { junk++; return [200, { access_token: "never-worked", token_type: "Bearer", expires_in: 3600, refresh_token: "never-worked-either" }]; } }));
  assert.equal(junk, 1); assert.deepEqual([first.code, first.r.verdict, first.failed], [1, "fail", [STOPS]]); assert.equal(first.r.results.find(x => x.id === NO_RESOURCE).status, "WARN");
  // It gives a good token, and the revocation ends that one and forgets the one of before.
  const issued = []; let late = false, over = false, used = 0;
  const second = await broken(listener => behind((url, body) => { late ||= bare(url, body); over ||= late && url.startsWith("/revoke"); })((req, res) => {
    if (req.url.startsWith("/token")) { const end = res.end.bind(res); res.end = body => { try { issued.push(JSON.parse(body).access_token ?? issued.at(-1)); } catch { /* no JSON */ } return end(body); }; }
    if (over && req.url.endsWith("/a2a") && req.headers.authorization === `Bearer ${issued.filter((t, i) => issued.indexOf(t) === i).at(-2)}`) { used++; req.resume(); return res.writeHead(200, { "content-type": "application/json" }).end('{"jsonrpc":"2.0","id":1,"error":{"code":-32001,"message":"Task not found"}}'); }
    return listener(req, res);
  }));
  assert.ok(used > 0); assert.deepEqual([second.code, second.failed], [1, [STOPS]]);
});

/** Before the kit, a limit of messages: allow(n, id) says whether the n-th SendMessage with a token is taken. */
const limited = (seen, allow, headers) => listener => async (req, res) => {
  if (req.method !== "POST" || !req.url.endsWith("/a2a") || !req.headers.authorization) return listener(req, res);
  const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks), m = JSON.parse(raw), id = m.params?.message?.messageId;
  if (m.method === "SendMessage") { const ok = allow(seen.length, id); seen.push({ id, raw: raw.toString(), ok, at: Date.now() }); if (!ok) return res.writeHead(429, headers).end(); }
  return listener(Object.assign(Readable.from([raw]), { method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, socket: req.socket, httpVersion: req.httpVersion }), res);
};
test("a provider that limits messages as 7.1 asks passes: the check waits and repeats the same message", { timeout: 60_000 }, async () => {
  const seen = [], tried = new Set(), { code, r, failed } = await broken(limited(seen, (_, id) => tried.has(id) || !tried.add(id), { "retry-after": "1" })); // the first try of each message is one too many
  assert.deepEqual([code, r.verdict, failed, r.missing], [0, "pass", [], []]); const held = seen.filter(x => !x.ok); assert.ok(held.length >= 5);
  for (const h of held) { const next = seen[seen.indexOf(h) + 1]; assert.ok(next.ok && next.id && next.raw === h.raw, "the same request"); assert.ok(next.at - h.at >= 990, "not before Retry-After"); }
});
test("a limit that does not end, or that asks for more time than there is, is incomplete and not a fault", { timeout: 60_000 }, async () => {
  for (const [headers, tries] of [[{ "retry-after": "1" }, 5], [{ "retry-after": "86400" }, 1]]) {
    const seen = [], { code, r, failed } = await broken(limited(seen, n => n < 2, headers)); assert.deepEqual([code, r.verdict, failed], [3, "incomplete", []], JSON.stringify(headers));
    assert.equal(seen.filter(x => !x.ok).length, tries); assert.ok(r.missing.includes("rate-limited") && r.missing.includes("connection.tokens"), r.missing.join()); assert.ok(r.results.some(x => x.status === "SKIP" && /rate limited/.test(x.detail)));
  }
});

test("a step that ends while a poll waits on a 429 leaves nothing running", { timeout: 90_000 }, async () => {
  const times = new Map(); let held = 0; const timers = () => process.getActiveResourcesInfo().filter(x => x === "Timeout").length, before = timers();
  const { code, r } = await broken(listener => async (req, res) => {
    if (req.method !== "POST" || !req.url.endsWith("/a2a")) return listener(req, res);
    const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks), key = raw.toString();
    // The third time that one Task is asked for is a poll of the reply step.
    if (key.includes('"GetTask"')) { times.set(key, (times.get(key) ?? 0) + 1); if (times.get(key) === 3 && !held) { held++; return res.writeHead(429, { "retry-after": "100" }).end(); } }
    return listener(Object.assign(Readable.from([raw]), { method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, socket: req.socket, httpVersion: req.httpVersion }), res);
  });
  assert.equal(held, 1); assert.deepEqual([code, r.verdict], [3, "incomplete"]); assert.ok(r.missing.includes("connection.reply"), r.missing.join());
  await new Promise(done => setTimeout(done, 200)); assert.ok(timers() <= before, `${timers()} timers, ${before} before`);
});

for (const [fault, edit] of [["iss", u => u.searchParams.delete("iss")], ["state", u => u.searchParams.set("state", "another")]]) test(`an answer with the wrong ${fault} fails, and its code is never used`, { timeout: 60_000 }, async () => {
  let exchanged = 0, back = false; const { code, r, failed } = await broken(listener => (req, res) => {
    if (back && req.url.startsWith("/token")) exchanged++; // before that, the check tries the address without a connection
    const head = res.writeHead;
    res.writeHead = (status, headers) => { if (headers?.location?.includes("/agent/callback")) { back = true; const u = new URL(headers.location); edit(u); headers = { ...headers, location: u.href }; } return head.call(res, status, headers); };
    return listener(req, res);
  });
  assert.deepEqual([code, r.verdict], [1, "fail"]);
  assert.deepEqual(failed, [fault === "iss" ? "6.1/an-authorization-response-carries-iss-equal-to-the-issuer" : "6.1/an-authorization-response-repeats-state"]); assert.equal(exchanged, 0); assert.ok(r.missing.includes("connection"));
});

test("steps that nobody does are missing, and that is never a pass", { timeout: 60_000 }, async () => {
  const { code, r, failed } = await broken(x => x, true); assert.deepEqual([code, r.verdict, failed], [3, "incomplete", []]); assert.ok(r.missing.includes("connection")); assert.match(r.statement, /not a pass/);
});

test("the shop of the demo, written apart from the kit, connects, writes, reads a reply and gets an approved action", { timeout: 60_000 }, async () => {
  const transport = createTransport(), shop = createSite({ transport }); await new Promise(done => shop.server.listen(0, "127.0.0.1", done));
  const shopPort = shop.server.address().port, dev = await startDev({ port: 0, shopPort }), person = browser(), S = `http://localhost:${shopPort}`;
  transport.add("https://provider.test", dev.server.address().port, "localhost"); transport.add(SITE, shopPort, "localhost"); shop.setBrowserOrigin(S);
  try {
    await signUp(dev, person);
    let home = await person.submit(await person.submit(await person.go(`${S}/`), { change: { handle: HANDLE } })); assert.match(home.text, /Connected to <b>you@provider\.test/);
    await person.submit(home, { form: "/message", change: { text: "Is the address right?" } });
    const [m] = await dev.provider.messages.list("owner"); await person.submit(await person.submit(await person.go(`${dev.browserOrigin}/connections/messages/${m.id}`), { form: "review", change: { text: "Yes, it is." } }));
    assert.match((await person.submit(await person.go(`${S}/`), { form: "/poll" })).text, /Yes, it is\./);
    const [c] = await dev.provider.connections.list("owner"); for (let n = 0; n < 200 && !(await dev.provider.actions.tools("owner", c.id)).length; n++) await wait(50);
    const { url } = await dev.provider.actions.propose({ ownerId: "owner", connectionId: c.id, tool: "hold_order", args: { order_id: "A-101" }, instruction: "Hold order A-101, please" });
    assert.match((await person.submit(await person.go(dev.browserOrigin + new URL(url).pathname))).text, /Order A-101 is now on hold/); assert.match((await person.go(`${S}/`)).text, /A-101 put on hold/);
  } finally { shop.server.closeAllConnections(); shop.server.close(); await dev.close(); }
});

/** What the person does for --mandates: a passkey for the site, the code, the digits, the values, the signature and the end. change: other values than the page asks for. */
function mandated(change = {}) {
  const forSite = passkey(); let draft, id; const base = dev => `${dev.browserOrigin}/connections/mandates`;
  const hidden = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));
  return Object.assign(async (title, page, person, dev) => {
    if (title === "Begin a mandate" && !draft) {
      let list; for (let n = 0; n < 100 && !/name="connection"/.test(list?.text ?? ""); n++) { list = await person.go(base(dev)); await wait(50); }
      const connection = ([...list.text.matchAll(/<option value="([^"]+)">site\.test/g)].at(-1) ?? /<mark>site\.test<\/mark><\/span><\/p><input type="hidden" name="connection" value="([^"]+)"/.exec(list.text))[1]; let code; // with one site there is nothing to choose
      for (let n = 0; n < 50; n++) { code = await person.go(`${base(dev)}/new`, { form: { ...hidden(list.text), connection, kind: "machine", name: "The checker" } }); if (code.status !== 409) break; await wait(100); } // its actions are being read
      assert.equal(code.status, 200, code.text.slice(-400)); draft = /mandates\/([\w-]+)">Type them/.exec(code.text)[1]; await person.submit(page, { change: { typed: />\s*([A-Z2-9]{8})<\/pre>/.exec(code.text)[1] } });
    }
    if (title === "Sign the mandate" && !id) {
      const form = await person.go(`${base(dev)}/${draft}`), choose = await person.go(`${base(dev)}/${draft}/check`, { form: { ...hidden(form.text), check: /<pre>(\d{6})<\/pre>/.exec(page.text)[1] } });
      const review = await person.go(`${base(dev)}/${draft}/review`, { form: { ...hidden(choose.text), a0: "1", "v0.0": "0", max_uses: 1, hours: 24, total: 3, days: 1, ...change } }); assert.match(review.text, /Sign this mandate\?/, review.text.slice(-400));
      id = (await person.submit(review, { by: forSite })).url.split("/").pop();
    }
    if (title === "End the mandate") { const at = await person.go(`${base(dev)}/${id}`); if (/End it/.test(at.text)) await person.go(`${base(dev)}/${id}/end`, { form: hidden(at.text) }); }
  }, { forSite });
}
async function withMandates({ more = mandated(), wrap, version = "0.3", args = ["--mandates"], ...options } = {}) {
  const sitePort = await freePort(), dev = await startDev({ port: 0, sitePort, experimental: DRAFTS_03, mandates: { tools: [CHECKED] }, wrap, ...options }), person = browser(), log = console.log, lines = []; let walk; follow.asked = false; follow.more = more;
  try {
    await signUp(dev, person); console.log = l => lines.push(l);
    const code = await main(["--provider", "provider.test", "--handle", HANDLE, "--map", `https://provider.test=${dev.browserOrigin}`, "--connect", "--profile-version", version, ...args, "--listen", String(sitePort), "--json"],
      { say: () => {}, hooks: { pollEvery: 100, patience: 20_000, onReady: link => { walk = follow(link, person, dev); walk.catch(() => {}); } } });
    console.log = log; await walk; const r = JSON.parse(lines.join("\n")); return { code, r, failed: r.results.filter(x => x.status === "FAIL").map(x => `${x.id}: ${x.detail}`), of: r.results.filter(x => x.section === "0016"), section: s => r.results.filter(x => x.section === s) };
  } finally { console.log = log; follow.more = undefined; await dev.close(); }
}

test("0016: the kit passes with a connection of 0.3 and a whole mandate", { timeout: 90_000 }, async () => {
  assert.equal(CHECKED.hash, definitionHash(RESERVE)); // the record of the kit is about what the checker serves
  const { code, r, failed, of } = await withMandates(); assert.deepEqual([failed, r.verdict, r.missing, r.profileVersion, code], [[], "pass", [], "0.3", 0]);
  assert.deepEqual(of.filter(x => x.status !== "PASS"), []); assert.ok(of.length >= 25, String(of.length)); assert.deepEqual(validate(JSON.parse(readFileSync(new URL("../../conformance/report.schema.json", import.meta.url), "utf8")), r), []);
});

test("0016: without --mandates the run looks at the addresses for holders, and the report says that no mandate was made", { timeout: 90_000 }, async () => {
  const { r, failed, of } = await withMandates({ args: [] }); assert.deepEqual([failed, r.verdict], [[], "pass"]); assert.ok(of.length >= 7 && of.length < 12); assert.ok(r.notChecked.some(x => /--mandates/.test(x)));
});

test("0016: a mandate with other limits than asked for is no fault, and the part counts as not done", { timeout: 90_000 }, async () => {
  const { r, failed } = await withMandates({ more: mandated({ total: 5 }) }); assert.deepEqual([failed, r.verdict, r.missing], [[], "incomplete", ["mandates"]]);
});

test("0016: a provider that says too much to a stranger, or lets a use through, fails", { timeout: 90_000 }, async () => {
  const { failed, code } = await withMandates({ wrap: behind((url, body) => { if (url.endsWith("/mandates/status")) return [404, { error: "unknown_holder" }];
    if (url.endsWith("/mandates/uses") && body.length > 100) { const u = JSON.parse(Buffer.from(JSON.parse(body).use, "base64url")); if (u.arguments?.place === "A-2") return [200, { use_id: u.use_id, state: "answered" }]; } }) });
  assert.equal(code, 1); const names = failed.map(x => x.split(":")[0]);
  for (const n of ["0016/a-question-of-an-unknown-holder-gets-401-with-invalid-signature", "0016/a-value-that-the-owner-did-not-choose-gets-not-covered-and-never-reaches-the-site"]) assert.ok(names.includes(n), `${n}\n${failed.join("\n")}`);
});

/** What the person does for --data: types what the page says. change: something else. */
const gives = (change = {}) => Object.assign(async (title, page, person) => { if (title === "Ask your provider one thing") { const p = await person.submit(page); if (wayBack(p)) await person.go(wayBack(p)); } }, { async connect(title, page, person) {
  if (title !== "Connect a site that needs a few things") return false;
  const [, name, zone] = /Name: (.*)\nGuests: 3\nStreet: .*: (Zone .*)\n/.exec(unescape(/<pre>([\s\S]*?)<\/pre>/.exec(page.text)[1])), edit = await person.submit(page); assert.match(edit.text, /What do you want to give this site\?/, edit.text.slice(-300));
  follow.gave = name; const review = await person.submit(edit, { change: { f0: "full", v0: name, f1: "full", v1: "3", f2: "less", l2: zone, ...change } }); assert.match(review.text, /It will get exactly this, once/, review.text.slice(-500));
  await person.submit(review, { form: review.forms.findIndex(f => f.passkey) }); return true;
} });
/** 30 requests a minute are enough for a person, and this one does the work of ten minutes in seconds. */
const unhurried = () => { const store = createMemoryStore(), count = store.count; return Object.assign(store, { count: async (key, ms) => key.startsWith("authorize:") ? 1 : count.call(store, key, ms) }); };
const withData = (more = {}) => withMandates({ store: unhurried(), experimental: { data: true }, mandates: undefined, version: "0.1", args: ["--data"], more: gives(), ...more });
test("0008: the kit passes with a connection that gives data", { timeout: 90_000 }, async () => {
  const { code, r, failed, section } = await withData(); assert.deepEqual([failed, r.verdict, r.missing, code], [[], "pass", [], 0]); assert.deepEqual(section("0008").filter(x => x.status !== "PASS"), []); assert.equal(section("0008").length, 14);
  assert.ok(r.notChecked.some(x => /^The data for one task \(0008\): what the screen.*request_uri of one site opened with the client_id of another/.test(x))); assert.ok(!r.notChecked.some(x => /--data/.test(x)));
});
test("0008: without --data the requests are tried and nothing is given, and the report says so", { timeout: 90_000 }, async () => {
  const { r, failed, section } = await withData({ args: [], more: undefined }); assert.deepEqual([failed, r.verdict], [[], "pass"]); assert.equal(section("0008").length, 6); assert.ok(r.notChecked.some(x => /--connect --data/.test(x)));
});
test("0008: another value than the page asks for is no fault, and the part counts as not done", { timeout: 90_000 }, async () => {
  const { r, failed } = await withData({ more: gives({ v0: "Somebody else" }) }); assert.deepEqual([failed, r.verdict, r.missing], [[], "incomplete", ["data"]]);
});
test("0008: a provider that takes any request, or lets the value go where it must not, fails", { timeout: 120_000 }, async () => {
  const takes = await withData({ args: [], more: undefined, wrap: behind((url, body) => url === "/par" && body.includes("client_assertion=") ? [201, { request_uri: "urn:ietf:params:oauth:request_uri:x", expires_in: 60 }] : undefined) });
  assert.deepEqual(takes.failed.map(x => x.split(":")[0]).sort(), ["a-request-of-a-site-that-did-not-authenticate-with-its-key-is-refused", "a-request-of-a-site-without-policy-uri-is-refused", "a-request-that-breaks-a-rule-is-refused-whole-with-invalid-authorization-details"].map(x => `0008/${x}`));
  assert.match(takes.failed.find(x => /breaks-a-rule/.test(x)), /version 2: status 201.*one-time-code/);
  // The value in the way back, in the refresh, and an item that nobody asked for.
  let kept; const leaky = await withData({ wrap: listener => (req, res) => {
    const end = res.end.bind(res), head = res.writeHead; let hold;
    res.writeHead = (status, headers) => { if (headers?.location?.includes("/agent/callback") && kept === undefined && follow.gave) { const u = new URL(headers.location); u.searchParams.set("name", follow.gave); headers = { ...headers, location: u.href }; } hold = [status, headers]; return res; };
    res.end = body => { if (req.url.startsWith("/token")) { try { const v = JSON.parse(body); if (v.authorization_details) { v.authorization_details[0].data.email = { form: "full", value: "a@b.example" }; kept = v.authorization_details; } else if (kept && v.access_token) v.authorization_details = kept; body = JSON.stringify(v); } catch { /* no JSON */ } }
      if (hold) { const [status, headers] = hold; if (headers) for (const k of Object.keys(headers)) if (/^content-length$/i.test(k)) delete headers[k]; head.call(res, status, headers); } return end(body); };
    return listener(req, res);
  } });
  assert.deepEqual(leaky.failed.map(x => x.split(":")[0]), ["the-address-that-brings-the-person-back-has-no-value-in-it", "it-has-only-items-that-the-site-asked-for-each-with-a-value-of-its-type", "a-refresh-brings-no-data"].map(x => `0008/${x}`)); assert.match(leaky.failed[1], /email was not asked for/);
});

/** What the person does for --provider-change. bring: changes the list that the page gives. take: changes the file before it is pasted. */
const moving = ({ bring = x => x, take = x => x } = {}) => { let brought = false, taken = false; return async (title, page, person, dev) => {
  const at = `${dev.browserOrigin}/connections`;
  if (title === "Bring the list of an old provider" && !brought) { brought = true;
    const list = await person.submit(await person.go(`${at}/arrive`), { form: "/arrive", change: { list: bring(unescape(/<pre>([\s\S]*?)<\/pre>/.exec(page.text)[1])) } }); assert.match(list.text, /From .*old-/, list.text.slice(-400));
    const opened = await person.submit(list, { form: "/arrive/0/go" }); await person.go(/^0; url=(.*)$/.exec(opened.headers.refresh)[1]); }
  if (title === "Take the list to another provider" && !taken) { taken = true;
    const review = await person.submit(await person.go(`${at}/leave`), { change: { to: /<pre>([^<]*)<\/pre>/.exec(page.text)[1] } }), file = await person.submit(review); assert.match(file.headers["content-disposition"] ?? "", /agent-connections\.json/, file.text.slice(-300));
    await person.submit(page, { change: { typed: take(file.text) } }); }
}; };
const withChange = (more = {}) => withMandates({ store: unhurried(), experimental: { providerChange: true }, mandates: undefined, version: "0.1", args: ["--provider-change"], more: moving(), ...more });
test("0017: the kit passes with a list that arrives and one that is taken away", { timeout: 90_000 }, async () => {
  const { code, r, failed, section } = await withChange(); assert.deepEqual([failed, r.verdict, r.missing, code], [[], "pass", [], 0]); assert.deepEqual(section("0017").filter(x => x.status !== "PASS"), []); assert.equal(section("0017").length, 16);
  assert.ok(!r.notChecked.some(x => /--provider-change/.test(x))); assert.ok(r.notChecked.some(x => /^Changing provider \(0017\): that the list takes a passkey/.test(x)));
});
test("0017: without the option only the metadata is read; with it, a provider that does not have the module gets no pass", { timeout: 90_000 }, async () => {
  const bare = await withChange({ args: [], more: undefined }); assert.deepEqual([bare.failed, bare.r.verdict, bare.section("0017").length], [[], "pass", 1]); assert.ok(bare.r.notChecked.some(x => /--provider-change/.test(x)));
  const none = await withChange({ experimental: {}, more: undefined, args: ["--provider-change", "--data"] }); assert.deepEqual([none.failed, none.r.verdict, none.r.missing], [[], "incomplete", ["data", "change"]]);
});
test("0017: a provider that tells the site who comes, hands on no statement, or makes a list that says too much, fails", { timeout: 120_000 }, async () => {
  const names = x => x.failed.map(y => y.split(":")[0].slice(5));
  // The door gets the address in its query, and the statement never arrives: a site that takes one is not known as such.
  const loud = await withChange({ wrap: listener => (req, res) => { const head = res.writeHead; res.writeHead = (status, headers) => head.call(res, status, headers?.refresh ? { ...headers, refresh: `${headers.refresh}?agent=you@provider.test` } : headers); return listener(req, res); },
    more: moving({ bring: text => { const v = JSON.parse(text); for (const c of v.connections) delete c.statement; return JSON.stringify(v); } }) });
  assert.deepEqual(names(loud), ["a-line-of-the-list-opens-the-site-s-own-door-with-nothing-about-the-person-in-the-address", "the-id-token-hands-on-the-old-provider-s-statement-for-that-site-unchanged"]);
  const wide = await withChange({ more: moving({ take: text => { const v = JSON.parse(text), i = v.connections.findIndex(c => c.statement); v.connections[1 - i].statement = v.connections[i].statement; v.connections[i].refresh_token = "x"; const [h, , s] = v.connections[i].statement.split("."), q = JSON.parse(Buffer.from(v.connections[i].statement.split(".")[1], "base64url"));
    v.connections[i].statement = [h, Buffer.from(JSON.stringify({ ...q, aud: "https://other.test/.well-known/agent-client/client.json", exp: q.iat + 30 * 86400 })).toString("base64url"), s].join("."); return JSON.stringify(v); } }) });
  assert.deepEqual(names(wide).sort(), ["a-site-that-does-not-take-statements-has-none-on-the-list", "the-list-has-no-token-key-message-or-permission", "the-statement-is-about-this-connection-this-site-and-the-address-that-the-person-typed", "the-statement-is-signed-by-this-provider-in-form", "the-statement-lives-at-most-7-days-and-has-a-jti-of-at-least-128-bits"]);
});

// Proposal 0015: the checker is a second provider. What the person does is what a screen of a product would call.
const talking = ({ early, words = x => x } = {}) => { const done = new Set(); return async (title, page, person, dev) => {
  const api = dev.provider.people, id = (await dev.account.agents.byHandle(HANDLE)).id, copy = unescape(/<pre>([\s\S]*?)<\/pre>/.exec(page.text)?.[1] ?? ""), once = async (t, fn) => { if (title === t && !done.has(t)) { done.add(t); await fn(); } };
  const contact = async () => { const [c] = (await api.contacts(id)).filter(x => x.state === "open"); assert.match(c.address, /^check-[a-z]{8}@site\.test$/); return c.contact; };
  await once("Accept a contact request", async () => { const [k] = await api.knocks(id); assert.equal(k.from, copy); await early?.(dev, id); await api.accept(id, k.knock); });
  await once("Answer a message", async () => {
    const c = await contact(); let got; for (let n = 0; n < 100 && !got; n++) { [got] = await api.messages(id, c); await wait(20); } assert.match(got.text, new RegExp(copy)); assert.equal((await api.messages(id, c)).length, 1);
    const d = await api.prepareMessage(id, { contact: c, text: words(copy), aiGenerated: false, inReplyTo: got.message }); await api.approve(id, d.approval, { verified: true }); });
  await once("End the contact", async () => { await api.end(id, await contact()); });
}; };
const withPeople = (more = {}) => withMandates({ store: unhurried(), experimental: { people: true }, people: { onEvent() {}, onReport() {} }, mandates: undefined, version: "0.1", args: ["--people"], more: talking(), ...more });
test("0015: the kit passes with a contact that is asked for, accepted, used and ended", { timeout: 90_000 }, async () => {
  const { code, r, failed, section } = await withPeople(); assert.deepEqual([failed, r.verdict, r.missing, code], [[], "pass", [], 0]); assert.deepEqual(section("0015").filter(x => x.status !== "PASS"), []); assert.equal(section("0015").length, 58);
  assert.ok(!r.notChecked.some(x => /--connect --people/.test(x))); assert.ok(r.notChecked.some(x => /^People \(0015\): what the screens show/.test(x)));
});
test("0015: without the option nobody is asked and the inbox is tried; with it, a provider without the module gets no pass", { timeout: 90_000 }, async () => {
  const heard = [], bare = await withPeople({ args: [], more: undefined, people: { onEvent: e => { heard.push(e); }, onReport: r => { heard.push(r); } } }); assert.deepEqual([bare.failed, bare.r.verdict, bare.section("0015").length, heard], [[], "pass", 46, []]); assert.ok(bare.r.notChecked.some(x => /--connect --people/.test(x)));
  const none = await withPeople({ experimental: {}, people: undefined, more: undefined }); assert.deepEqual([none.failed, none.r.verdict, none.r.missing, none.section("0015")], [[], "incomplete", ["people"], []]);
});
/** In front of the kit: change(call) is asked for each request to the people inbox, and may answer for it. */
const inFront = change => listener => (req, res) => {
  if (req.url !== "/people/inbox") return listener(req, res); const chunks = []; req.on("data", x => chunks.push(x)); req.on("end", () => { const raw = Buffer.concat(chunks); let m; try { m = JSON.parse(raw).params.message; } catch { /* no message */ }
    if (change({ req, res, m })) return; listener(Object.assign(Readable.from(raw.length ? [raw] : []), { method: req.method, url: req.url, headers: req.headers, socket: req.socket }), res); });
};
test("0015: an inbox that says who exists, or that takes any token, fails", { timeout: 120_000 }, async () => {
  const names = x => x.failed.map(y => y.split(":")[0].slice(5)), to = m => m?.metadata?.["urn:agent-handle:ext:people:1"]?.to;
  const tells = await withPeople({ args: [], more: undefined, wrap: inFront(({ res, m }) => { if (to(m) === HANDLE) res.setHeader("x-known", "1"); return false; }) }); assert.deepEqual(names(tells), ["the-answer-is-the-same-if-the-address-does-not-exist"]); assert.equal(tells.r.verdict, "fail");
  const open = await withPeople({ args: [], more: undefined, wrap: inFront(({ req, res, m }) => { if (!m || !/\./.test(req.headers.authorization ?? "")) return false; res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { message: { messageId: "A".repeat(22), contextId: m.contextId, role: "ROLE_AGENT", parts: [{ data: { received: m.messageId } }], extensions: ["urn:agent-handle:ext:people:1"] } } })); return true; }) });
  assert.equal(names(open).filter(x => /^a-token-.*-is-answered-with-401$/.test(x)).length, 12); assert.equal(open.r.verdict, "fail");
});
