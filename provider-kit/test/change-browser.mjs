// Changing provider in a real browser (proposal 0017, section 6): the person pastes the list at the new provider and
// presses "Open it to connect again", and the browser has to arrive at the site. A browser applies the page's own
// `form-action` also to where the answer to a form sends it, which a test that only reads the answer never sees.
// Not part of npm test, because it needs Playwright:
//   PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node provider-kit/test/change-browser.mjs
// BROWSER=firefox or webkit runs it with another engine, and CHROME=/path/to/chrome with a browser that is installed.
import assert from "node:assert/strict";
import http from "node:http";
import { createKeyRing, createMemoryStore, createProvider } from "../src/index.mjs";
import { newKey } from "../src/keys.mjs";
import { LIST } from "../src/change.mjs";

const engine = process.env.BROWSER ?? "chromium", { [engine]: browser } = await import(process.env.PLAYWRIGHT ?? "playwright");
const ISSUER = "https://provider.test", SHOP = "https://shop.test", PLAIN = "https://plain.test", client = site => `${site}/.well-known/agent-client/client.json`, asked = [];
const listen = async handler => { const s = http.createServer(handler); await new Promise(done => s.listen(0, "127.0.0.1", done)); return s; }, at = s => `http://localhost:${s.address().port}`;
/** A site: its own file, a door if it has one (proposal 0012), and pages that say where the browser is. */
const site = (origin, name, door) => listen((req, res) => {
  const json = v => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(v)), page = h => res.writeHead(200, { "content-type": "text/html" }).end(`<h1>${h}</h1>`); asked.push(`${name} ${req.url}`);
  if (req.url === "/.well-known/agent-client/client.json") return json({ client_id: client(origin), client_name: name, redirect_uris: [`${origin}/back`], token_endpoint_auth_methods_supported: ["none"], id_token_signed_response_alg: "ES256" });
  if (door && req.url === "/.well-known/agent-client/door.json") return json({ client_id: client(origin) });
  if (door && req.url === "/.well-known/agent-client/connect") return page(`The door of ${name}`);
  if (req.url === "/") return page(`The front page of ${name}`);
  res.writeHead(req.url === "/favicon.ico" ? 204 : 404).end();
});
const shop = await site(SHOP, "Shop", true), plain = await site(PLAIN, "Plain", false); let provider;
const server = await listen((req, res) => provider.node(req, res)), origin = at(server), agent = { id: "1", ownerId: "ana", handle: "ana@provider.test", discoverable: true };
provider = createProvider({ issuer: ISSUER, name: "Your provider", store: createMemoryStore(), keys: createKeyRing({ keys: [newKey()], endorsements: [] }), pairwiseSecret: "test only ".repeat(5), development: true, registrableDomain: h => h.split(".").slice(-2).join("."),
  experimental: { providerChange: true }, local: { browserOrigin: origin, origins: { [SHOP]: at(shop), [PLAIN]: at(plain) } },
  agents: { byHandle: async h => h === agent.handle ? agent : null, byId: async id => id === agent.id ? agent : null, ofOwner: async o => o === agent.ownerId ? [agent] : [] },
  auth: { owner: async r => (r.headers.get("cookie") ?? "").includes("session=ana") ? { id: "ana", session: "ana" } : null, signInUrl: () => "/", passkeys: async () => [] } });
const chrome = await browser.launch({ args: engine === "chromium" ? ["--no-first-run", "--disable-background-networking"] : [], ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}) }), troubles = [];
try {
  const context = await chrome.newContext({ viewport: { width: 480, height: 900 } }), page = await context.newPage(), there = `${origin}/connections/arrive`;
  await context.addCookies([{ name: "session", value: "ana", url: origin }]);
  page.on("console", m => { if (m.type() === "error" && !/favicon/.test(m.text())) troubles.push(m.text()); }); page.on("pageerror", e => troubles.push(e.message));
  const press = async (name, n = 0) => { const to = page.waitForNavigation({ timeout: 5000 }).catch(() => null); await page.getByRole("button", { name, exact: true }).nth(n).click(); await to; await page.waitForLoadState(); };
  const heading = () => page.locator("h1").innerText(), stayed = () => `the browser is at ${page.url()}: ${troubles.join(" | ") || "it said nothing"}`;

  const first = await page.goto(there); assert.equal(await heading(), "Change provider: connect your sites again");
  // The list is of another provider and names two sites, one with a door and one without. It also gives addresses, which nobody may follow.
  await page.getByLabel("The file of your old provider").fill(JSON.stringify({ format: LIST, provider: "https://old.test", to: agent.handle,
    connections: [{ client_id: client(SHOP), url: "https://evil.test/", redirect_uri: "https://evil.test/" }, { client_id: client(PLAIN), connect: "https://evil.test/" }] }));
  await press("Keep the list"); assert.match(await page.locator("table").innerText(), /shop\.test[^]*plain\.test/);
  const csp = (await page.reload()).headers()["content-security-policy"];
  assert.match(csp, /(^|; )form-action 'self'(;|$)/, "the page with the list lets a form go to the provider and nowhere else");
  assert.equal(first.headers()["content-security-policy"], csp, "with a list or without: the same policy, so no site of a list is ever in it");

  // The press: the provider's own page goes on by itself to the site's own door, with no query and no fragment.
  const arrives = async to => { try { await page.waitForURL(to, { timeout: 5000 }); } catch { await new Promise(done => setTimeout(done, 300)); assert.fail(stayed()); } };
  await press("Open it to connect again", 0); await arrives(`${at(shop)}/.well-known/agent-client/connect`); assert.equal(await heading(), "The door of Shop");
  // A site without a door: its front page.
  await page.goto(there); await press("Open it to connect again", 1); await arrives(`${at(plain)}/`); assert.equal(await heading(), "The front page of Plain");
  // Back from the site: the list again, and not a page that sends the person away a second time.
  await page.goBack(); await new Promise(done => setTimeout(done, 500)); assert.equal(page.url(), there, "back from the site is the list");
  assert.ok(asked.every(a => !/[?#]|ana|provider\.test|evil/.test(a)), `nothing about the person goes along: ${asked}`);
  assert.deepEqual(troubles, []);
  console.log(`changing provider, ${engine}: each press arrives at the site`);
} finally { await chrome.close(); for (const s of [shop, plain, server]) { s.closeAllConnections(); s.close(); } }
