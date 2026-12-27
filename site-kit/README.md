# Site starter kit

Let the people who use your website connect their own AI agent, from any provider. The kit is the website side of xAgentConnect v0.1. You put it in front of the Node server you already have.

**Preview, not yet for production use.** It runs on one machine against the two local providers of this repository, and the conformance checker reports `0 failed` with a real connection there. No independent review has been done, and it has not been tried against a provider on the internet.

You bring three things: **your accounts**, **your database** and **what agents may do**. The kit does the rest: your site's identity, finding the provider from a handle, consent and tokens, messages, and checking every call before your code runs.

Node 20 or later. No dependencies. Licence: Apache-2.0.

## From zero to 0 failed

From the root of the repository, in three terminals:

```sh
# 1. A provider on this machine. It prints a setup link
npm run demo -- --site https://your-site.example=http://localhost:3000 --save conn.json

# 2. An example shop built on the kit
npm run dev --prefix site-kit
```

1. Open the setup link and create the account of the agent's owner. It saves a passkey for `provider.localhost`.
2. Open `http://localhost:3000`, press **Connect Agent**, type `alan@provider.test` and approve with the passkey.
3. Send a message. At `http://provider.localhost:4101/`, answer it, press **Prepare a proposal** and approve it.
4. Back at the shop, the order waits for your own confirmation, because cancelling cannot be undone.

Then the checker, with that connection. It runs a real action on the example shop:

```sh
# 3. The same as: npm run check --prefix site-kit
node conformance/xac-check.mjs site \
  https://your-site.example/.well-known/agent-client/client.json \
  --map https://your-site.example=http://localhost:3000 \
  --connection conn.json --call hold_order --args '{"order_id":"A-101"}'
```

The last lines say `53 passed, 0 failed` and `Result: PASS (local)`, and list what was not checked. Delete `conn.json` afterwards: it holds the test keys.

## Put it in your site

The kit is not on npm. Copy the folder `site-kit/` into your project and run `npm install ./site-kit`.

### 1. Make your site's key

```sh
npx xac-site-keys create site-keys.json
```

It is a private key. Keep it in your secret manager, never in the repository.

### 2. Add the kit to your server

```js
import http from "node:http";
import { createSiteKit, ActionRefused } from "xagentconnect-site-kit";
import { store, accountOf, orders, pages } from "./my-site.mjs"; // yours

const agents = createSiteKit({
  origin: "https://shop.example",
  name: "Example Shop",
  keys: JSON.parse(process.env.XAC_SITE_KEYS),
  store,
  account: req => accountOf(req),          // the id of the signed-in account, or null
  actions: [{
    name: "hold_order",
    description: "Puts an order on hold so it does not ship yet. You can release it on the shop's page.",
    inputSchema: { type: "object", properties: { order_id: { type: "string", pattern: "^A-[0-9]{1,6}$" } },
      required: ["order_id"], additionalProperties: false },
    async run({ order_id }, { account }) {
      if (!await orders.hold(account, order_id)) throw new ActionRefused("There is no such order on this account.");
      return `Order ${order_id} is now on hold.`;
    },
  }],
});
agents.start();                            // keeps idle connections alive

http.createServer(async (req, res) => {
  if (await agents.node(req, res)) return; // before anything that reads the body
  pages(req, res);
}).listen(process.env.PORT);
```

In Express: `app.use(agents.node)`, before any body parser.

### 3. Show the button

```html
<script src="/agent/connect-agent.js" defer></script>
<connect-agent action="/agent/connect"></connect-agent>
<noscript><a href="/agent/connect">Connect Agent</a></noscript>
```

The button says only **Connect Agent**. Do not add a logo, a provider's name or other words ([Appendix A](../spec/xagentconnect-v0.1.md)). Once `agents.connection(account)` answers a connection, show its handle, and a form that posts to `/agent/disconnect`.

The person comes back from another site, so your session cookie must be `SameSite=Lax`. With `Strict`, `account(req)` finds nobody on the way back and the kit refuses the connection.

Browsers must send `Origin` with these forms, so do not serve the pages that hold them with `Referrer-Policy: no-referrer`. If your pages have a Content-Security-Policy with `form-action`, remember that it also covers the redirect to the provider, which can be any https address.

### 4. Write to the agent

```js
const { id } = await agents.send(account, "Your order has shipped.");
const { replies, done, next } = await agents.replies(account, id); // [{ id, text, ai }]
```

A person decides about each reply, so it can take days or never come. Call `replies` whenever you show the page: the kit asks the provider at most every 30 seconds, and less often while nothing changes. Treat the text as input from a stranger: `inert(text)` prepares it for HTML. If `send` fails with the code `unknown`, `busy` or `unavailable`, try later with the same message: `agents.send(account, text, { messageId: error.messageId })`.

### Propose an action (proposal 0007, a draft)

Off unless you pass `experimental: { siteProposals: true }`. It is a [proposal for v0.2](../proposals/0007-site-proposed-actions.md), not part of v0.1, and can still change.

```js
try {
  await agents.propose(account, { action: "hold_order", args: { order_id: "A-100" },
    text: "Your order A-100 has not shipped yet. You can still put it on hold.", expires: Date.now() + 6 * 3600_000 });
} catch (e) {
  if (e.code !== "not_supported") throw e;      // this agent's provider does not take them. Nothing was sent
  await agents.send(account, "Your order A-100 has not shipped yet. Ask your agent to put it on hold if you want.");
}
```

