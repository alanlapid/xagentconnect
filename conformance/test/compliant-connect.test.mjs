// A provider that keeps every rule, in a way that the checks of a code exchange must allow for: it spends an authorization
// code at the first request that it refuses, whatever the reason. It must pass, with more connections made by the person.
// The provider is the starter kit behind that rule, and the person is the stand-in of the kit's own tests.
// Run: node --test conformance/test/compliant-connect.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { startDev, HANDLE } from "../../provider-kit/dev/server.mjs";
import { browser, freePort, unescape, wayBack } from "../../provider-kit/test/person.mjs";
import { main } from "../xac-check.mjs";

const wait = ms => new Promise(done => setTimeout(done, ms));

/** Does what the checker's page asks, for an inbox-only provider, and counts the connections it allowed. */
async function follow(link, person, dev, count) {
  let page = await person.go(link);
  for (let n = 0; n < 600; n++) {
    const title = unescape(/<h1>(.*?)<\/h1>/.exec(page.text)?.[1] ?? "");
    if (/finished/.test(title)) return;
    if (wayBack(page)) { page = await person.go(wayBack(page)); continue; }
    if (/^Connect|^The last connection/.test(title)) { count.push(title); page = await person.submit(await person.submit(page)); continue; }
    if (title === "Reply to the newest message") {
      const word = /<pre>([^<]*)<\/pre>/.exec(page.text)[1], home = await person.go(`${dev.browserOrigin}/connections/`);
      for (const [, id] of home.text.matchAll(/messages\/([\w-]+)"/g)) { const m = await person.go(`${dev.browserOrigin}/connections/messages/${id}`);
        if (m.text.includes(word) && !m.text.includes("You replied")) await person.submit(await person.submit(m, { form: "review", change: { text: word } })); }
    }
    await wait(50);
    try { page = await person.go(`${new URL(link).origin}/`); } catch { return; } // it has closed
  }
  throw new Error("the check did not finish");
}

test("6.1: a provider that spends a code at any refused request, and is right otherwise, passes", { timeout: 90_000 }, async () => {
  const spent = new Set(), titles = []; let refusedAsSpent = 0;
  const wrap = listener => async (req, res) => {
    if (req.method === "POST" && req.url.startsWith("/token")) {
      const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks), form = new URLSearchParams(raw.toString("utf8")), code = form.get("code");
      req = Object.assign(Readable.from([raw]), { method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, socket: req.socket, httpVersion: req.httpVersion });
      if (form.get("grant_type") === "authorization_code" && code) {
        if (spent.has(code)) { refusedAsSpent++; return res.writeHead(400, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ error: "invalid_grant" })); }
        const end = res.end.bind(res); res.end = (...a) => { if (res.statusCode >= 400) spent.add(code); return end(...a); };
      }
    }
    return listener(req, res);
  };
  const sitePort = await freePort(), dev = await startDev({ port: 0, sitePort, inboxOnly: true, wrap }), person = browser(), log = console.log, lines = []; let walk;
  try {
    await person.submit(await person.go(`${dev.browserOrigin}/account/setup`), { change: { code: dev.code } }); console.log = l => lines.push(l);
    const code = await main(["--provider", "https://provider.test", "--handle", HANDLE, "--map", `https://provider.test=${dev.browserOrigin}`, "--connect", "--listen", String(sitePort), "--json"],
      { say: () => {}, hooks: { pollEvery: 100, patience: 20_000, onReady: link => { walk = follow(link, person, dev, titles); walk.catch(() => {}); } } });
    console.log = log; await walk; const r = JSON.parse(lines.join("\n")), of = s => r.results.filter(x => x.status === s);
    assert.ok(refusedAsSpent > 0, "no code was refused as spent, so this test shows nothing");
    assert.deepEqual([of("FAIL").map(x => `${x.id}: ${x.detail}`), of("WARN").map(x => x.id), r.verdict, r.missing, code], [[], [], "pass", [], 0]);
    // One code showed that a missing assertion is refused, and another that a forged one is. The rest could not be shown, and says so.
    const pass = of("PASS").map(x => x.id);
    for (const id of ["6.1/a-code-is-refused-with-the-wrong-pkce-verifier", "6.4/a-code-is-not-exchanged-for-a-client-with-private-key-jwt-without-an-assertion", "6.1/a-code-is-not-exchanged-with-a-client-assertion-signed-by-another-key"]) assert.ok(pass.includes(id), id);
    assert.equal(of("SKIP").filter(x => x.id.startsWith("6.1/a-code-is-not-exchanged-with-a-client-assertion-")).length, 7);
    assert.deepEqual(titles.filter(t => /once more|for the tokens/.test(t)), ["Connect once more", "Connect again, for the tokens"]);
  } finally { console.log = log; await dev.close(); }
});
