# Tools.

A checker, a local provider and shop, and the wire formats. One download, for Node 20 or later. The checker and the demo have no dependencies. On Windows, use WSL or Git Bash.

[Download the kit](https://xagentconnect.com/xagentconnect-kit.tar.gz) [Schemas and examples](https://xagentconnect.com/schemas/index.json)

The [provider starter kit](https://xagentconnect.com/developers/provider-kit.md) in this download is a **preview, not yet for production use**. It runs the whole protocol (the optional sign-up of section 6.6 from 0.1.0-preview.9), and passes the conformance checker with a real connection, so you can build and test on it today. It is also on npm: `npm install xagentconnect-provider-kit@preview`. This download has 0.1.0-preview.18, which is not on npm yet: there you get 0.1.0-preview.17, with checker 0.15.1. The download also has the [website starter kit](https://github.com/alanlapid/xagentconnect/tree/main/site-kit), a preview too: `npm install xagentconnect-site-kit@preview`.

## Run it all

**Terminal**

``` sh
curl -fsSO https://xagentconnect.com/xagentconnect-kit.tar.gz
tar xzf xagentconnect-kit.tar.gz && cd xagentconnect-kit
npm run demo -- --save conn.json   # open the link it prints, create the owner, connect the shop
# keep it running; in a second terminal, once connected:
node conformance/xac-check.mjs site \
  https://shop.test/.well-known/agent-client/client.json \
  --map https://shop.test=http://127.0.0.1:4102 --connection conn.json \
  --call hold_order --args '{"order_id":"A-101"}'
```

**Done when** the shop is connected and the checker prints `0 failed` with `--connection`. It ends like this, followed by the list of what to review by hand:

**Real output, checker against the local demo shop**

``` text
PASS  5    client_id is an https URL under /.well-known/agent-client/
...
PASS  8.3  a retry returns the stored result or an in-progress error
PASS  8.3  rejects the same approval_id with other arguments
PASS  8.5  that rejection is 409 with reason approval_conflict

53 passed, 0 failed, 0 warnings, 0 skipped
```

To run the kit’s own tests: `npm ci --prefix provider-kit` once, then `npm test`, with Node 22 or later.

## The checker

**Checks.** Some testable MUSTs: discovery, metadata, keys and refusals. With `--connection`, also messages, call tokens, MCP errors and retries.

**Reading the result.** It is partial. Without `--connection` it only sees what you publish. Each run prints what is left to review by hand.

**Your own side.** Run it against the local provider or shop: [Test your own side](https://xagentconnect.com/examples/demo/README.md).

**Exit status.** 0 no failure, 1 at least one FAIL, 2 wrong usage. Started with `--provider` or `--site`, also 3 incomplete and 4 out of reach.

**Care.** Run it only against systems you own or may test. `--call` runs a real action.

## The local demo

`npm run demo` runs a minimal provider and a pretend shop. Open the setup link it prints, create the owner with a passkey (a person does this), then walk from handle to approved call. It is a demonstration, not production software.

## If something fails

### WebFinger is served: status 404, on the local provider

The demo provider has no owner yet. Open the setup link first, or check the shop instead, which needs no setup.

### fetch failed

The demo is not running, or `--map` points to another port. `PROVIDER_PORT` and `SITE_PORT` change them.

### served as application/json

Serve the client metadata with `Content-Type: application/json` and no redirect.
