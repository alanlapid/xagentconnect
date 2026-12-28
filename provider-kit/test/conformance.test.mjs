// The kit against the checker, with a real connection made by a stand-in person: what `npm run dev` and `npm run check` do.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { startDev, HANDLE } from "../dev/server.mjs";
import { main } from "../../conformance/xac-check.mjs";
import { validate } from "../../conformance/lib/validate.mjs";
import { browser, freePort, unescape, wayBack } from "./person.mjs";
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
    if (wayBack(page)) { page = await person.go(wayBack(page)); continue; }
    if (/^Connect|^The last connection/.test(title)) {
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
      "SKIP 8.3/key-endorsements: none published (required only after a rotation)", ...(inboxOnly ? ["SKIP 8/actions: the provider does not list agent:act (inbox only)"] : [])]);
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
