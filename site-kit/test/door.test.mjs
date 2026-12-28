// The agent door (experimental.door): what a site publishes, and that it is off unless asked for.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import http from "node:http";
import { createMemoryStore, createSiteKit } from "../src/index.mjs";

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const keys = { keys: [{ ...privateKey.export({ format: "jwk" }), kid: "k1", use: "sig", alg: "ES256" }] };
const config = more => ({ origin: "https://shop.example", name: "Shop", keys, store: createMemoryStore(), development: true, account: () => null, ...more });

async function get(kit, path) {
  const server = http.createServer((req, res) => kit.node(req, res, () => { res.writeHead(404); res.end(); }));
  await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  try { const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { redirect: "manual" }); return { status: r.status, location: r.headers.get("location"), type: r.headers.get("content-type"), text: await r.text() }; }
  finally { server.close(); }
}

test("off by default: no file and no extension", async () => {
  const kit = createSiteKit(config());
  assert.equal((await get(kit, "/.well-known/agent-client/door.json")).status, 404);
  assert.equal("poppyExtension" in kit, false);
  assert.equal((await get(kit, "/.well-known/agent-client/connect")).status, 404);
});

test("on: the file and the extension say the same, to anybody", async () => {
  const kit = createSiteKit(config({ experimental: { door: true }, connectPage: "/account/agent" }));
  const r = await get(kit, "/.well-known/agent-client/door.json"), door = JSON.parse(r.text);
  assert.deepEqual([r.status, r.type], [200, "application/json"]);
  assert.deepEqual(door, { version: "1", domain: "shop.example", client_id: "https://shop.example/.well-known/agent-client/client.json",
    profile_versions: ["0.1"] });
  // 0.2 only with a module that needs it: a provider reads here what the site speaks.
  const more = JSON.parse((await get(createSiteKit(config({ experimental: { door: true, bell: true }, onUpdate() {} })), "/.well-known/agent-client/door.json")).text); assert.deepEqual(more.profile_versions, ["0.1", "0.2"]);
  assert.equal((await get(kit, "/.well-known/xagentconnect.json")).status, 404, "the name of the first draft");
  const { domain, version, ...shared } = door;
  assert.deepEqual(kit.poppyExtension, { "xagentconnect.com/door": [{ version: "1", ...shared }] });
});

test("every door leads to one address under the reserved prefix, and the kit sends the person on", async () => {
  const at = (more, path = "/.well-known/agent-client/connect") => get(createSiteKit(config({ experimental: { door: true }, ...more })), path);
  assert.deepEqual([(await at({ connectPage: "/account/agent" })).status, (await at({ connectPage: "/account/agent" })).location], [303, "/account/agent"]);
  assert.deepEqual([(await at()).status, (await at()).location], [303, "/agent/connect"]);
  // Nothing of the address goes on: a link cannot carry a handle, or another place, to the page.
  assert.equal((await at({ connectPage: "/account/agent" }, "/.well-known/agent-client/connect?handle=eve@evil.example&next=//evil.example")).location, "/account/agent");
});

test("/agent/connect, where a site without a page of its own leads, goes on to the site's own page", async () => {
  const kit = createSiteKit(config({ experimental: { door: true }, connectPage: "/account/agent" }));
  const r = await get(kit, "/agent/connect");
  assert.deepEqual([r.status, r.location], [303, "/account/agent"]);
  assert.equal((await get(createSiteKit(config({ experimental: { door: true } })), "/agent/connect")).status, 401);
});

test("behind a door the kit's own page says Connect Agent (0012, 4, rule 8)", async () => {
  const page = async more => (await get(createSiteKit(config({ account: async () => "me", ...more })), "/agent/connect")).text;
  assert.match(await page({ experimental: { door: true } }), /<button translate="no">Connect Agent<\/button>/);
  assert.match(await page({}), /<button>Continue<\/button>/);
});

