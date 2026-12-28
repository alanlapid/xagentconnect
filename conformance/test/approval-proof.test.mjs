// The checker against a site that asks for the owner's proof (proposal 0001): the website kit as it is, which must pass with a
// connection that can sign and may not pass with one that cannot, and the same with one fault each, which must fail.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createPublicKey, verify, createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startDemo } from "../../examples/demo/run.mjs";
import { authenticator, field, options } from "../../examples/demo/test/helpers.mjs";
import { browser } from "../../provider-kit/test/person.mjs";
import { startDev } from "../../site-kit/dev/server.mjs";
import { main, runSite } from "../xac-check.mjs";
import { report } from "../lib/report.mjs";
import { schema } from "../lib/context.mjs";
import { validate } from "../lib/validate.mjs";
import { newKey } from "../../site-kit/src/jose.mjs";

const SITE = "https://your-site.example", CLIENT = `${SITE}/.well-known/agent-client/client.json`, HOLD = { order_id: "A-101" }, PROOF = "com.xagentconnect/approval-proof";
const REFUSES = "0001 a site that requires the owner's proof refuses a call without one, and one with a false proof", RUNS = "8.3 accepts an approved tools/call";
const open = v => JSON.parse(Buffer.from(v, "base64url")), sha = (...p) => { const h = createHash("sha256"); for (const x of p) h.update(x); return h.digest(); };

/** The demo provider with --save, and the example shop with proofs, connected. */
async function world(approvalProofs) {
  const dir = mkdtempSync(join(tmpdir(), "xac-proof-")), save = join(dir, "conn.json"), demo = await startDemo({ providerPort: 0, sitePort: 0, save, retryBase: 5 }), P = demo.urls.provider;
  const dev = await startDev({ origin: SITE, port: 0, onError() {}, providers: { "https://provider.test": `http://127.0.0.1:${demo.ports.provider}` }, experimental: { ...(approvalProofs ? { approvalProofs } : {}) } }), S = dev.browserOrigin;
  demo.transport.add(SITE, dev.port, "localhost");
  const { go } = browser(), key = authenticator(), setup = await go(demo.setupUrl); await go(`${P}/setup`, { form: { t: field(setup.text, "t"), assertion: key.create(options(setup.text), P) } });
  await go(`${S}/`); const start = await go(`${S}/agent/connect`, { form: { handle: "alan@provider.test" }, headers: { stay: "1" } }), at = new URL(start.headers.location), consent = await go(`${P}${at.pathname}${at.search}`);
  await go(`${P}/consent`, { form: { tx: field(consent.text, "tx"), decision: "approve", assertion: key.get(options(consent.text), P) } }); await demo.provider.testing.refreshTools();
  const account = [...dev.shop.accounts.keys()].at(-1), conn = JSON.parse(readFileSync(save, "utf8"));
  /** broken({ meta, params, statement, proof }, status): true where this site runs a call that the kit refuses. fake: another answer to every call. */
  async function check({ connection = conn, broken, meta, fake, args = HOLD } = {}) {
    const front = http.createServer(async (q, a) => {
      const chunks = []; for await (const c of q) chunks.push(c); const body = Buffer.concat(chunks), headers = { ...q.headers }; for (const h of ["content-length", "host", "connection"]) delete headers[h];
      const r = await fetch(S + q.url, { method: q.method, headers, redirect: "manual", ...(body.length ? { body } : {}) }); let status = r.status, text = await r.text();
      if (meta && q.url === new URL(CLIENT).pathname) text = JSON.stringify({ ...JSON.parse(text), ...meta });
      if (q.headers["mcp-method"] === "tools/call" && [200, 403].includes(status)) {
        const { params } = JSON.parse(body), proof = params._meta[PROOF]; let statement; try { statement = open(proof.statement); } catch { /* none, or a false one */ }
        const other = fake?.(status) ?? (status === 403 && broken?.({ params, proof, statement }) ? { status: 200, result: { resultType: "complete", content: [{ type: "text", text: "Done." }] } } : undefined);
        if (other) { status = other.status; text = other.result ? JSON.stringify({ jsonrpc: "2.0", id: 1, result: other.result }) : ""; }
      }
      const out = Object.fromEntries(r.headers); for (const h of ["content-length", "transfer-encoding", "connection", "keep-alive"]) delete out[h]; a.writeHead(status, out).end(text);
    });
    await new Promise(done => front.listen(0, "127.0.0.1", done));
    try {
      const map = { [SITE]: `http://127.0.0.1:${front.address().port}` }, made = await runSite(CLIENT, { map, connection, call: "hold_order", args });
      return { verdict: report({ kind: "site", target: CLIENT, results: made.results, missing: made.missing, notChecked: [], map, startedAt: Date.now() }).verdict, missing: made.missing, results: made.results,
        lines: made.results.map(x => `${x.status} ${x.section} ${x.name}`), bad: made.results.filter(x => ["FAIL", "WARN"].includes(x.status)).map(x => `${x.status} ${x.section} ${x.name}: ${x.detail}`) };
    } finally { front.closeAllConnections(); front.close(); }
  }
  return { demo, dev, conn, save, go, key, P, S, account, check, holds: () => dev.shop.accounts.get(account).orders.find(o => o.id === "A-101").holds ?? 0, close: async () => { rmSync(dir, { recursive: true }); await dev.close(); await demo.close(); } };
}

