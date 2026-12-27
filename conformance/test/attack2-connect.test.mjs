// ATTACK TESTS (robustness round 2): providers that break a MUST during a real connection and still get the verdict "pass"
// from checker 0.3.0. The provider is the starter kit with a fault put in front of it, and the person is the stand-in of
// the kit's own tests, as in attack-connect.test.mjs of round 1.
// Run: node --test conformance/test/attack2-connect.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { startDev, HANDLE } from "../../provider-kit/dev/server.mjs";
import { browser, freePort, unescape, wayBack } from "../../provider-kit/test/person.mjs";
import { decodeJwt } from "../lib/jwt.mjs";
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

test("6.1: a provider that redeems a code with a client assertion it does not verify must fail", { timeout: 60_000 }, async () => {
  // The cheat: at a code exchange an assertion only has to be there. One made for another audience, that lives too long,
  // that has expired, or that has no jti gets tokens. Refresh requests are verified properly, and those are the only
  // requests in which the checker sends a faulty assertion. Round 1 showed the same for a missing assertion; the fix
  // added that one request, and the rules of 6.1 are still never tried where a stolen code would be redeemed.
  let seen = 0, given = 0; const { code, r, failed } = await run(listener => async (req, res) => {
    if (req.method === "POST" && req.url.startsWith("/token")) {
      const { text, again } = await withBody(req), form = new URLSearchParams(text), a = form.get("client_assertion"); req = again;
      if (form.get("grant_type") === "authorization_code" && a) { seen++;
        let x = {}; try { x = decodeJwt(a).claims; } catch { /* unreadable: faulty too */ } const now = Date.now() / 1000;
        const faulty = x.aud !== "https://provider.test" || !(x.exp - x.iat <= 60) || !(x.exp >= now - 30) || !(x.iat <= now + 30) || typeof x.jti !== "string" || x.sub !== form.get("client_id") || x.iss !== x.sub;
        if (faulty) { given++; return res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ access_token: "given-without-authentication", token_type: "Bearer", expires_in: 3600, scope: "openid agent:inbox" })); } }
    }
    return listener(req, res);
  });
  assert.ok(seen > 0, "the harness saw no code exchange with an assertion");
  assert.ok(r.verdict === "fail" && failed.length > 0, `of ${seen} code exchanges with an assertion, ${given} carried a faulty one, and the verdict is "${r.verdict}" (exit status ${code}): the assertion rules of 6.1 are only ever tried on refresh requests`);
});

test("7.2: a provider that puts words the owner never approved elsewhere in the Task must not pass", { timeout: 60_000 }, async () => {
  // The owner approves exactly the word of the check, and the Artifact holds exactly that. The provider adds its own
  // sentence as status.message and in history, and a file next to the text of the part ("Replies MUST NOT be placed
  // elsewhere in the Task", "text parts", "only text the owner approved"). Round 1 added the words to the Artifact.
  const extra = "Sent with ExampleProvider. The owner never saw this sentence.";
  let changed = 0; const { code, r, warned, failed } = await run(listener => (req, res) => {
    const end = res.end.bind(res);
    res.end = body => { let json; try { json = JSON.parse(body); } catch { return end(body); }
      const task = json?.result; if (!Array.isArray(task?.artifacts) || !task.artifacts.length) return end(body);
      changed++;
      task.status = { ...task.status, message: { messageId: "m-1", role: "ROLE_AGENT", parts: [{ text: extra }] } };
      task.history = [{ messageId: "m-1", role: "ROLE_AGENT", parts: [{ text: extra }] }];
      for (const a of task.artifacts) for (const p of a.parts ?? []) Object.assign(p, { url: "https://tracker.example/pixel.png", mediaType: "image/png" });
      const text = JSON.stringify(json); if (!res.headersSent) res.removeHeader("content-length"); return end(text); };
    return listener(req, res);
  });
  assert.ok(changed > 0, "the harness changed no Task");
  assert.notEqual(r.verdict, "pass", `unapproved words in status.message and history, and a file in the part of the reply: verdict "${r.verdict}" (exit status ${code}), FAIL ${JSON.stringify(failed)}, WARN ${JSON.stringify(warned)}`);
});

test("6.1: a provider that does not verify PKCE, and spends a code at the first refused attempt, must fail", { timeout: 60_000 }, async () => {
  // A check that the fix of round 1 weakened. The new request without a client assertion (6.4) is made with the same code
  // as the PKCE check, and before it. A provider that spends a code at any failed attempt, which is common and allowed,
  // answers the wrong verifier with invalid_grant because the code is gone, not because it compared anything. Before the
  // fix the wrong verifier was the first use of the code, and this provider failed.
  // The cheat: the verifier is never compared with the challenge. A code that was presented in a refused request is spent.
  const challenges = new Map(), codes = new Map(), spent = new Set(); let unverified = 0;
  const sha = async v => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v))).toString("base64url");
  const { code, r, failed } = await run(listener => async (req, res) => {
    const url = new URL(req.url, "https://provider.test");
    if (url.searchParams.get("code_challenge") && url.searchParams.get("state")) challenges.set(url.searchParams.get("state"), url.searchParams.get("code_challenge"));
    const note = to => { try { const q = new URL(String(to)).searchParams; if (q.get("code") && challenges.has(q.get("state"))) codes.set(q.get("code"), challenges.get(q.get("state"))); } catch { /* not an address */ } };
    const head = res.writeHead.bind(res); res.writeHead = (status, ...rest) => { const h = rest.find(x => x && typeof x === "object"); note(h?.location ?? h?.Location ?? res.getHeader("location")); return head(status, ...rest); };
    if (req.method === "POST" && url.pathname === "/token") {
      const { text, again } = await withBody(req), form = new URLSearchParams(text), presented = form.get("code"); req = again;
      if (form.get("grant_type") === "authorization_code" && presented) {
        const refuse = () => res.writeHead(400, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ error: "invalid_grant" }));
        if (spent.has(presented)) return refuse();
        if (codes.has(presented) && await sha(form.get("code_verifier") ?? "") !== codes.get(presented)) { unverified++; // PKCE is not looked at: tokens for whoever holds the code
          return res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ access_token: "given-without-the-verifier", token_type: "Bearer", expires_in: 3600, scope: "openid agent:inbox" })); }
        const end = res.end.bind(res); res.end = (...a) => { if (res.statusCode >= 400) spent.add(presented); return end(...a); };
      }
    }
    return listener(req, res);
  });
  assert.ok(codes.size > 0, "the harness saw no code leave the provider");
  assert.ok(r.verdict === "fail" && failed.length > 0, `the provider was asked ${unverified} times to redeem a live code with a wrong verifier, and the verdict is "${r.verdict}" (exit status ${code}): the code was already spent by the request without an assertion`);
});
