# xAgentConnect demo

**A demonstration. Not production-safe, not a reference for security, and not a conforming implementation.** No real AI, no real accounts, no real orders.

It runs a minimal provider and a pretend shop on your machine and shows the whole flow in a browser: connect from a handle, consent at the provider with a passkey, a message and an approved reply, an action proposed from your own words, your approval, the signed call to the shop, the shop's own confirmation, and the result.

## Run it

Node 20 or later, no dependencies. From the repository root:

```sh
npm run demo
```

1. Open the setup link printed in the terminal and create the owner account. It saves a passkey for `provider.localhost`.
2. Open `http://shop.localhost:4102/`, press **Connect**, and allow it with the passkey.
3. Press **Send**, then answer the message at `http://provider.localhost:4101/`.
4. There, press **Prepare a proposal** (the default asks to cancel order A-100), check it, and approve it.
5. Back at the shop, confirm the cancellation. Try `hold order A-101` for an action that needs no second confirmation.

Use a browser that resolves `*.localhost` to your own machine and supports passkeys. The browser test runs it in Chrome with a virtual authenticator. Each run registers a new passkey; delete old ones named `alan@provider.test` from your password manager. `PROVIDER_PORT` and `SITE_PORT` change the ports.

## Test it

```sh
npm test                                   # includes the demo's flow tests, with a software passkey
PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node examples/demo/test/browser.mjs   # optional, real Chrome
```

## Test your own side against it

`--site` or `--provider` adds one origin of yours, running on this machine, to the two the demo can reach. `--save` writes a file for the checker each time a connection is made. The file holds test keys and tokens of this process only; delete it afterwards.

**A website**, here on port 3000. Open it at `http://localhost:3000`, the same address you give below:

```sh
npm run demo -- --site https://your-site.example=http://localhost:3000 --save conn.json
```

1. Your site publishes its real identifiers (`https://your-site.example/...`). In its test configuration, and only there, `https://provider.test` is `http://provider.localhost:4101`. With the website starter kit that is one line: `local: { browserOrigin: "http://localhost:3000", origins: { "https://provider.test": "http://provider.localhost:4101" } }`, with `development: true`. In code of your own, send the browser to that address, and your server's requests to `http://127.0.0.1:4101` if your system does not resolve `provider.localhost`.
2. Create the owner with the setup link, then connect your site to `alan@provider.test`.
3. Send a message, answer it, and approve one action.
4. Run the checker with that connection:

```sh
node conformance/xac-check.mjs site https://your-site.example/.well-known/agent-client/client.json \
  --map https://your-site.example=http://localhost:3000 --connection conn.json --call your_tool --args '{}'
```

**A website that takes mandates or delegated approvers**, the drafts for 0.3: add `--profile-version 0.3` to the command above. The demo then makes connections of that version, and writes `connection` in the file. It has neither module: the checker signs those itself.

**A provider**, here on port 4000. The checker's `--connect` is quicker and covers more ([how](../../conformance/README.md)). This way you also see a shop:

```sh
npm run demo -- --provider https://your-provider.example=http://127.0.0.1:4000 --save conn.json
```

1. In its test configuration your provider sends requests for `https://shop.test` to `http://127.0.0.1:4102` and the browser to `http://shop.localhost:4102`.
2. Connect the shop to `name@your-provider.example`, send a message, answer it, and approve one action.
3. `node conformance/xac-check.mjs provider name@your-provider.example --map https://your-provider.example=http://127.0.0.1:4000 --connection conn.json`

A site is done when the connection works, the checker reports `0 failed` with `--connection`, and you have reviewed by hand what it lists as not checked. A provider is done when the checker says `PASS` with `--connect`, and after the same review. Agreeing with the demo is a first test. Interoperability is shown between implementations by different authors.

## What is in it

| File | Role |
|---|---|
| `provider.mjs` | The provider, written from the specification. It shares no protocol code with the site or the checker |
| `site.mjs` | The shop. It reuses the checker's small JWT helper (`conformance/lib/jwt.mjs`) |
| `web.mjs`, `transport.mjs` | HTTP and HTML helpers; the two-origin loopback map |
| `run.mjs` | Starts both |

The provider and the site are separate code by the same author. **Interoperability is tested between independent implementations**, and yours can be one.

## The "agent"

A fixed rule. It looks for the word `hold` or `cancel`, takes an order number that matches the tool's pattern and picks a reason. A value you did not type is highlighted on the approval screen.

## Where it breaks the specification on purpose

