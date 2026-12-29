# What a website builds.

Your visitor types a handle and your site finds the provider from it. One button for every provider, and no registration with each one. This is the site side of v0.1.

## Put it in your site

The [website starter kit](https://github.com/alanlapid/xagentconnect/tree/main/site-kit) does the site side for a Node server that you already have (Node 20 or later, no dependencies). It is a preview, not yet for production use. For a WooCommerce shop there is [a plugin](https://github.com/alanlapid/connect-agent-woocommerce), in preview too, and no code to write. In your Node project:

**Terminal**

``` sh
npm install xagentconnect-site-kit@preview

# Your site's private key. Keep it in your secret manager, never in the repository
npx xac-site-keys create site-keys.json
```

Then add the kit to your server. These two files run as they are, with a sign-in, a page with the button and one action. `server.mjs` is the part that you keep:

**server.mjs**

``` js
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
  // Only while you try it on this machine. Take both out when you have a store that lasts (step 5)
  development: true,
  local: { browserOrigin: "http://localhost:3000", origins: { "https://provider.test": "http://localhost:4000" } },
});
agents.start();                            // keeps idle connections alive, repeats an unconfirmed end, and looks at your `providers`

http.createServer(async (req, res) => {
  if (await agents.node(req, res)) return; // before anything that reads the body
  await pages(req, res, agents);
}).listen(process.env.PORT);
```

`my-site.mjs` stands in for what your site has already: accounts, orders and pages.

**my-site.mjs**

``` js
// my-site.mjs: a stand-in, to try the kit. Everything is lost when it stops
import { randomBytes } from "node:crypto";
import { createMemoryStore, inert } from "xagentconnect-site-kit";

export const store = createMemoryStore();  // for development only: see step 5

// A session: a random value in a cookie, which this server knows the account of
const sessions = new Map();
const sessionOf = req => /(?:^|; )session=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
export const accountOf = req => sessions.get(sessionOf(req)) ?? null;

const list = [{ id: "A-101", account: "ann", state: "not shipped" }, { id: "A-102", account: "bob", state: "not shipped" }];
export const orders = {
  async hold(account, id) {                // only an order of this account
    const order = list.find(o => o.id === id && o.account === account);
    if (order) order.state = "on hold";
    return !!order;
  },
};

export async function pages(req, res, agents) {
  const send = (status, body, headers) => res.writeHead(status, { "content-type": "text/html; charset=utf-8", ...headers }).end(body);
  if (req.method === "POST" && req.url === "/sign-in") { // your site checks a password or a passkey here
    const id = randomBytes(32).toString("base64url"); sessions.set(id, "ann");
    return send(303, "", { location: "/", "set-cookie": `session=${id}; HttpOnly; SameSite=Lax; Path=/` }); // and Secure, on https
  }
  if (req.method !== "GET" || req.url !== "/") return send(404, "Not found");
  const account = accountOf(req);
  if (!account) return send(200, '<form method="post" action="/sign-in"><button>Sign in as Ann</button></form>');
  const agent = await agents.connection(account), live = agent && !agent.suspended;
  send(200, `<h1>Example Shop</h1>
${list.filter(o => o.account === account).map(o => `<p>Order ${o.id}: ${o.state}</p>`).join("")}
${agent ? `<p>Your agent: ${inert(agent.handle)}${live ? "" : " (the connection ended)"}</p>
<form method="post" action="/agent/disconnect"><button>Disconnect</button></form>` : ""}
${live ? "" : `<script src="/agent/connect-agent.js" defer></script>
<connect-agent action="/agent/connect"></connect-agent>
<noscript><a href="/agent/connect" translate="no">Connect Agent</a></noscript>`}`);
}
```

Start your site and a provider on this machine:

**Terminal**

``` text
PORT=3000 XAC_SITE_KEYS="$(cat site-keys.json)" node server.mjs

# In a second terminal, in the same folder: a provider
npm install xagentconnect-provider-kit@preview
SITE=https://shop.example=http://localhost:3000 npm run dev --prefix node_modules/xagentconnect-provider-kit
```

The last line prints a link and a code: make the account of the agent’s owner there. Then sign in at `http://localhost:3000`, press **Connect Agent** and type `you@provider.test`. At `http://localhost:4000/ask`, choose `hold_order` with `{"order_id":"A-101"}` and approve it.

The whole guide comes with the package, in `node_modules/xagentconnect-site-kit/README.md`, and is [on GitHub](https://github.com/alanlapid/xagentconnect/tree/main/site-kit#put-it-in-your-site) too: what your own accounts and database have to do, messages, a store that lasts (its step 5), and every option.

**For visitors without an agent**, you can offer the providers of your choice inside the same button, under “No agent yet?”. It is optional and off until you name them (`providers`), and the kit shows those that say they can create an agent. The address field comes first, and an agent at any other provider works all the same.

## Test it on your machine

**Done when** your site holds a real connection to the local provider, the checker reports `0 failed` with `--connection`, and you have reviewed by hand what it lists as not checked.

**Terminal**

``` sh
curl -fsSO https://xagentconnect.com/xagentconnect-kit.tar.gz
tar xzf xagentconnect-kit.tar.gz && cd xagentconnect-kit

# 1. A local provider that can reach your site on this machine
npm run demo -- --site https://your-site.example=http://localhost:3000 --save conn.json

# 2. Connect your site to alan@provider.test, then, in a second terminal:
node conformance/xac-check.mjs site \
  https://your-site.example/.well-known/agent-client/client.json \
  --map https://your-site.example=http://localhost:3000 \
  --connection conn.json --call your_tool --args '{}'
```

Open your site at `http://localhost:3000` while you test. In its test configuration, and only there, `https://provider.test` is `http://provider.localhost:4101`. With the website starter kit: `development: true` and `local: { browserOrigin: "http://localhost:3000", origins: { "https://provider.test": "http://provider.localhost:4101" } }`. In code of your own, your server can send its requests to `http://127.0.0.1:4101` if the system does not resolve that name. [The steps in full](https://xagentconnect.com/examples/demo/README.md). `--call` runs a real action: use test data.

The same download has an example shop, built on the website starter kit. `npm run dev --prefix site-kit` starts it at that address, and `--call hold_order --args '{"order_id":"A-101"}'` tries one of its actions.

To see how the pieces fit, read `examples/demo/site.mjs` in the [kit](https://xagentconnect.com/developers/kit.md): a readable walkthrough of the site side, for learning.

## What you build

**Discovery.** Normalize the handle and resolve it with WebFinger. Hard-code no provider and no path.

**Identity.** One client metadata file under `/.well-known/agent-client/`.

**Sign-in.** OAuth with PKCE. Fail the connection if the returned handle differs from the one typed.

**Messages.** A2A `SendMessage`, then `GetTask` for replies.

**Actions.** An MCP server. Verify every call token before you execute.

**/.well-known/agent-client/client.json**

``` json
{
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "client_name": "Example Shop",
  "redirect_uris": ["https://shop.example/agent/callback"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "token_endpoint_auth_methods_supported": ["private_key_jwt"],
  "id_token_signed_response_alg": "ES256",
  "jwks_uri": "https://shop.example/agent/jwks.json",
  "agent_actions_mcp_url": "https://shop.example/mcp"
}
```

## What you get

The handle, an identifier specific to your site and what the owner approves. No access to their data, contacts, history or other sites.

## What stays your job

**Authorization.** Apply your own to every call. A call carries the authority of the connected account, no more.

**Confirmation.** Require your own for anything irreversible or financial. A call token proves the provider sent it, not that the owner approved.

**Untrusted input.** Treat agent replies as input from a stranger.

**Honest labels.** Never describe a call as signed or cryptographically approved by the user.

**An approved action arrives at your server**

``` http
POST /mcp HTTP/1.1
Host: shop.example
Authorization: Bearer {call_token}
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
Mcp-Method: tools/call
Mcp-Name: cancel_order

{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"cancel_order",
 "arguments":{"order_id":"A-100"},"_meta":{
 "io.modelcontextprotocol/protocolVersion":"2026-07-28",
 "io.modelcontextprotocol/clientInfo":{"name":"ExampleProvider","version":"1.0"},
 "io.modelcontextprotocol/clientCapabilities":{}}}}
```

## Let your site start something

With [proposal 0007](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md), an optional extension in draft for v0.2, your site can write first in a form the person answers with one decision. It is not part of v0.1. Today twoyoo, in beta, reads it, and so does the provider starter kit when its option is on. It works on connections made under 0.2.

**Publish a playbook.** What your site may start, in public: news, one question, or one to three of your own actions. Name it in `agent_playbook_url` in your client metadata. A single action, answered yes or no, needs a provider that announces `agent_playbook_single_option_supported`.

**The person turns it on.** Everything starts off. They turn on each part, for your site, at their provider.

**Nothing changes alone.** Every action and every datum takes their approval. Your text is never an instruction to their agent.

**Limits.** Their provider holds you to them, and they can stop it in one step.

Start with the [website starter kit](https://github.com/alanlapid/xagentconnect/tree/main/site-kit) (preview, not yet for production use; `npm install xagentconnect-site-kit@preview`) and its template for reservations. Try it on [a pretend restaurant](https://demo.xagentconnect.com/restaurant) with a twoyoo agent (beta, testers admitted one by one).

## If something fails

### client_id has no query, fragment, username or password

Serve the file at a plain address: nothing after `?` or `#`, and no `user@` before the host.

### client_id in the document equals its URL

The `client_id` value must be the exact address the file is served from.

### every redirect_uri has the client_id origin

Move the callback to the same scheme, host and port as the metadata file.

### a site with actions uses private_key_jwt

Publish a `jwks_uri` and authenticate with a signed assertion.

### rejects a request with no token

Your MCP server must answer `401` without a valid call token.

### The connection fails after consent

Compare `agent_handle` with the normalized handle the visitor typed.

[Open the site checklist](https://xagentconnect.com/developers/specification.md)
