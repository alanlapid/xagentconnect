// Mandates and delegated approvers in a real browser, on the screen of a phone, with virtual passkeys: the owner registers a
// car, signs, the car uses it, and the owner ends it; then another person is asked, accepts, approves an action, and the owner
// ends that too. Both kits, over HTTP. Not part of npm test, because it needs Playwright:
//   PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node provider-kit/test/mandates-browser.mjs [folder for pictures]
// BROWSER=webkit draws the pages with the engine of Safari. It has no virtual passkey, so there a stand-in answers in its place.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { passkey } from "./person.mjs";
import { ISSUER, startWorld, TOOL } from "../../examples/mandates/world.mjs";

const engine = process.env.BROWSER ?? "chromium", { [engine]: browser } = await import(process.env.PLAYWRIGHT ?? "playwright"), shots = process.argv[2], dark = process.env.DARK === "1";
const w = await startWorld(), chrome = await browser.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), troubles = [];

/** Passkeys made in this program and not by the browser: the page and its script are the real ones, and what the phone would ask is not. */
async function standIn(page, id) {
  const keys = new Map([[w.people[id].key.id, w.people[id].key]]);
  await page.exposeFunction("xacPasskey", (what, o, origin) => { const key = what === "create" ? passkey() : keys.get(o.allowCredentials.find(c => keys.has(c.id))?.id); if (!key) throw new Error("no such passkey"); keys.set(key.id, key); return { id: key.id, ...JSON.parse(key[what](o, origin)) }; });
  await page.addInitScript(() => {
    const text = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), bytes = t => Uint8Array.from(atob(t.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0)).buffer;
    const ask = what => async ({ publicKey: o }) => { const r = await window.xacPasskey(what, { challenge: text(o.challenge), rpId: o.rpId, rp: o.rp, allowCredentials: o.allowCredentials?.map(c => ({ id: text(c.id) })) }, location.origin), data = bytes(r.authenticatorData); return { id: r.id, response: { clientDataJSON: bytes(r.clientDataJSON), authenticatorData: data, getAuthenticatorData: () => data, signature: r.signature && bytes(r.signature) } }; };
    Object.defineProperty(navigator, "credentials", { value: { get: ask("get"), create: ask("create") } });
  });
}
/** One person with a phone. The passkey of their account is in the phone already; the others are made on the way. */
async function phone(id) {
  const context = await chrome.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: dark ? "dark" : "light" }), page = await context.newPage();
  page.on("console", m => { if (m.type() === "error" && !/favicon|404|status of 400/.test(m.text())) troubles.push(`${id}: ${m.text()}`); }); page.on("pageerror", e => troubles.push(`${id}: ${e.message}`));
  if (engine !== "chromium") await standIn(page, id); else {
  const s = await context.newCDPSession(page); await s.send("WebAuthn.enable"); const { authenticatorId } = await s.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" }), key = randomBytes(16);
  await s.send("WebAuthn.addCredential", { authenticatorId, credential: { credentialId: key.toString("base64"), isResidentCredential: true, rpId: "localhost", userHandle: Buffer.from(id).toString("base64"), signCount: 0, privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64") } });
  w.people[id].passkeys = [{ id: key.toString("base64url"), publicKey }]; }
  const me = { id, page, steps: 0 };
  me.press = async name => { me.steps++; await Promise.all([page.waitForNavigation(), page.getByRole("button", { name, exact: true }).tap()]); };
  me.follow = async name => { me.steps++; await Promise.all([page.waitForNavigation(), page.getByRole("link", { name }).first().tap()]); };
  me.title = async t => assert.equal(await page.locator("h1").innerText(), t);
  me.reads = async t => assert.match(await page.locator("main").innerText(), t);
  /** Every screen has to fit the phone: nothing is cut or has to be moved sideways, and what is pressed is large enough for a finger. */
  me.picture = async name => {
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (wide > 0) troubles.push(`${name}: ${wide} pixels wider than the phone`);
    const small = await page.evaluate(() => [...document.querySelectorAll("button,select,input:not([type=hidden]):not([type=checkbox]):not([type=radio]),label:has(input[type=checkbox]),label:has(input[type=radio])")].filter(e => e.getClientRects().length && e.getBoundingClientRect().height < 44).map(e => `${e.tagName} ${e.name ?? ""} ${e.innerText?.slice(0, 30) ?? ""} ${Math.round(e.getBoundingClientRect().height)}`)); if (small.length) troubles.push(`${name}: too small for a finger: ${small.join(" | ")}`);
    if (!shots) return; const before = troubles.length; await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); if (engine === "webkit") troubles.push(...troubles.splice(before).filter(t => !/Refused to apply a stylesheet/.test(t))); // Playwright's own style for the picture, which our policy stops
  };
  await page.goto(`${w.provider.browserOrigin}/enter?as=${id}`); return me;
}

const P = `${w.provider.browserOrigin}/connections`, both = w.provider.provider;
try {
  const ana = await phone("ana"), bo = await phone("bo"), car = w.car(), a = ana.page, b = bo.page;
  await a.goto(`${w.S}/account?as=ana`); await a.goto(`${w.S}/agent/connect`); await a.locator("input[name=handle]").fill(w.people.ana.handle); await ana.press("Continue"); await ana.press("Connect with passkey"); await ana.press("Make the passkey"); await ana.title("Your account");
  await w.until("the actions of the site", async () => { const [c] = await both.connections.list("ana"); return c && (await both.actions.tools("ana", c.id)).length; });

  // --- a car ---
  await a.goto(`${P}/`); ana.steps = 0; await ana.follow("Machines and agents"); await a.getByText("A machine, such as a car").tap(); await a.getByLabel(/^Your name for it/).fill("My car"); await ana.picture("01-new-machine");
  await ana.press("Get a code for it"); await ana.title("Give this code to it"); const size = await a.locator("pre.code").evaluate(e => parseFloat(getComputedStyle(e).fontSize)); assert.ok(size > 24, `the code is read from the phone and typed in a car: ${size}px`);
  const { check } = await car.register({ issuer: ISSUER, code: (await a.locator("pre.code").innerText()).trim() }); await ana.picture("02-code");
  await a.getByLabel("The six digits").fill(String((Number(check) + 1) % 1e6).padStart(6, "0")); await ana.press("Continue"); await ana.reads(/Those are not the digits/); ana.steps--; // a slip of the finger
  await a.getByLabel("The six digits").fill(check); await ana.press("Continue"); await ana.title("What may My car do?");
  await a.getByText("MAD-014").tap(); await a.getByLabel("At least").fill("15"); await a.getByLabel("At most", { exact: true }).fill("45");
  await a.getByLabel("Times at most").fill("1"); await a.getByLabel("In any").selectOption("24"); await a.getByLabel("Times in all").fill("5"); await a.getByLabel("It lasts").selectOption("30");
  await ana.press("Review it"); await ana.reads(/Say what start may be/); ana.steps--; assert.equal(await a.getByLabel("Times in all").inputValue(), "5"); assert.ok(await a.getByLabel("MAD-014").isChecked()); // nothing typed is lost
  await a.getByLabel(/hours ahead/).fill("24"); await ana.picture("03-choose"); await ana.press("Review it"); await ana.title("Sign this mandate?"); await ana.picture("04-sign");
  await ana.press("Sign with passkey"); await ana.title("My car"); await ana.reads(/It is on/); console.log(`A car: ${ana.steps} presses from the first page to signed`);
  const id = a.url().split("/").pop(); assert.equal((await w.drive(car)).state, "answered"); assert.equal(w.site.reservations.size, 1); await a.reload(); await ana.reads(/The site answered/); await ana.reads(/It was done/); await ana.picture("05-used");

  // --- paused, seen on the first page, and resumed ---
  const copy = await w.makeUse(car, { seq: 1 }); w.skip(86_400_000); assert.equal((await w.sendUse({ ...copy, ...(await w.makeUse(car, { seq: 1 })) })).error, "use_conflict"); assert.equal((await w.state(id)).state, "paused");
  await a.goto(`${P}/`); await ana.follow("My car is paused"); await ana.picture("06-paused"); await ana.follow("Look at it and resume"); await ana.press("Resume with passkey"); await ana.reads(/It is on/);
  await ana.press("End it"); await ana.reads(/you ended it/); await assert.rejects(w.drive(car), { code: "ended" }); await w.until("the site confirms", async () => /The site says that it stopped/.test((await w.state(id)).say)); await a.reload(); await ana.reads(/The site says that it stopped/);

  // --- another person ---
  await a.goto(`${P}/`); ana.steps = 0; await ana.follow("People who approve"); await a.getByLabel(/^Their handle/).fill(w.people.bo.handle); await ana.press("Choose the actions"); await ana.press("Ask them"); await ana.reads(/Choose 1 to 10 actions/); ana.steps--;
  await a.getByText("reserve_charger", { exact: true }).tap(); await a.getByText("list_reservations", { exact: true }).tap(); await ana.picture("07-actions"); await ana.press("Ask them"); await ana.title("Waiting for them");
  await b.goto(`${P}/`); await bo.follow("asks you to approve"); await bo.title("Approve for another person?"); await bo.picture("08-asked"); await bo.press("Accept with your passkey"); await bo.press("Make the passkey"); await bo.title("Tell them this code"); await bo.picture("09-tell-code"); const said = (await b.locator("pre.code").innerText()).trim();
  await a.goto(`${P}/`); await ana.picture("10-first-page"); await ana.follow("Type their code"); await a.getByLabel(/^The code/).fill(said.toLowerCase()); await a.getByLabel("It lasts").selectOption("30"); await ana.press("Review it"); await ana.reads(/list_reservations is sensitive/); ana.steps--;
  await a.getByText("This is sensitive").tap(); await ana.press("Review it"); await ana.title("Sign this delegation?"); await ana.press("Sign with passkey"); await ana.title("They approve for you"); console.log(`Another person: ${ana.steps} presses of the owner, ${bo.steps} of the other person`);
  const given = a.url().split("/").pop(), { id: call } = await both.delegations.propose("bo", given, { tool: TOOL, args: { station: "MAD-014", minutes: 30, start: w.start() }, instruction: "Reserve MAD-014 for 30 minutes" });
  await b.goto(`${P}/delegated/${call}`); await bo.title("Approve this action?"); await bo.picture("11-approve"); await bo.press("Approve with passkey"); await bo.reads(/The site answered that it was done/); assert.equal(w.site.reservations.size, 2);
  await a.reload(); await ana.reads(/What they approved\s+reserve_charger/); await ana.press("End it"); await ana.reads(/the holder ended it/); await b.goto(`${P}/delegations/${given}`); await bo.reads(/the holder ended it/); await assert.rejects(both.delegations.propose("bo", given, { tool: TOOL, args: {}, instruction: "x" }), /ended/);
  assert.deepEqual(troubles, []); assert.deepEqual(w.errors, []); console.log(`In ${chrome.browserType().name()} ${chrome.version()}: passed`);
} catch (e) { console.log(troubles.join("\n")); throw e; } finally { await chrome.close(); await w.close(); }