test("a site that requires the proof passes with a connection that can sign one, and only then", async () => {
  const w = await world("required");
  try {
    assert.equal((await w.dev.agents.connection(w.account)).approvalProof, true); assert.ok(w.conn.approvalKey.privateJwk.d);
    const r = await w.check(); assert.deepEqual([r.bad, r.verdict, r.missing], [[], "pass", []]); assert.ok(r.lines.includes(`PASS ${RUNS}`)); assert.ok(r.lines.includes(`PASS ${REFUSES}`)); assert.ok(r.lines.some(x => x.startsWith("PASS 0001 a proof with one fault is refused")));
    for (const x of ["8.3 a retry returns the stored result", "8.3 rejects the same approval_id with other arguments", "8.5 that rejection is 409"]) assert.ok(r.lines.some(y => y.startsWith(`PASS ${x}`)), x);
    assert.equal(w.holds(), 1, "one right proof, one execution");
    // The same from the command line, with the file as it was saved.
    const said = []; const log = console.log; console.log = l => said.push(l); let code; try { code = await main(["--site", CLIENT, "--map", `${SITE}=${w.S}`, "--connection", w.save, "--call", "hold_order", "--args", JSON.stringify(HOLD), "--json"]); } finally { console.log = log; }
    assert.equal(code, 0); assert.equal(JSON.parse(said.join("\n")).verdict, "pass"); assert.ok(!said.join("").includes(w.conn.approvalKey.privateJwk.d), "the report holds no key");

    // Without a key that can sign: skipped, with the reason, and never a pass.
    const { approvalKey, ...plain } = w.conn, { privateJwk, ...half } = approvalKey;
    for (const [connection, why] of [[plain, /has no approvalKey/], [{ ...plain, approvalKey: half }, /not a P-256 private key/], [{ ...plain, approvalKey: { privateJwk } }, /approvalKey needs/], [{ ...plain, approvalKey: null }, /approvalKey needs/]]) {
      const s = await w.check({ connection }); assert.deepEqual([s.bad, s.verdict, s.missing], [[], "incomplete", ["actions"]]); const skip = s.results.find(x => x.status === "SKIP" && /approved tools\/call/.test(x.name)); assert.match(skip.detail, why); assert.ok(!s.lines.includes(`PASS ${RUNS}`));
    }
    // A key that the site did not record is no reason to pass either, and the detail says where to look.
    const wrong = await w.check({ connection: { ...plain, approvalKey: { ...approvalKey, privateJwk: newKey() } } }); assert.equal(wrong.verdict, "fail"); assert.match(wrong.bad.join(), /accepts an approved tools\/call: status 403\. .*approvalKey of --connection/);
  } finally { await w.close(); }
});

