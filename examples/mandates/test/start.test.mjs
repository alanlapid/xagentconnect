// The guide to mandates, docs/mandates-guide.md: its code is the code of examples/mandates/start, and that code runs from a
// folder of its own, with the two npm packages and nothing else of this repository. A stand-in person does what it says.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pack as packProvider } from "../../../provider-kit/pack.mjs";
import { pack as packSite } from "../../../site-kit/pack.mjs";
import { browser, freePort, passkey, unescape } from "../../../provider-kit/test/person.mjs";
import { authenticator, field, options } from "../../demo/test/helpers.mjs";
import { startDemo } from "../../demo/run.mjs";
import { main } from "../../../conformance/xac-check.mjs";

const START = fileURLToPath(new URL("../start/", import.meta.url)), REPO = fileURLToPath(new URL("../../../", import.meta.url)), FILES = ["package.json", "site.mjs", "provider.mjs", "charger.mjs"];
const guide = readFileSync(join(REPO, "docs/mandates-guide.md"), "utf8"), wait = ms => new Promise(done => setTimeout(done, ms));
const hidden = html => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]));

test("the guide shows the files of examples/mandates/start as they are", () => {
  for (const f of FILES) assert.ok(guide.includes(`\`\`\`${f.endsWith("json") ? "json" : "js"}\n${readFileSync(join(START, f), "utf8").trimEnd()}\n\`\`\``), f);
});

/** The folder of the guide, with the packages in it as npm would leave them, and two free ports in place of 3000 and 4000. */
async function folder() {
  const dir = mkdtempSync(join(tmpdir(), "xac-start-")), ports = [await freePort(), await freePort()], at = [`http://localhost:${ports[0]}`, `http://localhost:${ports[1]}`], running = [];
  const put = (name, pack) => { const { file } = pack(join(dir, "packed")), to = join(dir, "node_modules", name); execFileSync("tar", ["xzf", file, "-C", join(dir, "packed")]); mkdirSync(join(dir, "node_modules"), { recursive: true }); renameSync(join(dir, "packed", "package"), to); };
  put("xagentconnect-provider-kit", packProvider); put("xagentconnect-site-kit", packSite);
  for (const f of FILES) writeFileSync(join(dir, f), readFileSync(join(START, f), "utf8").replaceAll("localhost:3000", `localhost:${ports[0]}`).replaceAll("localhost:4000", `localhost:${ports[1]}`).replace("listen(3000", `listen(${ports[0]}`).replace("listen(4000", `listen(${ports[1]}`));
  const node = (...args) => execFileSync(process.execPath, args, { cwd: dir, encoding: "utf8" });
  node("node_modules/xagentconnect-provider-kit/bin/keys.mjs", "create", "provider-keys.json", "https://provider.test"); node("node_modules/xagentconnect-site-kit/bin/keys.mjs", "create", "site-keys.json");
  const start = (file, env = {}) => new Promise((done, failed) => {
    const child = spawn(process.execPath, [file], { cwd: dir, env: { ...process.env, ...env } }), all = { text: "", errors: "" }; running.push(child);
    child.stdout.on("data", d => { all.text += d; if (/http:\/\/localhost/.test(all.text)) done(all); }); child.stderr.on("data", d => { all.errors += d; }); child.on("exit", () => failed(new Error(all.errors)));
  });
  /** What the device prints, also when it fails. */
  const charger = (...args) => new Promise(done => { const c = spawn(process.execPath, ["charger.mjs", ...args], { cwd: dir }); let text = ""; for (const s of [c.stdout, c.stderr]) s.on("data", d => { text += d; }); c.on("close", () => done(text)); });
  return { dir, S: at[0], P: at[1], start, charger, close: async () => { for (const c of running) { c.removeAllListeners("exit"); if (c.exitCode === null) { c.kill(); await new Promise(done => c.once("exit", done)); } } rmSync(dir, { recursive: true }); } };
}

