# xAgentConnect v0.2, candidate draft

**Status: a candidate, not a version.** This is a draft of 28 December 2026 that puts in one text what version 0.2 would be. It is not final, nobody has decided on it, and it can change without notice. The comments on its proposals are open until 9, 10 or 11 January 2027, as each one says, under [GOVERNANCE.md](../GOVERNANCE.md). While they are, **the text of each proposal prevails over this one**, and the text of [v0.1](xagentconnect-v0.1.md) prevails over Part 1. It has no address of a version (2.1) and is not listed as one.

**There is no independent implementation of 0.2.** What exists, two starter kits and a site reference, is by the author of this text. The [table of cases](../drafts/v0.2/COVERAGE.md) says what is tested, where, and what is not. It has had no legal review and no external security audit.

**Licence:** text under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode); examples, JSON Schemas and code under Apache-2.0. CC BY 4.0 licenses no patent or trademark rights.

This file is made by `node spec/candidate.mjs` from v0.1, the proposals, `spec/candidate-preface.md` and `spec/candidate-clarifications.md`. Change those, not this.

## What 0.2 is

**v0.1, every rule of it, plus optional modules, and two rules for whoever announces 0.2: one about addresses** (0013.6) **and one about the schemas of actions** (0013.9). A connection of 0.2 in which neither side has a module on behaves as one of v0.1.

