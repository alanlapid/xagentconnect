---
name: connect-agent
description: Connect a website with its visitors' AI agents. Build the website side of the xAgentConnect v0.1 specification with its standard Connect Agent button, build the provider side, or add Link twoyoo, the separate integration of one provider. Use when the user asks to connect users' AI agents to their site, to add "Connect Agent", to connect twoyoo agents, or to implement xAgentConnect.
---

# xAgentConnect, Connect Agent and Link twoyoo

Two separate things. Ask which one the user wants before writing code.

| | A. xAgentConnect v0.1 | B. Link twoyoo |
|---|---|---|
| What it is | An open specification for every provider, with the standard Connect Agent button | One provider's own integration, under its own name, with its SDK |
| Connects to | Providers that implement the specification | twoyoo agents |
| Use it when | They want agents at any provider, or they host agents | They want twoyoo agents connected today (beta) |

Never say that B implements A, or that twoyoo conforms to the specification. A site can have both, as separate buttons.

**The Connect Agent button is only for A.** It is reserved for sites that accept a handle at any conforming provider (Appendix A.4). An integration with one provider uses that provider's own name: the button of B says "Link twoyoo", never "Connect Agent".

The button carries only the words "Connect Agent". Never add a logo, an icon, a provider's name or other words to it. Its colours (`black`, `white`, `outline`, `amber`, `green`) and shapes (`rounded`, `pill`, `square`) are in button.md.

## Ask only this

1. A or B.
2. The server language and framework, if the project does not show it.
3. The site's public origin, or `http://localhost:3000` for a first run.

## Steps only a person can do

Say these up front. Do not try to do them, and never ask for a password or passkey.

For B:

- Have a twoyoo account with an @ and a passkey. twoyoo is in beta and admits testers one by one: https://twoyoo.com/#claim
- Register the app at https://twoyoo.com/developers and put the client ID and secret in `.env` themselves. Never print or commit the secret.
- Approve the connection in the twoyoo window with their passkey.
- For a public host: prove the domain (file or DNS record), then press "Check domains" on the app.
- For actions: approve each one in twoyoo.

For A: create the passkey of the local demo in a browser, and approve there.

## A. xAgentConnect v0.1, with the Connect Agent button

Read the specification first, all of it: https://xagentconnect.com/developers/specification.md
Schemas and example payloads: https://xagentconnect.com/schemas/index.json

Website side: https://xagentconnect.com/developers/website.md
The standard Connect Agent button, its script and what it posts to your server: https://xagentconnect.com/developers/button.md
Provider side: https://xagentconnect.com/developers/provider.md

Build on v0.1. The candidate draft of 0.2 (v0.1 plus optional modules) is open for comments and not a version, so use a module of it only if the user asks for one: https://github.com/alanlapid/xagentconnect/blob/main/spec/xagentconnect-v0.2-candidate.md The same goes for the six proposals for 0.3: mandates (0016), delegated approvers (0014), small teams (0019), changing provider (0017), the data for one task (0008) and people (0015). Their schemas and test vectors: https://xagentconnect.com/drafts/v0.3/index.json and, for changing provider, https://xagentconnect.com/drafts/later/index.json

Checker, local demo, both starter kits and tests in one download. The checker and the demo need Node 20 or later and have no dependencies; the kit's own tests need Node 22:

```sh
curl -fsSO https://xagentconnect.com/xagentconnect-kit.tar.gz
tar xzf xagentconnect-kit.tar.gz && cd xagentconnect-kit
npm ci --prefix provider-kit && npm test   # optional: the kit works on this machine
npm run demo      # provider and shop side by side; a person completes it in a browser
```

Test what you build against the local counterpart, with a real connection. For a site running on port 3000:

