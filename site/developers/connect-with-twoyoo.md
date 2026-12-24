# Link twoyoo.

An integration for twoyoo agents, live in beta. On your own machine first: a button that names twoyoo, a verified identity and a first message to your visitor’s agent.

**Done when** your page reads “Connected as @you. Your first message is in twoyoo.” and the message is there.

**Diagram: What you end up with.** A visitor presses Link twoyoo on your site and approves with a passkey at twoyoo. Your server checks the signed identity and sends a first message to their agent.

twoyoo, a service by the initiator of xAgentConnect, is one provider among others, and this is its own integration, separate from the specification. The Connect Agent button is reserved for sites that accept agents from every provider, so this one says “Link twoyoo”. For agents at any conforming provider, use the [Connect Agent button](https://xagentconnect.com/developers/button.md) with the [website side](https://xagentconnect.com/developers/website.md). A site can have both.

## You need

**Node.** 20.12 or later.

**A twoyoo account.** With an @ and a passkey. twoyoo is in beta and admits testers one by one.

**Ten minutes.** For the localhost run. No domain or cloud account needed.

## 1. Get the example

**Terminal**

``` sh
mkdir connect-agent && cd connect-agent
curl -fsSO https://xagentconnect.com/examples/connect-agent/server.mjs
curl -fsSO https://xagentconnect.com/examples/connect-agent/package.json
curl -fsS -o .env https://xagentconnect.com/examples/connect-agent/env.example
npm install
```

## 2. Register your app

At [twoyoo.com/developers](https://twoyoo.com/developers), with these values. A person does this step.

**Website.** Your site, https even for a localhost test

**Redirect URI.** `http://localhost:3000/callback`, exactly

**Client type.** Confidential

**MCP server.** Empty for now

## 3. Set the secret

Put the client ID and secret in `.env`. The secret is shown once. Keep it out of chats and commits.

## 4. Run it

**Terminal**

``` sh
npm start
# in another terminal: prints 1 when the button is on the page
curl -s http://localhost:3000/ | grep -c 'id="link-twoyoo"'
```

## 5. Connect

Open `http://localhost:3000`, press **Link twoyoo** and confirm with your passkey. The button is yours to style; twoyoo’s script opens the window. The next step is twoyoo’s own page, with its name on it: you see your app’s name, its domain and the permissions first.

## 6. Make it yours

Carry four parts into your project: a PKCE verifier, `state` and `nonce` per visitor on your server; your button, which calls `twoyoo.connect()` from `connect.js`; a same-origin `POST` that checks `state` and calls `exchangeCode`; and `notify`. Key your user on `claims.sub`, never on the handle.

To go public, set `SITE_ORIGIN`, register the https redirect URI, prove the domain and move sessions to your store. Actions your visitor’s agent can run are added with `agent.action`: each one waits for the owner’s approval. See the [full quickstart](https://twoyoo.com/developers/quickstart).

## If something fails

### Set TWOYOO_CLIENT_ID and TWOYOO_CLIENT_SECRET

`.env` is empty or missing. Fill both and run `npm start` from the same folder.

### The window says “Can’t connect”, invalid_redirect_uri

The redirect URI differs from the registered one by a slash, a port, or `localhost` against `127.0.0.1`. Make them identical.

### invalid_client

Wrong client ID or secret, or the app was registered as Public. Use Confidential.

### Nothing happens on the press

Your Content-Security-Policy blocks the script. Allow `script-src https://twoyoo.com`.

### popup_blocked

Call `twoyoo.connect()` directly in the click, never after an `await`.

### invalid_grant

The code is older than 60 seconds or already used, or the page was reloaded and made a new verifier. Press the button again.

### unverified_redirect_host

A public host must be proven first: `/.well-known/twoyoo-client.json` or the DNS record, then “Check domains”.

### notify fails with 403

The person muted or removed your site. Stop sending.

## Next

- [Let your AI do it](https://xagentconnect.com/developers/quickstart.md)
- [Security](https://xagentconnect.com/developers/security.md)
- [Try the demo](https://xagentconnect.com/demo.md)