- **Part 1** is v0.1, byte for byte. Nothing in it is changed.
- **Part 2** has the modules. Each one is the normative part of a proposal, word for word, with its sections numbered after it: `0009.4` is section 4 of proposal 0009. What a proposal says about its reasons, its alternatives and its open questions is left out and stays in the proposal.
- **[Part 3](#part-3)** has clarifications to v0.1, for whoever implements it, with or without 0.2. They restate what v0.1 requires, or recommend. They add no obligation, and nothing that conforms to v0.1 stops conforming.

**How to read the numbers.** "v0.1, 7.2" is section 7.2 of Part 1. In a module, a number alone is a section of that module: in module 0009, "section 5" is `0009.5`. Module 0001 is the exception, as its proposal says: there a number alone is a section of Part 1. "Proposal 0009" and "0009, section 3" name the module of that number, if it is in the list below.

**What prevails.** Capitalised key words of a module apply only to whoever adopts that module (0013.6 and 0013.9 apply to whoever announces 0.2). Where Part 3 and Part 1 differ, Part 1 prevails. Where a module and Part 1 differ, Part 1 prevails, except for the rule that the module relaxes, on a connection made under 0.2, as the next two tables say.

**Unknown members.** The rule of v0.1, 2.1, to ignore them, stays for everything that v0.1 defines. An object that a module defines as closed follows its module: there a member that the module does not name makes it one that is refused or does not verify. Such are, among others, the notice of a hold, a decision and the file of a case (0010).

## The closed list of modules

| Module | What it adds | Needs a connection of 0.2? |
|---|---|---|
| [0013](#module-0013) | What 0.2 is, how it is announced, that an address is given out once, and which schemas of actions every provider takes | it is 0.2 |
| [0001](#module-0001) | The owner's passkey signs the call for the site | no |
| [0002](#module-0002) | Standing permissions to reply | **yes** |
| [0003](#module-0003) | The site acknowledges the end of a connection | no |
| [0004](#module-0004) | The site signs what it ran | no |
| [0005](#module-0005) | An agent of the owner asks for a proposal | **yes** |
| [0007](#module-0007) | A site starts something, from its playbook | **yes** |
| [0009](#module-0009) | The provider rings the site, and one address for events | **yes**, for the bell |
| [0010](#module-0010) | Published rules, holds and appeals | no |
| [0011](#module-0011) | The site signs its messages | for the duty to sign, yes |
| [0012](#module-0012) | A public file that leads to the button | no |

**The list is closed.** Not in 0.2: [0006](../proposals/0006-owner-approved-payments.md) (payments), [0008](../proposals/0008-data-for-one-task.md) (data for one task), and anything else. A module that is not here needs a later version or a proposal of its own.

## What the modules change in Part 1

Only on a connection made under 0.2, between two sides that both have the module. The one row that says so needs it only at the provider:

| Rule of v0.1 | Module | The exception |
|---|---|---|
| 1 and 7.2: no reply without the owner's tap on that reply | 0002 | a reply under a standing permission that the owner signed. Replies that need fresh user verification stay without exception |
| 7.2: how often a site may ask | 0009 | one `GetTask` for a Task after a ring for it, and no more than one every 2 seconds |
| 8.2, rule 7: only the owner's instruction starts a proposal | 0005 | a request of an agent of the owner under a start permission |
| 8.2, rule 7 | 0007 | an action that the site proposed under a move that the owner turned on. Never from the result of a tool (8.4) |
| 7.1 and 7.4: a well-formed message is accepted | 0007, 0011 | `-32602` for a move that is malformed, for a wrong proof of a message, and for a move without a proof where both sides list `message-1` |
| 7.1: a repeated `messageId` is the same message, and gets the same Task | 0011 | `-32602` for another content under a `messageId` that was used, in every message, **with a proof or without one**. It needs the module only at the provider. The same content gets the same Task, as before |

**The owner still approves each action.** No module lets an agent, a model or a site approve one.

These add something and relax nothing, on any connection: the proof of an approval (0001), the notice that a connection ended, which 6.5 of v0.1 does not have (0003), receipts (0004), rules and holds (0010), and the file of 0012. A hold of the new connections of a whole provider (0010.5.3) is only for a site without the Connect Agent button: with it, any conforming provider can complete a connection (v0.1, 12.2 and A.4).

## What a side builds

Nothing is obligatory but v0.1. Whoever announces `0.2` also accepts 0013.3 (it goes on announcing `0.1`), 0013.4 (the ID token names the version, and the site compares it), 0013.6 (an address is given out once) and 0013.9 (the schemas of actions that every provider takes). Then, for each module that it adopts, its sections, its schema and its cases.

| Module | Schemas ([drafts/v0.2/schemas](../drafts/v0.2/schemas)) | Vectors ([drafts/v0.2/vectors](../drafts/v0.2/vectors/README.md)) |
|---|---|---|
| 0013 | `id-token-members`, `provider-members`, `client-members` | `version-cases` |
| 0001 | `approval-statement`, `approval-proof`, `call-members` | none |
| 0002 | `standing-permission`, `standing-permission-terminated`, `task-members` | `standing-cases` |
| 0003 | `revocation-notice`, `revocation-ack` | `revocation-cases` |
| 0004 | `execution-receipt`, `retired-keys`, `call-members` | `receipt-cases` |
| 0005 | `proposal-request` | `start-cases` |
| 0007 | `playbook`, `site-move`, `lent-datum`, `task-members` | `playbook-cases` |
| 0009 | `task-updated` | `bell-cases` |
| 0010 | `field-rules`, `hold-notice`, `hold-decision`, `case-file`, `case-request`, `retired-keys`, `call-members` | `hold-cases`, `case-cases` |
| 0011 | `message-proof` | `message-proof-cases` |
| 0012 | `door` | `door-cases` |

The text prevails over a schema. [candidate.json](candidate.json) has the hash of this text and of every schema and vector that belongs to it, so that two people can know that they speak of the same candidate. **It fixes the bytes of a draft, not a version.**

## Identifiers that 0.2 adds

Beside those of v0.1, section 13. All are unregistered.

| Identifier | Where | Module |
|---|---|---|
| `agent_profile_version` | ID token claim (in v0.1 only a request parameter) | 0013 |
| `agent_approval_proofs_supported` | provider metadata | 0001 |
| `agent_approval_proof` | client metadata | 0001 |
| `agent_approval_key` | ID token claim | 0001 |
| `com.xagentconnect/approval-proof` | `_meta` of `tools/call` | 0001 |
| `urn:agent-handle:approval:1` | type of a statement | 0001 |
| `agent_standing_replies_supported` | provider metadata | 0002 |
| `agent_standing_replies` | client metadata | 0002 |
| `agent_standing_permission`, `agent_approval` | metadata of a Task and of an Artifact | 0002 |
| `urn:agent-handle:standing-permission:1`, `urn:agent-handle:authz:standing-reply:1` | types of a statement | 0002 |
| `urn:agent-handle:event:standing-permission-terminated` | event | 0002 |
| `agent_revocation_notices_supported` | provider metadata | 0003 |
| `agent_revocation_url` | client metadata | 0003 |
| `agent_connection` | ID token claim | 0003 |
| `urn:agent-handle:event:connection-revoked`, `agent-revocation-ack+jwt` | event, and type of its answer | 0003 |
| `agent_execution_receipts_supported` | provider metadata | 0004 |
| `agent_execution_receipts` | client metadata | 0004 |
| `agent_retired_keys_url` | client metadata (0004) and provider metadata (0010) | 0004, 0010 |
| `com.xagentconnect/receipt-request`, `com.xagentconnect/receipt`, `agent-receipt+jwt` | `_meta` of `tools/call` and of its result, and type of a token | 0004 |
| `agent-proposal-request+jwt` | type of a token, between an agent and its provider | 0005 |
| `agent_playbook_versions_supported`, `agent_playbook_single_option_supported` | provider metadata | 0007 |
| `agent_playbook_url` | client metadata | 0007 |
| `agent_move`, `agent_move_state`, `agent_lent_datum` | metadata of a message, a Task and an Artifact | 0007 |
| `agent_bell_supported` | provider metadata | 0009 |
| `agent_events_url`, `agent_events_accepted` | client metadata | 0009, 0002, 0003 |
| `urn:agent-handle:event:task-updated` | event | 0009 |
| `agent_contact`, `agent_decisions_url` | provider metadata | 0010 |
| `agent_rules_url` | client metadata | 0010 |
| `com.xagentconnect/holds`, `com.xagentconnect/hold`, `com.xagentconnect/hold-decisions`, `com.xagentconnect/nonce` | `_meta` of `tools/list`, of a result and of `tools/call` | 0010 |
| `agent-hold+jwt`, `agent-hold-delegated+jwt`, `agent-hold-decision+jwt`, `agent-case-file+jwt`, `agent-case-request+jwt` | types of tokens | 0010 |
| `agent_message_proofs_supported` | provider metadata | 0011 |
| `agent_message_proofs` | client metadata | 0011 |
| `agent_message_proof`, `agent-message+jwt` | metadata of a message, and type of a token | 0011 |
| `xagentconnect.com/door` | extension of the Personal Agent Protocol | 0012 |

## What is still open

Whoever reviews this can start here. This text solves none of it.

1. **The comments.** Each proposal can still change, and this text with it.
2. **Errors at the one address for events.** For a ring, 0009.4 asks for one answer to every fault, so that a stranger does not learn which connections exist. For the notice of 0003, at the same address, 0003.5 points to RFC 8935, which has several codes, and the site reference gives them: `access_denied` tells a connection that does not exist from a bad signature. One answer for all events would close it.
3. **`authority_checked_at`.** 0010.8.1 lets the claims of a call have it. It belongs to 0006, which is not in 0.2. A reader of 0.2 can meet it only from a provider that also has that draft.
4. **A hold and a change of provider.** 0010.5 has one exception since 29 December 2026: a hold goes on against the new connection at a site that takes the statement of proposal 0017. That proposal is a draft for a later version and is not in 0.2. A site of 0.2 alone takes no statement, and for it no hold follows the person to another connection, as before. A provider of 0.2 can meet such a notice only from a site that also has that draft.
5. **The names of the six answers of 0002.7, step 5.** The text gives their meaning and no names, because they stay inside a provider. The vectors have names of their own.
6. **What v0.1 leaves open.** Two implementations written from the text of v0.1 alone, a mailbox operator and a website, both by the author of this text, found places where two correct implementations could fail to understand each other. Part 1 has them as they were, because a change to v0.1 is not made here. [Part 3](#part-3) has the ones that could break interoperability, and not every open point. Most of it is a recommendation, so a side cannot count on the other following it: whether 0.2 should require it is open.
7. **Other people.** 0.2 cannot be final on the word of one author: it needs a provider and a site written by somebody else.
