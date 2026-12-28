# What a website builds.

Your visitor types a handle and your site finds the provider from it. One button for every provider, and no registration with each one. This is the site side of v0.1.

## Put it in your site

The [website starter kit](https://github.com/alanlapid/xagentconnect/tree/main/site-kit) does the site side for a Node server that you already have (Node 20 or later, no dependencies). It is a preview, not yet for production use. In your project:

**Terminal**

``` sh
npm install xagentconnect-site-kit@preview

# Your site's private key. Keep it in your secret manager, never in the repository
npx xac-site-keys create site-keys.json
```

Then add the kit to your server, put the button on a page and give it a store. [The guide](https://github.com/alanlapid/xagentconnect/tree/main/site-kit#put-it-in-your-site) has two files that run as they are, with a sign-in, a page and one action, and says what your own accounts and database have to do.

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

Open your site at `http://localhost:3000` while you test. In its test configuration your site sends requests for `https://provider.test` to `http://127.0.0.1:4101`, and the browser to `http://provider.localhost:4101`. [The steps in full](https://xagentconnect.com/examples/demo/README.md). `--call` runs a real action: use test data.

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

**Publish a playbook.** What your site may start, in public: news, one question, or one to three of your own actions. Name it in `agent_playbook_url` in your client metadata.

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
