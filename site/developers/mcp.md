# Setup server.

An MCP server that walks your agent through adding Link twoyoo, the integration of one provider: your decisions, a validated rules file, the code and a check.

**Address (Streamable HTTP, no sign-in)**

``` text
https://xagentconnect.com/api/mcp
```

How to add it, agent by agent: [quickstart](https://xagentconnect.com/developers/quickstart.md). Then ask in your own words:

**Ask**

``` text
Add the Link twoyoo integration to my website.
```

For the specification and its standard [Connect Agent button](https://xagentconnect.com/developers/button.md), no server is needed: use the [prompt](https://xagentconnect.com/developers/quickstart.md).

## Tools

| Tool                | What it does                                                                                                                                        |
|---------------------|-----------------------------------------------------------------------------------------------------------------------------------------------------|
| `integration_guide` | Start here: what will be built, commands for a stack, steps only a person can do, common errors.                                                    |
| `next_question`     | Returns the next decision the site owner must make, with a safe default; when all are answered, the validated rules file. Pass every answer so far. |
| `validate_rules`    | Checks an edited connect-rules.json against the closed schema.                                                                                      |
| `generate_code`     | Files for the button and the server from a valid rules file. Write them into the project as they are.                                               |
| `verify_site`       | Read-only checks of a public https page that should have the button.                                                                                |

It writes code for Node, Express and Next.js. All tools are read-only: your agent writes the files.

## Try it

**Terminal**

``` sh
curl -s https://xagentconnect.com/api/mcp \
  -H "content-type: application/json" \
  -H "accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

## Limits and privacy

**Requests.** 200 an hour per address, up to 32 KB each.

**Site checks.** 10 an hour per address, public https pages only.

**Data.** Nothing is stored. Never send it passwords, client secrets or personal data.

## Errors it can explain

### invalid_redirect_uri

The registered redirect URI differs from \<origin\>/api/connect/callback. Make them identical.

### invalid_client

Wrong client ID or secret, or the app is Public. Use Confidential.

### invalid_grant

Code older than 60 seconds or already used. Press the button again.

### invalid_scope

agent:act without an MCP server URL registered on the app.

### unverified_redirect_host

Prove the domain, then press Check domains.

### popup_blocked

Allow pop-ups; call twoyoo.connect() only directly from a click.

### no button

A Content-Security-Policy is blocking twoyoo.com/connect.js or its inline \<style\>.
