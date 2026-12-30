# Vectors of 0.2

Cases as plain inputs and expected results, so that another implementation can run them. They are final with 0.2, and its text prevails. The programs and tests named here read the copy in `drafts/v0.2/vectors`, and `npm test` fails if the two differ in more than their first words. The keys were made for these files, and no private key is in them.

| File | Proposal | Who can use it |
|---|---|---|
| `receipt-cases.json` | [0004](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0004-execution-receipts.md) | a provider that checks receipts |
| `message-proof-cases.json` | [0011](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0011-signed-site-messages.md) | a provider that checks signed messages, and a site that signs them |
| `hold-cases.json` | [0010](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0010-field-rules-and-holds.md) | a provider that reads rules, notices and decisions |
| `case-cases.json` | [0010](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0010-field-rules-and-holds.md), section 8 | an arbiter, or whoever reads the files of a case: one rule for both |
| `start-cases.json` | [0005](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0005-agent-started-proposals.md) | a provider that lets an agent ask for actions |
| `door-cases.json` | [0012](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0012-door-without-button.md) | whoever looks for a door |
| `standing-cases.json` | [0002](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0002-standing-permissions.md) | a provider that sends standing replies, and a site that takes the notice of 8.2 |
| `revocation-cases.json` | [0003](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0003-revocation-acknowledgement.md) | a site that takes the notice, and a provider that reads the acknowledgement |
| `playbook-cases.json` | [0007](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md) | a provider that reads playbooks and moves, and a site that is lent a datum |
| `bell-cases.json` | [0009](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0009-doorbell.md) | a site that is rung, and a provider that reads where a site takes events |
| `version-cases.json` | [0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md) | both sides |

Small readers written from the text run all of them but the receipts: the first six files in `conformance/test/draft-vectors.test.mjs`, the last five in `conformance/test/module-vectors.test.mjs`. The code of the provider kit runs the receipts (`provider-kit/test/drafts.test.mjs`). The code of the starter kits also runs those of 0010 and 0011, and those of 0002, 0003, 0007, 0009 and 0013 that it can answer without a store or a classifier. `conformance/find-door.mjs` looks for a door; no starter kit does. [COVERAGE.md](../../../drafts/v0.2/COVERAGE.md) has the table: each case of each module, its vectors and its tests.

## Modules, one question each (0002, 0003, 0007, 0009 and 0013)

These five files have one form. `given` holds for every case. Each case has an `id`, a `kind`, a `name`, an `input` and what is `expected`. `of` is the number of the case of the proposal that it comes from, or, as a text, the section. Times are in seconds, except where the wire has a date. `used_jti` has the identifiers that the receiver already took.

```sh
node conformance/module-vectors.mjs --module 0009 -- <your program>
```

It runs your program once for each case, with `{ "module", "kind", "given", "input" }` as JSON on standard input, and compares the JSON that it prints with `expected`. `--kind` runs one kind only: a site needs `ring`, a provider `address`.

| File | Kind | The question | `expected` |
|---|---|---|---|
| standing | `statement` | may the provider create a permission from this text (0002, 5)? `given.provider.topics` are its topics | `accepted` |
| standing | `answer` | may this be a signed answer (5.2)? | `accepted` |
| standing | `signature` | does this passkey answer create the permission (5.3)? `pending` is the statement that waits, `nonce_used` whether it was signed before | `accepted` |
| standing | `message` | does code find a risk signal (7, step 4)? | `held` |
| standing | `decision` | at which step of section 7 is the message held? | `held_at`, `null` if the reply goes out, and `external_system_asked` |
| standing | `event` | does the site take the notice that a permission ended (8.2)? | `accepted` |
| revocation | `notice` | does the site take it, and which connection ends (0003, 5)? | `accepted`, `ends` |
| revocation | `status` | what does the site answer for these actions (6)? `effect` is what became of each one (`no_record`: the call never arrived, and the site would have its record; `no_record_any_more`: there is none, and it may have been deleted), and `other_work` whether anything else of that connection still runs | `status`, `actions` |
| revocation | `acknowledgement` | does the answer count for the notice of `sent` (7)? | `counts`, `ask_again`, and `status` if it counts |
| playbook | `playbook` | is the document taken, and what may the owner turn on (0007, 4)? | `accepted`, `offered` |
| playbook | `move` | what does the provider answer to this body (5)? `agent_act` says whether the connection has the scope `agent:act`, and `single_option`, where it matters, whether the provider lists `agent_playbook_single_option_supported` | `answer`: `received`, `-32602`, or `ordinary` for a message like any other |
| playbook | `value` | may the owner give this value for this datum (4)? | `accepted` |
| playbook | `operations` | what waits after these events, with every switch on (6 and 9)? | `waiting`: the operation and the revision |
| playbook | `lent` | does the site keep what it got, and until when (7)? | `kept`, `delete_at` |
| bell | `ring` | what does the site answer (0009, 4)? | `status`, and the `task` to read |
| bell | `address` | where does each event go (3)? | an address for each kind, or `null` |
| version | `announce` | which versions, with these modules on (0013, 3)? | `versions` |
| version | `common` | which one do both take? | `version`, or `null` |
| version | `id_token` | does the site connect (4)? | `connects`, `version`, `revoke_tokens` |
| version | `module` | does the module work on a connection of this version (2)? | `works` |
| version | `address` | may this holder get the address, after this history (6)? | `given` |
| version | `schema` | does the provider offer an action with this `inputSchema` (9)? Only where the answer is one for every provider: what is in the common set, and what v0.1 drops | `offered` |
| version | `arguments` | are these arguments taken (9)? An action that was dropped takes none. No answer in a few seconds is a wrong answer: two of the cases are there for that | `accepted` |

