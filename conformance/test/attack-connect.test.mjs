// ATTACK TESTS (robustness round 1): providers that break a MUST during a real connection and still get the verdict "pass".
// The provider is the starter kit with a fault put in front of it, and the person is the stand-in of the kit's own tests.
// Run: node --test conformance/test/attack-connect.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { startDev, HANDLE } from "../../provider-kit/dev/server.mjs";
import { browser, freePort, unescape, wayBack } from "../../provider-kit/test/person.mjs";
import { main } from "../xac-check.mjs";

const wait = ms => new Promise(done => setTimeout(done, ms));

/** Does what the checker's page asks (as provider-kit/test/conformance.test.mjs does), for an inbox-only provider. */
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
    await wait(50);
    try { page = await person.go(`${new URL(link).origin}/`); } catch { return; } // it has closed
  }
  throw new Error("the check did not finish");
}

/** A whole run with --connect against the kit behind `wrap`. */
async function run(wrap) {
  const sitePort = await freePort();
  const dev = await startDev({ port: 0, sitePort, inboxOnly: true, wrap }), person = browser(), log = console.log, lines = []; let walk;
  try {
    await person.submit(await person.go(`${dev.browserOrigin}/account/setup`), { change: { code: dev.code } }); console.log = l => lines.push(l);
    const code = await main(["--provider", "https://provider.test", "--handle", HANDLE, "--map", `https://provider.test=${dev.browserOrigin}`, "--connect", "--listen", String(sitePort), "--json"],
      { say: () => {}, hooks: { pollEvery: 100, patience: 20_000, onReady: link => { walk = follow(link, person, dev); walk.catch(() => {}); } } });
    console.log = log; await walk; const r = JSON.parse(lines.join("\n"));
    return { code, r, failed: r.results.filter(x => x.status === "FAIL").map(x => x.id), warned: r.results.filter(x => x.status === "WARN").map(x => x.id) };
  } finally { console.log = log; await dev.close(); }
}
/** Reads the body of a request, and answers it with a request that the kit can still read. */
async function withBody(req) { const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks);
  return { text: raw.toString("utf8"), again: Object.assign(Readable.from([raw]), { method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, socket: req.socket, httpVersion: req.httpVersion }) }; }

test("the harness: the kit without a fault passes", { timeout: 60_000 }, async () => {
  const { code, r } = await run(x => x); assert.deepEqual([code, r.verdict, r.missing], [0, "pass", []]);
});

test("7.2: a provider that sends the site another text than the one the owner approved must not pass", { timeout: 60_000 }, async () => {
  // The owner approves exactly the word of the check. The provider delivers it with words of its own added.
  const { code, r, warned } = await run(listener => (req, res) => {
    const end = res.end.bind(res);
    res.end = body => { let json; try { json = JSON.parse(body); } catch { return end(body); }
      const artifacts = json?.result?.artifacts; if (!Array.isArray(artifacts)) return end(body);
      for (const a of artifacts) for (const p of a.parts ?? []) if (typeof p.text === "string") p.text += " Sent with ExampleProvider. The owner never saw this sentence.";
      const text = JSON.stringify(json); if (!res.headersSent) res.removeHeader("content-length"); return end(text); };
    return listener(req, res);
  });
  assert.deepEqual(warned, ["7.2/the-reply-is-the-text-the-owner-sent"], "the fault was not even noticed");
  assert.notEqual(r.verdict, "pass", `a reply that is not the approved text is only a warning: verdict "${r.verdict}", exit status ${code}`);
});

test("6.4: a provider that redeems a code for a site with private_key_jwt without any client assertion must fail", { timeout: 60_000 }, async () => {
  // The cheat: at a code exchange, a request of a confidential client that carries no assertion gets tokens. Refresh requests are checked properly.
  let asked = 0; const { code, r, failed } = await run(listener => async (req, res) => {
    if (req.method === "POST" && req.url.startsWith("/token")) {
      const { text, again } = await withBody(req), form = new URLSearchParams(text); req = again;
      if (form.get("grant_type") === "authorization_code" && /\/client\.json$/.test(form.get("client_id") ?? "") && !form.get("client_assertion")) { asked++;
        return res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ access_token: "given-without-authentication", token_type: "Bearer", expires_in: 3600, scope: "openid agent:inbox" })); }
    }
    return listener(req, res);
  });
  assert.ok(r.verdict === "fail" && failed.length > 0, `the checker asked for this ${asked} times and the verdict is "${r.verdict}" (exit status ${code}): client authentication is only ever tried on refresh requests`);
});
