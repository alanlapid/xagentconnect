/** The demo provider behind the standard button (src/try.mjs): stateless across instances, strict about the passkey answer. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createApp } from "../src/app.mjs";
import { configFromEnv } from "../src/config.mjs";
import { FLOW_MS, LIVE_MS, normalizeName } from "../src/try.mjs";

const HOST = "xagentconnect-test.vercel.app", KEY = "k".repeat(64);

function setup({ host = HOST, instances = 1, env = {}, key = KEY } = {}) {
  const clock = { t: Date.now() };
  const apps = Array.from({ length: instances }, () => createApp(configFromEnv(env), { now: () => clock.t, log: () => {}, demoKey: key }));
  let n = 0;
  const jar = { cookie: "" };
  const origin = `https://${host}`;
  const call = async (path, json, headers = {}) => {
    const h = { host, ...(jar.cookie ? { cookie: jar.cookie } : {}), ...(json !== undefined ? { origin, "content-type": "application/json" } : {}), ...headers };
    const res = await apps[n++ % apps.length].handler(new Request(`${origin}/api/try/${path}`, { method: json !== undefined ? "POST" : "GET", headers: h, body: json !== undefined ? JSON.stringify(json) : undefined }));
    const set = res.headers.getSetCookie()[0];
    if (set) jar.cookie = set.split(";")[0].endsWith("=") ? "" : set.split(";")[0];
    return { status: res.status, json: await res.json(), set };
  };
  return { call, clock, jar, origin, host };
}
/** what a browser and its authenticator answer */
function passkey(options, { origin, type = "webauthn.create", flags = 0x45, rpId = options.rp.id, challenge = options.challenge, crossOrigin = false }) {
  const auth = Buffer.concat([createHash("sha256").update(rpId).digest(), Buffer.from([flags]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([0, 16]), Buffer.alloc(16, 7), Buffer.alloc(77, 1)]);
  return { clientDataJSON: Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin })).toString("base64url"), authenticatorData: auth.toString("base64url") };
}

test("name, passkey, connected, disconnected: with no credentials configured, each request on another instance", async () => {
  const b = setup({ instances: 4 });
  const look = await b.call("session");
  assert.deepEqual([look.json, look.set], [{ connected: false }, undefined], "looking sets nothing");
  const s = await b.call("start", { name: " @Maria ", with: "phone" });
  const o = s.json.publicKey;
  assert.equal(s.json.handle, "maria.demo.example");
  assert.deepEqual([o.rp.id, o.hints, o.authenticatorSelection.authenticatorAttachment, o.authenticatorSelection.userVerification], [HOST, ["hybrid"], "cross-platform", "required"]);
  for (const part of ["__Host-xac_try=", "Path=/", "Max-Age=300", "HttpOnly", "SameSite=Strict", "Secure"]) assert.ok(s.set.includes(part), part);
  assert.ok(!b.jar.cookie.includes("maria"), "encrypted");
  const f = await b.call("finish", passkey(o, b));
  assert.deepEqual([f.status, f.json.connected, f.json.handle], [200, true, "maria.demo.example"]);
  assert.equal((await b.call("session")).json.handle, "maria.demo.example");
  b.clock.t += LIVE_MS;
  assert.equal((await b.call("session")).json.connected, false, "ends after an hour");
  const off = await b.call("disconnect", {});
  assert.ok(off.set.includes("Max-Age=0"));
  assert.equal(b.jar.cookie, "");
  const device = (await b.call("start", { name: "maria" })).json.publicKey;
  assert.deepEqual([device.hints, device.authenticatorSelection.authenticatorAttachment, device.user.id === o.user.id], [["client-device"], "platform", true]);
});

test("a passkey answer that is not for this browser, page and moment connects nothing", async () => {
  const cases = {
    "user not verified": (o, b) => passkey(o, { ...b, flags: 0x41 }),
    "no credential": (o, b) => passkey(o, { ...b, flags: 0x05 }),
    "an assertion": (o, b) => passkey(o, { ...b, type: "webauthn.get" }),
    "another origin": (o) => passkey(o, { origin: "https://evil.example" }),
    "another rp": (o, b) => passkey(o, { ...b, rpId: "evil.example" }),
    "another challenge": (o, b) => passkey(o, { ...b, challenge: "x" }),
    "inside a frame": (o, b) => passkey(o, { ...b, crossOrigin: true }),
    "nothing": () => ({}),
    "rubbish": () => ({ clientDataJSON: "bnVsbA", authenticatorData: [1] }),
  };
  for (const [name, make] of Object.entries(cases)) {
    const b = setup();
    const o = (await b.call("start", { name: "maria" })).json.publicKey;
    assert.equal((await b.call("finish", make(o, b))).status, 400, name);
    assert.equal((await b.call("session")).json.connected, false, name);
    assert.equal((await b.call("finish", passkey(o, b))).status, 401, `${name}: one try per challenge`);
  }
  const late = setup();
  const o = (await late.call("start", { name: "maria" })).json.publicKey;
  late.clock.t += FLOW_MS;
  assert.equal((await late.call("finish", passkey(o, late))).status, 401, "late");
  const again = setup();
  const p = (await again.call("start", { name: "maria" })).json.publicKey;
  const before = again.jar.cookie;
  await again.call("finish", passkey(p, again));
  again.jar.cookie = before;
  assert.equal((await again.call("finish", passkey(p, again))).status, 401, "replayed");
});

test("only this site's own pages, names that are names, and a limit", async () => {
  const b = setup();
  for (const headers of [{ origin: "https://evil.example" }, { origin: "" }, { origin: `http://${HOST}` }, { "content-type": "text/plain" }, { "sec-fetch-site": "cross-site" }]) {
    assert.equal((await b.call("start", { name: "maria" }, headers)).status, 400, JSON.stringify(headers));
  }
  for (const bad of ["", "a", "-a", "a-", "a--b", "a b", "a.b", "ñandu", "<b>", "x".repeat(21), 5, null]) assert.equal(normalizeName(bad), null, String(bad));
  assert.equal((await b.call("start", { name: "a b" })).json.error, "bad_name");
  assert.equal((await b.call("nothing", {})).status, 404);
  const other = setup({ key: "z".repeat(64) });
  await b.call("start", { name: "maria" });
  other.jar.cookie = b.jar.cookie;
  assert.equal((await other.call("finish", {})).status, 401, "another deployment's cookie is nothing");
  const c = setup();
  let last;
  for (let i = 0; i < 31; i++) last = await c.call("start", { name: "maria" }, { "x-real-ip": "192.0.2.1" });
  assert.equal(last.status, 429);
  assert.equal((await c.call("start", { name: "maria" }, { "x-real-ip": "192.0.2.2" })).status, 200);
});

test("it needs no configured address: a preview works, plain http only on this machine", async () => {
  const p = setup({ host: "xac-git-branch.vercel.app", env: { SITE_ORIGIN: "https://xagentconnect.com" } });
  const o = (await p.call("start", { name: "maria" })).json.publicKey;
  assert.equal((await p.call("finish", passkey(o, p))).json.connected, true);
  const l = setup({ host: "localhost:4200" });
  const s = await l.call("start", { name: "maria" }, { origin: "http://localhost:4200" });
  assert.deepEqual([s.status, s.json.publicKey.rp.id, s.set.startsWith("xac_try=") && !s.set.includes("Secure")], [200, "localhost", true]);
});
