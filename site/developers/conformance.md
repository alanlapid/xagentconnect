# Conformance.

What to check before you say your side speaks xAgentConnect v0.1: a program for part of it, and a list for all of it.

[Download the checker](https://xagentconnect.com/xagentconnect-kit.tar.gz)

One command checks a provider or a website against xAgentConnect v0.1 and gives a clear result. **It is partial: a pass does not mean that everything conforms**, and it is not a certification or a security audit. Every run lists what it did not check.

Node 20 or later, no dependencies. Run it only against systems you own or have permission to test.

## First result

**twoyoo is the first implementation to pass.** On 24 December 2026 the checker made a real connection to its live service, twoyoo.com, which a person approved with a passkey.

| Passed | Failed | Warnings | Skipped                                                       |
|--------|--------|----------|---------------------------------------------------------------|
| 136    | 0      | 0        | 1: key endorsements (8.3), required only after a key rotation |

The checker covers what software can observe from outside and is not a certification or a security audit; twoyoo and the checker are by the same author. Independent implementations are welcome to be next. Two rules were made more precise later that day (specification, 2.2). One is checked on the site's side and the other is read on the owner's screen, so the provider check itself has no new step.

## Provider

```
node conformance/xac-check.mjs --provider your-provider.example \
  --handle you@your-provider.example --connect
```

Without `--connect` it needs no person. It checks discovery (4.1, 4.4), metadata (4.2), the agent card and resource metadata (4.3), keys and endorsements (8.3), and that the endpoints and the inbox refuse requests without a valid token (6.1, 7.1). The result is then `INCOMPLETE` at best.

**With `--connect` it makes a real connection, and only that can give a `PASS`.** The checker becomes a small website and prints a link. You follow it for a few minutes: allow four connections with your passkey, answer one message and approve one action. Two messages arrive: answer the newest, which begins "Please reply with this text"; the other, "Length test", needs no answer. Meanwhile it checks codes and PKCE, client assertions, ID tokens, refresh and its repeats, reconnection, revocation (6), messages and replies (7), and the calls your provider signs, including what it does when an answer is lost (8). An inbox-only provider is not asked for the action.

Where your provider is decides how it reaches that website:

| Your provider   | Add                                                                                                                                                                                            |
|-----------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| on this machine | `--map https://your-provider.example=http://localhost:4000`. In its test configuration, and only there, it sends requests for `https://site.test`, and the browser, to `http://localhost:4180` |
| on the internet | `--public https://check.your-provider.example`, an https address of yours that leads to port 4180 here (`--listen` changes the port)                                                           |

Use `localhost` and not `127.0.0.1` in `--map`: passkeys need a name.

A test connection that you already have can be used too, and tests less: `--connection conn.json` with `{"inbox": "...", "accessToken": "..."}`, or `XAC_ACCESS_TOKEN` with `--inbox`. The token is sent only when the inbox URL found is exactly the one you gave and its resource metadata matches. Take that URL from your own provider, not from the output of a check. The local shop of the [demo](https://xagentconnect.com/examples/demo/README.md) writes such a file.

## Site

```
node conformance/xac-check.mjs --site https://your-site.example/.well-known/agent-client/client.json
```

Checks the client metadata (5) and that the MCP server rejects missing, malformed and unsigned tokens.

With a connection it checks call token verification (8.3), the MCP rules (8.1) and errors and retries (8.5). The simplest way is to connect your site to the local provider, which writes the file ([how](https://xagentconnect.com/examples/demo/README.md)). Or configure your **test deployment** to trust a test key as if it were a connected provider:

```
node conformance/xac-check.mjs --site <client_id> --connection conn.json --call cancel_order --args '{"order_id":"TEST-1"}'
```

`conn.json` is `{"iss": "...", "sub": "...", "privateJwk": {... "kid": "..."}}`, a P-256 private key in JWK form. Never use a production key or connection. `--call` **runs that action**.

`vectors/handles.json` holds test vectors for handle normalization (3.2). Run your own function over them.

## The result

| Verdict       | Exit status | Meaning                                                                       |
|---------------|-------------|-------------------------------------------------------------------------------|
| `pass`        | 0           | every automated check passed, with a real connection                          |
| `fail`        | 1           | at least one requirement is not met                                           |
| `incomplete`  | 3           | nothing failed, and a part did not run. `missing` says which                  |
| `unreachable` | 4           | it could not be reached. This says nothing about conformance: try again later |

2 is wrong usage, without a report. Each check is `PASS`, `FAIL` (a MUST is not met), `WARN` (a SHOULD, or a rule whose rejection the text does not require explicitly) or `SKIP` (not run, with the reason).

You are done when the verdict is `pass` and you have reviewed by hand each item under "NOT CHECKED".

## The report

`--json` prints the report on standard output, and nothing else. `--report file.json` also writes it to a file. No question is ever asked without `--connect`, so a program can run it:

```
node conformance/xac-check.mjs --provider your-provider.example \
  --handle you@your-provider.example --json
```

```
{
  "report": "xagentconnect-conformance",
  "reportVersion": 1,
  "tool": { "name": "xac-check", "version": "0.2.0" },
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
- A report is as good as whoever ran it. It is not signed: to rely on the result of a third party, run the check yourself.

Without `--handle` only the provider's own documents are checked: `target` is then the domain, and `missing` holds `handle`.

## How it treats other people's servers

Requests to a host that you did not map follow the fetch rules of the specification (10.1): https only, public addresses only, the connection goes to the address that was checked, no redirects except on the same host for WebFinger, 10 seconds and 256 KB for each answer, and about 90 seconds for a run without `--connect`. It needs a direct connection to the internet: a proxy set in the environment is not used.

These lists come from section [12](https://xagentconnect.com/developers/specification.md) of the specification. The sections in brackets apply in full.

## Provider checklist

- WebFinger returns issuer and agent-card links with CORS; uniform answer for unknown handles (4)
- Account-specific proof of control for any domain the provider does not own, rechecked (3.3)
- Unknown members ignored; `agent_profile_version` checked and bound to the grant (2.1)
- Provider metadata as in 4.2; agent card and RFC 9728 metadata agree (4.3)
- CIMD clients accepted with no prior registration; `private_key_jwt` and `none`; assertion rules; refuses other `client_id` paths, and a query, fragment, username or password in it; `agent:act` only with `private_key_jwt` (5, 6.1)
- Code + PKCE S256, `resource`, `iss`; consent shows handle and site host; fresh user verification for every grant and widening (6)
- Refuses when the signed-in account does not own `login_hint` and `resource` (6.3)
- Pairwise, never reassigned `sub`; `agent_handle`; refresh token always issued, a lost refresh answer repeated for 60 seconds; authentication method fixed per grant (6.4)
- Owner can revoke, effective at once; RFC 7009 ends the grant; a new connection replaces the earlier one and keeps its tasks (6.5)
- Non-blocking `SendMessage`, `GetTask`, replies as Artifacts, fixed reply window, limits (7)
- Every reply shown in full on own screen and sent only on the owner's tap, never automatically; fresh user verification for personal data, money, irreversible or doubt (7.2)
- Foreign content and anything derived from it isolated from privileged models, and not exposed to model-callable interfaces, except as 7.3 allows for the owner's own assistant (7.3, 8.2)
- Reply screen names the recipient and shows the message answered (7.2)
- Tool lists fetched independently of proposals, uncached, all pages; schema limits and bounded validation (8.1)
- JSON and event-stream answers both read (8.1); retries only where the table allows, with the waits given, and an unknown outcome reported as such (8.5)
- No server-initiated requests honoured (8.1)
- Approval on own screen: session plus explicit action; fresh user verification for sensitive actions; credential enrollment and recovery rules, with cancelling only from a signed-in session (8.2)
- Sensitive actions classified by the provider, doubt means sensitive (8.2.1)
- Inert rendering of site content; links only to the site's own origin, in tool results (8.4)
- Call token and endorsed key rotation (8.3)
- If `create` is offered: handle, account and consent on its own top-level page; token limited to the new inbox; conditions for counting the first passkey (6.6)
- Fetch rules (10.1)
- A site's keys fetched again once the copy is more than 1 hour old, never used after 24; `503` with `Retry-After` when temporarily unable to serve (2.3, 5)

A provider MAY claim "inbox only" conformance by omitting `agent:act` and section 8. The rules of section 8 that other sections apply still hold: 8.2 rules 2 and 5 (through 6.3 and 7.2), rule 7 (through 7.3) and the rendering rule of 8.4.

## Site checklist

- Handle normalization, passing the test vectors, and discovery, no hard-coded providers or paths (3, 4)

- Highest common version sent; unknown members ignored (2.1)

- CIMD document under `/.well-known/agent-client/`, every URL in it on the same origin, no query in the action address (5)

- Agent card and RFC 9728 metadata verified before authorization starts (4.3)

- PKCE, `state`, `nonce`, per-transaction issuer and `iss` check, bound to the starting browser and account (6.1)

- Connections started only by a same-origin `POST` with CSRF protection (6.4)

- ID token validation; **fails when `agent_handle` differs from the typed handle**; keyed on (`iss`, `sub`), one live connection per (`iss`, `sub`, `client_id`) (6.4)

- One refresh at a time, repeated if its answer is lost, after `Retry-After` up to 30 seconds (6.4)

- `503` with `Retry-After` when temporarily unable to serve; a `5xx` does not end a connection (2.3)

- `returnImmediately: true`; replies treated as untrusted; polling with growing intervals (7)

- Fetch rules (10.1)

- If it offers providers: typed handle first, equal prominence, none preselected; discovery from `agent_handle` before the token is used (6.6)

- If it shows the Connect Agent button: it accepts a handle at any conforming provider; Appendix A

- With actions: full call token verification, only P-256 signing keys, key pinning by thumbprint and dropping of old pins, `jti` and `approval_id` once (8.3)

- With actions: MCP headers compared with the body, `server/discover`, records that survive a disconnect (8.1), errors as in 8.5

- With actions: tool schemas within the limits (8.1)

- With actions: own authorization and confirmation for risky operations (9)
