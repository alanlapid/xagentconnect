# Vectors of proposal 0015

`people-cases.json` has the form of the [modules of 0.2](../../v0.2/vectors/README.md#modules-one-question-each-0002-0003-0007-0009-and-0013): `given` holds for every case, and each case has an `id`, a `kind`, a `name`, an `input` and what is `expected`. `of` is the number of the case in the proposal, or its section as a text. Times are in seconds. The keys were made for this file, and no private key is in it. The text of the proposal prevails.

```sh
node conformance/module-vectors.mjs --module 0015 [--kind request] -- <your program>
```

| Kind | The question | `expected` |
|---|---|---|
| `find` | which provider and inbox does this address lead to (4)? `documents` has what each URL answers; any other does not answer. `contact`, if it is there, has the issuer and the pinned keys of the contact | `issuer` and `inbox`, or `null` in both: nothing is sent; with `contact`, also `suspend` |
| `request` | what does `given.provider` answer to this HTTP request (6.3)? `senders` has the keys of each issuer and `hosts` the issuer that each host names; `null` is out of reach. `used_jti` and `used_messages` came before. `body_base64` is there in place of `body` if its bytes are not UTF-8. If they are there: `bound_issuers` have a contact here or a knock of ours, `limited_domains` and `limited_issuers` are past their limits, `no_fetch_left` says that the budget of strangers is used, and `fresh_hosts` is what a host names now | `status`; with 200, `received` and whether it is `new`, or `code` and `reason` |
| `contact` | what does the provider of `person` do (7 and 9)? `events` in order: `in` passed the checks of 6.3 and may be for anybody, `iat` in it is that of its token (without it, `at`), and `pinned` whether a pinned key of the contact with that address reaches the one that signed it (without it, yes); `person` is a tap; `found` is what the check before an attempt finds, and `pinned` whether a pinned key reaches the one that signed the proof of the inbox; `dropped` is a knock that fell out of the queue; `delivery` is how the sending of a `moved` ended | `sent`, `shown` to the person, and the contacts that are `open` at the end |
| `send` | may this message go out for its person now (7.3)? `approved` is what the one tap was for, and `resolved` what the address leads to at this attempt. The `state` of the contact is `none` for a knock, or `void` if the one of the other side was accepted since | `may_send`, and `suspend` if the contact is suspended |
| `queue` | which undecided knocks are kept (11)? At most `most_known` of the `known` domains and `most_new` of all others; `shown` is on the screen, and `suffixes` are the public suffixes | `kept`, and how many were `dropped` |
| `fetches` | what happens with each fetch that a stranger causes (11)? The budgets are for an hour; `takes` is in seconds. `for` is `issuer` if it is missing, or `host`: the `people.json` for `from`, on a request of the issuer `by`. `bound`: that issuer has a contact here. `again`: the copy did not serve | `did`: `fetch`, `copy`, `join` (waits for the one under way) or `503` |
| `file` | does the provider of `person` take this file (9)? `keys` are those that each issuer has now | `taken`, and the contacts in which it says `moved` |
| `local` | which identifiers may a model or a tool get (8)? `ids` are the provider's own | those, or `null` |
| `answer` | what does the sender do with this answer (12)? | `does`: `stop`, `repeat` or `repeat_once`, and `received` |

In `contact`, the taps are `knock`, `accept`, `write`, `end`, `block`, `unblock`, `leave` (the person tells this provider where they go) and `arrive` (the person gives this provider the file). `shown` has `knock`, `contact` (it is open), `message`, `ended`, `moved`, `merged` (`other` went away), `suspended`, `limit`, `knocks_dropped` and `change_domain`; `contact_day` and `person_day` are limits of messages, and `moved_day` that of `moved` which go out; `known_contact`, `other_provider` and `new_keys`, which is there only if it is true, are what 7.2 asks to say.
