/** verify_site reads strangers' pages: hostile HTML and silent name servers must not hold the process. */
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { AT_ONCE, metaPolicies, resolveName, safeGet, verifySite } from "../src/setup/verify.mjs";

/** a site that answers every path with this page */
const site = (text, headers = {}) => ({
  lookup: async () => [{ address: "93.184.216.34", family: 4 }],
  request: (_url, _options, cb) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    req.end = () => {
      const res = Object.assign(new EventEmitter(), { statusCode: 200, headers });
      cb(res);
      res.emit("data", Buffer.from(text));
      res.emit("end");
    };
    return req;
  },
});

test("hostile HTML costs no time", async () => {
  const fill = (piece, size = 500 * 1024) => piece.repeat(Math.floor(size / piece.length));
  const pages = {
    "meta without end": fill("<meta "),
    "http-equiv without end": fill('<meta http-equiv="Content-Security-Policy" '),
    "content without end": fill('<meta http-equiv="Content-Security-Policy" content='),
    "open quotes": fill(`<meta a=" b='`),
    "comments without end": fill("<!-- <meta "),
    "scripts without end": fill("<script></scrip"),
    "spaces before =": `<meta ${fill(" ")}=${fill(" ")}`,
    "equals signs": `<meta ${fill("=")}`,
    slashes: `<meta ${fill("/")}`,
    "opening brackets": fill("<"),
  };
  for (const [name, html] of Object.entries(pages)) {
    const start = performance.now();
    await verifySite("https://a.example.com/", site(html));
    const ms = performance.now() - start;
    assert.ok(ms < 1000, `${name}: ${ms} ms`);
  }
});

test("the policy in the page is read as a browser reads it", () => {
  const meta = (attributes) => `<!doctype html><html><head><meta charset=utf-8>${attributes}</head><body></body></html>`;
  const one = ["script-src https://twoyoo.com"];
  for (const html of [
    meta('<meta http-equiv="Content-Security-Policy" content="script-src https://twoyoo.com">'),
    meta("<META content='script-src https://twoyoo.com' HTTP-EQUIV=content-security-policy />"),
    meta('<meta\n  http-equiv = "Content-Security-Policy"\n  content = "script-src https://twoyoo.com"\n>'),
    meta('<title><meta></title><script>"<meta "</script><meta http-equiv=Content-Security-Policy content="script-src https://twoyoo.com">'),
  ]) assert.deepEqual(metaPolicies(html), one, html);
  assert.deepEqual(metaPolicies(meta('<meta http-equiv="Content-Security-Policy" content="style-src &#39;self&#39;">')), ["style-src 'self'"]);
  assert.equal(metaPolicies(meta('<meta http-equiv="Content-Security-Policy" content="a"><meta http-equiv="Content-Security-Policy" content="b">')).length, 2);
  for (const html of [
    meta('<!-- <meta http-equiv="Content-Security-Policy" content="a"> -->'),
    meta('<meta name="description" content="Content-Security-Policy">'),
    `<body><meta http-equiv="Content-Security-Policy" content="a">`,
    `${" ".repeat(70 * 1024)}<meta http-equiv="Content-Security-Policy" content="a">`,
  ]) assert.deepEqual(metaPolicies(html), [], html.slice(0, 80));
});

test("a page's policy still decides the check", async () => {
  const verdict = async (html, headers) => (await verifySite("https://a.example.com/", site(html, headers))).checks.find((c) => /Policy/.test(c.name)).result;
  const head = (policy) => `<head><meta http-equiv="Content-Security-Policy" content="${policy}"></head>`;
  assert.equal(await verdict(head("script-src 'self'")), "fail");
  assert.equal(await verdict(head("script-src 'self' https://twoyoo.com; style-src 'unsafe-inline'")), "pass");
  assert.equal(await verdict(head("script-src https://twoyoo.com"), { "content-security-policy": "default-src 'self'" }), "fail");
  assert.equal(await verdict("<head></head>"), "pass");
});

test("a name server that never answers does not hold verify_site", { timeout: 5000 }, async () => {
  let asked = false;
  const slow = (lookup) => ({ timeout: 50, lookup, request: () => { asked = true; } });
  await assert.rejects(safeGet(new URL("https://a.example.com/"), slow(() => new Promise(() => {}))), /timeout/);
  const late = () => new Promise((r) => setTimeout(r, 100, [{ address: "93.184.216.34", family: 4 }]));
  await assert.rejects(safeGet(new URL("https://a.example.com/"), slow(late)), /timeout/);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(asked, false, "an answer after the deadline starts no request");
  assert.equal((await verifySite("https://a.example.com/", slow(() => new Promise(() => {})))).ok, false);
});

test("names are asked over the network, and only a few sites are visited at once", { timeout: 20000 }, async () => {
  const resolver = { resolve4: async () => ["93.184.216.34"], resolve6: async () => { throw new Error("none"); } };
  assert.deepEqual(await resolveName("a.example.com", {}, resolver), [{ address: "93.184.216.34", family: 4 }]);
  await assert.rejects(resolveName("a.example.com", {}, { ...resolver, resolve4: resolver.resolve6 }), /not_found/);

  const held = [], never = { ...site("<html></html>"), lookup: () => new Promise((_, fail) => held.push(fail)) };
  const open = Array.from({ length: AT_ONCE }, (_, i) => verifySite(`https://s${i}.example.com/`, never));
  assert.match((await verifySite("https://late.example.com/", never)).error, /Busy/);
  held.forEach((fail) => fail(new Error("gone")));
  await Promise.all(open);
  assert.equal((await verifySite("https://late.example.com/", site("<html></html>"))).error, undefined);
});
