// The whole check in real Chrome with a virtual passkey. Not part of npm test, because it needs Playwright:
//   PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node provider-kit/test/browser.mjs [folder for pictures]
import assert from "node:assert/strict";
import { startDev, HANDLE } from "../dev/server.mjs";
import { main } from "../../conformance/xac-check.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright"), shots = process.argv[2];
const dev = await startDev({ port: 0, sitePort: 4180 }), chrome = await chromium.launch({ args: ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }) }), page = await (await chrome.newContext({ viewport: { width: 480, height: 900 } })).newPage(), agent = await page.context().newPage();
const picture = async (p, name) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
for (const p of [page, agent]) { p.on("console", m => { if (m.type() === "error" && !/favicon|404/.test(m.text())) console.log("browser:", m.text()); }); }
// Each page has its own virtual authenticator, so both get the same passkey.
const passkeyOf = async p => { const s = await p.context().newCDPSession(p); await s.send("WebAuthn.enable"); const { authenticatorId } = await s.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } }); return { s, authenticatorId }; };
const one = await passkeyOf(agent), two = await passkeyOf(page);
const press = (p, name) => Promise.all([p.waitForNavigation(), p.getByRole("button", { name, exact: true }).click()]);
try {
  await agent.goto(`${dev.browserOrigin}/account/setup`); await agent.getByLabel("Code from the terminal").fill(dev.code); await picture(agent, "setup"); await press(agent, "Create a passkey"); await agent.getByText("Passkeys").waitFor(); await picture(agent, "account");
  const { credentials: [credential] } = await one.s.send("WebAuthn.getCredentials", one); await two.s.send("WebAuthn.addCredential", { authenticatorId: two.authenticatorId, credential });
  let walk; const person = async link => {
    await page.goto(link); let step = 0;
    for (;;) {
      const title = await page.locator("h1").innerText().catch(() => "");
      if (/finished/.test(title)) return;
      if (/^Connect|^The last/.test(title)) { if (!step++) await picture(page, "check"); await press(page, "Continue to your provider"); await page.getByText("Connect this site to your agent?").waitFor(); if (step === 1) await picture(page, "consent"); await press(page, "Connect with passkey"); }
      else if (title === "This agent cannot be connected from your account") await Promise.all([page.waitForNavigation(), page.getByRole("link", { name: "Back to the site" }).click()]);
      else if (title === "Reply to the newest message") { const word = await page.locator("pre").innerText(); await agent.goto(`${dev.browserOrigin}/connections/`); await agent.locator("a", { hasText: "From site.test" }).first().click(); await agent.getByLabel("Your reply").fill(word); await picture(agent, "message"); await press(agent, "Review reply"); await picture(agent, "reply"); await press(agent, "Send with passkey"); await page.waitForFunction(() => document.querySelector("h1")?.innerText !== "Reply to the newest message", null, { timeout: 60_000 }); }
      else if (title === "Approve one action") { const text = /with the text (\S+)/.exec(await page.locator("pre").innerText())[1]; await agent.goto(`${dev.browserOrigin}/ask`); await agent.getByLabel("Your instruction").fill(`Use save_note with the text ${text}`); await agent.getByLabel("Action").selectOption({ label: "save_note at site.test" }); await agent.getByLabel("Arguments").fill(JSON.stringify({ text })); await press(agent, "Prepare"); await picture(agent, "action"); await press(agent, "Approve with passkey"); await page.waitForFunction(() => !/^Approve|arrived/.test(document.querySelector("h1")?.innerText), null, { timeout: 60_000 }); await agent.reload(); await agent.getByText("Done.").waitFor(); await picture(agent, "done"); }
      else await page.waitForTimeout(300);
    }
  };
  const code = await main(["--provider", "provider.test", "--handle", HANDLE, "--map", `https://provider.test=${dev.browserOrigin}`, "--connect"], { hooks: { pollEvery: 500, onReady: link => { walk = person(link); walk.catch(async e => { console.log(e.message, page.url(), await page.locator("body").innerText().catch(() => "")); process.exit(1); }); } } });
  await Promise.race([walk, new Promise(done => setTimeout(done, 5000))]); assert.equal(code, 0); console.log("\nIn Chrome: passed");
} finally { await chrome.close(); await dev.close(); }
