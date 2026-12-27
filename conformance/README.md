# Partial conformance checker

One command checks a provider or a website against xAgentConnect v0.1 and gives a clear result. **It is partial: a pass does not mean that everything conforms**, and it is not a certification or a security audit. Every run lists what it did not check.

Node 20 or later, no dependencies. Run it only against systems you own or have permission to test.

## First result

**twoyoo is the first implementation to pass.** On 24 December 2026 the checker made a real connection to its live service, twoyoo.com, which a person approved with a passkey.

| Passed | Failed | Warnings | Skipped |
|---|---|---|---|
| 136 | 0 | 0 | 1: key endorsements (8.3), required only after a key rotation |

The checker covers what software can observe from outside and is not a certification or a security audit; twoyoo and the checker are by the same author. Independent implementations are welcome to be next. Two rules were made more precise later that day (specification, 2.2). One is checked on the site's side and the other is read on the owner's screen, so the provider check itself has no new step.

## Provider

```sh
node conformance/xac-check.mjs --provider your-provider.example \
  --handle you@your-provider.example --connect
```

Without `--connect` it needs no person. It checks discovery (4.1, 4.4), metadata (4.2), the agent card and resource metadata (4.3), keys and endorsements (8.3), and that the endpoints and the inbox refuse requests without a valid token (6.1, 7.1). The result is then `INCOMPLETE` at best.

**With `--connect` it makes a real connection, and only that can give a `PASS`.** The checker becomes a small website and prints a link. You follow it for a few minutes: allow four connections with your passkey, answer one message and approve one action. Two messages arrive: answer the newest, which begins "Please reply with this text"; the other, "Length test", needs no answer. Meanwhile it checks codes and PKCE, client assertions, ID tokens, refresh and its repeats, reconnection, revocation (6), messages and replies (7), and the calls your provider signs, including what it does when an answer is lost (8). An inbox-only provider is not asked for the action.

Reply with exactly the text of the page. If another text arrives, the run cannot tell a person who typed something else from a provider that changed the approved text (7.2): the check is a warning, `connection.reply` is named as missing and the result is `INCOMPLETE`. Repeat the run.

Where your provider is decides how it reaches that website:

| Your provider | Add |
|---|---|
| on this machine | `--map https://your-provider.example=http://localhost:4000`. In its test configuration, and only there, it sends requests for `https://site.test`, and the browser, to `http://localhost:4180` |
| on the internet | `--public https://check.your-provider.example`, an https address of yours that leads to port 4180 here (`--listen` changes the port) |

Use `localhost` and not `127.0.0.1` in `--map`: passkeys need a name.