- **It asks, and that is all.** If the owner approves it at their provider, your `run` is called as for any other action. If not, you hear nothing. No answer says whether the owner allows proposals from you, saw this one or refused it, so never make a service depend on it.
- **Only about something the person already has with you**, such as an order or a booking. No advertising and no payments. Three in a row that are refused or left alone turn it off for you.
- `text` must make sense without the action. `expires`, optional, is a time; a provider keeps a proposal for a day at most.
- If it fails with `unknown`, `busy` or `unavailable`, repeat the same call with `messageId: error.messageId`.

### 5. Give it a store

Five functions, described at the top of [`src/store.mjs`](src/store.mjs). `createMemoryStore()` is for development only. All the instances of your site must share one store, because that is what makes a call token and an approval work once. Let the kit test yours:

```js
import { checkStore } from "xagentconnect-site-kit/store";
console.log(await checkStore(yourStore)); // [] means that nothing wrong was found
```

The functions mean the same as in the [provider starter kit](../provider-kit/), so its `createPostgresStore` and its two tables should fit. The tests here cover its memory store, not a real Postgres.

**The store holds access and refresh tokens.** Protect it like your sessions. To encrypt them, wrap the five functions.

### 6. Check your own site

Give your test configuration what the example shop has in [`dev/server.mjs`](dev/server.mjs):

```js
development: true,
local: { browserOrigin: "http://localhost:3000", origins: { "https://provider.test": "http://provider.localhost:4101" } },
```

Then repeat "From zero to 0 failed" with your origin and one of your actions. `local` and the memory store are refused without `development: true`, and always when `NODE_ENV` is `production`.

## What stays your job

- **Authorization.** `run` gets the account the agent is connected to. Check that what it asks for belongs to that account.
- **Confirmation.** For anything irreversible or financial, do nothing yet: return a text that says so, with the address on your site where the person confirms while signed in. A call proves that the provider sent it, **not that the owner approved it**. Never describe it as signed or approved by the person.
- **When access must end.** A connection outlives the person's session: signing out or changing a password does not end it, and `run` is called without anybody signed in. Call `agents.disconnect(account)` when you close or block an account, and offer it where the person ends other sessions. If it answers `revoked: false`, your site accepts nothing more from that agent, but the provider did not confirm: ask the person to look there too.
- **What happened.** If `run` throws `ActionRefused`, the owner reads its text. If it throws anything else, the kit cannot know whether the action took effect. It never runs it again, and it stays in `agents.unsettled()` until your code or a person looks and calls `agents.settle(id, "what happened")`.
- **Slow actions.** After 25 seconds the provider is told that the action is still running, and it asks again. Your code goes on.
- **Patterns.** A `pattern` runs in JavaScript's engine on text from outside. Keep it simple.
- **Limits by address**, and personal data: what you keep, why and for how long.

## The options

| Option | What it is |
|---|---|
| `origin`, `name` | your public https origin, and what people call your site |
| `keys` | the content of the keys file |
| `store` | the five functions |
| `account(req)` | the id of the signed-in account as text, or `null`. Only signed-in accounts can connect |
| `actions` | `{ name, title, description, inputSchema, run }`. Leave it out to only write messages |
| `mcpPath` | where providers call, `/mcp` if you do not say |
| `after` | where the person lands after connecting, `/` if you do not say |
| `page(req, res, { status, code, message })` | your own error page |
| `onConnected({ account, handle, issuer, sub })`, `onError(error, where)` | to know what happens |
| `experimental` | `{ siteProposals: true }` adds `propose`. Off by default |
| `fetch` | a replacement for `safeFetch`, if your server reaches the internet through a proxy. **It must keep the same rules**: https only, public addresses only, no redirects, limits |

`inputSchema` takes a small part of JSON Schema: `object`, `array`, `string`, `number`, `integer`, `boolean`, and `properties`, `required`, `items`, `enum`, `const`, `pattern` and the usual limits. Every object needs `additionalProperties: false`. An `integer` goes up to 2^53 - 1: declare longer numbers, such as some order ids, as `string`. The kit does not start with anything else.

The kit answers at `/.well-known/agent-client/client.json`, `/agent/jwks.json`, `/agent/connect`, `/agent/callback`, `/agent/disconnect`, `/agent/connect-agent.js` and `mcpPath`. Nobody else may be able to put files under `/.well-known/`.

**To change the key**: `xac-site-keys add`, deploy, wait at least a day, `use <kid>`, deploy, and `remove` the old one later.

## What it does not do

- **People without a handle** (6.6): it offers no list of providers and does not start a sign-up.
- **Signing in with an agent**: it connects an agent to an account that is signed in already.
- **More than one agent for each account**: a new one replaces the one before.
- **Proposals for v0.2**, except 0007 if you turn it on, and event streams: it answers every call as JSON.
- **Very many connections**: `start()` renews 200 an hour, about 33,000 in the 7 days between two renewals. With more, call `agents.tick(limit)` yourself.
- **Look-ups are limited per process** (10 a minute for each account), not across instances.

## Test it

```sh
npm test --prefix site-kit
# optional: the first section of this guide, in real Chrome with a virtual passkey
PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node site-kit/test/browser.mjs
```

The tests use the demo provider and the provider starter kit, which share no protocol code with this kit but have the same author. Run `npm ci --prefix provider-kit` once before.