test("a page address that leaves the site or loops is refused at start", () => {
  for (const connectPage of ["https://evil.example/", "//evil.example", "/a?handle=x", "/a#b", "/../x", "/agent/connect", "/.well-known/agent-client/connect", "/.well-known/x"])
    assert.throws(() => createSiteKit(config({ experimental: { door: true }, connectPage })), /connectPage/, connectPage);
  assert.throws(() => createSiteKit(config({ connectPage: "/a" })), /connectPage/);
});

test("signed out at the end of the door: with signIn, to the site's own sign-in, and nothing of the link goes with it", async () => {
  const on = more => createSiteKit(config({ experimental: { door: true }, signIn: "/login?next=/agent/connect", ...more })), at = async (kit, path) => { const r = await get(kit, path); return [r.status, r.location]; };
  for (const path of ["/agent/connect", "/agent/connect?next=https://evil.example&handle=eve@evil.example", "/agent/connect?next=//evil.example%0d%0aset-cookie:x=1"]) assert.deepEqual(await at(on(), path), [303, "/login?next=/agent/connect"], path);
  assert.deepEqual(await at(on(), "/.well-known/agent-client/connect"), [303, "/agent/connect"]);
  assert.deepEqual(await at(on({ experimental: {} }), "/agent/connect"), [303, "/login?next=/agent/connect"], "without the door too");
  const other = "https://login.example/authorize?back=https%3A%2F%2Fshop.example%2Fagent%2Fconnect"; assert.deepEqual(await at(on({ signIn: other }), "/agent/connect"), [303, other]);
  // Signed in, or with a page of the site's own, it is not used.
  assert.equal((await get(on({ account: () => "me" }), "/agent/connect")).status, 200); assert.deepEqual(await at(on({ connectPage: "/account/agent" }), "/agent/connect"), [303, "/account/agent"]);
});

test("somebody whose session ended while the form was open is sent to sign in; a form of another site is not", async () => {
  const kit = createSiteKit(config({ signIn: "/login" })), server = http.createServer((req, res) => kit.node(req, res)); await new Promise(ok => server.listen(0, "127.0.0.1", ok));
  try {
    const post = async origin => { const r = await fetch(`http://127.0.0.1:${server.address().port}/agent/connect`, { method: "POST", redirect: "manual", headers: { origin }, body: new URLSearchParams({ handle: "a@b.example" }) }); await r.text(); return [r.status, r.headers.get("location")]; };
    assert.deepEqual(await post("https://shop.example"), [303, "/login"]); assert.deepEqual(await post("https://evil.example"), [403, null]);
  } finally { server.close(); }
});

test("signed out without signIn: a page that says what to do, with a way on, or the site's own page", async () => {
  const r = await get(createSiteKit(config({ name: "Shop <b>", experimental: { door: true } })), "/agent/connect?x=<script>");
  assert.equal(r.status, 401); assert.match(r.text, /<h1>Sign in first, then connect your agent<\/h1>/); assert.match(r.text, /<a href="\/">Open Shop &lt;b&gt;<\/a>/); assert.match(r.text, /<a href="\/agent\/connect">Continue<\/a>/); assert.doesNotMatch(r.text, /<b>|script/);
  const own = await get(createSiteKit(config({ page: (req, res, { status, code, message }) => { res.writeHead(status); res.end(`${code}: ${message}`); } })), "/agent/connect"); assert.deepEqual([own.status, own.text], [401, "signed_out: Sign in first, then connect your agent."]);
});

test("a signIn that leaves the site by accident, or never ends, is refused at start", () => {
  for (const signIn of ["", "login", "//evil.example", "/\\evil.example", "/a\nb", "/a b", "http://shop.example/login", "javascript:alert(1)", "https://u:p@login.example/", "https://", "/agent/connect", "/agent/../agent/connect", "/x/%2e%2e/agent/connect?a", "https://shop.example/agent/connect", "/.well-known/agent-client/connect", null, () => "/login", 1])
    assert.throws(() => createSiteKit(config({ signIn })), /signIn/, String(signIn));
});