A test connection that you already have can be used too, and tests less: `--connection conn.json` with `{"inbox": "...", "accessToken": "..."}`, or `XAC_ACCESS_TOKEN` with `--inbox`. The token is sent only when the inbox URL found is exactly the one you gave and its resource metadata matches. Take that URL from your own provider, not from the output of a check. The local shop of the [demo](https://xagentconnect.com/examples/demo/README.md) writes such a file.

## Site

```sh
node conformance/xac-check.mjs --site https://your-site.example/.well-known/agent-client/client.json
```

Checks the client metadata (5) and that the MCP server rejects missing, malformed and unsigned tokens.

A site whose document has no `agent_actions_mcp_url` (inbox only) is checked on its client metadata alone, and can get `pass`: v0.1 asks nothing more of it that a program can see from outside. No connection is made in that run, and the statement of the result and the list of what was not checked say so. The checker reads the document as it is served to the checker. If your site offers actions to providers, a result without section 8 says nothing about them.

With a connection it checks call token verification (8.3), the MCP rules (8.1) and errors and retries (8.5). Each required claim is left out once, a token that ended 2 minutes ago or starts in 2 minutes must be refused, and so must one that lives 61 seconds. Each MCP header is sent wrong once and left out once. The simplest way is to connect your site to the local provider, which writes the file ([how](https://xagentconnect.com/examples/demo/README.md)). Or configure your **test deployment** to trust a test key as if it were a connected provider:

```sh
node conformance/xac-check.mjs --site <client_id> --connection conn.json --call cancel_order --args '{"order_id":"TEST-1"}'
```

`conn.json` is `{"iss": "...", "sub": "...", "privateJwk": {... "kid": "..."}}`, a P-256 private key in JWK form. Never use a production key or connection. `--call` **runs that action**. It also sends that call twice with a wrong or missing `Mcp-Name`, each with an `approval_id` of its own: a conforming site answers `400` and runs nothing, and a site that does not compare the header runs the action again.

`vectors/handles.json` holds test vectors for handle normalization (3.2). Run your own function over them.

## The result

| Verdict | Exit status | Meaning |
|---|---|---|
| `pass` | 0 | every automated check passed. For a provider: with a real connection. For a site: with the test connection and the call you gave, or, without `agent_actions_mcp_url`, on its client metadata alone. `statement` says which |
| `fail` | 1 | at least one requirement is not met |
| `incomplete` | 3 | nothing failed, and a part did not run. `missing` says which |
| `unreachable` | 4 | it could not be reached. This says nothing about conformance: try again later |

2 is wrong usage, without a report. Each check is `PASS`, `FAIL` (a MUST is not met), `WARN` (a SHOULD, or a rule whose rejection the text does not require explicitly) or `SKIP` (not run, with the reason).

You are done when the verdict is `pass` and you have reviewed by hand each item under "NOT CHECKED".

## The report

`--json` prints the report on standard output, and nothing else. `--report file.json` also writes it to a file. No question is ever asked without `--connect`, so a program can run it:

```sh
node conformance/xac-check.mjs --provider your-provider.example \
  --handle you@your-provider.example --json
```

```json
{
  "report": "xagentconnect-conformance",
  "reportVersion": 1,
  "tool": { "name": "xac-check", "version": "0.3.0" },
  "specification": "0.1",
  "kind": "provider",
  "target": "you@your-provider.example",
  "provider": "https://your-provider.example",
  "startedAt": "2026-12-23T18:00:00.000Z",
  "finishedAt": "2026-12-23T18:00:04.000Z",
  "environment": "public",
  "verdict": "incomplete",
  "statement": "Nothing failed in what was tested, and part of the check did not run: see missing. This is not a pass.",
  "counts": { "pass": 34, "fail": 0, "warn": 0, "skip": 2 },
  "missing": ["connection"],
  "results": [
    { "id": "4.1/webfinger-is-served", "status": "PASS", "section": "4.1", "name": "WebFinger is served", "detail": "" }
  ],
  "notChecked": ["..."]
}
```

- **Decide by `verdict`, `environment` and `missing`.** `environment` is `local` as soon as one `--map` was used: such a report says nothing about the public service.
- `missing` holds `published`, `handle`, `connection`, one of its steps (`connection.codes`, `connection.tokens`, `connection.reply`, `connection.reconnect`, `connection.public`) or `actions`.
- `id` is the stable name of a check. `checks.json` lists those of a complete provider run; `name` and `detail` are for people. `"error": "unreachable"` marks a check that the network stopped.
- `detail` can repeat text of the server that was checked, with control characters escaped. Treat it as untrusted.
- `report.schema.json` is the JSON Schema. Members may be added within `reportVersion` 1; ignore the ones you do not know.
- Requests to the test site that your provider did not sign are refused and not counted. After an answer with the wrong `iss` or `state` the check stops that step, as a site must.
- The checker does not hide. Its test site, its requests and their order can be told apart from those of a real site or provider, although the values it invents (handles, tokens, identifiers, methods) are new in every run. A system that behaves well only towards the checker still passes: the report says what was answered to this run.
- A report is as good as whoever ran it. It is not signed: to rely on the result of a third party, run the check yourself.

Without `--handle` only the provider's own documents are checked: `target` is then the domain, and `missing` holds `handle`.

## How it treats other people's servers

Requests to a host that you did not map follow the fetch rules of the specification (10.1): https only, public addresses only, the connection goes to the address that was checked, no redirects except on the same host for WebFinger, 10 seconds and 256 KB for each answer, and about 90 seconds for a run without `--connect`. It needs a direct connection to the internet: a proxy set in the environment is not used.
