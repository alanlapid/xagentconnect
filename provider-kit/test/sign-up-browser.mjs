// Creating an agent while a site is being connected (section 6.6), in real Chrome with a virtual authenticator. Not part of
// npm test, because it needs Playwright:
//   PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node provider-kit/test/sign-up-browser.mjs [folder for pictures]
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { createKeyRing, createMemoryStore, createProvider } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { decodeJwt, random } from "../src/jose.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT ?? "playwright"), shots = process.argv[2], ISSUER = "https://provider.test", SITE = "https://shop.test", CLIENT = `${SITE}/.well-known/agent-client/client.json`;
const listen = async handler => { const s = http.createServer(handler); await new Promise(done => s.listen(0, "127.0.0.1", done)); return s; }; let provider, arrived;
const site = await listen((req, res) => { const { pathname, searchParams } = new URL(req.url, SITE); if (pathname === "/back") { arrived = searchParams; return res.writeHead(200, { "content-type": "text/html" }).end("<h1>Back at the shop</h1>"); } res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ client_id: CLIENT, client_name: "Shop", redirect_uris: [`${SITE}/back`], token_endpoint_auth_methods_supported: ["none"], id_token_signed_response_alg: "ES256" })); });
const server = await listen((req, res) => provider.node(req, res)), origin = `http://localhost:${server.address().port}`, accounts = [], agents = () => accounts.map(a => a.agent);
provider = createProvider({ issuer: ISSUER, name: "Your provider", store: createMemoryStore(), keys: createKeyRing({ keys: [newKey()], endorsements: [] }), pairwiseSecret: "test only ".repeat(5), development: true, registrableDomain: h => h.split(".").slice(-2).join("."), local: { browserOrigin: origin, origins: { [SITE]: `http://localhost:${site.address().port}` } },
  signUp: { at: "@provider.test", create: async ({ handle, passkey }) => { const id = `u${accounts.length + 1}`, session = random(); accounts.push({ id, session, passkey, agent: { id: `agent-${id}`, ownerId: id, handle, discoverable: true } }); return { ownerId: id, session, setCookie: `session=${session}; Path=/; HttpOnly; SameSite=Lax` }; } },
  agents: { byHandle: async h => agents().find(a => a.handle === h) ?? null, byId: async id => agents().find(a => a.id === id) ?? null, ofOwner: async o => agents().filter(a => a.ownerId === o) },
  auth: { owner: async r => { const a = accounts.find(a => (r.headers.get("cookie") ?? "").includes(`session=${a.session}`)); return a ? { id: a.id, session: a.session } : null; }, signInUrl: () => "/", passkeys: async o => accounts.filter(a => a.id === o).map(a => a.passkey) } });
const chrome = await chromium.launch({ args: ["--no-first-run", "--disable-background-networking"], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" }) });
try {
  const page = await (await chrome.newContext({ viewport: { width: 480, height: 900 } })).newPage(), cdp = await page.context().newCDPSession(page); await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const picture = async name => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); }, press = name => page.getByRole("button", { name, exact: true }).click(), verifier = random();
  const url = () => `${origin}/authorize?${new URLSearchParams({ response_type: "code", client_id: CLIENT, redirect_uri: `${SITE}/back`, scope: "openid agent:inbox", prompt: "create", agent_profile_version: "0.1", state: "s", nonce: "n", code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" })}`;
  await page.goto(url()); await picture("1-name"); await page.getByLabel("Choose your handle").fill("admin"); await press("Continue"); await page.getByText("That handle is taken.").waitFor(); await picture("2-taken");
  await page.getByLabel("Choose your handle").fill("eva"); await press("Continue"); await page.getByRole("heading", { name: /Create your agent and/ }).waitFor(); await picture("3-consent"); await press("Create it and connect"); await page.getByText("Back at the shop").waitFor();
  const t = await (await fetch(`${origin}/token`, { method: "POST", body: new URLSearchParams({ client_id: CLIENT, grant_type: "authorization_code", code: arrived.get("code"), redirect_uri: `${SITE}/back`, code_verifier: verifier }) })).json(); assert.equal(decodeJwt(t.id_token).claims.agent_handle, "eva@provider.test");
  // The same person again: signed in, with the passkey that Chrome made, and the consent of 6.3.
  await page.goto(url()); await picture("4-again"); await press("Connect with passkey"); await page.getByText("Back at the shop").waitFor(); assert.ok(arrived.get("code")); assert.equal(accounts.length, 1);
  // From the name page, "Do not connect" goes back to the site: the page's own policy lets it.
  await page.context().clearCookies(); await page.goto(url()); await press("Do not connect"); await page.getByText("Back at the shop").waitFor(); assert.equal(arrived.get("error"), "access_denied");
  console.log("In Chrome: passed");
} finally { await chrome.close(); for (const s of [server, site]) { s.closeAllConnections(); s.close(); } }
