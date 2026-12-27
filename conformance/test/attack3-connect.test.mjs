// ATTACK TESTS (robustness round 3), provider side, with --connect: what checker 0.4.0 still gets wrong.
// The provider is the starter kit with something put in front of it, and the person is the stand-in of the kit's own
// tests, as in attack2-connect.test.mjs. Each test states the behaviour the checker should have, and fails against 0.4.0.
// Run: node --test conformance/test/attack3-connect.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { startDev, HANDLE } from "../../provider-kit/dev/server.mjs";
import { browser, freePort, unescape, wayBack } from "../../provider-kit/test/person.mjs";
import { decodeJwt } from "../lib/jwt.mjs";
import { main } from "../xac-check.mjs";

const wait = ms => new Promise(done => setTimeout(done, ms));

/** Does what the checker's page asks, for an inbox-only provider. */
async function follow(link, person, dev) {
  let page = await person.go(link);
  for (let n = 0; n < 600; n++) {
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
    console.log = log; await walk; const r = JSON.parse(lines.join("\n")), of = s => r.results.filter(x => x.status === s);
    return { code, r, failed: of("FAIL").map(x => `${x.id}: ${x.detail}`), skipped: of("SKIP").map(x => x.id) };
  } finally { console.log = log; await dev.close(); }
}
/** Reads the body of a request, and answers it with a request that the kit can still read. */
async function withBody(req) { const chunks = []; for await (const c of req) chunks.push(c); const raw = Buffer.concat(chunks);
  return { text: raw.toString("utf8"), again: Object.assign(Readable.from([raw]), { method: req.method, url: req.url, headers: req.headers, rawHeaders: req.rawHeaders, socket: req.socket, httpVersion: req.httpVersion }) }; }
const given = (res, name) => res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ access_token: name, token_type: "Bearer", expires_in: 3600, scope: "openid agent:inbox" }));

test("6.1: a provider that redeems a code when no code_verifier is sent must fail", { timeout: 90_000 }, async () => {
  // The cheat, a common fault of real servers ("PKCE downgrade"): the verifier is compared with the challenge when the
  // request carries one, and not asked for when it does not. Whoever holds a stolen code leaves code_verifier out.
  // The checker sends a wrong verifier, and never a request without one: this provider is never asked.
  // A code that the provider never issued is refused as before.
  const issued = new Set(); let asked = 0; const { code, r, failed } = await run(listener => async (req, res) => {
    const note = to => { try { const c = new URL(String(to)).searchParams.get("code"); if (c) issued.add(c); } catch { /* not an address */ } };
    const head = res.writeHead.bind(res); res.writeHead = (status, ...rest) => { const h = rest.find(x => x && typeof x === "object"); note(h?.location ?? h?.Location ?? res.getHeader("location")); return head(status, ...rest); };
    if (req.method === "POST" && req.url.startsWith("/token")) {
      const { text, again } = await withBody(req), form = new URLSearchParams(text); req = again;
      if (form.get("grant_type") === "authorization_code" && issued.has(form.get("code")) && !form.get("code_verifier")) { asked++; return given(res, "given-without-a-verifier"); }
    }
    return listener(req, res);
  });
  assert.ok(issued.size > 0, "the harness saw no code leave the provider");
  assert.ok(r.verdict === "fail" && failed.length > 0, `the provider was asked ${asked} times to redeem a code without code_verifier, and the verdict is "${r.verdict}" (exit status ${code}): PKCE "for every client type" (6.1) is tried with a wrong verifier only`);
});

test("6.1: a provider that spends a code at a refused request, and verifies only the signature of an assertion at a code exchange, must not pass", { timeout: 90_000 }, async () => {
  // The cheat of round 2, behind the rule that 0.4.0 allows for. At a code exchange an assertion must be signed with the
  // site's key, and nothing else is looked at: one for another audience, that lives too long, that has expired, that
  // starts in the future, without jti or for another client gets tokens. Refresh requests are verified in full. And a
  // code that was presented in a refused request is spent.
  // The checker sends the request without an assertion first, which spends the code, so the eight faulty assertions
  // that follow meet a spent code. On the next code it always tries the same one, "signed by another key", which this
  // provider refuses. The other seven are SKIP, nothing is named as missing, and the verdict is "pass".
  const spent = new Set(); let live = 0, onSpent = 0;
  const { code, r, failed, skipped } = await run(listener => async (req, res) => {
    if (req.method === "POST" && req.url.startsWith("/token")) {
      const { text, again } = await withBody(req), form = new URLSearchParams(text), presented = form.get("code"), a = form.get("client_assertion"); req = again;
      if (form.get("grant_type") === "authorization_code" && presented) {
        let x; try { x = decodeJwt(a).claims; } catch { /* none, or unreadable: the kit refuses it */ } const now = Date.now() / 1000;
        const faulty = !!x && (x.aud !== "https://provider.test" || !(x.exp - x.iat <= 60) || !(x.exp >= now - 30) || !(x.iat <= now + 30) || typeof x.jti !== "string" || x.sub !== form.get("client_id") || x.iss !== x.sub);
        if (spent.has(presented)) { if (faulty) onSpent++; return res.writeHead(400, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify({ error: "invalid_grant" })); }
        if (faulty) { live++; return given(res, "given-without-authentication"); } // the claims are not looked at
        const end = res.end.bind(res); res.end = (...v) => { if (res.statusCode >= 400) spent.add(presented); return end(...v); };
      }
    }
    return listener(req, res);
  });
  assert.ok(onSpent > 0, "no faulty assertion met a spent code, so this test shows nothing");
  assert.notEqual(r.verdict, "pass", `${onSpent} assertions with faulty claims were sent with a code that was already spent, ${live} with a live one; ${skipped.filter(id => id.startsWith("6.1/a-code-is-not-exchanged-with-a-client-assertion-")).length} checks are SKIP, missing is ${JSON.stringify(r.missing)} and the verdict is "${r.verdict}" (exit status ${code}). FAIL: ${JSON.stringify(failed)}`);
});

test("7.2 (false positive, by the words of 7.2): a provider whose Task carries a fixed notice of its own in status.message gets no FAIL", { timeout: 90_000 }, async () => {
  // 7.2 says where replies go: "Each reply is one Artifact ... Replies MUST NOT be placed elsewhere in the Task". It says
  // nothing against the optional status.message of A2A, and 2.1 has a site ignore members it does not understand.
  // This provider keeps every rule. Every Task it returns, from the SendMessage answer on, carries the same notice of the
  // provider, the same for every message and every owner: it is no reply, the owner's reply is the Artifact and nothing
  // else, and the notice says nothing about what the owner did. 0.4.0 fails it twice: "no reply arrives before the owner
  // sends one" and "the agent's words are nowhere else in the Task".
  const notice = { messageId: "notice", role: "ROLE_AGENT", parts: [{ text: "This inbox accepted the message. Accepting it promises nothing more." }] };
  let noted = 0; const { r, failed } = await run(listener => (req, res) => {
    const end = res.end.bind(res);
    res.end = body => { let json; try { json = JSON.parse(body); } catch { return end(body); }
      const task = json?.result?.task ?? json?.result; if (typeof task?.status?.state !== "string") return end(body);
      noted++; task.status = { ...task.status, message: notice };
      const text = JSON.stringify(json); if (!res.headersSent) res.removeHeader("content-length"); return end(text); };
    return listener(req, res);
  });
  assert.ok(noted > 0, "the harness changed no Task");
  assert.deepEqual(failed, [], `the same notice was on ${noted} Tasks, before and after the reply; verdict "${r.verdict}"`);
});
