# Examples.

Working code to copy, run and take apart.

## Link twoyoo, one file

A complete Node server: the button, the token exchange, the verified identity and a first message. The step by step is in [its guide](https://xagentconnect.com/developers/connect-with-twoyoo.md).

**server.mjs**

``` js
// Link twoyoo on your own machine: a button of your own that names twoyoo, the token exchange and a first message.
// Run: node --env-file=.env server.mjs    Then open http://localhost:3000
// Sessions live in memory: swap the Map for your own session store before going public.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { createTwoyooConnect } from "@twoyoo/connect";

const port = Number(process.env.PORT || 3000);
const origin = process.env.SITE_ORIGIN || `http://localhost:${port}`; // no trailing slash
const local = origin.startsWith("http://localhost");
const redirectUri = `${origin}/callback`;
const clientId = process.env.TWOYOO_CLIENT_ID;
const clientSecret = process.env.TWOYOO_CLIENT_SECRET;
if (!clientId || !clientSecret) throw new Error("Set TWOYOO_CLIENT_ID and TWOYOO_CLIENT_SECRET (see .env.example)");

const agent = createTwoyooConnect({ clientId, clientSecret });
const sessions = new Map();
const random = () => randomBytes(32).toString("base64url");

const page = (s) => `<!doctype html>
<meta charset="utf-8"><title>Link twoyoo</title>
<button type="button" id="link-twoyoo"
  data-client-id="${clientId}"
  data-redirect-uri="${redirectUri}"
  data-scopes="openid twoyoo:handle agent:inbox"
  data-code-challenge="${createHash("sha256").update(s.verifier).digest("base64url")}"
  data-state="${s.state}" data-nonce="${s.nonce}">Link twoyoo</button>
<p id="out" role="status"></p>
<script>
  const out = document.getElementById("out");
  document.querySelector("[data-client-id]").addEventListener("click", async (e) => {
    const { clientId, redirectUri, scopes, codeChallenge, state, nonce } = e.currentTarget.dataset;
    try {
      // nothing awaited before this call, or the browser blocks the window
      const back = await twoyoo.connect({ clientId, redirectUri, scopes, codeChallenge, state, nonce });
      const r = await fetch("/exchange", { method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: back.code, state: back.state }) });
      out.textContent = await r.text();
    } catch (err) { out.textContent = "Not connected: " + err.message; }
  });
</script>
<script src="https://twoyoo.com/connect.js"></script>`;

const text = (res, status, body, type = "text/plain", headers = {}) =>
  res.writeHead(status, { "content-type": `${type}; charset=utf-8`, "cache-control": "no-store", ...headers }).end(body);

async function exchange(req, res) {
  const sid = /(?:^|; )sid=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
  const s = sessions.get(sid);
  if (req.headers.origin !== origin || !s) return text(res, 403, "Reload the page and try again.");
  sessions.delete(sid); // one try per challenge
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 4096) return text(res, 413, "Too large.");
  }
  const { code, state } = JSON.parse(body);
  if (state !== s.state) return text(res, 400, "State mismatch.");
  const tokens = await agent.exchangeCode({ code, codeVerifier: s.verifier, nonce: s.nonce, redirectUri });
  await agent.notify(tokens.claims.sub, { type: "welcome", data: { message: "Hello, agent." } });
  text(res, 200, `Connected as ${tokens.claims.handle}. Your first message is in twoyoo.`);
}

export const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(origin + req.url);
    if (req.method === "GET" && pathname === "/") {
      const id = random();
      const s = { verifier: random(), state: random(), nonce: random() };
      sessions.set(id, s);
      if (sessions.size > 1000) sessions.delete(sessions.keys().next().value);
      return text(res, 200, page(s), "text/html", { "set-cookie": `sid=${id}; HttpOnly; SameSite=Lax; Path=/${local ? "" : "; Secure"}` });
    }
    if (req.method === "POST" && pathname === "/exchange") return await exchange(req, res);
    // connect.js reads the code from this address when the window is redirected instead of messaged
    if (pathname === "/callback") return text(res, 200, "You can close this window.");
    text(res, 404, "Not found.");
  } catch (e) {
    console.error(e.message);
    text(res, 500, "Something failed. See the server log.");
  }
});

if (process.argv[1] === fileURLToPath(import.meta.url)) server.listen(port, local ? "localhost" : "0.0.0.0", () => console.log(origin));
```

**package.json**

``` json
{
  "name": "connect-agent-example",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20.12" },
  "scripts": { "start": "node --env-file=.env server.mjs" },
  "dependencies": { "@twoyoo/connect": "0.1.1", "zod": "4.6.7" }
}
```

**env.example**

``` sh
# From https://twoyoo.com/developers after you register your app. Never commit the real values.
TWOYOO_CLIENT_ID=
TWOYOO_CLIENT_SECRET=
PORT=3000
# Only when public: your https origin, no trailing slash
# SITE_ORIGIN=https://your-host.example
```

[server.mjs](https://xagentconnect.com/examples/connect-agent/server.mjs) · [package.json](https://xagentconnect.com/examples/connect-agent/package.json) · [env.example](https://xagentconnect.com/examples/connect-agent/env.example)

## Both sides of the specification

A provider and a shop that run the whole flow on your machine, written from the specification with no dependencies. A readable walkthrough, for learning. They also serve as the counterpart when you test your own side.

**Terminal**

``` sh
curl -fsSO https://xagentconnect.com/xagentconnect-kit.tar.gz
tar xzf xagentconnect-kit.tar.gz && cd xagentconnect-kit
npm run demo
```

| File                                                                 | What it shows                                                                         |
|----------------------------------------------------------------------|---------------------------------------------------------------------------------------|
| [provider.mjs](https://xagentconnect.com/examples/demo/provider.mjs) | The provider: discovery, consent with a passkey, inbox, approval screen, signed calls |
| [site.mjs](https://xagentconnect.com/examples/demo/site.mjs)         | The website: metadata, discovery, OAuth with PKCE, messages, call token checks        |
| [README.md](https://xagentconnect.com/examples/demo/README.md)       | What each one implements, section by section, and what it leaves out                  |

## What goes over the wire

One example of each message is in [schemas](https://xagentconnect.com/developers/schemas.md).
