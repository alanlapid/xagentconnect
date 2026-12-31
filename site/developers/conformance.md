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

The checker covers what software can observe from outside and is not a certification or a security audit; twoyoo and the checker are by the same author. Independent implementations are welcome to be next. Two rules were made more precise later that day (specification, 2.2). One is checked on the site's side and the other is read on the owner's screen, so the provider check itself had no new step that day.

**The latest one.** On 28 December 2026 twoyoo.com passed again, with a real connection and checker 0.8.0, for its entry in the [provider directory](https://xagentconnect.com/directory): 155 checks passed, with no failures or warnings. Later versions of the checker test more. Before version 0.2 was decided, it passed with test accounts on a connection of 0.1 and on one of 0.2; the [decision](https://github.com/alanlapid/xagentconnect/blob/main/proposals/decision-0.2.md) has the numbers and what was not tried.

## Provider

```
node conformance/xac-check.mjs --provider your-provider.example \
  --handle you@your-provider.example --connect
```

Without `--connect` it needs no person. It checks discovery (4.1, 4.4), metadata (4.2), the agent card and resource metadata (4.3), keys and endorsements (8.3), and that the endpoints and the inbox refuse requests without a valid token (6.1, 7.1). The result is then `INCOMPLETE` at best.

**With `--connect` it makes a real connection, and only that can give a `PASS`.** The checker becomes a small website and prints a link. You follow it for a few minutes: allow four connections or more with your passkey, answer one message and approve one action. Five messages arrive: answer the newest, which begins "Please reply with this text"; the others, one "Length test", one "Size test" and two "Version test", need no answer. Meanwhile it checks codes and PKCE, client assertions, ID tokens, refresh and its repeats, reconnection, revocation (6), messages and replies (7), and the calls your provider signs, including what it does when an answer is lost (8). An inbox-only provider is not asked for the action.

**The version.** The connection is made with version 0.1, or with 0.2 if you add `--profile-version 0.2`, or with 0.3, a draft, if you add `--profile-version 0.3`; the report says which in `profileVersion`. The version belongs to the connection (2.1). In v0.1 a site message never originates a proposal (8.2, rule 7), and `agent_move` of [proposal 0007](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md) is an unknown member. So on a connection of 0.1 a message that carries one, well formed or not, must be answered like the message before it; a provider that marks it, or refuses the malformed one, applies the module where it does not belong, and fails. On a connection of 0.2 with a provider that announces playbooks, the two answers of the proposal are expected instead. The run sees answers only: that nothing was prepared for the owner is for you to look at. What a provider publishes is also read for versions that are not written `major.minor`, a failure, or are listed twice, a warning. On a connection of 0.2 the ID token must name the version (`agent_profile_version`, [proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md), section 4).

**Size.** 7.1 asks for 4,000 characters of text and for a body of 64 KB, and counts them apart. So the "Size test" has little text and a `data` part that brings the body to almost 64 KB: a provider that refuses it is a `FAIL`.

**Without `resource`.** A site sends `resource` in every token request (6.1). The text does not say what a provider does when it is missing: some take the inbox of the connection, and others answer `invalid_target`. One refresh of the last connection leaves it out. Both answers pass, and `detail` says which it was; anything else is a warning. If yours accepts it, a site that forgets `resource` works with you and fails elsewhere. A code exchange without `resource` is not tried. If it gets tokens, every access token of that connection, earlier or new, has to stop when the connection is revoked (6.5).

**Limits.** A provider has to limit messages, and says so with `429` and `Retry-After` (7.1, 7.4). The checker then waits as long as it says and sends the same request again, with the same `messageId`, up to four times. It waits at most 2 minutes at once and 15 in all, or what is left of 90 seconds without `--connect`. Without a `Retry-After` that it can read it waits 2, 4, 8 and 16 seconds. If the limit stays, that is no `FAIL`: the step is `SKIP`, `missing` holds `rate-limited`, and the result is `INCOMPLETE`. This is about the inbox. A `429` of the token or revocation endpoint is not repeated.

A code is tried with a wrong PKCE verifier as its first use, and then without any `code_verifier`: PKCE is for every client type (6.1), and a provider that compares the verifier only when one is sent gives tokens to whoever holds a stolen code. If the provider spent the code at the wrong verifier, which it may, the check asks you for one more connection, and the request without a verifier is the first use of that code. The next code is tried without a client assertion and with eight faulty ones, and then redeemed: that it still works shows that each refusal was about the assertion and not about a code already spent. A provider may spend a code at the first request it refuses. A refusal of a spent code shows nothing, so the check then asks you for nine more connections: one for each of the eight faulty assertions, on a new code, and one for the tokens. You can skip them: the assertions that are left are then `SKIP` at the code exchange, `missing` holds `connection.codes` and the result is `INCOMPLETE`.

The agent's words belong in the Artifact of a reply and nowhere else (7.2): agent text in `history`, or a text part that also carries `url`, `raw`, `data` or `file`, is a `FAIL`. So is a text in `status.message` that is clearly a reply: one that carries the text asked for or the text of a reply, or that comes or changes when the owner replies. A text that is in `status.message` before the owner replies and stays as it was may be a fixed notice of the provider, which 7.2 does not rule out, or an automatic reply, which it does. The run cannot tell which: the check is a warning, `connection.notice` is named as missing and the result is `INCOMPLETE`. Read that text by hand.

Reply with exactly the text of the page. If another text arrives, the run cannot tell a person who typed something else from a provider that changed the approved text (7.2): the check is a warning, `connection.reply` is named as missing and the result is `INCOMPLETE`. Repeat the run.

Where your provider is decides how it reaches that website:

| Your provider   | Add                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
|-----------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| on this machine | `--map https://your-provider.example=http://localhost:4000`. In its test configuration, and only there, it sends requests for `https://site.test`, and the browser, to `http://localhost:4180`. With the provider starter kit that is `development: true` and `local: { browserOrigin: "http://localhost:4000", origins: { "https://site.test": "http://localhost:4180" } }` ([step 7 of its guide](https://xagentconnect.com/developers/provider-kit.md)) |
| on the internet | `--public https://check.your-provider.example`, an https address of yours that leads to port 4180 here (`--listen` changes the port)                                                                                                                                                                                                                                                                                                                       |

Use `localhost` and not `127.0.0.1` in `--map`: passkeys need a name.

**A deleted address.** `--retired-handle old@your-provider.example` names one whose account you deleted. It must be answered as one that never was ([proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md), section 6): anything else is a `FAIL` for a provider that lists 0.2, and a warning for one that does not. The checker cannot know your deleted addresses, so without the option it does not look: the check is `SKIP`, its detail says `not checked`, and "NOT CHECKED" names it. The verdict does not change, so a `pass` without the option says nothing about deleted addresses.

A test connection that you already have can be used too, and tests less: `--connection conn.json` with `{"inbox": "...", "accessToken": "..."}`, or `XAC_ACCESS_TOKEN` with `--inbox`. The token is sent only when the inbox URL found is exactly the one you gave and its resource metadata matches. Take that URL from your own provider, not from the output of a check. The local shop of the [demo](https://xagentconnect.com/examples/demo/README.md) writes such a file.

## Site

```
node conformance/xac-check.mjs --site https://your-site.example/.well-known/agent-client/client.json
```

Checks the client metadata (5) and that the MCP server rejects missing, malformed and unsigned tokens.

A site whose document has no `agent_actions_mcp_url` is checked on its client metadata alone, and no connection is made. The result is `INCOMPLETE`, with `actions` in `missing`: the checker reads the document as it is served to the checker, and cannot tell a site without actions from one that hides them from it. **If your site offers no actions, say so with `--inbox-only`**, and it can get `pass`: v0.1 asks nothing more of it that a program can see from outside. The statement of the result and the list of what was not checked say what it rests on. The option came with checker 0.16.0. On 31 December 2026 the provider kit on npm still had 0.15.1: use the one of the download or of the repository.

With a connection it checks call token verification (8.3), the MCP rules (8.1) and errors and retries (8.5). Each required claim is left out once, and so is `typ` and `alg`; a token that names another `alg` over a good signature must be refused. A token that ended 2 minutes ago or starts in 2 minutes must be refused, and so must one that lives 61 seconds. Two more tokens, each living 1 second, are sent together: one starts in 35 seconds and one ended 35 seconds ago. Whatever the time on your server, it is not within 30 seconds of both, so a site that accepts both allows more clock difference than 8.3 does; refusing either is enough. Every `401` for a token that was sent must carry `WWW-Authenticate: Bearer` with `error="invalid_token"` (7.4). Each MCP header is sent wrong once and left out once.

A tool schema is read for cycles of `$ref` and `$dynamicRef` as JSON Schema resolves them: against the `$id` of the resource a reference is in, with the fragment percent-decoded, and never inside the data of `const`, `default`, `enum` or `examples`. A reference that cannot be read leads nowhere, and is no cycle. A reference to a resource that the schema embeds under its `$id` is not external.

The run sends some 50 requests in a few seconds. If your site answers `429`, the checker waits as `Retry-After` says (1, 2 and 4 seconds without it, and never more than 10 seconds) and repeats the request with a new call token, three times. A `429` is never a `FAIL` by itself, with or without `Retry-After`, which 8.5 does not ask of a site: if it goes on, the rest of the MCP checks are skipped, `missing` holds `rate-limited` and the result is `INCOMPLETE`. One case stays a `FAIL`. When a repeat of a finished call, or of its `approval_id` with other arguments, is still answered `429` after every wait, the checker sends one more `tools/call`, with an `approval_id` of its own and a `Mcp-Name` that names no tool, so that a conforming site runs nothing for it. If that one is answered `429` too, the site limits its calls, and the result is `INCOMPLETE`. If it gets any other answer, the `429` is what the site says to that `approval_id` alone: not the stored result and not a refusal (8.3). The simplest way is to connect your site to the local provider, which writes the file ([how](https://xagentconnect.com/examples/demo/README.md)). Or configure your **test deployment** to trust a test key as if it were a connected provider:

```
node conformance/xac-check.mjs --site <client_id> --connection conn.json --call cancel_order --args '{"order_id":"TEST-1"}'
```

`conn.json` is `{"iss": "...", "sub": "...", "privateJwk": {... "kid": "..."}}`, a P-256 private key in JWK form. A site that takes a call only with the owner's own proof (0001) also needs `"approvalKey": {"credential_id": "...", "rp_id": "...", "origin": "https://...", "privateJwk": {...}}`: the private half of the `agent_approval_key` that the site recorded for this connection. The local provider makes such a test key and writes it in the file when a site asks for proofs. Never use a production key or connection. `--call` **runs that action**. It also sends that call twice with a wrong or missing `Mcp-Name`, each with an `approval_id` of its own: a conforming site answers `400` and runs nothing, and a site that does not compare the header runs the action again.

The call is then repeated, to see the stored result. A site that keeps answering `409` with `approval_in_progress` for 5 seconds after its first answer gets a warning as before, and the result is `INCOMPLETE` with `actions.repeat` in `missing`: the stored result was never seen. If the document the checker receives has no `agent_actions_mcp_url` although you passed `--connection` or `--call`, nothing of what you asked for was tested: `missing` holds `actions` and the result is `INCOMPLETE`, not `pass`.

`vectors/handles.json` holds test vectors for handle normalization (3.2). Run your own function over them.

## A reader of cases

If you write an arbiter, or anything else that reads the file about a case ([proposal 0010](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0010-field-rules-and-holds.md), section 8.2, a module of v0.2), run the vectors against it, in any language:

```
node conformance/case-vectors.mjs -- python3 my-reader.py
```

Your program starts once for each case, reads it as JSON from standard input and writes its answer as JSON. The members are in the [README of the vectors](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/vectors/README.md). It is not told what is expected.

## Look for a door

```
node conformance/find-door.mjs shop.example
```

It says whether a site takes connections of agents and which address a person opens for that, as module [0012](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0012-door-without-button.md) says. It reads at most two public files at the host, and two at the same host with or without `www.`, sends nothing about anybody and connects nothing. `--json` answers for a program. The exit code is 0 for a door, 1 for none, 3 if the file is wrong or could not be read, and 2 for bad usage. A door says nothing about whether the site is safe.

## Vectors for your own code

The cases of a module are vectors that your code can run, in any language. For version 0.2: standing permissions ([0002](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0002-standing-permissions.md)), revocation with acknowledgement ([0003](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0003-revocation-acknowledgement.md)), the playbook ([0007](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md)), the doorbell ([0009](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0009-doorbell.md)) and the version itself ([0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md)). For the drafts of 0.3: the data for one task ([0008](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md)), delegated approvers ([0014](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md)), people ([0015](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md)), mandates ([0016](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md)), changing provider ([0017](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md)) and small teams ([0019](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md)).

```
node conformance/module-vectors.mjs --module 0009 --kind ring -- python3 my-reader.py
```

Your program starts once for each case, reads `module`, `kind`, `given` and `input` as JSON from standard input, and writes its answer as JSON. Leave out `--kind` to run all of a module. The kinds and their members are in the README of the vectors, for [0.2](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/vectors/README.md) and for [0.3](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.3/README.md). What no vector can hold, such as a race or a screen, is in the [table of cases](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/COVERAGE.md).

## The drafts of 0.3

| Draft                        | A provider                                                                                                                        | A site                                                              |
|------------------------------|-----------------------------------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------|
| The data for one task (0008) | its metadata, and with `--connect` requests with one fault each. `--data`: a connection that gives invented data                  | its `policy_uri`                                                    |
| Delegated approvers (0014)   | its metadata                                                                                                                      | with `--connection` and `--call`: right delegations and faulty ones |
| People (0015)                | what it publishes, and with `--connect` its inbox, asked by a second provider. `--people`: a contact, from the request to its end | nothing: a site has no part in it                                   |
| Mandates (0016)              | its metadata and open addresses. `--mandates`: a whole mandate                                                                    | with `--connection` and `--call`: right mandates and faulty ones    |
| Changing provider (0017)     | its metadata. `--provider-change`: a person who comes and one who leaves                                                          | its metadata                                                        |
| Small teams (0019)           | nothing more than for 0014                                                                                                        | with 0014: several delegates at once, up to `agent_delegates_max`   |

From checker 0.16.0, in the download and the repository. It comes to npm with provider kit 0.1.0-preview.18, which was not there yet on 31 December 2026: `npx xac-check` of 0.1.0-preview.17 does not know `--data`, `--provider-change` and `--people`.

The checker looks at a draft only at a side that says it has it. If you ask for a part with its option and the provider does not have it, `missing` names it (`data`, `people`, `mandates`, `change`) and the result is `INCOMPLETE`. The options go together in one run:

```
node conformance/xac-check.mjs --provider your-provider.example \
  --handle you@your-provider.example --connect --data --provider-change --people
```

**`--data`.** One more connection, of a site that asks for a few things for one task. You type at your provider the invented values that the page shows, look at them and approve. They have to arrive once, in the token response and in form, and nowhere else: not in an address, a token, a refresh or a second use of the code. Without the option the checker still sends requests that your provider has to refuse, and nothing is given. One thing is for you to try: open the `request_uri` of one site with the `client_id` of another. Your provider has to refuse it on a page of its own, and what a page says is not visible to this program.

**`--provider-change`.** The page shows the list of an old provider that does not exist. You paste it where your provider takes such lists, and connect its two sites again: the one that takes statements must get the right one, and the other none. Then you leave: you make the list for an address that nobody has, and paste the file into the page. It goes only to this program, which does not keep it. With `--public` it gets there through your tunnel or proxy, and the file lists the sites that the account is connected to: **use a test account**. The checker verifies each statement, and looks for tokens, keys and messages, which do not belong there.

**`--people`.** The checker is a second provider, at the address of its website, so your provider has to be able to reach it there. Somebody with an address like `check-abcdefgh@check.your-provider.example` asks to write to you. You accept, answer one message with the words of the page, and end the contact. Nothing may go out before you accept or after the end. Without the option your people inbox gets some forty requests of that provider, right ones and faulty ones, and nobody is disturbed: the only one to your address is an `end` for a contact that does not exist, and its answer has to be the same as for an address that nobody has, written in the same form as yours. A `503` is waited out, up to three times, and is never a fault. The website needs an origin without a port, because the host of an address has none.

## Mandates and delegated approvers (0.3)

Drafts for version 0.3: [0016](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md) and [0014](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md). The checker looks at them at a side that says it has them. To see a site, a provider and a device work first, follow the [guide](https://xagentconnect.com/developers/mandates.md).

**A provider.** What it publishes is always read, and strangers ask its three addresses for holders. For a whole mandate, add `--mandates`:

```
node conformance/xac-check.mjs --provider your-provider.example \
  --handle you@your-provider.example --connect --profile-version 0.3 --mandates
```

The checker is then a second site, and the device. After the usual steps the page asks you to connect that site, type a code, type six digits at your provider, sign a mandate with the values that it names, and end it. Your provider needs a record of the action first, because only a reviewed action can be delegated. With the provider starter kit, add this to `mandates.tools`; with other code, it is what 0016, section 5 asks for:

```
{
  "site": "https://site.test/.well-known/agent-client/mandates.json",
  "tool": "check_reserve",
  "hash": "HL1g_mhn81YgRYj3V8Fk8WAi7Su4cTNRjMBRWQw47f8",
  "label": "Reserve a test place",
  "review": { "money": false, "personalData": false, "irreversible": false, "access": false, "confirmation": false },
  "values": { "place": { "one_of": ["A-1", "A-2"] } }
}
```

With `--public`, `site` begins with that origin. Take the record out when you finish. The development server of the kit has it with `MANDATES=on npm run dev`.

**A site** is checked with `--connection` and `--call`, on a connection of 0.3. The file needs two things more than for v0.1: `approvalKey`, as above, and `connection`, the `agent_connection` of the ID token. The checker signs mandates and delegations itself, as a provider and an owner would: with one fault each, which must be refused, and right ones, which must run, count, stop at their limit and end. The action of `--call` has to be one that you allow in a mandate, or for a delegate, and **it runs once more for each of the two**. At a site that takes delegates the checker also makes several at once, as a small team does ([0019](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md)): as many as `agent_delegates_max` says must be taken, one more must be refused, and the end of one must make room for one, and leave the others. It asks for at most four other actions, to give one person something that the rest do not have. At the end it ends them all, and a site that does not take those ends fails: the report says how many may still be on. The local provider writes such a file:

```
npm run demo -- --site https://your-site.example=http://localhost:3000 --save conn.json --profile-version 0.3
```

If something is not there to sign with, the checks are `SKIP`, `missing` holds `mandates` or `delegates`, and the result is `INCOMPLETE`.

**Not checked.** A delegation at a provider needs a second person: only what the provider publishes about it is read. That includes small teams (0019), which at a provider are screens for two people. The screens, the pauses, and anything that takes days are for you to look at. The report lists the rest.

## The result

| Verdict       | Exit status | Meaning                                                                                                                                                                                                         |
|---------------|-------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `pass`        | 0           | every automated check passed. For a provider: with a real connection. For a site: with the test connection and the call you gave, or, with `--inbox-only`, on its client metadata alone. `statement` says which |
| `fail`        | 1           | at least one requirement is not met                                                                                                                                                                             |
| `incomplete`  | 3           | nothing failed, and a part did not run. `missing` says which                                                                                                                                                    |
| `unreachable` | 4           | it could not be reached. This says nothing about conformance: try again later                                                                                                                                   |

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
  "tool": { "name": "xac-check", "version": "0.16.0" },
  "specification": "0.1",
  "kind": "provider",
  "target": "you@your-provider.example",
  "provider": "https://your-provider.example",
  "startedAt": "2026-12-23T18:00:00.000Z",
  "finishedAt": "2026-12-23T18:00:04.000Z",
  "environment": "public",
  "verdict": "incomplete",
  "statement": "Nothing failed in what was tested, and part of the check did not run: see missing. This is not a pass.",
  "counts": { "pass": 34, "fail": 0, "warn": 0, "skip": 3 },
  "missing": ["connection"],
  "results": [
    { "id": "4.1/webfinger-is-served", "status": "PASS", "section": "4.1", "name": "WebFinger is served", "detail": "" }
  ],
  "notChecked": ["..."]
}
```

- **Decide by `verdict`, `environment` and `missing`.** `environment` is `local` as soon as one `--map` was used: such a report says nothing about the public service.
- `missing` holds `published`, `handle`, `connection`, one of its steps (`connection.codes`, `connection.tokens`, `connection.reply`, `connection.notice`, `connection.reconnect`, `connection.public`), `actions`, `bell`, `mandates`, `delegates`, `data`, `people`, `change`, `actions.repeat` (the stored result of a repeated call was not seen) or `rate-limited` (the site, or the inbox of the provider, kept answering `429`).
- Checks `0007/…` run only for a site that names a playbook (a module of v0.2). They look at the shape of the document, not at every rule of the proposal. The three `0007/…` checks of a provider run only with `--profile-version 0.2`. One of them sends a proposal with a single option: a provider that lists `agent_playbook_single_option_supported` has to take it, and any other has to answer `-32602`.
- The check `0013/every-tool-is-in-the-common-set…` is a warning. It says which action of a site some provider may leave out without a word, and why ([proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md), section 9). With `--profile-version 0.2` the action that the checker offers to your provider uses `pattern`, `$ref` and `$defs`, which every provider of 0.2 takes.
- Checks `0010/…` run only for a site that names a rules file (a module of v0.2). They read the file, its earlier versions and whether the page of appeals answers without a connection. No hold is provoked and no appeal is sent. If the list of tools or the answer to `--call` carries a hold of the test connection, its form, its signature and its dates are checked, and it may not be about an action for leaving. A decision about a case that does not exist, signed by nobody known, must get `400` with `invalid_request` at the `appeal_url` of a site and at the `agent_decisions_url` of a provider; the list of retired keys, if there is one, is read; the arbiter of the rules may not have a key of the site, and its `files_url` has its own origin; and an arbiter on the domain of the site without `interest` is a warning. Nothing is sent to the arbiter. `0010/…` and `0011/…` of a provider look at `agent_contact` and `agent_message_proofs_supported` if it names them; with `--profile-version 0.2`, four wrong message proofs must each get `-32602`.
- Checks `0009/…`, `0003/…` and `0002/…` of a site read `agent_events_url`, `agent_events_accepted` and `agent_revocation_url`, if it names them. One event goes to each address, and four more to one that takes rings: another content type, no token, no event and two events, which must all get the same answer. The first is in good form, about nobody, of a provider that does not exist, signed with a key that nobody knows. It must get `400`, and for a ring always `invalid_request` (0009, section 4). `503` and `429` are a warning: the site did not say. With `--connection`, the key of the test connection signs a few events with one fault each (`typ`, `aud`, `sub`, `iat`), and each must be refused. No event that a site should accept is sent.
- Checks `0001/…` run with `--call` at a site whose `agent_approval_proof` is `required` or `requested` ([proposal 0001](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0001-verifiable-owner-approval.md), a module of v0.2). At a site that requires the proof, a call without one, and one with a false one, must be refused. **With `approvalKey` in the connection file the checker signs a proof itself**: nineteen proofs with one fault each must be refused, and the call with a right one must run. At a site that only requests proofs, a fault that goes through is a warning. Without a key that can sign, a refusal is right and shows nothing more: the call is `SKIP` with the reason, `missing` holds `actions` and the result is `INCOMPLETE`, never `pass`.
- Checks `0008/…`, `0014/…`, `0015/…`, `0016/…`, `0017/…` and `0019/…` run only for a side that names that draft in its metadata: see [above](#the-drafts-of-03).
- Checks `0012/…` run only for a site that has `/.well-known/agent-client/door.json`. They look at the file, at the same file with a cookie, and at where the address of the door leads. The page itself is not opened.
- With `--connect`, a provider that names `agent_bell_supported` or `agent_revocation_notices_supported` finds an address for them at the test site. What it sends there must be in form, no ring may come on a connection of 0.1, and each code exchange has an `agent_connection` of its own. A ring that never comes is a warning.
- The check `0013/…members…` looks at the form of the other members that version 0.2 adds to the metadata of either side, if there are any. A provider that names a module that needs 0.2 and does not list `0.2` gets a warning. On a connection of 0.1, an ID token that names another version is a `FAIL`.
- `profileVersion`, only with `--connect`, is the version of the connection that was made. `specification` stays `0.1`: a run with 0.2 also checks what v0.1 asks, plus what is named above, and says nothing else about its modules.
- `id` is the stable name of a check. `checks.json` lists those of a complete provider run; `name` and `detail` are for people. `"error": "unreachable"` marks a check that the network stopped.
- `detail` can repeat text of the server that was checked, with control characters escaped. Treat it as untrusted.
- `report.schema.json` is the JSON Schema. Members may be added within `reportVersion` 1; ignore the ones you do not know.
- Requests to the test site that your provider did not sign are refused and not counted. After an answer with the wrong `iss` or `state` the check stops that step, as a site must.
- The checker does not hide. Its test site, its requests and their order can be told apart from those of a real site or provider, although the values it invents (handles, tokens, identifiers, methods) are new in every run. A system that behaves well only towards the checker still passes: the report says what was answered to this run.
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
