// Optional: walks the hosted demo in a real Chrome with virtual passkey authenticators, against the build Vercel runs
// (.vercel/output), at the test site's own https address, which a throwaway local certificate and a name rule point to this machine.
// Needs Playwright, Chrome, openssl and certutil:
//   PLAYWRIGHT=/path/to/playwright-core/index.mjs CHROME=/usr/bin/google-chrome node demo-app/test/browser.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serveOutput } from "./output-server.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const shots = process.argv[2];
const HOST = "xagentconnect-test.vercel.app", ORIGIN = `https://${HOST}`;
const root = fileURLToPath(new URL("../..", import.meta.url));

// the build, as in vercel.json, with only what Vercel sets by itself: no secret, no owner configuration
execFileSync(process.execPath, ["demo-app/build.mjs", "--root"], { cwd: root, env: { PATH: process.env.PATH, VERCEL_PROJECT_PRODUCTION_URL: HOST } });
const out = join(root, ".vercel/output");
const key = /demoKey: "([0-9a-f]{64})"/.exec(readFileSync(`${out}/functions/connect-demo.func/index.mjs`, "utf8"))?.[1];
assert.ok(key, "the build holds a key");
for (const f of readdirSync(`${out}/static`, { recursive: true })) {
  if (/\.(html|js|css|md|txt|json|xml|svg)$/.test(f)) assert.ok(!readFileSync(`${out}/static/${f}`, "utf8").includes(key), `${f} does not hold the key`);
}