- **No HTTPS (4, 5, 10.1).** Identifiers on the wire are `https://provider.test` and `https://shop.test`, but both are served over plain HTTP on 127.0.0.1, and your browser uses `http://provider.localhost` and `http://shop.localhost`.
- **No fetch rules (10.1).** Requests go to loopback addresses, which the specification says to refuse. Instead, only the two demo origins, and one you add on this machine, can be requested at all. Redirects are not followed and responses are limited in size and time.

## MUSTs it implements

"Implements" means that there is code for it. `test/flow.test.mjs` covers the main paths.

| Section | Provider | Site |
|---|---|---|
| 3 Handles | Address form only | Normalization; shows the handle; never matches accounts by it |
| 2.1 Versions | Refuses a request without a version it lists | Highest common version; unknown members ignored |
| 4 Discovery | WebFinger with CORS, uniform 404, rate limit, discovery switch; metadata; agent card; RFC 9728 | One agent card and one issuer (either relation), matching `subject`, issuer identity, profile version, card and RFC 9728 checked before authorization, `tenant` |
| 5 Registration | CIMD with no prior registration; path, content type, `client_id`, same origin for every URL, keys present; `agent:act` only with `private_key_jwt`; cache and rate limit | CIMD document; `private_key_jwt` |
| 6 Authorization | Code with PKCE S256; `iss`; assertion `kid`, `aud`, `iat`, `exp`, `jti`; passkey with user verification for every grant, bound to site, handle and scopes; `login_hint` and `resource` binding; restricted tokens; refresh rotation, a lost answer repeated for 60 s, reuse revocation; a new connection replaces the earlier one and keeps its messages; pairwise `sub`; `agent_handle`; revocation by owner and RFC 7009 | PKCE, `state`, `nonce`, `iss`; ID token signature and claims; `agent_handle` comparison and revoke; keyed on (`iss`, `sub`), one live link; one refresh at a time, repeated if the answer is lost |
| 7 Messages | Non-blocking Task, reply window, `messageId` de-duplication, limits and `429`, tasks visible only to their grant, every reply shown in full and sent only with a passkey bound to its text | `returnImmediately`, no `taskId`, 30 s polling floor, replies shown as inert text |
| 8 Actions | No client capabilities; `tools/list` read after the grant, every 24 hours and before sending, never because of a proposal; all pages; JSON and event streams; retries by the table of 8.5; approval on its own screen with a passkey bound to the content; every argument shown, invisible characters escaped, untyped values highlighted; a changed tool cancels; limits; every action treated as sensitive (allowed by 8.2.1); call token; inert results | Full call token check; only P-256 keys, pinned by thumbprint, 1 h cache, endorsement chain, old pins dropped, suspension; MCP header checks and errors, `server/discover`; one execution per (`iss`, `sub`, `approval_id`) |
| 9, 10 | Pages cannot be framed | Own authorization; own confirmation for the irreversible action; descriptions state the effect; no claim that calls are user-signed |

## MUSTs it does not implement, or only partly

- **HTTPS and fetch rules** (above).
- **Registrable domain (5, 7.1).** No Public Suffix List. The consent screen marks the last two labels, limits count per host, and there are **no blocks**.
- **Key rotation at the provider (8.3).** It never rotates. The hook used by the tests publishes and uses a new key at once, without the required hour, and it does not handle compromise.
- **Replay record retention (8.3).** At least 24 hours is required; it is kept in memory, so a restart loses it (and every connection and key with it).
- **Polling (7.2) and `Retry-After`.** You press a button to poll, at most every 30 seconds. The site shows a `429` but does not schedule around it.
- **The 15 minutes of retries (8.5).** The provider tries a call four times while you wait, then reports the outcome as unknown.
- **Credential enrolment and recovery (8.2 rule 5).** One passkey, saved when the account is created. Adding, replacing and recovery do not exist.
- **Handle changes (6.5)**, a second owner, and host-form handles do not exist.
- **Access and erasure requests (11).** None. Nothing is stored beyond the running process, and no request logs are kept.
- **SHOULDs left out**, among others: suspending a connection not refreshed for 30 days, DPoP.

The call still proves only that the provider sent it. The shop cannot verify that you approved anything (section 9). [Proposal 0001](../../proposals/0001-verifiable-owner-approval.md) is about that. The demo does not implement it for an owner. Only with `--save`, and only for a site that asks for proofs, it signs each approved call with a **test key of its own**, which it also writes in the file, so that you and the checker can test your side. It is not the owner's passkey: a real provider never holds that key, and such a proof shows nothing about an owner.
