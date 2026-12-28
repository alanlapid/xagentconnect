// The npm package, installed in an empty folder: its guide must work without the rest of this repository. The provider is
// the starter kit's own development server, in a process of its own, and the person has a software passkey.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser, freePort } from "../../provider-kit/test/person.mjs";
import { checkSite } from "../../conformance/xac-check.mjs";
import { asPath, pack } from "../pack.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url)), HANDLE = "you@provider.test", npmrc = { npm_config_offline: "true", npm_config_audit: "false", npm_config_fund: "false", npm_config_update_notifier: "false" };
const { NODE_ENV: _, ...env } = { ...process.env, ...npmrc }, wait = ms => new Promise(done => setTimeout(done, ms));

/** Packs and installs with npm, without the network: the kit has no dependencies. */
function installed() {
  const dir = mkdtempSync(join(tmpdir(), "xac-site-installed-")), app = join(dir, "app"), made = pack(join(dir, "dist")); mkdirSync(app); writeFileSync(join(app, "package.json"), "{}");
  execFileSync("npm", ["install", made.file], { cwd: app, env, stdio: "pipe" });
  const root = join(app, "node_modules", "xagentconnect-site-kit");
  return { dir, app, root, ...made, guide: readFileSync(join(root, "README.md"), "utf8"), done: () => rmSync(dir, { recursive: true }) };
}
const npx = (app, ...args) => { const r = spawnSync("npx", ["--no-install", ...args], { cwd: app, env, encoding: "utf8" }); return { status: r.status, out: r.stdout + r.stderr }; };

const started = [];
/** Runs a program until it has printed `ready`. It gets its own process group, so that npm's child ends with it. */
function run(command, args, options, ready) {
  return new Promise((done, failed) => {
    const p = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"], detached: true }); let out = ""; started.push(p);
    const on = c => { out += c; const m = ready.exec(out); if (m) done(m); }; p.stdout.on("data", on); p.stderr.on("data", on); p.once("error", failed); p.once("exit", code => failed(new Error(`${args.join(" ")} stopped (${code}): ${out}`)));
  });
}
const stopAll = () => { for (const p of started.splice(0)) try { process.kill(-p.pid); } catch { /* it ended */ } };

/** The provider starter kit's `npm run dev`, with this site of ours, and its owner's account made. */
async function provider(site, sitePort, person) {
  const port = await freePort(), at = `http://localhost:${port}`;
  const [, code] = await run("npm", ["run", "dev", "--prefix", join(repo, "provider-kit")], { env: { ...env, PORT: String(port), SITE: `${site}=http://localhost:${sitePort}` } }, /type this code: {2}(\S+)/);
  await person.submit(await person.go(`${at}/account/setup`), { change: { code } }); return at;
}
/** Asks for an action at the provider's page /ask, as the owner does, and approves it with the passkey. */
async function act(person, P, tool, args) {
  let page; for (let n = 0; n < 200 && !page?.forms?.length; n++) { page = await person.go(`${P}/ask`); if (!page.forms.length) await wait(50); }
  const value = new RegExp(`<option value="([^"]* ${tool})">`).exec(page.text)?.[1]; assert.ok(value, page.text);
  return person.submit(await person.submit(page, { change: { tool: value, args: JSON.stringify(args), instruction: "Please hold it" } }));
}