test("the steps of the guide do what it says", { timeout: 90_000 }, async () => {
  const w = await folder(), me = browser(), forSite = passkey(), M = `${w.P}/connections/mandates`;
  try {
    const provider = await w.start("provider.mjs"), site = await w.start("site.mjs");
    const setup = await me.go(`${w.P}/account/setup`); assert.match((await me.submit(setup, { change: { code: /this code: (\S+)/.exec(provider.text)[1] } })).text, /<h1>Your account/);
    assert.match((await me.go(`${w.S}/account`)).text, /Connect Agent/);
    const consent = await me.go(`${w.S}/agent/connect`, { form: { handle: "you@provider.test" } }), second = await me.submit(consent); assert.match(second.text, /Make a passkey for this site/);
    assert.match((await me.submit(second, { by: forSite })).text, /Connected: you@provider\.test, version 0\.3/);
    const list = await me.go(M), connection = /<mark>chargers\.example<\/mark><\/span><\/p><input type="hidden" name="connection" value="([^"]+)"/.exec(list.text)[1]; // one site: nothing to choose
    let code;
    for (let n = 0; n < 60; n++) { code = await me.go(`${M}/new`, { form: { ...hidden(list.text), connection, kind: "machine", name: "My charger" } }); if (code.status !== 409) break; assert.match(code.text, /offers nothing/); await wait(250); }
    assert.equal(code.status, 200, code.text); const at = `${M}/${/mandates\/([\w-]+)">Type them later/.exec(code.text)[1]}`, check = /digits at your provider: (\d{6})/.exec(await w.charger("register", />\s*([A-Z2-9]{8})<\/pre>/.exec(code.text)[1]))[1];
    const choose = await me.go(`${at}/check`, { form: { ...hidden((await me.go(at)).text), check } }); assert.match(choose.text, /Reserve a charger/); assert.match(choose.text, /name="v0\.0" value="0"> <span translate="no">north<\/span>/);
    const review = await me.go(`${at}/review`, { form: { ...hidden(choose.text), a0: "1", "v0.0": "0", "v0.1.a": 15, "v0.1.b": 30, max_uses: 2, hours: 24, total: 5, days: 30 } }); assert.match(review.text, /Sign this mandate\?/); assert.equal((await me.submit(review, { by: forSite })).status, 200);
    for (let n = 0; n < 40 && !/"state": "active"/.test(await w.charger("status")); n++) await wait(200);

    assert.match(await w.charger("charge", "north", "30"), /state: 'answered'/); assert.match(await w.charger("charge", "south", "30"), /^not_covered: /);
    const account = await me.go(`${w.S}/account`); assert.match(account.text, /R-1: north, 30 minutes/); assert.match(account.text, /At most 2 in 24 hours, 5 in all\. 1 arrived/); assert.match(site.text, /Mail to ana: a mandate was created/);
    assert.match((await me.go(`${w.S}/agent/mandates`, { form: { id: /name="id" value="([^"]+)"/.exec(account.text)[1] } })).text, /It ended\./);
    assert.match(await w.charger("charge", "north", "30"), /state: 'not_run'/); assert.match(await w.charger("charge", "north", "30"), /^ended: /); assert.doesNotMatch((await me.go(`${w.S}/account`)).text, /R-2/);
  } finally { await w.close(); }
});

test("the site of the guide passes the checker, as the guide says", { timeout: 90_000 }, async () => {
  const w = await folder(), save = join(w.dir, "conn.json"), ORIGIN = "https://chargers.example", { go } = browser(), key = authenticator(), log = console.log, lines = []; let demo;
  try {
    demo = await startDemo({ providerPort: 0, sitePort: 0, save, profileVersion: "0.3" }); demo.transport.add(ORIGIN, Number(new URL(w.S).port), "localhost"); const P = demo.urls.provider;
    await w.start("site.mjs", { PROVIDER: P }); const setup = await go(demo.setupUrl); await go(`${P}/setup`, { form: { t: field(setup.text, "t"), assertion: key.create(options(setup.text), P) } });
    const consent = await go(`${w.S}/agent/connect`, { form: { handle: "alan@provider.test" } }), back = await go(`${P}/consent`, { form: { tx: field(consent.text, "tx"), decision: "approve", assertion: key.get(options(consent.text), P) } }); assert.match(back.text, /alan@provider\.test, version 0\.3/);
    assert.equal(typeof JSON.parse(readFileSync(save, "utf8")).connection, "string");
    console.log = l => lines.push(l); const code = await main(["--site", `${ORIGIN}/.well-known/agent-client/client.json`, "--map", `${ORIGIN}=${w.S}`, "--connection", save, "--call", "reserve_charger", "--args", '{"station":"north","minutes":30}', "--json"], { say: () => {} }); console.log = log;
    const r = JSON.parse(lines.join("\n")); assert.deepEqual([r.results.filter(x => x.status !== "PASS").map(x => `${x.id}: ${x.detail}`), r.verdict, code], [[], "pass", 0]); assert.ok(r.results.filter(x => x.section === "0016").length > 25);
  } finally { console.log = log; await demo?.close(); await w.close(); }
});
