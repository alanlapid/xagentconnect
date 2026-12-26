// "See it work" of README.md in real Chrome with a virtual passkey: the same commands, then the checker. Not part of npm test, because it needs
// Playwright and the ports 3000, 4101 and 4102:   PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node site-kit/test/browser.mjs [folder for pictures]
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright"), shots = process.argv[2], cwd = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "xac-browser-")), saved = join(dir, "conn.json"), SITE = "https://your-site.example", HERE = "http://localhost:3000", started = [];
const run = (args, ready) => new Promise((done, failed) => {
  const p = spawn(process.execPath, args, { cwd, stdio: ["ignore", "pipe", "inherit"] }); let out = ""; started.push(p);
  p.stdout.on("data", c => { out += c; const m = ready.exec(out); if (m) done(m[0]); }); p.on("exit", code => failed(new Error(`${args[0]} stopped (${code}): ${out}`)));
});
const chrome = await chromium.launch({ args: ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }) });
try {
  const setup = await run(["examples/demo/run.mjs", "--site", `${SITE}=${HERE}`, "--save", saved], /http:\/\/provider\.localhost:4101\/setup\S+/);
  await run(["site-kit/dev/server.mjs"], /Open http:\/\/localhost:3000/);
  const page = await chrome.newPage(), errors = []; page.on("pageerror", e => errors.push(e.message)); page.on("console", m => { if (m.type() === "error" && !/favicon|404|503/.test(m.text())) errors.push(m.text()); });
  const s = await page.context().newCDPSession(page); await s.send("WebAuthn.enable");
  await s.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const see = text => page.getByText(text).first().waitFor({ timeout: 10_000 }), press = name => page.getByRole("button", { name, exact: true }).first().click(); let n = 0;
  const picture = async name => { if (shots) await page.screenshot({ path: join(shots, `${++n}-${name}.png`), fullPage: true }); };
  await page.goto(setup); await press("Create account with a passkey"); await see("Your agent: alan@provider.test");
  await page.goto(HERE); assert.equal(await page.locator("connect-agent").getByRole("button").innerText(), "Connect Agent"); await picture("shop");
  await press("Connect Agent"); await page.getByLabel("Your agent’s address").fill("@alan@provider.test"); await picture("panel"); await press("Continue");
  await see("A site asks to connect to your agent"); await picture("consent"); await press("Allow with passkey");
  await see("@alan@provider.test"); await press("Send"); await see("No reply yet"); await picture("connected");
  // The provider reads the shop's actions a moment after the connection, and answers 503 until then.
  for (let n = 0; n < 20; n++) { await page.goto("http://provider.localhost:4101/"); await Promise.all([page.waitForNavigation(), press("Prepare a proposal")]); if (await page.getByText("Proposed action: pending").count()) break; await page.waitForTimeout(500); }
  await press("Approve with passkey"); await see("Nothing has happened yet");
  await page.goto(HERE); await press("Cancel the order"); await page.locator("td", { hasText: /^cancelled$/ }).waitFor(); await picture("done");
  assert.deepEqual(errors, []);
  const check = spawnSync(process.execPath, ["conformance/xac-check.mjs", "site", `${SITE}/.well-known/agent-client/client.json`, "--map", `${SITE}=${HERE}`, "--connection", saved, "--call", "hold_order", "--args", '{"order_id":"A-101"}'], { cwd, encoding: "utf8" });
  console.log(check.stdout); assert.equal(check.status, 0, check.stderr); assert.match(check.stdout, / 0 failed, 0 warnings, 0 skipped/);
  await page.goto(HERE); await press("Disconnect"); await page.locator("connect-agent").waitFor();
  console.log("In Chrome: passed");
} finally { await chrome.close(); for (const p of started) { p.removeAllListeners("exit"); p.kill(); } rmSync(dir, { recursive: true }); }
