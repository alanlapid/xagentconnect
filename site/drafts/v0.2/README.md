# The modules of v0.2: the site's side

Running code for ten proposals and one claim of another, with schemas and vectors. They are optional and not part of [v0.1](https://xagentconnect.com/developers/specification.md).

**[Version 0.2](https://xagentconnect.com/spec/0.2/spec.md) is final**, with its own [schemas](https://github.com/alanlapid/xagentconnect/blob/main/schemas-0.2) and [vectors](../../conformance/vectors/0.2/README.md): use those. This folder is where it was a draft. Its copies of both stay, because the programs and tests of this repository read them and links lead here, and `npm test` fails if they differ from the final ones in more than their address and the word “draft”.

**Version 0.2 is v0.1 plus optional modules, one for each proposal, and two rules that are not optional:** a provider that announces 0.2 gives each address out once (0013, section 6) and takes every action whose schema is in the common set (0013, section 9). [Proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md) is its text: which modules there are, which of them need a connection of 0.2, how to announce it and in which order to deploy. A side that has such a module on announces `0.1` and `0.2`, the site takes the highest version both speak, and the version belongs to the connection (v0.1, 2.1). What relaxes a rule of v0.1 works only on a connection made under 0.2: [0002](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0002-standing-permissions.md), [0005](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0005-agent-started-proposals.md), 0007 and 0009. A person who connected before has to connect that site again. 0001, 0003, 0004, 0010 and 0012 relax none, and work on both.

| Proposal | What it adds | Turned on in the starter kit with |
|---|---|---|
| [0001](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0001-verifiable-owner-approval.md) | The owner's passkey for this site signs the exact call, and the site checks it | `experimental.approvalProofs` |
| [0002](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0002-standing-permissions.md) | The owner signs a few fixed answers for one site, and they go out without a tap while a run that the owner started lasts | `standing`, in the provider kit |
| [0003](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0003-revocation-acknowledgement.md) | The site is told that a connection ended, and answers what it stopped | `experimental.revocationNotices` |
| [0004](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0004-execution-receipts.md) | The site signs what it ran and for whom | `experimental.receipts` |
| [0005](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0005-agent-started-proposals.md) | An agent of the owner asks for an action with closed values, and so do its helpers. The owner approves each one. The site sees nothing new | `starts`, in the provider kit |
| [0006](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0006-owner-approved-payments.md), section 4 only | The provider states how old its check of the grant is | `experimental.checkTime` |
| [0007](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md) | A site publishes a playbook of what it may start: inform, ask for one datum, propose one, 2 or 3 of its actions, withdraw. The owner turns each one on, and decides on each | `experimental.playbook` |
| [0009](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0009-doorbell.md) | The provider rings the site when a Task has something new to read. And one address, `agent_events_url`, for the events of 0002, 0003 and 0009 | `experimental.bell` |
| [0010](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0010-field-rules-and-holds.md) | A site publishes its rules, and holds a part of a connection with a signed reason, an end and an appeal | `experimental.field` |
| [0011](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0011-signed-site-messages.md) | A site signs what it writes. Required for a move only if both sides list it | `experimental.messageProofs` |
| [0012](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0012-door-without-button.md) | A public file, `/.well-known/agent-client/door.json`, leads a person's agent to the page with the button | `experimental.door`, in the website kit |

`site.mjs` is the site's side of 0001, 0003, 0004 and 0006, in one file, to read and to test your provider against. **It is not production-safe**: its state is in memory. Its comments mark each step that needs one database transaction. It starts after the checks of a call token (v0.1, 8.3), which it does not repeat.

The drafts for 0.3 are in [drafts/v0.3](../v0.3/README.md).

**0007, 0009, 0010 and 0011 are not in `site.mjs`.** Their site side is, in the repository and in the kit download, in the [site starter kit](https://github.com/alanlapid/xagentconnect/blob/main/site-kit/README.md#a-playbook-proposal-0007). On the wire, all optional:

| Where | Member | Schema |
|---|---|---|
| Client metadata | `agent_playbook_url`, the address of the playbook on the site's origin | [playbook](schemas/playbook.schema.json) |
| Provider metadata | `agent_playbook_versions_supported: ["1"]` | |
| Provider metadata | `agent_playbook_single_option_supported: true`: it takes a proposal with one option, answered yes or no | [provider-members](schemas/provider-members.schema.json) |
| `params.message.metadata` of `SendMessage` | `agent_move` | [site-move](schemas/site-move.schema.json) |
| `metadata` of the Task | `agent_move_state: "received"`, the same whatever the owner allows or decides | |
| Client metadata | `agent_rules_url`, the rules file (0010); `agent_message_proofs: ["message-1"]`, a promise to sign every move (0011) | [field-rules](schemas/field-rules.schema.json) |
| Provider metadata | `agent_contact`, `agent_decisions_url` and `agent_retired_keys_url` (0010); `agent_message_proofs_supported: ["message-1"]` (0011) | [retired-keys](schemas/retired-keys.schema.json) |
| `_meta` of `tools/call`: `com.xagentconnect/nonce` | a random value for each approval, so that the hash of a call does not let anybody guess its arguments (0010, 5.2). A site that does not know it ignores it | |
| `POST` to the `appeal_url` of the rules file and to `agent_decisions_url`, `application/jwt` | the decision of an arbiter (0010, 7.2) | [hold-decision](schemas/hold-decision.schema.json) |
| A file that a side gives to the arbiter | `agent-case-file+jwt` (0010, 8.1) | [case-file](schemas/case-file.schema.json) |
| `POST` to the `files_url` of the arbiter, `application/jwt` | that file, if the arbiter publishes the address (0010, 8.3) | [case-file](schemas/case-file.schema.json) |
| `POST` to the `appeal_url` of the rules file, `application/jwt` | `agent-case-request+jwt`: the arbiter asks the site for its file (0010, 8.3) | [case-request](schemas/case-request.schema.json) |
| `_meta` of `tools/list` and of a result | `com.xagentconnect/holds`, `com.xagentconnect/hold-decisions`; `com.xagentconnect/hold` | [hold-notice](schemas/hold-notice.schema.json), [hold-decision](schemas/hold-decision.schema.json) |
| `params.message.metadata` of `SendMessage` | `agent_message_proof` | [message-proof](schemas/message-proof.schema.json) |
| `metadata` of an Artifact | `agent_lent_datum`, only if the owner lent something | [lent-datum](schemas/lent-datum.schema.json) |

A ready playbook for reservations: [`site-kit/playbooks/reservations.json`](https://github.com/alanlapid/xagentconnect/blob/main/site-kit/playbooks/reservations.json).

The checker reads a published playbook (checks `0007/…`) and the address for events (`0009/…`): the documents only. With `--connect` it also checks that a connection of 0.1 does not apply 0007; `--profile-version 0.2` makes the connection under it.

`schemas/` holds the shape of each new object, and [`vectors/`](vectors/README.md) holds cases to run your own code against. Beside the objects there is one schema for what each module adds to something of v0.1: [client metadata](schemas/client-members.schema.json), [provider metadata](schemas/provider-members.schema.json), [ID token](schemas/id-token-members.schema.json), [Task and Artifact](schemas/task-members.schema.json) and [`_meta` of a call](schemas/call-members.schema.json).

**One text, and what is tested.** [The text of 0.2](https://xagentconnect.com/spec/0.2/spec.md) has v0.1 unchanged, the modules of the closed list, and clarifications to v0.1 that add no obligation, in one file. [COVERAGE.md](COVERAGE.md) says for each case of each module where it is tested, and which ones are not.

**Say it accurately.** "Signed with the passkey registered for this connection" is right. The signature does not prove that the owner saw or read the text, and a receipt or an acknowledgement is the site's own statement.

## Test it

```sh
node --test provider-kit/test/drafts.test.mjs
node --test site-kit/test/playbook.test.mjs   # 0007, 0009 and the two versions
node --test site-kit/test/field.test.mjs site-kit/test/message-proof.test.mjs   # 0010 and 0011
node --test site-kit/test/robust.test.mjs     # the two kits with somebody hostile, slow or mistaken on one side
node --test site-kit/test/case.test.mjs examples/fair-field/test/case.test.mjs   # 0010: the case, the arbiter and its decision
node --test site-kit/test/holds-review.test.mjs   # 0010 and 0011 against a site that lies
node --test provider-kit/test/starts.test.mjs provider-kit/test/starts-review.test.mjs   # 0005
node --test provider-kit/test/addresses.test.mjs   # 0013: addresses given out once, the export and the end of an operator
node --test site-kit/test/together.test.mjs   # 0005, 0010 and 0013 at the same time
node --test conformance/test/versions.test.mjs
node --test conformance/test/draft-vectors.test.mjs   # 0010, 0011 and 0012
node --test conformance/test/module-vectors.test.mjs   # the vectors of 0002, 0003, 0007, 0009 and 0013
node --test conformance/test/version-0.2.test.mjs   # the text of 0.2, its files, and the table of cases
PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node provider-kit/test/drafts-browser.mjs   # optional, real Chrome
```
