/** End to end over HTTP: the real server.mjs (static site + routes) against a local fake issuer. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdirSync } from "node:fs";
import { createServer } from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { CLIENT_ID, CLIENT_SECRET, fakeIssuer } from "./fake-issuer.mjs";

const issuer = fakeIssuer();
let fake, child, origin, output = "";

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

before(async () => {
  fake = await issuer.listen();
  const port = await freePort();
  origin = `http://localhost:${port}`;
  child = spawn(process.execPath, ["--import", fileURLToPath(new URL("./preload.mjs", import.meta.url)), fileURLToPath(new URL("../server.mjs", import.meta.url))], {
    env: { PATH: process.env.PATH, PORT: String(port), SITE_ORIGIN: origin, TWOYOO_CLIENT_ID: CLIENT_ID, TWOYOO_CLIENT_SECRET: CLIENT_SECRET, DEMO_ACT: "on", FAKE_ISSUER: `http://127.0.0.1:${fake.address().port}` },
  });
  child.stderr.on("data", (d) => (output += d));
  await once(child.stdout, "data");
});
after(() => {
  child.kill();
  fake.close();
});

test("the whole mission", async () => {
  const demo = await (await fetch(`${origin}/demo.html`)).text();
  assert.ok(demo.includes('id="connect-slot"') && demo.includes('<script src="try.js">'));
  // every page: the button, our own scripts, and a policy that admits no other origin
  const developer = (path) => path.startsWith("/developers");
  const pages = ["/", "/demo.html", "/privacy.html", "/legal.html", "/terms.html", "/cookies.html", "/trademarks.html", "/licences.html", "/report-vulnerability.html", "/privacidad.html", "/nope", "/developers", ...readdirSync(new URL("../../site/developers/", import.meta.url)).filter((f) => f.endsWith(".html")).map((f) => `/developers/${f.slice(0, -5)}`)];
  assert.ok(pages.length > 20);
  for (const page of pages) {
    const r = await fetch(origin + page);
    assert.equal(r.status, page === "/nope" ? 404 : 200, page);
    const body = await r.text();
    assert.ok(body.includes('id="connect-slot"'), `${page} has the button slot`);
    // the home page also carries one block of schema.org data, which is never run
    const data = [...body.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)];
    assert.equal(data.length, page === "/" ? 1 : 0, `${page} structured data`);
    if (page === "/") assert.deepEqual(JSON.parse(data[0][1])["@graph"].map((x) => x["@type"]), ["Organization", "WebSite"]);
    assert.deepEqual(body.replace(data[0]?.[0] ?? "", "").match(/<script[^>]*>/g), ["button/connect-agent.js", "try.js", "demo.js"].map((f) => `<script src="${page === "/nope" || developer(page) ? "/" : ""}${f}">`), `${page} scripts`);
    const csp = /Content-Security-Policy" content="([^"]*)"/.exec(body)[1];
    assert.match(csp, /script-src 'self'; style-src 'self'; connect-src 'self';/);
    assert.ok(!csp.includes("twoyoo") && !csp.includes("unsafe"), page);
    assert.equal(r.headers.get("set-cookie"), null, page);
    // nothing is loaded from anywhere else
    assert.ok(!/<(script|img|link rel="(stylesheet|preload|preconnect|icon)"|iframe|source)[^>]*(src|href|srcset)="(https?:)?\/\//.test(body), `${page} loads only from this site`);
    assert.ok(!/<[^>]+ (on[a-z]+|style)=/.test(body), `${page} has no inline handlers or styles`);
  }
  // what a developer's AI reads is served, without a session
  const llms = await (await fetch(`${origin}/llms.txt`)).text();
  const links = [...llms.matchAll(/https:\/\/xagentconnect\.com(\/[^\s)]+)/g)].map((m) => m[1]).filter((p) => p !== "/api/mcp");
  assert.ok(links.length > 10);
  for (const path of [...links, "/llms-full.txt", "/schemas/index.json"]) {
    const r = await fetch(origin + path);
    assert.equal(r.status, 200, path);
    assert.equal(r.headers.get("set-cookie"), null, path);
  }
  assert.equal((await fetch(`${origin}/%2e%2e%2fbuild.py`)).status, 404);

  let cookie = "";
  const call = async (path, json) => {
    const r = await fetch(origin + path, json === undefined ? { headers: { cookie } } : { method: "POST", headers: { cookie, origin, "content-type": "application/json" }, body: JSON.stringify(json) });
    const set = r.headers.getSetCookie()[0];
    if (set) cookie = set.split(";")[0];
    assert.equal(r.status, 200, `${path}: ${r.status}`);
    return r.json();
  };
  assert.equal((await call("/api/demo/session")).connected, false);
  assert.equal(cookie, "", "looking sets nothing");
  const script = await (await fetch(`${origin}/demo.js`)).text();
  assert.ok(!script.includes("https://"), "our script names no other origin");
  // the standard button and its demo load nothing, store nothing and name no provider
  for (const f of ["button/connect-agent.js", "try.js"]) {
    const own = await (await fetch(`${origin}/${f}`)).text();
    assert.ok(!/twoyoo|localStorage|sessionStorage|document\.cookie|innerHTML|\.src\b|import\(/.test(own), f);
  }
  assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon/.test(await (await fetch(`${origin}/button/connect-agent.js`)).text()));
  for (const f of ["connect-agent.css", "connect-agent-button.zip", "connect-agent-black-rounded-medium.svg", "connect-agent-amber-pill-medium@2x.png"]) assert.equal((await fetch(`${origin}/button/${f}`)).status, 200, f);
  const q = new URL((await call("/api/demo/start", { from: "demo" })).url).searchParams;
  const code = issuer.authorize({ redirectUri: q.get("redirect_uri"), codeChallenge: q.get("code_challenge"), nonce: q.get("nonce"), scopes: q.get("scope") });
  const back = await fetch(`${origin}/twoyoo/callback?${new URLSearchParams({ code, state: q.get("state"), iss: "https://twoyoo.com" })}`, { headers: { cookie }, redirect: "manual" });
  assert.equal(back.headers.get("location"), "/demo#connected");
  cookie = back.headers.getSetCookie()[0].split(";")[0];
  assert.equal((await call("/api/demo/session")).handle, "@marta");
  assert.equal(issuer.state.messages.length, 1);

  const mcp = await fetch(`${origin}/api/twoyoo`, {
    method: "POST",
    headers: { authorization: `Bearer ${issuer.actToken("sub_marta", "tools/call", { tool: "claim_early_builder_badge" })}`, "content-type": "application/json", "x-forwarded-proto": "http" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "claim_early_builder_badge", arguments: {}, _meta: { "twoyoo/idempotencyKey": "act_e2e00001" } } }),
  });
  assert.equal((await mcp.json()).result.structuredContent.status, "claimed");
  assert.equal((await call("/api/demo/session")).badge, true);
  assert.equal(output, "", "nothing logged");
});