const home = mkdtempSync(join(tmpdir(), "xac-browser-"));
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: home, stdio: "pipe" });
run("openssl", "req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "2", "-keyout", "ca.key", "-out", "ca.pem", "-subj", "/CN=local test only", "-addext", "keyUsage=critical,keyCertSign");
run("openssl", "req", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", "site.key", "-out", "site.csr", "-subj", `/CN=${HOST}`);
writeFileSync(join(home, "ext"), `subjectAltName=DNS:${HOST}\nextendedKeyUsage=serverAuth\n`);
run("openssl", "x509", "-req", "-in", "site.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial", "-days", "2", "-out", "site.pem", "-extfile", "ext");
mkdirSync(join(home, ".pki/nssdb"), { recursive: true });
run("certutil", "-d", `sql:${home}/.pki/nssdb`, "-N", "--empty-password");
run("certutil", "-d", `sql:${home}/.pki/nssdb`, "-A", "-t", "C,,", "-n", "local", "-i", "ca.pem");

const server = await serveOutput(out, { tls: { key: readFileSync(join(home, "site.key")), cert: readFileSync(join(home, "site.pem")) } });
const browser = await chromium.launch({
  executablePath: process.env.CHROME, env: { ...process.env, HOME: home },
  args: [`--host-resolver-rules=MAP ${HOST}:443 127.0.0.1:${server.port}`, "--no-proxy-server", "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"],
});
const SIZES = { 390: { width: 390, height: 844 }, 1440: { width: 1440, height: 900 } };
try {
  for (const [w, viewport] of Object.entries(SIZES)) for (const colorScheme of ["light", "dark"]) {
    const context = await browser.newContext({ viewport, colorScheme, reducedMotion: "reduce", locale: "en-GB" });
    const page = await context.newPage();
    const problems = [], origins = new Set();
    page.on("request", (r) => /^http/.test(r.url()) && origins.add(new URL(r.url()).origin));
    page.on("pageerror", (e) => problems.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    let current = null;
    const authenticator = async (transport, over = {}) => {
      if (current) await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId: current });
      current = transport && (await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport, hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, ...over } })).authenticatorId;
    };
    const credentials = async () => (await cdp.send("WebAuthn.getCredentials", { authenticatorId: current })).credentials;
    const shot = async (name, fullPage = false) => { if (shots) await page.screenshot({ path: `${shots}/${name}-${w}-${colorScheme}.png`, fullPage }); };
    const dialog = page.locator("dialog.try"), button = page.locator("main connect-agent[data-demo] button");
    const see = (text) => dialog.getByText(text).first().waitFor({ timeout: 10_000 });
    const fits = async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what} fits ${w}`);

    // the button of the home page's header opens the same demo
    await authenticator("internal");
    await page.goto(`${ORIGIN}/`);
    await page.locator("header connect-agent button").waitFor();
    await fits("home");
    await shot("home");
    await shot("home-full", true);
    await page.locator("header connect-agent button").click();
    await see("Name your agent");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(await context.cookies(), [], "looking and opening set nothing");

    // this device
    await page.goto(`${ORIGIN}/demo`);
    await fits("demo");
    await shot("demo", true);
    await button.click();
    await see("Use my phone (QR code)");
    await page.keyboard.type("a b");
    await page.keyboard.press("Enter");
    await see("Use 2 to 20 letters");
    await page.getByLabel("Name your agent").fill("Maria");
    await see("@maria.demo.example");
    await shot("panel-name");
    await dialog.getByRole("button", { name: "Continue with a passkey" }).click();
    await see("Done. Your agent is connected.");
    await see("@maria.demo.example");
    await shot("panel-done");
    let made = await credentials();
    assert.deepEqual([made.length, made[0].rpId, made[0].isResidentCredential], [1, HOST, true]);
    const [cookie] = await context.cookies();
    assert.deepEqual([(await context.cookies()).length, cookie.name, cookie.httpOnly, cookie.secure, cookie.sameSite], [1, "__Host-xac_try", true, true, "Strict"]);
    await dialog.getByRole("button", { name: "Done" }).click();
    assert.equal(await button.innerText(), "@maria.demo.example");
    // another page, another copy of the function: still connected; then disconnect
    await page.goto(`${ORIGIN}/guides.html`);
    await page.locator('header connect-agent[state="connected"] button').waitFor();
    await fits("connected header");
    await shot("connected");
    await page.locator("header connect-agent button").click();
    await see("Your agent is connected");
    await dialog.getByRole("button", { name: "Disconnect" }).click();
    await page.locator("header connect-agent:not([state]) button").waitFor();
    assert.deepEqual(await context.cookies(), [], "nothing left");

    // the phone: Chrome's own QR window cannot be scripted, so a virtual phone (hybrid transport) answers it
    await authenticator("hybrid");
    await page.goto(`${ORIGIN}/demo`);
    await button.click();
    await page.getByLabel("Name your agent").fill("leo");
    // with no passkey device of its own the browser offers the phone first
    await dialog.getByRole("button", { name: /my phone \(QR code\)/ }).click();
    await see("Done. Your agent is connected.");
    assert.equal((await credentials()).length, 1);
    await dialog.getByRole("button", { name: "Disconnect" }).click();

    // nobody approves: wait, go back, try again; then a device that cannot verify its user
    await authenticator("hybrid", { automaticPresenceSimulation: false });
    await button.click();
    await page.getByLabel("Name your agent").fill("leo");
    await dialog.getByRole("button", { name: /my phone \(QR code\)/ }).click();
    await see("Scan with your phone");
    await shot("panel-phone");
    await dialog.getByRole("button", { name: "Back" }).click();
    await see("Name your agent");
    assert.equal(await page.getByLabel("Name your agent").inputValue(), "leo");
    await authenticator("hybrid", { isUserVerified: false });
    await dialog.getByRole("button", { name: /my phone \(QR code\)/ }).click();
    await see("No passkey was created");
    assert.equal(await page.locator("connect-agent[state=connected]").count(), 0);

    // the button's own page and the standard panel
    for (const old of ["/button", "/button/", "/button.html"]) {
      await page.goto(`${ORIGIN}${old}#states`);
      assert.equal(page.url(), `${ORIGIN}/developers/button#states`, "old addresses keep their anchor");
    }
    await page.goto(`${ORIGIN}/developers/button`);
    assert.equal(await page.locator('.kcside a[aria-current="page"]').first().getAttribute("href"), "/developers/button");
    await fits("button page");
    await shot("button-top");
    await shot("button", true);
    // every sample: the two words, or the connected address, and no picture
    const samples = await page.locator("connect-agent").evaluateAll((all) => all.map((b) => ({ state: b.getAttribute("state"), text: b.shadowRoot.querySelector("button").textContent, inside: [...b.shadowRoot.querySelectorAll("button *")].map((e) => e.localName).join(), cut: b.shadowRoot.querySelector(".t").scrollWidth > b.shadowRoot.querySelector(".t").clientWidth })));
    assert.ok(samples.length >= 10);
    for (const b of samples) assert.deepEqual([b.text, b.inside, b.state !== "connected" && b.cut], [b.state === "connected" ? "@ana.example" : "Connect Agent", "span", false]);
    await page.locator("#cfg-button button.ca").click();
    const panel = page.locator("#cfg-button dialog[open]");
    await panel.getByLabel("Your agent’s address").fill("not an address");
    await panel.getByRole("button", { name: "Continue" }).click();
    await panel.getByText("Write the whole address").waitFor();
    await shot("standard-panel");
    await panel.getByLabel("Your agent’s address").fill(" @Alan.Provider.Example ");
    await panel.getByRole("button", { name: "Continue" }).click();
    await page.getByText("handle=alan.provider.example.").waitFor();
    await page.locator("#cfg-button button.ca").click();
    await panel.getByRole("button", { name: "Agents Example" }).click();
    await page.getByText("provider=https://agents.example.").waitFor();
    // the choices: with the keyboard, the live button, its code and its files change together
    await page.mouse.move(1, 1); // off the button: no hover colour
    const live = () => page.locator("#cfg-button").evaluate((b) => { const c = getComputedStyle(b.shadowRoot.querySelector("button")); return [c.backgroundColor, c.borderColor, c.borderRadius, b.shadowRoot.querySelector("button").offsetHeight]; });
    assert.deepEqual(await live(), ["rgb(17, 17, 17)", "rgb(17, 17, 17)", "10px", 44]);
    await page.locator("#cfg input[value=black]").focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await page.getByLabel("Pill").check();
    await page.getByLabel("Large").check();
    assert.deepEqual(await live(), ["rgb(23, 89, 63)", "rgb(23, 89, 63)", "999px", 52]);
    assert.ok((await page.locator("#btn-code").innerText()).includes('<connect-agent action="/agent/connect" color="green" shape="pill" size="large">'));
    await shot("button-green");
    await page.getByLabel("Dark", { exact: true }).check();
    await page.getByLabel("Black", { exact: true }).check();
    assert.equal((await live())[1], "rgb(138, 138, 138)", "black has a visible edge on a dark page");
    assert.ok((await page.locator("#btn-code").innerText()).includes('color="black" shape="pill" size="large" theme="dark"'));
    await shot("button-dark");
    assert.ok((await page.locator("#cfg-png").getAttribute("href")).endsWith("/connect-agent-black-on-dark-pill-large@2x.png"));
    // reading pages: they fit, load nothing else and set nothing (the last try above left its five-minute cookie)
    await context.clearCookies();
    for (const [name, path] of Object.entries({ developers: "/developers", quickstart: "/developers/quickstart", twoyoo: "/developers/connect-with-twoyoo", specification: "/developers/specification", legal: "/legal", privacy: "/privacy", cookies: "/cookies", trademarks: "/trademarks" })) {
      await page.goto(ORIGIN + path);
      await fits(path);
      await shot(name, name !== "specification");
    }
    assert.deepEqual(await context.cookies(), [], "reading sets nothing");
    // the smallest phones
    await page.setViewportSize({ width: 320, height: 640 });
    for (const p of ["/", "/demo", "/developers/button", "/developers", "/developers/quickstart", "/privacy"]) { await page.goto(ORIGIN + p); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${p} fits 320`); }

    for (const width of [768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${ORIGIN}/developers/button`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `button page fits ${width}`);
      if (shots && colorScheme === "dark") await page.screenshot({ path: `${shots}/button-at-${width}.png` });
    }

    assert.deepEqual(problems, [], "no errors in the console, the content security policy included");
    assert.deepEqual([...origins], [ORIGIN], "no other origin was contacted");
    await context.close();
    console.log(`browser flow at ${w} px, ${colorScheme}: OK`);
  }
} finally {
  await browser.close();
  server.close();
  rmSync(home, { recursive: true, force: true });
}