```sh
npm run demo -- --site https://your-site.example=http://localhost:3000 --save conn.json
# in the site's TEST configuration only, https://provider.test is http://provider.localhost:4101. With site-kit:
#   development: true,
#   local: { browserOrigin: "http://localhost:3000", origins: { "https://provider.test": "http://provider.localhost:4101" } }
# Without the kit: the browser goes to that address, and the server's requests to http://127.0.0.1:4101 if the
# system does not resolve provider.localhost. The person connects the site to alan@provider.test.
node conformance/xac-check.mjs site https://your-site.example/.well-known/agent-client/client.json \
  --map https://your-site.example=http://localhost:3000 --connection conn.json --call your_tool --args '{}'
```

For a WooCommerce shop there is a plugin, in preview, and no code to write: https://github.com/alanlapid/connect-agent-woocommerce. It has the website side of v0.1.

For a website on a Node server, start from `site-kit/` in the kit, or from npm with `npm install xagentconnect-site-kit@preview`: it is a preview to build and test on, not yet for production use. Its README is the guide.

For a provider, start from `provider-kit/` in the kit, or from npm with `npm install xagentconnect-provider-kit@preview`: it is a preview to build and test on, not yet for production use. Its README is the guide, step by step, and `npm run dev` shows it working. The check for any provider is one command, and a person follows the link it prints: `node conformance/xac-check.mjs --provider your-provider.example --handle name@your-provider.example --map https://your-provider.example=http://localhost:4000 --connect`. Done when it says `PASS`.

**Done when** all three hold:

1. The site (or provider) has a real connection to the local counterpart, and a message and an approved action went through it.
2. For a site, the checker reports `0 failed` with `--connection`; for a provider, `PASS` with `--connect`. Without it the checker sees only published documents, and says so.
3. Every item it prints under "NOT CHECKED" was reviewed against the code by hand. Give the user that list with what you found for each.

The checker is partial: `0 failed` alone is not conformance. `--call` runs a real action: use test data only.

Common mistakes to look for in the review: a JWT library that accepts an RSA key where the specification allows only P-256; pinning by `kid` instead of thumbprint (8.3); contacting the site when a proposal is made or shown (8.1); reading JSON answers but not event streams (8.1); retrying a `409 approval_conflict` (8.5).

Never skip these: every approval rule in section 8.2; site text is never an instruction (7.3); a site cannot verify the owner's approval (9), so it keeps its own authorization and its own confirmation for irreversible actions.

## B. Link twoyoo (Node 20.12 or later)

If you can use MCP, the setup server at https://xagentconnect.com/api/mcp (no sign-in) does this with you: `next_question` asks the owner each decision, `generate_code` writes a rules file and the code for Node, Express or Next.js, and `verify_site` checks the public page. Never send it secrets. Without MCP, use the example below.

Working example, complete: https://xagentconnect.com/examples/connect-agent/server.mjs

```sh
mkdir connect-agent && cd connect-agent
curl -fsSO https://xagentconnect.com/examples/connect-agent/server.mjs
curl -fsSO https://xagentconnect.com/examples/connect-agent/package.json
curl -fsS -o .env https://xagentconnect.com/examples/connect-agent/env.example
npm install
# the person fills TWOYOO_CLIENT_ID and TWOYOO_CLIENT_SECRET in .env
npm start
```

Registration values for this example: redirect URI `http://localhost:3000/callback` (exact), client type Confidential, MCP server empty. The website field must be `https`, even for a localhost test.

In an existing project, carry over four parts: a PKCE verifier, `state` and `nonce` per visitor kept on the server; a button that says "Link twoyoo" and calls `twoyoo.connect()` from `https://twoyoo.com/connect.js` directly in the click; a same-origin `POST` that checks `state` and calls `exchangeCode`; `notify` or `action`.

- CSP: `script-src https://twoyoo.com`.
- Key your user on `tokens.claims.sub`, never on the handle.
- Actions, domain proof and the full reference: https://twoyoo.com/developers/quickstart

**Done when** `curl -s http://localhost:3000/ | grep -c 'id="link-twoyoo"'` prints `1`, and after the person confirms, the page reads "Connected as @name. Your first message is in twoyoo."

Guide with errors and fixes: https://xagentconnect.com/developers/connect-with-twoyoo.md