The six booleans of `isolated_call` have the names of this file: 0002 gives their meaning, and a provider calls them as it likes. The risk signals of `message` and `answer` are a few clear ones. To agree with them is little: a filter for real messages needs far more.

## Message proofs (0011)

`connection`, `site_keys` and `retired_keys` hold for every case. `message` is the JSON text of `params.message`, exactly as it arrived: some cases have a key twice or a lone surrogate. `proof` is the value of `agent_message_proof`. `received_at` is in seconds. `content` has the canonical bytes of the first case, as a text in UTF-8, and their hash. `expected.failed_check` is `i-json`, `type` (with `alg` and `crit`), `party` (`iss`, `aud` or `sub`), `message_id`, `content`, `time` or `signature`: the first that fails, in the order of section 5.

## Rules, holds and decisions (0010)

`rules_file` is the exact text of the file, and `rules_s256` its hash. Every file of `bad_rules_files` is refused as a whole. In `cases`, `now` is in seconds, and `expected` is `shown`, `against_the_rules` (the owner is told that the hold does not follow the field's own rules, and can still approve the action) or `no_valid_reason`. In `decisions`, `holds` says whether the decision counts for the case `of_case`.

## Files of a case (0010)

`arbiter` is who reads, `now` is in seconds, and `rules_file` is the exact text of the rules. `site` and `provider` have the keys that each side publishes: `keys`, those that sign, and `retired_keys`, with their dates. Every case has one or two `files`. In `expected`, `files_read` is how many of them count. `classes` has the class of each piece, in the order in which the files list them for the first time, and `null` for one that counts for nothing. `may_uphold` says whether what there is can carry the hold (section 8.2, "What is enough to uphold"). It does not look at whether the person was heard first: that is about time, and it is in `site-kit/test/case-hand-in.test.mjs`. `opposed` says whether there are decisions of both kinds. `decisions` has the outcome of each one that counts, once. A case may have its own `rules_file`. It may also have `rules_valid_until`: until when those rules counted, as the newest file of the site says. **That is a number of seconds, like every time in these files outside a document.** In a rules file the same moment is a text of RFC 3339, `valid_until` in `earlier` or the `valid_from` of the newest file, and here it is already turned into seconds. Without the member, those rules are the newest. Cases 0 to 27 are those of the first draft. The later ones have one for each row of section 8.2 that a review found open. The vectors look at one reading of files. What an arbiter keeps from one file to the next, and who can take it away, is in the text and in `site-kit/test/case-second.test.mjs` and `case-third.test.mjs`. A notice that does not hold under a `kid` that the site publishes is false, unless the provider signs in `checked` that it had checked it: then nobody can check it (cases 24, 25 and 60 to 63). `node conformance/case-vectors.mjs -- <your program>` runs all of them against your reader.

## Requests of an agent (0005)

In `requests`, check each signed request against `provider_knows`: `now` is in seconds, and each agent has the key and the `responsible` that the provider learned when the owner connected it. In `values`, `expected.arguments` is what goes to the site for these `values` of `catalogue_entry`, or `null` if the request is refused. The form of the entry is the kit's: the proposal fixes none. `states` says what the agent is told.

## Doors (0012)

`answer` is what `host` answers to a `GET` of the file. `expected` is `door`, `none` (go on to the next place) or `error` (stop at this host).

## Receipts (0004)

`receipt-cases.json` holds cases 2 to 5 of section 9 of [the proposal](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0004-execution-receipts.md) as plain inputs and expected results, so another implementation can run them.

For each case, check `receipt` (a compact JWS) with `site_keys` against `provider_knows`, as in section 5.

| Member | Meaning |
|---|---|
| `provider_knows.request_bodies` | the exact request bytes sent; `asked.body_sha256` is the base64url SHA-256 of one of them |
| `provider_knows.statement_b64url` | the statement sent. The bytes are opaque here; the passkey signature of 0001 is not part of these cases |
| `provider_knows.approved_at`, `now` | seconds |
| `provider_knows.call_answer` | `success`: the call was answered with `isError` false |
| `expected.failed_check` | the number of the check of section 5 that fails |
| `expected.holds` true | checks 1 to 5 pass; the other members are what the owner is shown |

Where the proposal is not exact yet, these cases read it this way:

- checks run in the order of section 5, and the first one that fails is reported;
- the 30 s skew of check 3 applies at both ends;
- the approved values are every text and number inside `arguments`, compared exactly.

Cases 1 and 6 to 8 are about behaviour over time and are not here.
