// Both layers together, with the demo provider and shop, a stand-in browser and a software passkey.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startDemo, AGENT_URL } from "../run.mjs";
import { generateKey, signRequest } from "../wba.mjs";
import { authenticator, browser, field, options } from "../../demo/test/helpers.mjs";

let demo, P, S;
const lines = [], user = browser(), key = authenticator();
const get = url => user(url), post = (url, form) => user(url, { form });
const confirm = html => key.get(options(html), P);
const account = () => [...demo.site.testing.accounts.values()][0];

async function propose(instruction) {
  const home = await get(`${P}/`);
  return post(`${P}/instruct`, { csrf: field(home.text, "csrf"), grant: /<option value="([^"]+)"/.exec(home.text)[1], instruction });
}
const approve = page => post(page.url, { once: field(page.text, "once"), decision: "approve", assertion: confirm(page.text) });

/** Runs an approved action while change(init) rewrites what leaves the software for the shop. */
async function tampered(change) {
  const real = demo.transport.fetch, state = account().orders[1].state;
  account().orders[1].state = "not shipped";
  demo.transport.fetch = (url, init) => real(url, new URL(url).pathname === "/mcp" && init.headers["mcp-method"] === "tools/call" ? change(init) : init);
  try {
    const done = await approve(await propose("hold order A-101"));
    return { done, state: account().orders[1].state };
  } finally { demo.transport.fetch = real; account().orders[1].state = state; }
}
const without = (init, ...names) => ({ ...init, headers: Object.fromEntries(Object.entries(init.headers).filter(([k]) => !names.includes(k))) });

before(async () => {
  demo = await startDemo({ providerPort: 0, sitePort: 0, softwarePort: 0, record: l => lines.push(l) });
  P = demo.urls.provider; S = demo.urls.site;
  const setup = await get(demo.setupUrl);
  await post(`${P}/setup`, { t: field(setup.text, "t"), assertion: key.create(options(setup.text), P) });
  const home = await get(`${S}/`);
  const consent = await post(`${S}/connect`, { csrf: field(home.text, "csrf"), handle: "alan@provider.test" });
  await post(`${P}/consent`, { tx: field(consent.text, "tx"), decision: "approve", assertion: confirm(consent.text) });
  await demo.provider.testing.refreshTools();
});
after(() => demo.close());

test("an approved action passes both layers, and the shop records software, person and permission", async () => {
  const done = await approve(await propose("hold order A-101"));
  assert.match(done.text, /Order A-101 is now on hold/);
  const line = lines.findLast(l => l.method === "tools/call");
  assert.deepEqual({ ...line, approval: typeof line.approval }, { path: "/mcp", software: AGENT_URL, status: 200,
    person: "alan@provider.test", permission: "agent:act", method: "tools/call", tool: "hold_order", approval: "string" });
  assert.match(account().log.at(-1), /Called by Demo agent software .* for alan@provider\.test: hold_order/);
});

test("a valid call token without a software signature runs nothing", async () => {
  const { done, state } = await tampered(init => without(init, "signature", "signature-input", "signature-agent"));
  assert.match(done.text, /refused by the site/);
  assert.equal(state, "not shipped");
  assert.equal(lines.at(-1).refused, "no Web Bot Auth signature");
});

test("a signature does not move to another body", async () => {
  const { state } = await tampered(init => ({ ...init, body: String(init.body).replace("A-101", "A-100") }));
  assert.equal(state, "not shipped");
  assert.equal(account().orders[0].state, "not shipped");
  assert.match(lines.at(-1).refused, /Content-Digest/);
});

const call = (headers, body) => demo.transport.fetch("https://shop.test/mcp", { method: "POST", headers, body });
const BODY = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
const signed = (signer, { url = "https://shop.test/mcp", method = "POST", headers = {}, body = BODY } = {}) =>
  signRequest({ method, url, headers, body }, { agentUrl: AGENT_URL, ...signer });

test("identified software alone gets no account", async () => {
  const headers = signRequest({ method: "GET", url: "https://shop.test/whoami" }, { agentUrl: AGENT_URL, ...demo.key });
  const who = await demo.transport.fetch("https://shop.test/whoami", { headers });
  assert.deepEqual([who.status, who.json.software, who.json.person], [200, AGENT_URL, null]);
  const r = await call(signed(demo.key), BODY);
  assert.equal(r.status, 401, "layer 2 refuses: no call token");
  assert.match(r.headers.get("www-authenticate"), /^Bearer/);
});

test("a stranger cannot sign as this software, and a refusal says what to sign", async () => {
  const r = await call(signed(generateKey()), BODY);
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "software_not_identified");
  assert.match(r.headers.get("accept-signature"), /tag="web-bot-auth"/);
});

test("the shop's list decides which software, and for which provider", async () => {
  const entry = demo.software[AGENT_URL];
  try {
    delete demo.software[AGENT_URL];
    let { done, state } = await tampered(init => init);
    assert.match(done.text, /Proposed action: not sent/); // refused already when the tools are read again
    assert.equal(state, "not shipped");
    demo.software[AGENT_URL] = { ...entry, providers: ["https://another.test"] };
    ({ state } = await tampered(init => init));
    assert.equal(state, "not shipped");
    assert.equal(lines.at(-1).refused, "that software may not call for this provider");
  } finally { demo.software[AGENT_URL] = entry; }
});

test("people's own pages need no signature", async () => {
  assert.equal((await get(`${S}/`)).status, 200);
});
