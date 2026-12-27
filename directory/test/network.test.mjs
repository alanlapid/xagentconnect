import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { evidence, readEvidence, readReport, runChecker } from "../lib/checker.mjs";
import { main } from "../../conformance/xac-check.mjs";
import { browser, freePort } from "../../provider-kit/test/person.mjs";
import { HANDLE, startDev } from "../../provider-kit/dev/server.mjs";
import net from "node:net";
import { install, publicLookup } from "../lib/guard.mjs";

const checker = fileURLToPath(new URL("./fake-checker.mjs", import.meta.url));
const run = (d, more) => runChecker(d, { checker, ...more });

test("the checker's report decides", async () => {
  for (const handle of [undefined, "check@good.example"]) assert.deepEqual(await run("good.example", { handle }).then((r) => [r.verdict, r.passed]), ["incomplete", true]);
  assert.deepEqual(await run("few.example").then((r) => [r.ran, r.passed]), [true, false]);
  assert.deepEqual(await run("holes.example").then((r) => [r.ran, r.passed]), [true, false]);
  assert.deepEqual(await run("away.example").then((r) => [r.ran, r.unreachable, r.passed]), [true, true, false]);
  const bad = await run("bad.example");
  assert.deepEqual([bad.passed, bad.unreachable], [false, false]);
  assert.doesNotMatch(bad.failed[0].name + bad.failed[0].detail, /[`\u001b\n]/);
  assert.equal((await run("crash.example")).ran, false);
  const slow = await run("slow.example", { timeout: 1500 });
  assert.match(slow.failed[0].name, /finish within/); assert.equal(slow.unreachable, true);
});

test("reports that cannot be trusted count as no report", () => {
  const ok = { report: "xagentconnect-conformance", reportVersion: 1, kind: "provider", target: "a.example", environment: "public", verdict: "incomplete", missing: ["handle", "connection"], results: Array(12).fill({ status: "PASS" }) }, not = (more) => JSON.stringify({ ...ok, ...more });
  assert.equal(readReport("a.example", 3, not()).passed, true);
  for (const [code, out] of [[3, ""], [2, not()], [1, not()], [0, not()], [null, not()], [3, not({ target: "b.example" })], [3, not({ target: "nota.example" })], [3, not({ target: "x@a.example" })], [3, not({ environment: "local" })], [3, not({ reportVersion: 2 })], [3, not({ kind: "site" })], [3, not({ missing: undefined })],
    [3, not({ results: [{ status: "FAIL" }] })], [1, not({ verdict: "fail" })], [3, not({ results: [{ status: "OK" }] })], [3, "null"]]) assert.equal(readReport("a.example", code, out).ran, false, `${code} ${out}`);
  assert.equal(readReport("a.example", 3, not({ results: [] })).passed, false);
  assert.equal(readReport("a.example", 3, not({ target: "x@a.example" }), "x@a.example").passed, true);
});

test("the checker runs with an empty environment", async () => {
  process.env.GITHUB_TOKEN = "secret";
  try { assert.doesNotMatch((await run("env.example")).failed[0].name, /TOKEN|GITHUB|HOME|PROXY/i); } finally { delete process.env.GITHUB_TOKEN; }
});

test("the checker cannot reach anything that is not public, whatever address a provider gives it", async () => {
  const { failed } = await run("inside.example");
  assert.equal(failed.length, 9);
  for (const f of failed.slice(1)) assert.match(f.detail, /refused address/, f.name);
});

test("one private answer spoils a name, and the connection goes to the address that was checked", () => {
  const ask = (answers, options) => new Promise((done) => publicLookup((_h, _o, cb) => cb(null, answers))("x.example", options, (...a) => done(a)));
  const pub = { address: "93.184.215.14", family: 4 };
  return Promise.all([
    ask([pub, { address: "10.0.0.1", family: 4 }], { all: true }).then(([e]) => assert.match(e.message, /refused/)),
    ask([{ address: "::ffff:127.0.0.1", family: 6 }], {}).then(([e]) => assert.match(e.message, /refused/)),
    ask([], {}).then(([e]) => assert.ok(e)),
    ask([pub], { all: true }).then(([e, a]) => assert.deepEqual([e, a], [null, [pub]])),
    ask([pub], {}).then((a) => assert.deepEqual(a, [null, pub.address, 4])),
  ]);
});

test("a public address goes through, to the address that was checked", async () => {
  const original = net.Socket.prototype.connect, reached = [];
  net.Socket.prototype.connect = function (...args) {
    const o = Array.isArray(args[0]) ? args[0][0] : args[0];
    o.lookup(o.host, { all: true }, (e, found) => { reached.push([o.host, Number(o.port), found?.[0].address]); this.destroy(); });
    return this;
  };
  try {
    install((_h, _o, cb) => cb(null, [{ address: "93.184.215.14", family: 4 }]));
    await new Promise((done) => net.connect({ host: "provider.example", port: 443 }).on("close", done));
    assert.deepEqual(reached, [["provider.example", 443, "93.184.215.14"]]);
  } finally { net.Socket.prototype.connect = original; }
});

test("the real checker gives a report that the adapter reads", async () => {
  for (const handle of [undefined, "you@provider.invalid"]) {
    const r = await runChecker("provider.invalid", { handle });
    assert.deepEqual([r.ran, r.verdict, r.unreachable, r.passed], [true, "unreachable", true, false]);
  }
});

test("a provider made with the starter kit passes the automated part, and only that", async () => {
  // startDev is on this machine, so --map is needed: the report says "local", which the directory refuses. Everything else is as in a real run.
  const dev = await startDev({ port: 0, sitePort: await freePort() }), person = browser(), log = console.log;
  try {
    await person.submit(await person.go(`${dev.browserOrigin}/account/setup`), { change: { code: dev.code } });
    for (const handle of [undefined, HANDLE]) {
      const out = []; let code;
      console.log = (l) => out.push(l);
      try { code = await main(["--provider", "provider.test", ...(handle ? ["--handle", handle] : []), "--map", `https://provider.test=${dev.browserOrigin}`, "--json"]); } finally { console.log = log; }
      const text = out.join("\n");
      assert.equal(readReport("provider.test", code, text, handle).ran, false, "a local report is refused");
      const r = readReport("provider.test", code, JSON.stringify({ ...JSON.parse(text), environment: "public" }), handle);
      assert.deepEqual([r.verdict, r.passed, r.failed], ["incomplete", true, []]);
      assert.throws(() => evidence({ ...JSON.parse(text), kind: "site" }));
      assert.throws(() => readEvidence("provider.test", JSON.stringify(evidence({ ...JSON.parse(text), environment: "public" })), Date.now()), /verdict is not/);
    }
  } finally { await dev.close(); }
});
