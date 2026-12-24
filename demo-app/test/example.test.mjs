/** The example the site publishes (examples/connect-agent/server.mjs), run against the fake issuer. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CLIENT_ID, CLIENT_SECRET, fakeIssuer } from "./fake-issuer.mjs";

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

test("the published example connects and sends the first message", async (t) => {
  const issuer = fakeIssuer();
  const fake = await issuer.listen();
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  const child = spawn(process.execPath, ["--import", fileURLToPath(new URL("./preload.mjs", import.meta.url)), fileURLToPath(new URL("../examples/connect-agent/server.mjs", import.meta.url))], {
    env: { PATH: process.env.PATH, PORT: String(port), TWOYOO_CLIENT_ID: CLIENT_ID, TWOYOO_CLIENT_SECRET: CLIENT_SECRET, FAKE_ISSUER: `http://127.0.0.1:${fake.address().port}` },
  });
  t.after(() => { child.kill(); fake.close(); });
  await once(child.stdout, "data");

  const first = await fetch(`${origin}/`);
  const cookie = first.headers.getSetCookie()[0].split(";")[0];
  const html = await first.text();
  assert.match(html, />Link twoyoo<\/button>/);
  assert.doesNotMatch(html, /Connect Agent/, "reserved for connections open to every provider (Appendix A.4)");
  const data = (name) => new RegExp(`data-${name}="([^"]*)"`).exec(html)[1];
  const button = { redirectUri: data("redirect-uri"), codeChallenge: data("code-challenge"), nonce: data("nonce"), scopes: data("scopes") };
  const post = (body, headers = {}) => fetch(`${origin}/exchange`, { method: "POST", headers: { cookie, origin, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  assert.equal((await post({}, { origin: "https://evil.example" })).status, 403);
  const r = await post({ code: issuer.authorize(button), state: data("state") });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /^Connected as @marta\./);
  assert.equal(issuer.state.messages.length, 1);
});
