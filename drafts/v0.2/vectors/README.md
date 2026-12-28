# Vectors

Cases as plain inputs and expected results, so that another implementation can run them. Drafts: the text of each proposal prevails. The keys were made for these files, and no private key is in them.

| File | Proposal | Who can use it |
|---|---|---|
| `receipt-cases.json` | [0004](../../../proposals/0004-execution-receipts.md) | a provider that checks receipts |
| `message-proof-cases.json` | [0011](../../../proposals/0011-signed-site-messages.md) | a provider that checks signed messages, and a site that signs them |
| `hold-cases.json` | [0010](../../../proposals/0010-field-rules-and-holds.md) | a provider that reads rules, notices and decisions |
| `case-cases.json` | [0010](../../../proposals/0010-field-rules-and-holds.md), section 8 | an arbiter, or whoever reads the files of a case |
| `start-cases.json` | [0005](../../../proposals/0005-agent-started-proposals.md) | a provider that lets an agent ask for actions |
| `door-cases.json` | [0012](../../../proposals/0012-door-without-button.md) | whoever looks for a door |

`conformance/test/draft-vectors.test.mjs` runs all but the first with small readers written from the text. The code of the provider kit runs those of 0011 and 0010 as well, in `conformance/test/field.test.mjs` and `site-kit/test/message-proof.test.mjs`. No starter kit looks for a door.

## Message proofs (0011)

`connection`, `site_keys` and `retired_keys` hold for every case. `message` is the JSON text of `params.message`, exactly as it arrived: some cases have a key twice or a lone surrogate. `proof` is the value of `agent_message_proof`. `received_at` is in seconds. `content` has the canonical bytes of the first case, as a text in UTF-8, and their hash. `expected.failed_check` is `i-json`, `type` (with `alg` and `crit`), `party` (`iss`, `aud` or `sub`), `message_id`, `content`, `time` or `signature`: the first that fails, in the order of section 5.

## Rules, holds and decisions (0010)

`rules_file` is the exact text of the file, and `rules_s256` its hash. Every file of `bad_rules_files` is refused as a whole. In `cases`, `now` is in seconds, and `expected` is `shown`, `against_the_rules` (the owner is told that the hold does not follow the field's own rules, and can still approve the action) or `no_valid_reason`. In `decisions`, `holds` says whether the decision counts for the case `of_case`.

## Files of a case (0010)

`arbiter` is who reads, `now` is in seconds, and `rules_file` is the exact text of the rules. `site` and `provider` have the keys that each side publishes: `keys`, those that sign, and `retired_keys`, with their dates. Every case has one or two `files`. In `expected`, `files_read` is how many of them count. `classes` has the class of each piece, in the order in which the files list them for the first time, and `null` for one that counts for nothing. `may_uphold` says whether the arbiter could uphold, and `opposed` whether there are decisions of both kinds. `decisions` has the outcome of each one that counts, once. A case may have its own `rules_file`, and `rules_valid_until`, in seconds: until when those rules counted, as the newest file of the site says. Cases 0 to 27 are those of the first draft. The later ones have one for each row of section 8.2 that a review found open. The vectors look at one reading of files. What an arbiter keeps from one file to the next, and who can take it away, is in the text and in `site-kit/test/case-second.test.mjs` and `case-third.test.mjs`. So is when an arbiter hears a provider whose notice is a false one for a reader: with one reading and nothing else, it is false. `node conformance/case-vectors.mjs -- <your program>` runs all of them against your reader.

## Requests of an agent (0005)

In `requests`, check each signed request against `provider_knows`: `now` is in seconds, and each agent has the key and the `responsible` that the provider learned when the owner connected it. In `values`, `expected.arguments` is what goes to the site for these `values` of `catalogue_entry`, or `null` if the request is refused. The form of the entry is the kit's: the proposal fixes none. `states` says what the agent is told.

## Doors (0012)

`answer` is what `host` answers to a `GET` of the file. `expected` is `door`, `none` (go on to the next place) or `error` (stop at this host).

## Receipts (0004)

`receipt-cases.json` holds cases 2 to 5 of section 9 of [the proposal](../../../proposals/0004-execution-receipts.md) as plain inputs and expected results, so another implementation can run them.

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