test("a site that requires the proof and leaves out one point of the check fails, by name", async () => {
  const w = await world("required");
  try {
    const { x, y } = w.conn.approvalKey.privateJwk, publicKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" }), t = () => Date.now() / 1000, client = p => open(p.clientDataJSON), auth = p => Buffer.from(p.authenticatorData, "base64url");
    const good = p => verify("sha256", Buffer.concat([auth(p), sha(Buffer.from(p.clientDataJSON, "base64url"))]), publicKey, Buffer.from(p.signature, "base64url"));
    for (const [what, broken] of [
      ["key", ({ statement, proof }) => statement && !good(proof)], ["sub", ({ statement: s }) => s && s.sub !== w.conn.sub], ["iss", ({ statement: s }) => s && s.iss !== w.conn.iss], ["aud", ({ statement: s }) => s && s.aud !== CLIENT],
      ["tool", ({ statement: s }) => s && !/shop's page\.$/.test(s.tool.description)], ["arguments", ({ statement: s, params }) => s && JSON.stringify(s.arguments) !== JSON.stringify(params.arguments)],
      ["expired", ({ statement: s }) => s && s.exp < t() - 30], ["not yet valid", ({ statement: s }) => s && s.iat > t() + 30], ["over 900 seconds", ({ statement: s }) => s && s.exp - s.iat > 900],
      ["another statement", ({ statement, proof }) => statement && client(proof).challenge !== sha("xac-approval-v1\0", Buffer.from(proof.statement, "base64url")).toString("base64url")],
      ["origin", ({ statement, proof }) => statement && client(proof).origin !== "https://provider.test"], ["type", ({ statement, proof }) => statement && client(proof).type !== "webauthn.get"], ["crossOrigin", ({ statement, proof }) => statement && client(proof).crossOrigin],
      ["RP ID", ({ statement, proof }) => statement && !auth(proof).subarray(0, 32).equals(sha("provider.test"))], ["no user verification", ({ statement, proof }) => statement && !(auth(proof)[32] & 4)], ["no user presence", ({ statement, proof }) => statement && !(auth(proof)[32] & 1)],
    ]) { const r = await w.check({ broken }); assert.equal(r.verdict, "fail", what); assert.equal(r.bad.length, 1, `${what}: ${r.bad}`); assert.match(r.bad[0], /^FAIL 0001 a proof with one fault is refused/); assert.ok(r.bad[0].endsWith(`: ${what}: status 200`), r.bad[0]); }
    // One that looks at nothing, one that only looks whether there is a proof, and one that refuses every call.
    const none = await w.check({ broken: () => true }); assert.equal(none.verdict, "fail"); assert.match(none.bad.join("\n"), /FAIL 0001 a site that requires/); assert.match(none.bad.join("\n"), /approval_id: status 200/); assert.match(none.bad.join("\n"), /key: status 200/);
    const there = await w.check({ broken: ({ proof }) => !!proof }); assert.equal(there.verdict, "fail"); assert.match(there.bad.join("\n"), /false: status 200/);
    const never = await w.check({ fake: () => ({ status: 403 }) }); assert.equal(never.verdict, "fail"); assert.match(never.bad.join("\n"), /FAIL 8\.3 accepts an approved tools\/call: status 403/);
    // One that runs whatever comes, with an action that always answers isError: that is not seen as a refusal, so it is no pass.
    const vague = await w.check({ fake: () => ({ status: 200, result: { resultType: "complete", isError: true, content: [{ type: "text", text: "There is no such order." }] } }) }); assert.notEqual(vague.verdict, "pass"); assert.ok(vague.missing.includes("actions"));
    // Without the key such a site fails as before, for what can be seen without one.
    const { approvalKey: _, ...plain } = w.conn, blind = await w.check({ connection: plain, broken: () => true }); assert.equal(blind.verdict, "fail"); assert.match(blind.bad.join(), /FAIL 0001 a site that requires/);
  } finally { await w.close(); }
});

test("a site that only asks for proofs: with the key it passes, without it a refusal is skipped, and a fault is a warning", async () => {
  const w = await world("requested");
  try {
    const r = await w.check(); assert.deepEqual([r.bad, r.verdict], [[], "pass"]); assert.ok(r.lines.some(x => x.startsWith("PASS 0001 a proof with one fault")));
    const { approvalKey: _, ...plain } = w.conn, s = await w.check({ connection: plain }); assert.deepEqual([s.bad, s.verdict, s.missing], [[], "incomplete", ["actions"]]); assert.match(s.results.find(x => x.status === "SKIP" && /approved tools\/call/.test(x.name)).detail, /403.*approvalKey/);
    const v01 = await w.check({ broken: () => true }); assert.ok(v01.bad.every(x => x.startsWith("WARN 0001 ")), v01.bad.join()); assert.equal(v01.bad.length, 1);
    const never = await w.check({ connection: plain, fake: () => ({ status: 500 }) }); assert.equal(never.verdict, "fail");
  } finally { await w.close(); }
});

test("a site that says nothing about proofs is checked as before, and a 403 there still fails", async () => {
  const w = await world();
  try {
    assert.equal(w.conn.approvalKey, undefined, "the demo gives a key only to a site that asks");
    const r = await w.check(); assert.deepEqual([r.bad, r.verdict], [[], "pass"]); assert.ok(!r.lines.some(x => x.includes(" 0001 ")));
    const no = await w.check({ fake: () => ({ status: 403 }) }); assert.equal(no.verdict, "fail"); assert.match(no.bad.join(), /FAIL 8\.3 accepts an approved tools\/call: status 403/);
  } finally { await w.close(); }
});

test("the owner's own approval at the demo provider reaches a site that requires proofs, in the form of the draft", async () => {
  const w = await world("required"), real = w.demo.transport.fetch, seen = [];
  try {
    w.demo.transport.fetch = (url, init) => { if (init?.headers?.["mcp-method"] === "tools/call") seen.push(JSON.parse(init.body).params._meta[PROOF]); return real(url, init); };
    const home = await w.go(`${w.P}/`), page = await w.go(`${w.P}/instruct`, { form: { csrf: field(home.text, "csrf"), grant: /<option value="([^"]+)"/.exec(home.text)[1], instruction: "hold order A-101" } });
    const done = await w.go(page.url, { form: { once: field(page.text, "once"), decision: "approve", assertion: w.key.get(options(page.text), w.P) } }); assert.match(done.text, /Order A-101 is now on hold/); assert.equal(w.holds(), 1);
    assert.deepEqual(validate(schema("../drafts/v0.2/schemas/approval-proof"), seen[0]), []); assert.deepEqual(validate(schema("../drafts/v0.2/schemas/approval-statement"), open(seen[0].statement)), []);
  } finally { await w.close(); }
});