test("the package holds the kit and nothing private, and its guide names only what is there", () => {
  const k = installed();
  try {
    for (const f of ["README.md", "LICENSE", "package.json", "src/index.mjs", "src/store.mjs", "assets/connect-agent.js", "playbooks/reservations.json", "bin/keys.mjs", "bin/rules.mjs", "dev/server.mjs", "dev/shop.mjs"]) assert.ok(k.files.includes(f), f);
    assert.deepEqual(k.files.filter(f => /test|\.env|secret|keys\.json|\.tgz|pack\.mjs/.test(f)), []);
    const manifest = JSON.parse(readFileSync(join(k.root, "package.json"), "utf8"));
    assert.equal(manifest.private, undefined); assert.match(manifest.version, /-preview\.\d+$/); assert.deepEqual(manifest.publishConfig, { access: "public", tag: "preview" }); assert.equal(manifest.dependencies, undefined);
    assert.deepEqual(Object.keys(manifest.scripts), ["dev", "keys"]);
    for (const f of [...Object.values(manifest.bin), ...Object.values(manifest.exports)]) assert.ok(existsSync(join(k.root, f)), f);
    for (const f of Object.values(manifest.bin)) assert.match(readFileSync(join(k.root, f), "utf8"), /^#!\/usr\/bin\/env node\n/, f);
    assert.doesNotMatch(k.guide, /`site-kit\/`|\.\/site-kit|--prefix site-kit|not on npm|\]\(\.\.\/|this repository/); assert.match(k.guide, /npm install xagentconnect-site-kit@preview/);
    for (const [, to] of k.guide.matchAll(/\]\((?!https:|#)([^)#]+)/g)) assert.ok(existsSync(join(k.root, to)), to);
    for (const [, to] of k.guide.matchAll(/github\.com\/alanlapid\/xagentconnect\/(?:blob|tree)\/main\/([^)#]*)/g)) assert.ok(existsSync(join(repo, to)), to); // what the links of the guide lead to
  } finally { k.done(); }
});

test("the command to publish names a file, which npm would else take for a repository", () => {
  const dir = mkdtempSync(join(tmpdir(), "xac-site-dist-"));
  try {
    const out = execFileSync(process.execPath, [join(repo, "site-kit/pack.mjs")], { cwd: dir, env, encoding: "utf8" }), file = /npm publish (\S+) --access public --tag preview/.exec(out)[1];
    assert.match(file, /^\.\/dist\/xagentconnect-site-kit-\d+\.\d+\.\d+-preview\.\d+\.tgz$/); assert.ok(existsSync(join(dir, file))); assert.equal(asPath("/a/x.tgz", "/b"), "/a/x.tgz");
  } finally { rmSync(dir, { recursive: true }); }
});

test("the guide of the installed package, from the keys to an approved action in a server of one's own", { timeout: 120_000 }, async () => {
  const k = installed(), person = browser();
  try {
    // 1. The key, and the other commands of "To change the key".
    assert.deepEqual(npx(k.app, "xac-site-keys", "create", "site-keys.json").status, 0); const keys = readFileSync(join(k.app, "site-keys.json"), "utf8"), kids = () => JSON.parse(readFileSync(join(k.app, "site-keys.json"), "utf8")).keys.map(x => x.kid), [first] = kids();
    for (const c of [["add"], ["use", null], ["remove", first]]) { const kid = c[1] === null ? kids()[1] : c[1]; const r = npx(k.app, "xac-site-keys", c[0], "site-keys.json", ...(kid ? [kid] : [])); assert.equal(r.status, 0, r.out); } assert.equal(kids().length, 1); assert.notEqual(kids()[0], first);
    // The rules: the draft of the guide, and its command.
    writeFileSync(join(k.app, "draft.json"), /```json\n(\{ "exit_tools"[\s\S]*?)```/.exec(k.guide)[1]); const command = /`npx (xac-site-rules [^`]*)`/.exec(k.guide)[1].split(" ");
    const rules = npx(k.app, ...command); assert.equal(rules.status, 0, rules.out); assert.equal(JSON.parse(readFileSync(join(k.app, "rules/rules-1.json"), "utf8")).client_id, "https://shop.example/.well-known/agent-client/client.json");
    // The playbook and the store, imported as the guide does.
    writeFileSync(join(k.app, "parts.mjs"), `import playbook from "xagentconnect-site-kit/playbooks/reservations.json" with { type: "json" };\n${/import \{ checkStore \}[^\n]*\n/.exec(k.guide)[0]}import { createMemoryStore } from "xagentconnect-site-kit";\nconsole.log(playbook.moves.length > 0, (await checkStore(createMemoryStore())).length);`);
    assert.match(execFileSync(process.execPath, ["parts.mjs"], { cwd: k.app, env, encoding: "utf8" }), /^true 0\n$/);

    // 2, 3 and 6. The server of the guide with its button, and the lines that let it find a provider of this machine.
    const port = await freePort(), S = `http://localhost:${port}`, P = await provider("https://shop.example", port, person);
    const [code, button, local] = [/```js\n(import http[\s\S]*?)```/, /```html\n([\s\S]*?)```/, /```js\n(development: true,\nlocal: [\s\S]*?)```/].map(x => x.exec(k.guide)[1]);
    assert.ok(code.includes("  store,\n")); writeFileSync(join(k.app, "app.mjs"), code.replace("  store,\n", () => `  store,\n${local.replace("http://localhost:3000", S).replace("http://provider.localhost:4101", P)}`));
    writeFileSync(join(k.app, "my-site.mjs"), `import { createMemoryStore } from "xagentconnect-site-kit";
export const store = createMemoryStore(), accountOf = req => /(?:^|; )me=(\\w+)/.exec(req.headers.cookie ?? "")?.[1] ?? null, held = [];
export const orders = { hold: async (account, id) => account === "ann" && id === "A-101" && held.push(id) };
export const pages = (req, res) => { res.writeHead(200, { "content-type": "text/html", "set-cookie": "me=ann; HttpOnly; SameSite=Lax; Path=/" }); res.end(${JSON.stringify(button)} + "held: " + held.join()); };
console.log("ready");`);
    await run(process.execPath, ["app.mjs"], { cwd: k.app, env: { ...env, PORT: String(port), XAC_SITE_KEYS: keys } }, /ready/);
    for (let n = 0; ; n++) try { await person.go(`${S}/`); break; } catch (e) { if (n > 100) throw e; await wait(50); }
    assert.match((await person.go(`${S}/`)).text, /<connect-agent action="\/agent\/connect"><\/connect-agent>/); assert.match((await person.go(`${S}/agent/connect-agent.js`)).text, /customElements\.define\("connect-agent"/);
    const panel = await person.go(`${S}/agent/connect`), consent = await person.submit(panel, { change: { handle: HANDLE } }); assert.ok(consent.url.startsWith(P), consent.text);
    const back = await person.submit(consent); assert.equal(back.url, `${S}/`); assert.match((await person.go(`${P}/connections/`)).text, /shop\.example/);
    assert.match((await act(person, P, "hold_order", { order_id: "A-101" })).text, /Order A-101 is now on hold/); assert.match((await person.go(`${S}/`)).text, /held: A-101$/);
    assert.deepEqual((await checkSite("https://shop.example/.well-known/agent-client/client.json", { map: { "https://shop.example": S } })).filter(x => ["FAIL", "WARN"].includes(x.status)), []);
  } finally { stopAll(); k.done(); }
});

test("the example shop of the installed package, with the provider kit: connect, write, answer and an approved action", { timeout: 120_000 }, async () => {
  const k = installed(), person = browser();
  try {
    const port = await freePort(), S = `http://localhost:${port}`, P = await provider("https://your-site.example", port, person);
    await run("npm", ["run", "dev", "--prefix", "node_modules/xagentconnect-site-kit"], { cwd: k.app, env: { ...env, PORT: String(port), PROVIDER: P } }, /press Connect Agent/);
    assert.match((await person.go(`${S}/`)).text, /<connect-agent action="\/agent\/connect">/);
    const shop = await person.submit(await person.submit(await person.go(`${S}/agent/connect`), { change: { handle: HANDLE } })); assert.match(shop.text, /Your agent: <b>@you@provider\.test/);
    await person.submit(shop, { form: "/message", change: { text: "Is the address still right?" } });
    const inbox = await person.go(`${P}/connections/`), message = /href="(\/connections\/messages\/[^"]+)"/.exec(inbox.text)?.[1]; assert.ok(message, inbox.text);
    const sent = await person.submit(await person.submit(await person.go(P + message), { form: "review", change: { text: "Yes, it is." } })); assert.equal(sent.status, 200); assert.match(sent.text, /Yes, it is\./);
    assert.match((await act(person, P, "hold_order", { order_id: "A-101" })).text, /Order A-101 is now on hold/);
    const after = await person.go(`${S}/`); assert.match(after.text, /<td>A-101<\/td><td>[^<]*<\/td><td>on hold<\/td>/); assert.match(after.text, /<pre>Is the address still right\?<\/pre>/); // the reply shows when the kit asks again, in a minute: flow.test.mjs has that part, with its own clock
  } finally { stopAll(); k.done(); }
});
