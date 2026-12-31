# Drafts for version 0.3

What goes with the proposals for 0.3. Three of them, 0014, 0016 and 0019, need a connection of 0.3. 0008 works on a connection of any version, and is known by what each side announces. 0015 is between providers and needs no connection to a site. Drafts: the text of each proposal prevails, and nothing here has a frozen address. Both starter kits implement 0008, 0014, 0016 and 0019, and the provider kit has 0015 as `experimental.people`, without screens; all of them are off by default. [examples/mandates](https://github.com/alanlapid/xagentconnect/blob/main/examples/mandates/README.md) plays one kit against the other for 0014 and 0016, and [data.test.mjs](https://github.com/alanlapid/xagentconnect/blob/main/site-kit/test/data.test.mjs) for 0008. To try mandates yourself, follow the [guide](https://github.com/alanlapid/xagentconnect/blob/main/docs/mandates-guide.md). The files of 0017, changing provider, are in [drafts/later](../later/README.md): whether it becomes part of 0.3 is decided after the comments. Version 0.2 and its files are in [drafts/v0.2](../v0.2/README.md).

To run vectors against your own code, in any language, use `conformance/module-vectors.mjs`. The [checker](https://github.com/alanlapid/xagentconnect/blob/main/conformance/README.md#the-drafts-of-03) tries a running provider or site.

| Proposal | Schemas | Vectors |
|---|---|---|
| [0008](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md), the data for one task | `schemas/data-*` | `vectors/data-cases.json` |
| [0014](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md), delegated approvers | `schemas/delegat*` | `vectors/delegation-cases.json` |
| [0019](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md), small teams: it changes one number of 0014 | `schemas/team-client-members` | `vectors/team-cases.json` |
| [0015](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md), people | `schemas/people-*`, `schemas/contacts-export` | `vectors/people-cases.json`, explained in [`vectors/`](vectors/README.md) |
| [0016](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md), mandates | `schemas/mandate*`, `schemas/provider-members`, and the others that are not named above | `vectors/mandate-cases.json`, `vectors/version-cases.json` |

## The vectors

`version-cases.json` says which module works on a connection of which version, for an implementation that speaks 0.3 (0016, 4). In it, `kind` is `module`, and `works` is the answer. The cases of 0.2 for an unknown version are in [v0.2](../v0.2/vectors/README.md).

`data-cases.json` has three kinds, and `accepted` is the answer to each. `request`: may a site ask for this (0008, 4)? `authorization_details` is what it pushed, already parsed. `value`: is this a value of that item (0008, 4)? `answer`: does the site that sent `request` take this from the token response (0008, 6 and 7)? It takes all of it or nothing.

The files of 0014, 0016 and 0019 have one form: plain inputs and expected results. The keys were made for these files, and no private key is in them. `given` holds for every case. `of` is the number of the case in the list of the proposal (section 14 of 0016, section 12 of 0014 and of 0019). Times are in seconds.

| `kind` | The question | `expected` |
|---|---|---|
| `mandate`, `delegation` | may this text be one (0016, 6 and 6.1; 0014, 5.1)? `statement` is the exact text. The form alone: no signature, clock or connection | `accepted` |
| `created` | what does the site answer when it is told of one (0016, 6.4; 0014, 5.4)? The event token has passed 0003, 5 | `answer`: `202` or `400` |
| `call` | what does the site answer to the call (0016, 8.2; 0014, 7.2)? The call token has passed v0.1, 8.3, except for what the case is about | `answer`, `check` and, in 0016, `takes_unit` |

Everywhere:

- `connection_version` is that of the connection.
- `served_tools` and `exit_tools`, where they are there, take the place of those of `given.site`. `exit_tools` is that of the rules file in force.
- `keys` of `given` are the signing keys that each side publishes.

`team-cases.json` has two things more. `agent_delegates_max` is what the site publishes, and is not there if it publishes nothing. In the kind `most`, the question is how many delegations a provider may count on at that site, and `most` is the answer.

In a `created`, `event` is the value inside `events`. `state` is what the site has kept: whether it recorded this one already (`known`), whether it `ended` here, whether the person refused all of them (`refuses_all`), how many `others` of this connection have not ended, whether there is `room` to keep an end, and the RFC 7638 thumbprints of the keys of the others (`other_keys`).

In a `call`:

- `call` has the `typ`, the `approval_id` and the `act`, if any, of the token, and the `params` of the body without the members of MCP.
- `state` is what the site has kept: whether it was told of the mandate or delegation (`known`), whether it `ended`, and the `record` of this `approval_id`, or `null`. A record has the hashes of the two statements that made it. `can_sign` says whether the key for receipts is at hand. In 0016 there are also the `iat` of each of the `units` and the `last_seq` that took one.
- `answer` is `runs`, `stored` (the stored answer), `401`, `403`, `503`, `approval_conflict`, or a value of `mandate-refused` or `delegation-refused`. The site has no rules of its own in these cases.
- `check` is the number of the check in the table of the proposal that gave the answer, `null` for `runs`. **It is there to find a fault in a reader. On the wire every `403` is the same.**

## People (0015)

Two people whose agents are run by different providers write to each other, provider to provider, on A2A 1.0 transport. What each `kind` of its vectors asks is in [`vectors/`](vectors/README.md).

| Schema | What it is | Section |
|---|---|---|
| [people-host](schemas/people-host.schema.json) | `/.well-known/agent-client/people.json` | 4 |
| [people-provider-members](schemas/people-provider-members.schema.json) | `agent_people_card_url` in the provider metadata | 4 |
| [people-card](schemas/people-card.schema.json) | the A2A Agent Card of the people inbox | 4 |
| [people-inbox](schemas/people-inbox.schema.json) | the proof of the people inbox, decoded | 4 |
| [people-token](schemas/people-token.schema.json) | the token of a request, decoded | 6.1 |
| [people-request](schemas/people-request.schema.json) | the body, for the six kinds | 6.2 |
| [people-answer](schemas/people-answer.schema.json) | the answer with status 200 | 6.3, 12 |
| [contacts-export](schemas/contacts-export.schema.json) | the payload of the signed file with the contacts and blocks of somebody who changes provider | 9 |

```sh
node --test conformance/test/people.test.mjs
```
