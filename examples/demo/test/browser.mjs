// Optional: walks the whole flow in a real Chromium with a virtual passkey authenticator.
// Needs Playwright, which the demo itself does not. If it is installed globally, point at it:
//   PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node examples/demo/test/browser.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { startDemo } from "../run.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright");
const shots = process.argv[2];
const demo = await startDemo({ providerPort: 0, sitePort: 0 }), P = demo.urls.provider, S = demo.urls.site;
const quiet = ["--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-first-run"]; // Chrome's own traffic
const browser = await chromium.launch({ args: quiet, ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }) });
try {
  const page = await browser.newPage();
  const requested = [], problems = [];
  page.on("request", r => requested.push(new URL(r.url()).origin));
  page.on("pageerror", e => problems.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/favicon|status of 404/.test(m.text())) problems.push(m.text()); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true,
    hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  let n = 0;
  const shot = async name => { if (shots) await page.screenshot({ path: `${shots}/${++n}-${name}.png`, fullPage: true }); };
  const see = text => page.getByText(text).first().waitFor({ timeout: 10_000 });
  const click = name => page.getByRole("button", { name }).first().click();

  await page.goto(demo.setupUrl);
  await click("Create account with a passkey");
  await see("Your agent: alan@provider.test");

  await page.goto(S);
  await click("Connect");
  await see("A site asks to connect to your agent");
  await shot("consent");
  await click("Allow with passkey");
  await see("Connected to");

  await click("Send");
  await see("No reply yet");
  await page.goto(P);
  await page.getByPlaceholder("Write a reply").fill("Yes, the address is still right.");
  await click("Review reply");
  await click("Send with passkey");
  await see("You replied:");
  await page.goto(S);
  await click("Check for replies");
  await see("Reply (untrusted text):");

  await page.goto(P);
  await click("Prepare a proposal"); // default instruction: cancel order A-100
  await see("Proposed action: pending");
  await shot("proposal");
  await click("Approve with passkey");
  await see("Proposed action: sent");
  await see("Nothing has happened yet");
  await shot("result-at-provider");
  await page.goto(S);
  await see("Your agent asked to cancel this");
  await shot("shop-asks-to-confirm");
  await click("Confirm cancellation");
  await see("You confirmed: A-100 cancelled.");
  await shot("shop-done");

  assert.deepEqual(problems, [], "page errors");
  assert.deepEqual([...new Set(requested)].sort(), [P, S].sort(), "the browser contacted only the two demo origins");
  console.log("browser flow: OK");
} finally {
  await browser.close();
  await demo.close();
}
