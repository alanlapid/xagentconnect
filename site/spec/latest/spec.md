# xAgentConnect v0.2

**Status:** v0.2, final, 2026-12-31. It does not change any more (v0.1, 2.1): a change to its requirements, schemas or identifiers gets a new number, and a correction that changes none of them is listed beside the text.

**Decided before the comments closed.** The initiator decided it, as [GOVERNANCE.md](https://github.com/alanlapid/xagentconnect/blob/main/GOVERNANCE.md) allows, and the [decision](https://github.com/alanlapid/xagentconnect/blob/main/proposals/decision-0.2.md) has the reasons. The comments on its proposals stay open until 9, 10 or 11 January 2027, as each one says, and one can reopen the decision. If that changes a rule, the change comes out as a version with another number, and the decision says so. This text stays as it is.

**There are not yet two independent implementations of 0.2.** What exists, two starter kits, a site reference and twoyoo as a provider, is by the author of this text. The [table of cases](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/COVERAGE.md) says what is tested, where, and what is not. It has had no legal review and no external security audit.

**Licence:** text under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode); examples, JSON Schemas and code under Apache-2.0. CC BY 4.0 licenses no patent or trademark rights.

**Part 1 is a copy.** It is the text of v0.1 of 26 December 2026, whose own status line says that it is open for review. That line is about v0.1 at its own address. Here the copy is part of 0.2 and is fixed with it: a later correction of v0.1 does not change 0.2.

## What 0.2 is

**v0.1, every rule of it, plus optional modules, and two rules for whoever announces 0.2: one about addresses** (0013.6) **and one about the schemas of actions** (0013.9). A connection of 0.2 in which neither side has a module on behaves as one of v0.1.

- **Part 1** is v0.1, byte for byte. Nothing in it is changed.
- **Part 2** has the modules. Each one is the normative part of a proposal, word for word but for one paragraph and part of another of 0003, one of 0010 and one of 0013, which are only about a later version and stay in the proposals, with its sections numbered after it: `0009.4` is section 4 of proposal 0009. What a proposal says about its reasons, its alternatives and its open questions is left out and stays in the proposal.
- **[Part 3](#part-3)** has clarifications to v0.1, for whoever implements it, with or without 0.2. They restate what v0.1 requires, or recommend. They add no obligation, and nothing that conforms to v0.1 stops conforming.

**How to read the numbers.** "v0.1, 7.2" is section 7.2 of Part 1. In a module, a number alone is a section of that module: in module 0009, "section 5" is `0009.5`. Module 0001 is the exception, as its proposal says: there a number alone is a section of Part 1. "Proposal 0009" and "0009, section 3" name the module of that number, if it is in the list below.

**What prevails.** Capitalised key words of a module apply only to whoever adopts that module (0013.6 and 0013.9 apply to whoever announces 0.2). "Proposal" in a module means that module. Where Part 3 and Part 1 differ, Part 1 prevails. Where a module and Part 1 differ, Part 1 prevails, except for the rule that the module relaxes, on a connection made under 0.2, as the next two tables say.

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

**The list is closed.** Not in 0.2: [0006](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0006-owner-approved-payments.md) (payments), [0008](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md) (data for one task), and anything else. A module that is not here needs a later version or a proposal of its own.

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

| Module | [Schemas](https://xagentconnect.com/schemas/0.2/index.json) | [Vectors](https://github.com/alanlapid/xagentconnect/blob/main/conformance/vectors/0.2/README.md) |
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

The schemas of Part 1 are there too, under the same names as in v0.1 and with the number 0.2 in their address. The text prevails over a schema, and both over a vector. [versions.json](https://github.com/alanlapid/xagentconnect/blob/main/spec/versions.json) has one digest of this text, its schemas and its vectors, so that two people can know that they speak of the same version.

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

Whoever reviews this can start here. This text solves none of it. What needs a new rule is for a later version.

1. **The comments.** They are open until 9, 10 or 11 January 2027. This text does not change with them: see the top of it.
2. **Errors at the one address for events.** For a ring, 0009.4 asks for one answer to every fault, so that a stranger does not learn which connections exist. For the notice of 0003, at the same address, 0003.5 points to RFC 8935, which has several codes, and the site reference gives them: `access_denied` tells a connection that does not exist from a bad signature. One answer for all events would close it.
3. **`authority_checked_at`.** 0010.8.1 lets the claims of a call have it. It belongs to 0006, which is not in 0.2. A reader of 0.2 can meet it only from a provider that also has that draft.
4. **A hold and a change of provider.** In 0.2 no hold follows the person to a connection with another provider or another (`iss`, `sub`); after connecting again with the same pair it goes on (0010.5). [Proposal 0017](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md), a draft for 0.3, asks for one exception: a site that takes the old provider's statement about the change keeps the hold against the new connection. Proposal 0010 has had that exception since 29 December 2026, and this text leaves it out, because it rests on a draft. So a site that carries a hold along departs from 0.2 there, and a provider of 0.2 need not expect such a notice. Whether a later version takes the exception is decided with 0017.
5. **The names of the six answers of 0002.7, step 5.** The text gives their meaning and no names, because they stay inside a provider. The vectors have names of their own.
6. **What v0.1 leaves open.** Two implementations written from the text of v0.1 alone, a mailbox operator and a website, both by the author of this text, found places where two correct implementations could fail to understand each other. Part 1 has them as they were, because a change to v0.1 is not made here. [Part 3](#part-3) has the ones that could break interoperability, and not every open point. Most of it is a recommendation, so a side cannot count on the other following it: whether 0.2 should require it is open.
7. **Other people.** A provider and a site written by somebody else are still missing. The draft of this text said that 0.2 could not be final without them. The [decision](https://github.com/alanlapid/xagentconnect/blob/main/proposals/decision-0.2.md) says why it is, and what that means for whoever adopts it.
8. **Amounts of money and times with a zone, for 0.3.** An action has no type for either (0013.9). A test with an invented telephone company showed what that costs: a price that is only inside an identifier, such as `L_unlimited_25EUR_month`, and a time slot shown without its zone, because the zone was in a `title` that no provider has to show. 0.2 adds neither. Until there is one, a site can put the meaning in the value itself, which the provider has to show (v0.1, 8.2, rule 2): for example, a time with its offset, such as `2027-01-12T09:00+01:00`, and a price in an argument of its own with its currency. This does not make an action that moves money one that a site may count on: see [C.24](#part-3).
9. **Edges of the common set of schemas (0013.9).** An operator written again from the last draft alone, by the author of this text, took all the actions that it had dropped before, and got 58 of the 59 published cases right the first time. What it found is not settled here:
    - A provider may ask each part that describes the same nested object to declare all its members, and inside a `oneOf` the last point of "What undeclared means" and the published case 0013-117 are strict about it. A reader of the first point alone gets that case wrong.
    - Past 4,000 elements in all the patterns of a list, the text does not say which action is dropped, so two providers can offer different ones. A site that stays under 4,000 does not meet this.
    - The text does not say how much of a list of actions a provider has to be willing to read, nor how deep the arguments may be nested.
    - It is not said whether `$defs` counts as a level, in which unit the 16 KB and the characters of a pattern are measured, or what a common keyword with a value of the wrong kind does to an action.

    A site avoids all four by staying well inside the limits and by describing each nested object in one place.
10. **A lost call in the file of a case.** When the answer to a call is lost, the provider does not know whether it ran. The file for the arbiter (0010.8.1) lists that call by its kind, its identifier and its hash, and its closed form has no member that says that the outcome is unknown. So an arbiter cannot tell it from any other call by the file.

---

<a id="part-1"></a>

**Part 1. Version 0.1, unchanged.** From the next line to the mark of Part 2, this is the file of v0.1.

<!-- v0.1 begins -->
# xAgentConnect v0.1

The name is "xAgentConnect"; the text below says "this profile", and no identifier on the wire contains it.

**Status:** v0.1, open for review, 2026-12-24. It is a draft: comments can still change it, and 2.2 lists every change with its date. Once it is final it stays as it is (2.1). Interoperability testing between independent implementations is still ahead.

**Licence:** text under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode); examples, JSON Schemas and code under Apache-2.0. CC BY 4.0 licenses no patent or trademark rights.

## 1. Introduction

xAgentConnect is an open protocol built on proven web standards. It lets any website connect to a person's AI agent, hosted by any conforming provider, starting from the person's handle. A connected site can:

1. write to the agent and read the replies the owner authorized; and
2. offer actions that the agent may only **propose**. The owner approves each one; sensitive ones need fresh user verification (8.2.1).

It fixes the options of the standards below, so that a site and a provider that have never met can interoperate. It adds only the identifiers listed in [section 13](#13-identifiers-defined-by-this-profile).

| Need | Standard reused |
|---|---|
| Handle to provider | WebFinger ([RFC 7033]), [OpenID Connect Discovery 1.0] |
| Site identity without pre-registration | OAuth Client ID Metadata Documents ([CIMD], draft-03) |
| Grant | OAuth 2.0 code flow, OpenID Connect, PKCE, [RFC 7523] as updated by [RFC 10070], [RFC 8707], [RFC 9207], [RFC 9700], [RFC 9728] |
| Writing to the agent | [A2A 1.0] |
| Actions | Model Context Protocol ([MCP 2026-07-28]) |
| Signed action calls | JWT ([RFC 7519]) |
| Revocation | [RFC 7009] |

**Out of scope for v0.1:** automatic replies, relays, agents without a public HTTPS provider, QR pairing, payments, push of replies or outcomes to sites, standing approval of actions, agent-to-agent delegation, registries. (The QR code that a browser shows to use a passkey held on a phone is part of WebAuthn, not pairing, and works at any provider that uses passkeys.)

### 1.1 Related work

- **[Personal Agent Protocol] (PAP, also "Poppy")** is complementary. In PAP the personal agent initiates: it discovers a company from the company's website and acts there for its user. In this profile the site initiates: it is given a person's handle and reaches that person's agent. In PAP 1.0 and its extensions, no way was found for a company to locate a personal agent by handle. PAP may add related features. One provider can implement both.
- **[AgentConnect]** is the SDK and reference implementation of the Agent Network Protocol (ANP), for identity and messaging between agents, including its own handle resolution. It is a **different project**. This profile is not affiliated with it, does not use it and is not wire compatible with it. Nor is it related to AGNTCY's Agent Connect Protocol.
- **[A2A WebFinger]** (draft-zhao-a2a-webfinger-00, an individual Internet-Draft) resolves an `acct:` address to an Agent Card with the registered relation `self` and a media type. It covers that lookup and leaves permission to other layers. This profile makes the same kind of lookup and adds what follows it: which provider answers for the person, how the person consents, and what may then be sent and run. The two can share one WebFinger response, because a site ignores links it does not know (2.1). They differ in one detail: that draft treats the local part as case-sensitive, and 3.2 lower-cases it.
- **[AID]** (Agent Identity and Discovery, draft-nemethi-dawn-aid-00, also an individual Internet-Draft) starts from a domain: a DNS TXT record at `_agent.` names an endpoint, its protocol and optionally a key. It answers where a domain's agent is. This profile starts from a person's handle, which can be one of many in a domain, and goes on to that person's consent. A domain can publish both.
- **IndieAuth** is prior art for starting from a user-owned address and identifying clients by URL.

## 2. Conventions and terminology

For implementers, this text is a **profile of existing standards**: it selects their options, restricts them where interoperability or safety needs it, and adds the identifiers of [section 13](#13-identifiers-defined-by-this-profile). "This profile" means this specification.

The key words MUST, MUST NOT, REQUIRED, SHALL, SHALL NOT, SHOULD, SHOULD NOT, RECOMMENDED, NOT RECOMMENDED, MAY and OPTIONAL are to be interpreted as described in BCP 14 ([RFC 2119], [RFC 8174]) when, and only when, they appear in all capitals.

| Term | Meaning |
|---|---|
| **Owner** | The person whose agent it is. |
| **Provider** | The service hosting the agent. It is the OAuth/OpenID authorization server and operates the agent inbox. |
| **Site** | A web application, with a server side, that connects to an owner's agent. It is the OAuth client and, for actions, an MCP server. |
| **Handle** | The address that names an owner's agent. |
| **Agent inbox** | The provider's A2A endpoint for an owner's agent. |
| **Grant** | One owner's authorization of one site, with a set of scopes. |
| **Action** | An MCP tool offered by a site. |
| **Proposal** | A specific tool call with specific arguments, held by the provider until the owner decides. |
| **Approval** | The owner's decision, made at the provider, to execute one proposal. |
| **Fresh user verification** | Phishing-resistant authentication in which the authenticator verifies the user, performed for this one decision: for example a [WebAuthn] assertion requested with user verification `required`, where the provider checks the challenge and the UV flag. Its challenge MUST expire no later than 5 minutes after it is issued. |
| **Sensitive action** | A decision classed as sensitive under 8.2.1. |

### 2.1 Versions and unknown members

- A version is written `major.minor` and compared number by number, so 0.10 is higher than 0.9. **A final version is immutable.** A version is a draft until its status line says that it is final. A change to its requirements, schemas or identifiers gets a new number. A correction that changes none of them is listed beside the text as an erratum.
- The text of this version stays at <https://xagentconnect.com/spec/0.1/index.html> (Markdown: <https://xagentconnect.com/spec/0.1/spec.md>) and its schemas at <https://xagentconnect.com/schemas/0.1/index.json>. Each later version gets the same addresses with its own number. The newest text is at <https://xagentconnect.com/spec/latest/index.html>.
- A receiver MUST ignore JSON members, request parameters, claims, header parameters and links that it does not understand, unless this text tells it to reject them. The exceptions are tool arguments (8.2 rule 6) and the JWS `crit` header parameter: a JWT or JWS with `crit` MUST be rejected, because this version defines no critical extension. A sender MUST NOT rely on an unknown member having an effect.
- A provider lists the versions it speaks in `agent_profile_versions_supported` (4.2). The site MUST choose the highest version that both speak and MUST send it as `agent_profile_version` in the authorization request (6.1). With no version in common it MUST NOT start the connection. A provider MUST answer `invalid_request` if the parameter is missing or names a version it does not list.
- The chosen version belongs to the grant and applies to its messages and calls. Moving to another one takes a new connection (6.5).

### 2.2 Changes to this draft

- **26 December 2026.** The challenge of a fresh user verification expires no later than 5 minutes after it is issued (1), because the text required a single-use challenge and set no lifetime for it. The starter kit already did this.
- **24 December 2026.** (a) `agent_actions_mcp_url` has no query and no fragment, because the signed `htu` does not cover them (5, 8.1). (b) A refused repeat after a request that may have reached the site is reported to the owner as "outcome unknown", never as refused (8.5). (c) Section 15 says that a first implementation passed the checker. Only a site that used a query there has to change its address; no message or call has a new form. The initiator made these corrections on the first day of the draft, and they are open to comment like the rest.
- **24 December 2026, retries and site keys.** (a) A side that cannot serve a request for the moment says so with `503` and `Retry-After`, and the caller waits accordingly (2.3, 6.4), because the text did not say how to tell a passing fault from a refusal. (b) A provider fetches a site's keys again once its copy is more than 1 hour old, so that a key a site removes stops working sooner; the limit of 24 hours stays (5). Apart from one rule, that a key gone from a freshly fetched set verifies nothing (5), these are recommendations: no message has a new form, and what passed the checker before still passes it. The initiator made these changes directly, and they are open to comment like the rest.

### 2.3 Temporary unavailability

- A provider or a site that cannot serve a request for the moment, for example during maintenance, under overload or while something it depends on is out of reach, SHOULD answer `503` with a `Retry-After` header ([RFC 9110], section 10.2.3). It SHOULD NOT answer with a status or an error code that says the request, the token or the client is at fault.
- **A `503` does not say that nothing was done.** It may come from a layer in front of the service after the request ran. Whether and how a request is repeated stays as this text says for that request (6.4, 7.4, 8.5), and `Retry-After` changes only when.
- A caller that repeats a request SHOULD NOT repeat it before the delay of `Retry-After` has passed, within the time limits of that request (6.4, 8.5). Without a header it can read, its own waits apply.
- A `5xx` answer is not a revocation: by itself it does not end or suspend a connection.

## 3. Handles

### 3.1 Forms

A handle has one of two forms, optionally typed with a leading `@`:

- **Host form:** `name.provider.example` (shown as `@name.provider.example`)
- **Address form:** `name@provider.example`

### 3.2 Normalization

A site MUST:

1. trim surrounding white space and remove one leading `@`;
2. lower-case the ASCII letters `A` to `Z`;
3. reject anything with more than one `@`, white space, or any of `/ \ ? # : % [ ]`, which excludes schemes, ports, paths, queries, fragments and IPv6 literals;
4. in the address form, require a local part matching `[a-z0-9._-]{1,64}`;
5. convert the domain with [UTS #46] ToASCII, non-transitional, with the flags `CheckHyphens` false, `CheckBidi` true, `CheckJoiners` true, `UseSTD3ASCIIRules` true and `VerifyDnsLength` true;
6. require at least two labels, each of 1 to 63 characters from `a` to `z`, `0` to `9` and `-`, neither starting nor ending with `-`, a last label that starts with a letter, no trailing dot and at most 253 characters in all. This also excludes IPv4 addresses in every notation.

The URL parser of browsers and many runtimes does step 5 with laxer flags (it lets `_` through, for example), so step 6 is needed after it. Normalizing a normalized handle changes nothing. Test vectors are in `conformance/vectors/handles.json`, in the kit.

The result is the **normalized handle**. Its **resource** and **host** follow the normalization of OpenID Connect Discovery:

| Normalized handle | WebFinger resource | WebFinger host |
|---|---|---|
| `alan.provider.example` | `https://alan.provider.example` | `alan.provider.example` |
| `alan@provider.example` | `acct:alan@provider.example` | `provider.example` |

The domain in the handle is the only authority for that handle. The two forms are different handles; a provider that issues both for a name MUST bind them to the same owner or issue only one. A site MUST show the handle exactly as connected, using A-labels for any domain that is not plain ASCII. An address-form handle is not a verified email address and MUST NOT be used to match an existing account.

### 3.3 Domains the provider does not own

Before binding a handle in a domain it does not own, a provider MUST verify that whoever controls the domain authorizes this account to use it, with a proof specific to the account (for example a DNS TXT record holding a value the provider issued to that account). That the domain already points to the provider is not proof. The provider MUST check the proof again at least every 30 days. If it has been removed or changed, the provider MUST stop serving the handle and treat it as given up (6.5).

## 4. Discovery

### 4.1 WebFinger

The site requests, over HTTPS:

```
GET https://{host}/.well-known/webfinger?resource={percent-encoded resource}
```

The provider MUST return a JRD containing both links:

```json
{
  "subject": "acct:alan@provider.example",
  "links": [
    { "rel": "http://openid.net/specs/connect/1.0/issuer",
      "href": "https://provider.example" },
    { "rel": "urn:agent-handle:rel:agent-card",
      "href": "https://provider.example/agents/alan/agent-card.json" }
  ]
}
```

The `subject` MUST equal the requested resource (for a host-form handle, `"subject": "https://alan.provider.example"`), and there MUST be exactly one agent-card link and exactly one issuer; a site MUST reject the response otherwise. As RFC 7033 requires, the server MUST send `Access-Control-Allow-Origin` (`*` is recommended). A site MUST NOT follow a redirect to a different host, and SHOULD follow at most 3, all HTTPS. This is narrower than RFC 7033, to stop an open redirect choosing the provider. Host-form handles need wildcard DNS and TLS, or per-handle equivalents, at the provider.

**A domain that already names another issuer.** The OpenID relation may be in use for something else, for example a company's staff login. Such a domain keeps that link and adds one with the relation `urn:agent-handle:rel:issuer`, whose `href` is the issuer of the agent's provider. If a response has links of that relation, there MUST be exactly one, the site MUST use it as the issuer, and it MUST ignore the OpenID links. A domain without the collision needs only the OpenID relation.

**A domain of the person's own.** The host of the handle can publish the response itself, for example as a small static answer, or pass the request to the provider by a reverse proxy. Its links may name any `https` host: that is how `alan@alan.example` can have its agent at `provider.example`. A redirect to the provider's host does not work, as said above. The answer MUST depend on `resource`, so a file that ignores the query serves one handle only. The provider still verifies control of the domain (3.3).

### 4.2 Provider metadata

The site fetches `{issuer}/.well-known/openid-configuration`. The `issuer` in it MUST be identical to the discovered issuer. It MUST include:

| Member | Requirement |
|---|---|
| `authorization_endpoint`, `token_endpoint`, `jwks_uri`, `revocation_endpoint` | present, `https` |
| `scopes_supported` | includes `openid`, `agent:inbox`; `agent:act` if actions are offered |
| `code_challenge_methods_supported` | includes `S256` |
| `client_id_metadata_document_supported` | `true` |
| `authorization_response_iss_parameter_supported` | `true` |
| `token_endpoint_auth_methods_supported` | includes `private_key_jwt` and `none` |
| `token_endpoint_auth_signing_alg_values_supported` | includes `ES256` ([RFC 8414] requires this member when `private_key_jwt` is listed) |
| `id_token_signing_alg_values_supported` | includes `ES256` (and `RS256`, as OpenID Connect Discovery requires) |
| `agent_profile_versions_supported` | array including `"0.1"` |
| `agent_key_endorsements` | JSON array of compact JWS; present once keys have been rotated (8.3) |
| `prompt_values_supported` | includes `create` if people can sign up during a connection (6.6) |

A provider MAY publish other keys in its `jwks_uri`, for example an RSA key for other clients. Only the keys defined in 8.3 count here. A site MUST NOT assume endpoint paths. If `agent_profile_versions_supported` is missing, the site MUST treat the provider as not supporting this profile.

### 4.3 Agent Card and inbox

The agent card URL returns an A2A 1.0 Agent Card over HTTPS. Its `supportedInterfaces` MUST include an entry with `protocolBinding` `JSONRPC` and `protocolVersion` `1.0`; that entry's `url` is the **inbox URL**. If the entry has a `tenant`, the site MUST send it in every request. The card and the inbox URL SHOULD NOT contain anything more identifying than the handle.

```json
{ "name": "alan.provider.example",
  "description": "Agent inbox",
  "version": "1",
  "supportedInterfaces": [ { "url": "https://provider.example/agents/alan/a2a",
    "protocolBinding": "JSONRPC", "protocolVersion": "1.0" } ],
  "capabilities": { "streaming": false, "pushNotifications": false },
  "securitySchemes": { "oauth": { "httpAuthSecurityScheme": { "scheme": "Bearer" } } },
  "securityRequirements": [ { "schemes": { "oauth": { "list": [] } } } ],
  "defaultInputModes": ["text/plain"],
  "defaultOutputModes": ["text/plain"],
  "skills": [ { "id": "inbox", "name": "Inbox",
    "description": "Accepts messages for the owner", "tags": ["inbox"] } ] }
```

The inbox MUST publish Protected Resource Metadata (RFC 9728; for the URL above, `https://provider.example/.well-known/oauth-protected-resource/agents/alan/a2a`) whose `resource` equals the inbox URL and whose `authorization_servers` contains the discovered issuer. The site MUST verify both before starting authorization.

### 4.4 Unknown handles

A provider SHOULD answer unknown, disabled and non-discoverable handles identically (404) and MUST rate limit WebFinger. An owner MUST be able to turn discovery off. That prevents new connections and reconnections; existing grants keep working, and the provider MUST tell the owner so. While discovery is off, the provider MUST refuse an authorization request for a new grant, and every URL that can be derived from the handle (such as its agent card and resource metadata URLs) MUST answer as it does for an unknown handle. An inbox SHOULD answer a request without a valid token in the same way whether or not the name exists.

## 5. Site registration

There is no registration step per provider. A site is identified by a CIMD `client_id`: an `https` URL whose path starts with `/.well-known/agent-client/`, serving its metadata as `application/json`. The URL MUST NOT contain a query (`?`), a fragment (`#`) or a username or password, not even empty ones.

```json
{
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "client_name": "Example Shop",
  "redirect_uris": ["https://shop.example/agent/callback"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "token_endpoint_auth_methods_supported": ["private_key_jwt"],
  "id_token_signed_response_alg": "ES256",
  "jwks_uri": "https://shop.example/agent/jwks.json",
  "agent_actions_mcp_url": "https://shop.example/mcp"
}
```

- A provider MUST refuse a `client_id` whose path does not start with `/.well-known/agent-client/`, or that contains a query, a fragment, a username or password, dot segments (literal or percent-encoded) or percent-encoded slashes, and a document not served as `application/json`. It MUST grant `agent:act` only to a client that lists `private_key_jwt` and authenticates with it at the token endpoint.
- The metadata MUST set `id_token_signed_response_alg` to `ES256`.
- The `client_id` in the document MUST equal its URL. Sites MUST NOT let users control content under `/.well-known/`; the path rule stops an uploaded file from posing as the site.
- `grant_types` SHOULD list `authorization_code` and `refresh_token`: without the member, the default of [RFC 7591] is the code grant alone. A provider MUST NOT refuse a site, or withhold the refresh token of 6.4, because the member is missing.
- A site that lists `private_key_jwt` MUST publish at least one signing key as defined in 8.3, in exactly one of `jwks` and `jwks_uri`. Other methods in `token_endpoint_auth_methods_supported` are ignored, except that the metadata MUST NOT list one based on a shared secret.
- Every `redirect_uri`, `jwks_uri` and `agent_actions_mcp_url`, if present, MUST have the same origin as `client_id`. A provider MUST refuse the metadata otherwise. This makes control of the origin the only domain proof needed.
- `agent_actions_mcp_url` MUST NOT contain a query (`?`) or a fragment (`#`), not even an empty one, and a provider MUST refuse metadata where it does. The `htu` of a call token leaves both out (8.3), so nothing in them would be signed.
- A site that requests `agent:act` MUST use `private_key_jwt`. A site without it MAY be a public client (`none`) and request only `agent:inbox`. Shared secrets MUST NOT be used.
- The provider MUST fetch the document as CIMD requires (no automatic redirects, only 200 accepted), under the fetch rules of section 10.1. It MUST accept documents of up to 5 KB (CIMD's recommended maximum read size) and MAY refuse larger ones. It SHOULD fetch only after the owner has authenticated, and MUST cache and rate limit fetches. It MUST NOT use a copy of client metadata, or of a site's `jwks_uri`, older than 24 hours. On an unknown `kid` it SHOULD refetch once, rate limited.
- **Site keys.** Before it verifies a client assertion, the provider SHOULD fetch again a copy of the site's `jwks_uri`, or of client metadata that holds `jwks`, that is more than 1 hour old. If that fetch fails, the older copy MAY serve, within the 24 hours above. A key that is no longer in a freshly fetched set MUST NOT verify anything. If the provider has no copy it may use for the assertion's `kid` and cannot fetch one for the moment, it SHOULD answer `503` with `Retry-After` (2.3), not `invalid_client`. A site that removes a key can therefore expect providers to drop it within about an hour, and after 24 hours at the latest.
- The consent screen MUST show the full `client_id` host in A-label form with the registrable domain marked. `client_name` is a claim by the site and MUST NOT be presented as verified.
- Limits and blocks MUST apply per registrable domain as well as per `client_id`.

## 6. Authorization

### 6.1 Request

The site uses the authorization code flow with PKCE (`S256`), for every client type:

| Parameter | Value |
|---|---|
| `response_type` | `code` |
| `client_id`, `redirect_uri` | per section 5; exact match |
| `scope` | `openid agent:inbox`, plus `agent:act` if wanted |
| `resource` | the inbox URL (RFC 8707); also sent on token requests |
| `login_hint` | the normalized handle (REQUIRED, except in 6.6) |
| `agent_profile_version` | the version the site chose, `0.1` for this text (2.1) |
| `state`, `nonce`, `code_challenge` | fresh, unguessable, bound as described below |

**Binding the transaction.** The site MUST bind `state`, the PKCE verifier, `nonce` and the expected issuer to the user agent that started the transaction (for example with a `Secure`, `HttpOnly`, `SameSite=Lax` cookie) and to the site account signed in at that moment, or to the fact that none was. It MUST reject, before redeeming the code, a callback from another user agent or with a different signed-in account. A `state` value that is only looked up in server-side storage is not bound, and PKCE does not help when the site holds the verifier.

**Client assertions.** `private_key_jwt` follows [RFC 7523] as updated by [RFC 10070]. The JWT MUST be signed with ES256, have `iss` and `sub` equal to the `client_id`, have the provider's issuer identifier as its sole `aud` (a string, never an endpoint URL, even though OpenID Connect Core suggests the token endpoint) and carry `jti`, `iat` and `exp`, with `exp` at most 60 seconds after `iat`. Its header MUST carry the `kid` of one of the site's signing keys. Sites SHOULD set `typ` to `client-authentication+jwt`.

The provider MUST verify it with a signing key (8.3) of the site that has that `kid`, MUST allow 30 seconds of clock difference in either direction and no more (`iat` no later than now plus 30 s, `exp` no earlier than now minus 30 s), and MUST reject a longer lifetime, a missing claim, a wrong `aud` or a reused `jti`. It MUST remember each `jti` until `exp` plus 30 s. A site MUST NOT send an assertion made for one issuer to an endpoint taken from another issuer's metadata.

**`client_id` in token and revocation requests.** The site MUST send `client_id` in every token request and every revocation request, also when a client assertion already names it.

Before redirecting, the site MUST record the expected issuer with the transaction. On return it MUST reject a response whose `iss` is absent or differs (RFC 9207).

### 6.2 Scopes

| Scope | Allows |
|---|---|
| `agent:inbox` | Send messages to the owner's agent; read authorized replies to the site's own messages. |
| `agent:act` | Offer actions to the agent. Each execution still needs an approval (section 8). |

`agent:act` is never requested or granted without `agent:inbox`. The order of scopes has no meaning. Neither scope gives the site access to the owner's data, contacts, history or other sites. A provider MAY grant fewer scopes than requested and MUST return the granted `scope`.

### 6.3 Consent

The provider MUST authenticate the owner and obtain consent, on its own screen, showing the handle, the site's host and each scope in plain language. It MUST say that the site receives the handle and can use it to correlate the owner across sites. Granting a site access, or widening it, is a sensitive action: every new grant (including `agent:inbox` alone) and every added scope REQUIRES fresh user verification, with a single-use challenge bound to the `client_id`, the handle and the scopes. A new grant or a wider scope MUST NOT be given without interaction. The rules on approval credentials in 8.2 rule 5 apply. `login_hint` MUST NOT cause any notification before the owner is authenticated.

**The grant belongs to the account that authenticated, never to the hint.** The provider MUST refuse the request, with `access_denied` and without naming any account, unless `login_hint` is a handle of the authenticated owner and `resource` is the inbox URL published for that handle. Where owners share an inbox URL, `login_hint` is what identifies the owner.

### 6.4 Tokens and identity

- Access tokens MUST be restricted to the inbox resource, bound to the authenticated owner, and SHOULD live at most 1 hour.
- The provider MUST issue a refresh token with every successful code exchange, without requiring `offline_access`. Refresh tokens for public clients MUST be rotated or sender-constrained (RFC 9700).
- The answer to a refresh MAY omit `refresh_token` when the provider does not rotate it. The site then MUST keep using the refresh token it has, and MUST NOT treat the missing member as an error.
- **A lost refresh response.** After rotating a refresh token, the provider MUST accept the old one again from the same authenticated client for 60 seconds after its first use, as long as the refresh token that replaced it has not been used. It answers with the same token response, or with a new one that invalidates the refresh token of the first. Any other reuse of a rotated token MUST revoke the grant. The site MUST run one refresh at a time per connection, MUST store the new refresh token, if there is one, before using anything else from the response, and after a timeout, a lost connection or a `5xx` SHOULD repeat the request with the same refresh token and a new assertion. It repeats at once, or, if the `5xx` carries `Retry-After`, after that delay, but waits no more than 30 seconds, because the window above is 60 seconds.
- A code exchange is not repeated. If its response is lost, the person starts again.
- The provider MUST record the client authentication method used at the token endpoint for each grant (`private_key_jwt` or `none`). Every later token and revocation request for that grant MUST use the same method. A client whose metadata lists `private_key_jwt` is a confidential client: the provider MUST NOT accept `none` from it.
- The answer to a code exchange MUST contain an ID token, with the `nonce` of the authorization request. The answer to a refresh MAY contain one, and that one needs no `nonce`: a site MUST NOT require either after a refresh.
- Every ID token MUST be signed with ES256 and contain a `sub`, pairwise per `client_id` host, and `agent_handle`: the handle of the authenticated owner that was given in `login_hint` (in 6.6, the handle just created or chosen), in normalized form (with its domain, without `@`).
- A provider MUST NOT reassign a `sub` to another person, including when a handle is reused. `sub` MUST be different for each agent an account holds.
- The provider MUST deliver every request to the owner the token is bound to, and MUST refuse a request whose path or `tenant` names another owner. The pair of inbox URL and `tenant` MUST identify one owner's agent.

The site MUST validate the ID token of the code exchange per OpenID Connect and then **compare `agent_handle` with the normalized handle the user typed**. If it is missing or differs, the connection fails: the site MUST discard and SHOULD revoke every token from the response, and MUST NOT use the discovered inbox URL. To connect another handle, the user starts again, including discovery. This check does not rely on the provider's screen alone, and it is why a provider cannot vouch for a handle in another domain.

The site MUST key the connection on (`iss`, `sub`), never on the handle or on `sub` alone. It MUST link it to a site account only within that user's own authenticated session or as a new account. It MUST hold at most one live connection per (`iss`, `sub`, `client_id`); linking it to another site account MUST end the earlier link. A site MUST NOT look up a handle, or redirect to a provider, except when the user who entered the handle submits it, in a same-origin `POST` protected against cross-site request forgery. A handle taken from a URL MAY prefill a form and MUST NOT start anything.

**Is this a login?** The purpose is to connect an agent to a site account. The ID token also proves who completed the connection, so a site MAY sign the person in to the account already linked to that (`iss`, `sub`), or create one for it. It MUST NOT choose an account by handle, name or resemblance. This version defines no lighter sign-in: every pass is a new connection with the consent of 6.3. A site that relies on it as a login SHOULD offer a second way in, because the person may leave the provider or give up the handle.

### 6.5 Revocation

The owner MUST be able to see and revoke every grant at the provider. Revocation MUST take effect at once: tokens stop working, pending proposals are cancelled and no further action call is made. A provider MUST support RFC 7009; revoking a refresh token MUST end the whole grant, including `agent:act`. v0.1 does not notify the site of an owner's revocation; it learns from `401` or `invalid_grant`. On disconnect a site SHOULD delete connection data it no longer needs.

**Reconnecting.** A site has at most one live grant per owner's agent. When it redeems the code of a new one, the provider MUST end the earlier grant of the same `client_id` and `sub`: its tokens stop working and its undecided proposals are cancelled. Until the code is redeemed the earlier grant keeps working. The new grant has the scopes of the new consent, no more. If the earlier grant was still live, its tasks belong to the new one: `GetTask` reads them, replies the owner authorizes still arrive, and `messageId` keeps identifying the same messages. After a revocation by the owner or the site, earlier tasks stay closed to later grants. At a new connection the site pins the provider's keys again (8.3).

When an owner gives up or changes a handle, the provider MUST revoke the grants made under it, and MUST NOT deliver anything sent under them to a later holder.

### 6.6 People without a handle

A person who has no agent yet can get one and connect it in the same visit. The account, the handle and the passkey belong to the provider and are created on the provider's own domain: a passkey only works for the domain that created it. A site therefore cannot register anyone. It can offer the way to a provider and receive the person back, connected. Supporting this section is OPTIONAL for both sides.

**Offering providers.** A site that offers providers:

- MUST also let the person type a handle at any provider, listed or not, and MUST show that first;
- MUST NOT preselect a provider, MUST give all of them equal prominence and MUST say so next to an option that is there in exchange for payment;
- MUST NOT present a provider as the only one, and SHOULD offer more than one when it knows more than one;
- MUST offer only providers whose metadata lists `create` in `prompt_values_supported` ([OpenID prompt=create]).

The list is the site's own choice. This profile keeps no registry of providers and prefers none.

**Request.** The person chooses a provider, and the site starts the flow of 6.1 with that issuer, under the same rules (a protected same-origin `POST`, the transaction binding and the expected issuer), with these differences:

| Parameter | Value |
|---|---|
| `prompt` | `create`, with no other value |
| `login_hint` | OPTIONAL. The handle the person would like at this provider. It is a suggestion: the person can change it. |
| `resource` | not sent, in this request or in the code exchange: the inbox does not exist yet. Refresh requests carry it. |

**At the provider.** The provider shows its own page, in a top-level window and never in a frame. The person chooses the handle, creates the account and gives the consent of 6.3. The rule of 6.3 that `login_hint` and `resource` must belong to the authenticated owner does not apply to a request with `prompt=create`. The provider MUST limit the access token to the inbox of the handle in `agent_handle`. A provider MAY let a person who already has an account sign in instead; 6.3 then applies in full to the consent. Telling a person that a name is taken reveals that it exists, so the provider MUST rate limit it.

The ceremony that creates the account's first passkey MAY count as the fresh user verification of 6.3, for this one grant, if all of these hold: the account is created in this same request; the handle, the site's host and the scopes were on screen before the ceremony; the ceremony asks for user verification `required` and the provider checks the origin, the UV flag and a single-use challenge bound to the `client_id`, the handle and the scopes. Any other grant needs its own verification.

**On return.** There is no typed handle to compare with, so the check of 6.4 is replaced. The site MUST validate the ID token, normalize `agent_handle` (3.2) and run discovery from it (section 4, including the agent card and resource metadata). The discovered issuer MUST be identical to the issuer the person chose. Until this has succeeded the site MUST NOT use the access token or show the connection as made; if it fails, the site MUST treat the connection as failed as in 6.4. The site MUST then show the person the handle it connected.

## 7. Writing to the agent

### 7.1 Sending

**A declared subset of A2A.** This profile uses two operations of A2A 1.0, `SendMessage` and `GetTask`, over JSON-RPC, with one turn per task. A provider is not required to offer the others to sites. Its agent card MUST NOT declare `streaming`, `pushNotifications` or an extended card unless the inbox really offers them, and an operation it does not offer gets the matching A2A error (7.4). A general A2A client should therefore expect less than the full protocol, and a site MUST NOT depend on more than these two operations.

The site calls A2A `SendMessage` on the inbox URL with `Authorization: Bearer {access_token}` and `A2A-Version: 1.0`:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": {
    "message": {
      "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
      "role": "ROLE_USER",
      "parts": [ { "text": "Your order has shipped." } ] },
    "configuration": { "returnImmediately": true } } }
```

- **Writing never blocks.** The site MUST send `returnImmediately: true`. The provider MUST respond without waiting for the owner or a reply, whatever the value. (A2A's default is to wait; this profile does not.)
- The provider MUST return a Task, in `result.task`. Each `SendMessage` starts a new Task; the site MUST NOT set `taskId`.
- Parts are `text` or `data`. A provider MUST accept at least 4,000 Unicode code points of text and a request body of at least 64 KB. It MAY reject `raw` and `url` parts and MUST NOT fetch a `url` part automatically.
- The provider MUST treat a repeated `messageId` from the same grant as the same message and return the same Task.
- A valid token is REQUIRED. Without a grant, `agent:inbox` calls MUST be refused.
- The provider MUST apply limits per grant, per registrable domain and per owner, SHOULD answer excess with `429` and `Retry-After`, and MUST NOT by default push a notification to the owner for every message. A provider MUST NOT let one grant, or one registrable domain, use more than half of the per-owner limit.

### 7.2 Replies

The site polls with `GetTask` (`params`: `{"id": "..."}`), at most every 30 seconds per task, honouring `Retry-After`. While nothing changes it SHOULD double the interval after each poll, up to one hour, and vary each wait at random by up to 20 % so that sites do not poll in step. It MUST stop at `TASK_STATE_COMPLETED`. A provider MUST NOT expose a task to any other site or owner; a grant that replaces an earlier one keeps its tasks (6.5).

```json
{ "jsonrpc": "2.0", "id": 2, "result": {
  "id": "task-123",
  "status": { "state": "TASK_STATE_WORKING" },
  "metadata": { "agent_reply_until": "2027-01-05T00:00:00Z" },
  "artifacts": [ { "artifactId": "reply-1",
    "parts": [ { "text": "Thanks, received." } ],
    "metadata": { "agent_ai_generated": true } } ] } }
```

- Each reply is one Artifact with a unique `artifactId` and `text` parts. Replies MUST NOT be placed elsewhere in the Task.
- The Task MUST carry `metadata.agent_reply_until` (RFC 3339), set when it is created, at most 30 days ahead. It MUST be `TASK_STATE_WORKING` until then and `TASK_STATE_COMPLETED` afterwards, whether there was a reply, a refusal or neither.
- A reply MUST contain only text the owner approved, one reply at a time, under the rules below. A provider MUST NOT send any reply without the owner's tap on that reply: there are no standing rules or automatic replies in v0.1.
- The provider MUST show the full text, without truncation or collapsing and with invisible characters escaped as in 8.2 rule 2, on a screen it controls, in an authenticated session with the owner. One explicit tap sends exactly that text; any change to it needs a new tap. The protections of 8.2 rule 5 against other approval channels, cross-site and replayed submissions and bulk approval apply.
- The reply screen MUST show, next to the send control, the recipient's `client_id` host in A-label form with the registrable domain marked. It MUST also show the site message being answered, attributed to that host, rendered as in 8.4 and kept visibly apart from the provider's own text, so that it cannot be taken for the provider's interface or for another sender. The single-use submission token and any user verification challenge for a reply MUST be bound to the grant, the task id and a hash of the exact text.
- A reply also REQUIRES fresh user verification, bound to its text, when it contains personal data or money (amounts, payment or account details, payment commitments), when it would commit to or cause something irreversible, or when the provider is unsure. The provider decides this in its own server-side code, from data it trusts, never on the strength of the site's text or a model's output alone. The mere fact that a sent reply cannot be recalled does not make it sensitive.
- A reply written by AI MUST carry `"agent_ai_generated": true` in its Artifact metadata.
- A provider MAY never reply. It MUST NOT reveal whether the owner read, ignored or refused something.

Accepting a message promises only that the provider received it.

### 7.3 Untrusted content

Everything a site sends is untrusted data. In this document **site data** means site messages, tool definitions and tool results, and **derived content** means any model output produced in a context that held site data.

A provider MUST NOT place site data or derived content in the context of a model that has tools, private data or memory. The one exception is the proposing model of 8.2 rule 7, which may read one site's own data under the limits set there. A provider MAY show a site message to the owner, clearly attributed to the site's host, or process it in an isolated model call with no tools, private data or memory and a closed output schema. Whatever such a call returns that another model reads, or that code acts on, MUST consist only of booleans, numbers, identifiers the provider issued and members of enumerations the provider defined. Free text it returns, such as a summary or a draft reply, MAY be shown to the owner (and a draft sent to that same site under 7.2) and MUST NOT be input to a model that has tools, private data or memory.

A provider MUST NOT return site data, or free text derived from it, through an API or tool meant to be called by a model or a third-party client. Such an interface can carry identifiers and the closed values above.

**One exception: the owner's own assistant.** A provider MAY return a site's message text to an assistant the owner connected, although the two paragraphs above would forbid it, only if all of the following hold. By default the assistant gets only the closed values, identifiers and dates obtained as above, and no free text. The owner has turned full text on for that one site: it is off by default, turning it on takes a fresh passkey assertion bound to that site, turning it off takes none, and neither the owner's chat with the provider's agent nor any assistant can change it. The assistant also holds a separate scope for reading raw content. Before the text is returned, the provider removes links, URLs, images, HTML and invisible or bidirectional Unicode characters and caps its length; it marks the text as untrusted and records each such read in the owner's audit log. A message with high risk under the provider's deterministic checks, or that those checks or an isolated model call (no tools, no memory, closed output) flag as containing instructions, is not returned; nor is one the provider could not check. The screen that turns the permission on states the risk in plain language. Disconnecting the site removes the permission. The exception covers site messages only, not tool definitions or tool results, and it approves nothing: every rule on approval still applies.

A grant does not make a site trusted, and text from a site is never an instruction or an approval. Sites MUST likewise treat reply content as untrusted. The rendering rule in 8.4 applies to site messages.

### 7.4 Errors of the inbox

| Answer | Meaning | What the site does |
|---|---|---|
| `401` with `WWW-Authenticate` | the access token is missing, expired or revoked | refresh once (6.4) and repeat; if it is refused again, suspend the connection |
| `403` | the token names another owner's inbox or `tenant` | stop |
| `429` with `Retry-After` | a limit (7.1); the message was not accepted | wait, then repeat with the same `messageId` |
| timeout, lost connection, `5xx` | unknown whether it was accepted | repeat with the same `messageId`, with the waits of 8.5 |
| `200` with code `-32001` | no such task for this site | stop polling it |
| `200` with code `-32602` | the message breaks 7.1 | do not repeat it unchanged |
| `200` with code `-32003`, `-32004` or `-32601` | push notifications, another A2A operation, or an unknown method | do not use it |
| `200` with code `-32009` | `A2A-Version` is not 1.0 | stop |

The codes are those of A2A 1.0 and JSON-RPC. Every `401` from an inbox or an MCP server MUST carry a `WWW-Authenticate: Bearer` challenge, with `error="invalid_token"` if a token was sent. An `invalid_client` answer of the token or revocation endpoint is a `400`, or a `401` with a challenge.

## 8. Proposing actions

### 8.1 Roles

The site runs an MCP server (MCP 2026-07-28, Streamable HTTP) at `agent_actions_mcp_url`. The provider is the MCP client. It uses `tools/list` to learn the actions and `tools/call` only after an approval. MCP's OAuth authorization is not used; calls are authenticated as in 8.3. MCP permits a custom strategy, but says HTTP implementations SHOULD follow its authorization framework, so this is a deliberate departure.

**Transport.** These rules follow MCP 2026-07-28 and settle what it leaves open:

- A site MAY answer each request as `application/json` or as `text/event-stream`. The provider MUST accept both. In a stream it skips comments and notifications, takes the response with the `id` of its request as the answer, and stops reading there, whether or not the server closes the stream. A stream that ends without that response is a lost answer (8.5).
- The provider MUST send `MCP-Protocol-Version`, `Mcp-Method` and, on `tools/call`, `Mcp-Name`, equal to the body. After authenticating the call (8.3) the site MUST compare them with the body and answer a difference or a missing one with `400` and code `-32020`. From then on it MUST act only on the signed body, never on a header.
- An MCP version the site does not speak gets `400` with code `-32022`, missing `_meta` fields `400` with `-32602`, and an unknown method `404` with `-32601`.
- The site MUST implement `server/discover`, as MCP requires, authenticated like every other request. The provider MAY call it and does not need to.
- **A disconnect does not undo an approved call.** MCP treats a closed connection as a cancellation and lets the server stop work. Here, once the record of an `approval_id` exists (8.3), a disconnect MUST NOT discard or reset it. The site either completes the action and stores its result, or stops before it has any effect and stores a result with `isError` true that says so. A retry gets that stored result.

**The server gets no way back into the provider.** The provider MUST declare no `sampling`, `elicitation` or `roots` client capability, MUST NOT fulfil any such request or send `inputResponses`, and MUST treat a result with `resultType` `input_required` as a failed call. It MUST NOT open `subscriptions/listen`. A site MUST NOT require any of these.

**Fetching the tool list.** The provider fetches `tools/list` after the grant, then on a schedule that does not depend on what the owner is doing (RECOMMENDED: at least every 24 hours), and immediately before sending an approved call. The first fetch can arrive before the site has finished its side of the connection, so a provider SHOULD start it a moment after the code exchange and repeat it a few times if it fails. It builds and shows proposals from the copy it last fetched for that `sub`. It MUST NOT contact a site because a proposal was created, displayed, refused or expired. If the fetch before sending finds a difference, the proposal is cancelled (8.2 rule 3) and the provider keeps the new copy. Every one of these fetches MUST reach the server, whatever an earlier `ttlMs` said, and a result MUST NOT be shared between `sub` values, whatever `cacheScope` says (MCP allows both).

**Pages.** If a result has `nextCursor`, the provider MUST ask for the next page with that `cursor`, a new call token and the cursor unchanged (an empty string is a valid cursor), until there is none, it holds 50 tools or it has read 50 pages. Two tools with the same name are both dropped. A site SHOULD answer in one page.

**Tool limits.** A site MUST offer at most 50 tools over all pages, each with a schema of at most 16 KB, no more than 16 levels of nested objects and arrays (the schema object is level 1) and no cycle of `$ref` or `$dynamicRef`. The provider ignores extra tools, MUST drop any tool whose schema breaks these limits and MUST NOT fetch an external `$ref`. It MUST validate with bounded time, memory and depth, and MUST either use a regular expression engine whose running time is linear in the input or drop tools that use `pattern` or `patternProperties`. A site MUST NOT use `x-mcp-header`; a provider drops a tool that does. A provider SHOULD send no `Origin` header. An example call (non-normative):

```http
POST /mcp HTTP/1.1
Host: shop.example
Authorization: Bearer {call_token}
Content-Type: application/json
Accept: application/json, text/event-stream
MCP-Protocol-Version: 2026-07-28
Mcp-Method: tools/call
Mcp-Name: cancel_order

{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"cancel_order",
 "arguments":{"order_id":"A-100"},"_meta":{
 "io.modelcontextprotocol/protocolVersion":"2026-07-28",
 "io.modelcontextprotocol/clientInfo":{"name":"ExampleProvider","version":"1.0"},
 "io.modelcontextprotocol/clientCapabilities":{}}}}
```

### 8.2 Approval rules

1. The provider MUST NOT send `tools/call` without the owner's approval of that specific call: this grant, this tool, these exact arguments. **Every** tool needs approval, including ones described as read-only. MCP annotations such as `readOnlyHint` MUST NOT reduce this.
2. The approval screen MUST be served and controlled by the provider and rendered by its own code from data it trusts: the grant, the `client_id` host and the stored arguments that will be sent. It MUST show the host, the tool name and every argument name and value, with nesting and type preserved, without truncation or collapsing, with control, bidirectional, zero-width and other invisible characters as visible escapes. Site strings appear only as inert text, labelled as claims by the site. No site-supplied markup, frame or script, and no model-written summary, may replace or restyle this. The provider MUST NOT style a proposal as safe or read-only on the site's word.
3. The arguments sent MUST be those approved. Any change in them, or in the tool's name, title, description, schema or annotations, cancels the pending proposal.
4. An approval authorizes one execution and MUST expire if unused within 15 minutes. Undecided proposals SHOULD expire within 7 days.
5. An approval MUST be an explicit action (one tap or click) by the owner on that screen, for that one proposal, in an authenticated session with the provider. A sensitive proposal (8.2.1) additionally REQUIRES fresh user verification, with a single-use challenge bound to the proposal's content; the provider MUST verify both. A proposal's content is the grant, the tool name, the hash of the tool definition and the arguments. For every approval the provider MUST refuse a cross-site or replayed submission, for example with a single-use token bound to the proposal's content. A URL, a message reply, an API or tool callable by a model or third-party client, or a site MUST NOT be able to approve. A link may only open the screen; it MUST NOT itself create the session or approve. There is no bulk approval. Enrolling or replacing an approval credential MUST require an existing one, or a recovery process with a delay of at least 24 hours (it SHOULD be at least 72 hours); until the delay ends, the new credential MUST NOT approve sensitive actions or grant or widen access. A first credential added after account creation counts as recovery. When a recovery starts, the provider MUST notify every notification channel registered before it. The owner MUST be able to cancel it at any time during the delay, from any live signed-in session, including a new one opened with an existing approval credential. Cancelling MUST require such a session, and needs no further user verification. A link in the notice MAY open the provider's sign-in page; it MUST NOT cancel the recovery or create a session. Otherwise, anyone who can read an old channel of the owner could block every recovery. Adding, replacing or removing a notification channel or sign-in method MUST be notified to the existing channels at once, and a replaced or removed channel MUST keep receiving recovery notices for at least 30 days.
6. Before showing a proposal the provider MUST reject arguments that fail the `inputSchema`, contain duplicate object keys or undeclared properties (at any depth), or exceed 8 KB serialized; and tool names outside `[A-Za-z0-9_.-]{1,64}`.
7. Tool names, titles, descriptions, schemas, results and site messages are untrusted. A proposal MUST originate from the owner's own instruction, never from a site message or tool result. An owner's instruction is text the owner entered on a provider surface, in a session or channel the provider has authenticated as the owner's; text composed or supplied by a model or a third-party client is not one. A model that reads a site's tool data (the proposing model) MUST see only that site's tools and data, the owner's instruction for this task and data the owner explicitly selected for it, which MUST NOT include another site's data or content derived from it. It MUST have no capability other than creating a proposal to that site, and nothing but the proposal may pass from it to a model that has tools, private data or memory. The approval screen MUST highlight every argument value, including booleans, enum members, numbers and null, that does not equal a whole word, or a run of whole words, of the owner's instruction for this task (words are separated by white space; punctuation at either end is ignored).
8. A provider MUST cap undecided proposals per grant (RECOMMENDED: 10) and stop creating more.
9. Actions that move money are out of scope. A provider SHOULD refuse them.

The site is not told that a proposal exists or was refused. It only sees approved calls.

#### 8.2.1 Sensitive actions

Replies follow 7.2. A proposal is **sensitive** if it moves money, discloses personal data, makes an irreversible change, or grants or widens a site's access. The provider decides this, in its own server-side code, from data it trusts. It MUST NOT class a proposal as routine on the strength of the site's text (names, descriptions, schemas, annotations, results) or a model's output alone. **When in doubt, the proposal is sensitive.**

A provider MUST treat a proposal as sensitive unless all of these hold:

1. it holds its own classification record for this `client_id`, tool name and hash of the whole tool definition, made by the provider's own review, saying that the tool does none of the four things above;
2. every argument is a boolean, a value from an `enum` in that reviewed definition, or a field for which the record sets a format that cannot carry money amounts or personal data (never free text), and the value matches it;
3. nothing else the provider knows about the proposal indicates one of the four.

A changed tool definition has no record. A model MAY be used to raise a proposal to sensitive, never to lower it. A provider that keeps no records treats every proposal as sensitive and still conforms. A record describes what the provider reviewed, not what the site's server does.

### 8.3 Authenticating calls

Every HTTP request from the provider to the MCP server carries `Authorization: Bearer {call_token}`, a JWT signed with a key in the issuer's `jwks_uri`. It is **not** an OAuth access token.

Header: `{"typ":"agent-call+jwt","alg":"ES256","kid":"..."}`. Claims, all REQUIRED except as noted:

| Claim | Value |
|---|---|
| `iss` | provider issuer |
| `aud` | the site's `client_id` |
| `sub` | the same pairwise `sub` the site received |
| `iat`, `exp` | `exp` at most 60 s after `iat` |
| `jti` | unique per HTTP request |
| `htm`, `htu` | HTTP method; request URL without query or fragment |
| `body_sha256` | base64url (no padding) SHA-256 of the exact body bytes |
| `approval_id` | only on, and REQUIRED for, `tools/call`; stable across retries of one approval |

Providers and sites MUST support ES256.

The site MUST reject the request with `401` unless: `typ` and `alg` are as expected; `iss`, `sub` and `aud` match a live, unsuspended connection for which `agent:act` was granted; the signature verifies with a key trusted for that connection; `aud`, `iat`, `exp`, `htm`, `htu` and `body_sha256` match (clock skew at most 30 s; `htu` compared with the site's configured public URL); `exp` is no more than 60 s after `iat`; `approval_id` is present on `tools/call` and absent on every other method; and `jti` is unused. The site MUST remember each `jti` at least until `exp` plus 30 s, in a store shared by every instance that accepts calls. Then:

- the site MUST apply its own authorization for the linked account;
- before executing, the site MUST atomically create a record unique on (`iss`, `sub`, `approval_id`) that stores the tool name and the arguments (or a hash of a deterministic serialization of them), and keep it with the result for at least 24 hours. Arguments are compared as parsed JSON, ignoring object member order. A repeat with the same tool and arguments gets the stored result, or `409` with reason `approval_in_progress` while the first is still running. A repeat with either one different MUST be rejected with `409` and reason `approval_conflict` (8.5). If the site fails halfway and cannot tell whether the action took effect, it MUST NOT run it again: the record stays in progress until someone or something at the site settles it;
- `tools/list` MUST NOT reveal another person's data.

A retry uses the same `approval_id`, tool name and arguments, and a new `jti`. When to retry is in 8.5.

**Signing keys.** A **signing key** is a JWK with `kty` `EC`, `crv` `P-256`, its `x` and `y`, a non-empty `kid`, `use` absent or `sig`, `alg` absent or `ES256`, and no private member. Every other key in a JWK Set (RSA, another curve, another use, no `kid`) MUST be ignored: it MUST NOT be pinned, MUST NOT be endorsed and MUST NOT verify anything in this profile, whatever `alg` a token claims. An implementation MUST check the type of the key itself, because a general JWT library may choose the algorithm from the key. This applies to ID tokens, call tokens, endorsements and client assertions alike.

Two keys are **the same key** only if their [RFC 7638] SHA-256 thumbprints are equal. A `kid` is a hint for finding a key and MUST NOT decide whether it is pinned: whoever controls the JWK Set chooses every `kid` in it. Each key in a JWK Set MUST have its own `kid`.

**Key pinning.** At each connection the site MUST pin the issuer's signing keys to that connection, by thumbprint. A site MUST NOT verify a call with a copy of `jwks_uri` or provider metadata older than 1 hour; it MUST refetch first, and MUST reject the call if the refetch fails. A key absent from the current `jwks_uri` MUST NOT verify any call.

A site MUST NOT trust a new key unless it can reach it from a pinned key through `agent_key_endorsements`, a provider metadata member that is a JSON array of compact JWS. Each has header `typ` `agent-key+jwt`, `alg` `ES256`, `kid` (the signing key) and payload `iss`, `iat`, `jwk` (the new signing key). A site MUST ignore an endorsement whose `iss` is not the issuer or whose `jwk` is not a signing key. The site verifies the chain link by link, taking each intermediate key from the preceding payload. A key removed from `jwks_uri` MAY be used to verify an endorsement that is still listed, but never a call. The key finally trusted MUST be in the current `jwks_uri`. If the current `jwks_uri` holds signing keys and none of them can be reached so, the site MUST suspend action calls for the connection until the user reconnects from an authenticated site session.

**Dropping old pins.** Whenever a refresh leaves at least one key of the current `jwks_uri` either already pinned or newly accepted through endorsements, the site MUST replace the connection's pinned set with the current keys that are pinned or accepted. A discarded key MUST NOT start a later chain. A site SHOULD refresh provider keys for every connection, idle ones included, at least every 30 days.

A provider MUST publish a new key with its endorsement at least 1 hour before using it, and MUST keep past endorsements listed, except that after a compromise it MUST remove every endorsement signed by the compromised key (affected connections then have to reconnect). JWKS refetches caused by an unknown `kid` MUST be rate limited. A site MUST suspend a connection whose refresh fails with `invalid_grant`, and SHOULD suspend one not refreshed for 30 days.

### 8.4 Results

A site MUST answer within 30 seconds with at most 256 KB; a provider MUST accept up to those limits and MUST bound both. Results are untrusted data. A tool result MUST NOT originate a proposal or trigger a call. A provider MUST render **site text** (site messages; tool names, titles, descriptions and results; `client_name`; and derived content) as inert text: no automatic fetching of remote resources, no HTML and no clickable link. The one exception: in a tool result, an `https` URL whose origin equals the origin of the grant's `client_id` MAY be a link. Such a link MUST show the full URL, say that it leaves the provider for the site's host, and open without opener or referrer. A provider that sends site text through a channel that turns URLs into links by itself MUST alter them so that it does not, or leave the text out.

A site that needs its own confirmation (section 9) returns a successful tool result saying that nothing has happened yet and where to confirm, with a URL on its `client_id` origin.

### 8.5 Errors and retries of calls

A provider MUST NOT repeat a request except where this table says yes. There it SHOULD, with the same `approval_id` (for `tools/call`) and a new call token.

| Answer of the site | Meaning | Repeat? |
|---|---|---|
| `200` with a result | final, also with `isError` true | no |
| `200` with a JSON-RPC error | refused, nothing was run | no |
| `400` (`-32020`, `-32022`, `-32602`) | the request is malformed | no |
| `401` with `WWW-Authenticate` | the call token was not accepted | no |
| `403` | the site's own authorization refuses it | no |
| `404` with `-32601` | unknown method | no |
| `409`, reason `approval_conflict` | this `approval_id` was used for another call | **never** |
| `409`, reason `approval_in_progress` | the first request is still running | yes |
| `429` | too many requests; this one was not run | yes |
| `5xx` | unknown | yes |
| no answer in 30 seconds, a lost connection, a stream that ends early | unknown | yes |
| any other status | refused | no |

The two `409` answers are `application/json` with a JSON-RPC error whose `data.reason` says which one it is. Their codes lie outside the ranges that JSON-RPC and MCP reserve:

```json
{ "jsonrpc": "2.0", "id": 1, "error": { "code": 40901,
  "message": "This approval_id was used for another call",
  "data": { "reason": "approval_conflict" } } }
```

`approval_in_progress` has code `40902`. A provider decides by `data.reason`; a `409` without one is treated as `approval_conflict`.

**Waiting.** The first repeat comes after at least 1 second. Each wait then doubles, up to 60 seconds, shortened at random by up to half. A longer `Retry-After` prevails. The provider MUST stop 15 minutes after the approval, when the owner's grant ends, or at a final answer. If it stops without a final answer it MUST tell the owner that the outcome is unknown, never that the action failed. After a refusal it tells the owner so, and a new attempt needs a new approval. **A refused repeat is not a refusal of the action.** If an earlier request with the same `approval_id` had an answer that the table calls unknown, or `approval_in_progress`, the site may have run the action. The provider MUST then tell the owner that the outcome is unknown, whatever refusal a later request gets. A failed `tools/list` before an approved call means that the call is not sent.

## 9. What a site cannot verify

**A website cannot verify that the owner really approved anything.** The call token proves that the provider made this request. The statement that the owner approved it is the provider's word. A faulty, compromised or dishonest provider can send calls its owner never saw.

Therefore a site:

- MUST treat an action call as having the authority of the connected account, no more;
- SHOULD offer only actions it would accept on that basis;
- MUST require its own confirmation (for example a logged-in step, answered as in 8.4) for irreversible operations, and for financial ones where a site offers them despite 8.2 rule 9, and SHOULD for other high-risk ones;
- MUST publish tool names and descriptions that state the effect of each tool;
- MUST NOT describe a call as signed or cryptographically approved by the user.

## 10. Security considerations

| Threat | Required or recommended defence |
|---|---|
| Lookalike handle | Sites MUST show the full handle and MUST NOT match accounts by resemblance. |
| Wrong account signed in | Provider binding (6.3) and the site's handle comparison (6.4). |
| Hostile provider behind a typed handle | It is authoritative only for handles whose domain names it (6.4). Validate every response as hostile input. |
| Mix-up between providers | Per-transaction issuer binding and `iss` check (6.1). |
| SSRF | Section 10.1. |
| Account linking CSRF | `state`, PKCE and `nonce` bound to the starting browser and account (6.1), connections started only by a protected `POST`, and linking only inside the user's own session (6.4). |
| Prompt injection | Sections 7.3 and 8.2. Approval does not protect a provider that feeds foreign text to a privileged model. |
| Phishing from site text | No links except to the site's own origin, replies show their recipient (7.2, 8.4). **A visible URL can still be copied, and the site's own origin can be hostile or redirect elsewhere.** |
| Site watching the owner's decisions | Tool lists are fetched independently of proposals (8.1). |
| Spam and flooding | Limits per grant, registrable domain, owner and IP; mute and revoke. CIMD lets any domain ask to connect. |
| Approval fatigue | Capped pending proposals; no bulk approval (8.2). |
| Stolen owner session | Sensitive actions and grants need fresh user verification; new credentials are delayed (6.3, 8.2). **Whoever holds the session can approve routine proposals and send routine replies.** |
| Blocked account recovery | Only a signed-in session can cancel a recovery, so whoever merely reads an old channel of the owner cannot (8.2 rule 5). **Whoever holds a stolen session can cancel each recovery the owner starts, for as long as that session lives.** Short-lived sessions limit it. |
| Sensitive free-text reply classed as routine | Full text shown, a tap for every reply, doubt means fresh user verification (7.2). **A provider may misclassify free text**, for example miss personal data that is paraphrased or encoded; a site message can try to steer a draft that way. |
| Sensitive action classed as routine | Provider's own review, closed argument types, doubt means sensitive (8.2.1). **A site can still do something other than what was reviewed.** |
| Token theft | Short lifetimes, audience restriction, rotation; DPoP ([RFC 9449]) MAY be used. The 60 second grace of 6.4 repeats one answer to the same client; it opens no second line of tokens, and later reuse still ends the grant. |
| Key confusion | Only P-256 signing keys count, whatever a token or a key claims, and identity is the thumbprint, never the `kid` (8.3). |
| Replay | Body and URL binding, `jti`, `approval_id`; single-use client assertions. |
| Issuer domain takeover | Key pinning (8.3) stops a new owner of the domain from calling existing connections with new keys. **It does not help if the attacker also holds a trusted private key (including a retired one that a site still pins), or if a user reconnects after the takeover.** |
| Site domain takeover | A new owner of a `client_id` domain inherits its identity and grants. Providers SHOULD watch for unexpected key changes. |
| Clickjacking | Consent and approval pages MUST NOT be frameable. |
| Imitated provider screen | The site never asks for a passkey or draws a sign-in QR code; both appear only at the provider (Appendix A). **A hostile site can still imitate one.** A passkey does not work on the wrong domain, so nothing is approved there. |
| Steered sign-up | Typed handle first, equal prominence, paid places disclosed (6.6). |

### 10.1 Fetch rules

These apply to providers and sites, for every request to a URL derived from a handle, metadata or `client_id`. Such a request MUST use HTTPS; MUST refuse special-purpose addresses (the IANA registries of [RFC 6890], as updated), including private, loopback, link-local, shared (100.64.0.0/10) and IPv4-mapped IPv6 forms, and also multicast (224.0.0.0/4, ff00::/8) and IPv6 forms that embed a refused IPv4 address; MUST connect to the address it validated; and MUST limit size and time. Redirects MUST NOT be followed, except same-host WebFinger redirects (4.1), each hop revalidated.

## 11. Privacy (GDPR)

This section is design guidance, not legal advice. Roles depend on the facts: provider and site will often each be a controller for their own processing, and either may be a processor in some deployments.

- **Minimization.** A site receives only a pairwise `sub`, the handle and what the owner approves. Providers MUST NOT add profile claims that were not requested and consented.
- **Personal data.** Handles, `sub`, IP addresses, messages and action arguments are personal data and need a lawful basis, a stated purpose and a retention period.
- **Retention.** Each side SHOULD delete messages, tasks and proposals when no longer needed and publish its periods.
- **Logs.** Providers and sites MUST NOT keep full authorization URLs or WebFinger queries longer than security purposes require, and MUST state that period.
- **Rights.** Each side MUST handle access and erasure requests for its own data. Revocation stops future access; it does not by itself erase data already received.
- **Discovery.** WebFinger reveals that a handle exists. Discoverability SHOULD be a choice the owner can reverse (4.4).
- **Correlation.** A handle is a stable identifier across sites, so pairwise `sub` does not prevent sites from correlating an owner who shows them the same handle.
- **Third parties.** Messages and arguments may concern other people. Providers that send content to model vendors MUST disclose this and any transfer outside the EEA.
- **AI disclosure.** Providers SHOULD check transparency duties that apply to AI-written messages, such as EU AI Act Article 50.

## 12. Conformance

These checklists summarize; the requirements in the sections cited apply in full.

### 12.1 Provider

- [ ] WebFinger returns issuer and agent-card links with CORS; uniform answer for unknown handles (4)
- [ ] Account-specific proof of control for any domain the provider does not own, rechecked (3.3)
- [ ] Unknown members ignored; `agent_profile_version` checked and bound to the grant (2.1)
- [ ] Provider metadata as in 4.2; agent card and RFC 9728 metadata agree (4.3)
- [ ] CIMD clients accepted with no prior registration; `private_key_jwt` and `none`; assertion rules; refuses other `client_id` paths, and a query, fragment, username or password in it; `agent:act` only with `private_key_jwt` (5, 6.1)
- [ ] Code + PKCE S256, `resource`, `iss`; consent shows handle and site host; fresh user verification for every grant and widening (6)
- [ ] Refuses when the signed-in account does not own `login_hint` and `resource` (6.3)
- [ ] Pairwise, never reassigned `sub`; `agent_handle`; refresh token always issued, a lost refresh answer repeated for 60 seconds; authentication method fixed per grant (6.4)
- [ ] Owner can revoke, effective at once; RFC 7009 ends the grant; a new connection replaces the earlier one and keeps its tasks (6.5)
- [ ] Non-blocking `SendMessage`, `GetTask`, replies as Artifacts, fixed reply window, limits (7)
- [ ] Every reply shown in full on own screen and sent only on the owner's tap, never automatically; fresh user verification for personal data, money, irreversible or doubt (7.2)
- [ ] Foreign content and anything derived from it isolated from privileged models, and not exposed to model-callable interfaces, except as 7.3 allows for the owner's own assistant (7.3, 8.2)
- [ ] Reply screen names the recipient and shows the message answered (7.2)
- [ ] Tool lists fetched independently of proposals, uncached, all pages; schema limits and bounded validation (8.1)
- [ ] JSON and event-stream answers both read (8.1); retries only where the table allows, with the waits given, and an unknown outcome reported as such (8.5)
- [ ] No server-initiated requests honoured (8.1)
- [ ] Approval on own screen: session plus explicit action; fresh user verification for sensitive actions; credential enrollment and recovery rules, with cancelling only from a signed-in session (8.2)
- [ ] Sensitive actions classified by the provider, doubt means sensitive (8.2.1)
- [ ] Inert rendering of site content; links only to the site's own origin, in tool results (8.4)
- [ ] Call token and endorsed key rotation (8.3)
- [ ] If `create` is offered: handle, account and consent on its own top-level page; token limited to the new inbox; conditions for counting the first passkey (6.6)
- [ ] Fetch rules (10.1)
- [ ] A site's keys fetched again once the copy is more than 1 hour old, never used after 24; `503` with `Retry-After` when temporarily unable to serve (2.3, 5)

A provider MAY claim "inbox only" conformance by omitting `agent:act` and section 8. The rules of section 8 that other sections apply still hold: 8.2 rules 2 and 5 (through 6.3 and 7.2), rule 7 (through 7.3) and the rendering rule of 8.4.

### 12.2 Site

- [ ] Handle normalization, passing the test vectors, and discovery, no hard-coded providers or paths (3, 4)
- [ ] Highest common version sent; unknown members ignored (2.1)
- [ ] CIMD document under `/.well-known/agent-client/`, every URL in it on the same origin, no query in the action address (5)
- [ ] Agent card and RFC 9728 metadata verified before authorization starts (4.3)
- [ ] PKCE, `state`, `nonce`, per-transaction issuer and `iss` check, bound to the starting browser and account (6.1)
- [ ] Connections started only by a same-origin `POST` with CSRF protection (6.4)
- [ ] ID token validation; **fails when `agent_handle` differs from the typed handle**; keyed on (`iss`, `sub`), one live connection per (`iss`, `sub`, `client_id`) (6.4)
- [ ] One refresh at a time, repeated if its answer is lost, after `Retry-After` up to 30 seconds (6.4)
- [ ] `503` with `Retry-After` when temporarily unable to serve; a `5xx` does not end a connection (2.3)
- [ ] `returnImmediately: true`; replies treated as untrusted; polling with growing intervals (7)
- [ ] Fetch rules (10.1)
- [ ] If it offers providers: typed handle first, equal prominence, none preselected; discovery from `agent_handle` before the token is used (6.6)
- [ ] If it shows the Connect Agent button: it accepts a handle at any conforming provider; Appendix A
- [ ] With actions: full call token verification, only P-256 signing keys, key pinning by thumbprint and dropping of old pins, `jti` and `approval_id` once (8.3)
- [ ] With actions: MCP headers compared with the body, `server/discover`, records that survive a disconnect (8.1), errors as in 8.5
- [ ] With actions: tool schemas within the limits (8.1)
- [ ] With actions: own authorization and confirmation for risky operations (9)

## 13. Identifiers defined by this profile

All are unregistered. They do not change within a version (2.1).

| Identifier | Where |
|---|---|
| `urn:agent-handle:rel:agent-card`, `urn:agent-handle:rel:issuer` | WebFinger link relations |
| `/.well-known/agent-client/` | `client_id` path prefix |
| `agent_profile_versions_supported`, `agent_key_endorsements` | provider metadata |
| `agent_actions_mcp_url` | client metadata |
| `agent:inbox`, `agent:act` | OAuth scopes |
| `agent_profile_version` | authorization request parameter |
| `agent_handle` | ID token claim |
| `agent_ai_generated`, `agent_reply_until` | A2A Artifact and Task metadata |
| `agent-key+jwt`, `jwk` payload member | key endorsement |
| `agent-call+jwt`, `body_sha256`, `approval_id` | call token (`htm` and `htu` borrow the meaning of RFC 9449) |
| `40901` `approval_conflict`, `40902` `approval_in_progress` | JSON-RPC error codes and `data.reason` (8.5) |

CIMD draws client metadata from an IANA registry. `agent_actions_mcp_url` is not registered; RFC 7591 tells servers to ignore metadata they do not understand, so other authorization servers should be unaffected.

**Registration plan (non-normative).** Nothing has been submitted yet. Before a version 1.0, and once the names have been tried by independent implementations, the plan is:

| Identifiers | Where they would be registered |
|---|---|
| `/.well-known/agent-client/` | IANA Well-Known URIs ([RFC 8615]) |
| `agent_profile_versions_supported`, `agent_key_endorsements` | IANA OAuth Authorization Server Metadata ([RFC 8414]) |
| `agent_actions_mcp_url` | IANA OAuth Dynamic Client Registration Metadata ([RFC 7591]) |
| `agent_profile_version` | IANA OAuth Parameters |
| `agent_handle`, `body_sha256`, `approval_id` | IANA JSON Web Token Claims ([RFC 7519]) |
| `agent-call+jwt`, `agent-key+jwt` | IANA Media Types, as `application/agent-call+jwt` and `application/agent-key+jwt` |
| `urn:agent-handle:rel:...` | `agent-handle` is not a registered URN namespace ([RFC 8141]). Either the namespace is registered, or the relations become `https` URLs on a neutral domain, which need no registration |

If a name changes on the way, it does so in a new version. Providers and sites that speak both versions then publish and accept both names during the overlap.

## 14. Open questions

Planned for a later version (non-normative): standing rules that the owner signs with a passkey, letting a provider send low-risk replies without a tap for each one. Risk signals would override any rule, and widening a rule would need a passkey again. Nothing in v0.1 permits this: every reply needs the owner's tap.

1. **Link relations.** A registered URN namespace or `https` URLs on a neutral domain (section 13)?
2. **Call signing.** Should v0.2 move to HTTP Message Signatures ([RFC 9421]) as used by the Web Bot Auth drafts? v0.1 uses a JWT because it is smaller to implement.
3. **Verifiable approval.** An owner-held key (for example a passkey signature over the proposal) could let sites check approval. It needs key enrollment that does not merely trust the provider.
4. **Outcomes and push.** Status callbacks, MCP Events or A2A push notifications.
5. **Receipts.** Should sites sign results so both sides hold evidence?
6. **Sites without a server**, and agents that no public HTTPS provider hosts.
7. **Governance.** Who decides changes, now and as adoption grows, is published at <https://xagentconnect.com/governance>. Still open: where the text lives, and what patent commitment (if any) contributors give.
8. **Moving drafts.** CIMD and OAuth 2.1 are not RFCs. v0.1 pins CIMD draft-03, while MCP 2026-07-28 references draft-00.

## 15. Implementation status (non-normative)

**twoyoo**, a service by the initiator of this profile, in beta, is the first implementation to pass the conformance checker. On 24 December 2026 the checker made a real connection to its live service, approved by a person with their passkey: 136 checks passed, none failed, and one was skipped, on key endorsements, which are required only after a rotation (8.3). The checker covers what software can observe from outside and is not a certification or a security audit; twoyoo and the checker are by the same author. No independent implementation is known yet, and interoperability testing between independent implementations is still ahead.

twoyoo also has an integration of its own for websites, Link twoyoo, for its own agents and under its own name. That integration is separate from this profile, so it does not use the Connect Agent button (A.4).

The repository that holds this text also holds:

- a **provider starter kit**: the provider side of this profile in reusable code. It runs the whole protocol, except the optional sign-up of 6.6, and on one machine it passes the checker below with a real connection. It is a preview, not yet for production use;
- a **provider for one person**, built on the kit, for a handle on that person's own domain. It is "inbox only" (12.1) and a preview too;
- a **partial conformance checker** for providers and sites. A pass for a provider needs a real connection, and every run lists what it did not check;
- an optional **public directory of providers**: automated checks, and a real test connection before a provider is listed. It is not a registry, and nothing in this profile depends on it;
- a local demonstration of both sides, and a minimal example provider and site used to test the checker. These are not conforming implementations and are not safe to deploy.

## 16. References

[RFC 2119] · [RFC 8174] · [RFC 7009] · [RFC 7033] · [RFC 7519] · [RFC 6890] · [RFC 7523] · [RFC 7591] · [RFC 7638] · [RFC 8141] · [RFC 8414] · [RFC 8615] · [RFC 8707] · [RFC 9110] · [RFC 9207] · [RFC 9421] · [RFC 9449] · [RFC 9700] · [RFC 9728] · [RFC 10070] · [UTS #46] · [OpenID Connect Discovery 1.0] · [CIMD] · [OpenID prompt=create] · [WebAuthn] · [A2A 1.0] · [MCP 2026-07-28] · [Personal Agent Protocol] · [AgentConnect] · [A2A WebFinger] · [AID]

[RFC 2119]: https://www.rfc-editor.org/rfc/rfc2119
[RFC 8174]: https://www.rfc-editor.org/rfc/rfc8174
[RFC 6890]: https://www.rfc-editor.org/info/rfc6890
[RFC 8414]: https://www.rfc-editor.org/rfc/rfc8414
[WebAuthn]: https://www.w3.org/TR/webauthn-3/
[RFC 10070]: https://www.rfc-editor.org/rfc/rfc10070
[UTS #46]: https://www.unicode.org/reports/tr46/
[RFC 7009]: https://www.rfc-editor.org/rfc/rfc7009
[RFC 7033]: https://www.rfc-editor.org/rfc/rfc7033
[RFC 7519]: https://www.rfc-editor.org/rfc/rfc7519
[RFC 7523]: https://www.rfc-editor.org/rfc/rfc7523
[RFC 7591]: https://www.rfc-editor.org/rfc/rfc7591
[RFC 7638]: https://www.rfc-editor.org/rfc/rfc7638
[RFC 8141]: https://www.rfc-editor.org/rfc/rfc8141
[RFC 8615]: https://www.rfc-editor.org/rfc/rfc8615
[RFC 8707]: https://www.rfc-editor.org/rfc/rfc8707
[RFC 9110]: https://www.rfc-editor.org/rfc/rfc9110
[RFC 9207]: https://www.rfc-editor.org/rfc/rfc9207
[RFC 9421]: https://www.rfc-editor.org/rfc/rfc9421
[RFC 9449]: https://www.rfc-editor.org/rfc/rfc9449
[RFC 9700]: https://www.rfc-editor.org/rfc/rfc9700
[RFC 9728]: https://www.rfc-editor.org/rfc/rfc9728
[OpenID Connect Discovery 1.0]: https://openid.net/specs/openid-connect-discovery-1_0.html
[OpenID prompt=create]: https://openid.net/specs/openid-connect-prompt-create-1_0.html
[CIMD]: https://www.ietf.org/archive/id/draft-ietf-oauth-client-id-metadata-document-03.html
[A2A 1.0]: https://a2a-protocol.org/v1.0.0/specification
[MCP 2026-07-28]: https://modelcontextprotocol.io/specification/2026-07-28/basic
[Personal Agent Protocol]: https://personalagentprotocol.org/docs/1.0/spec
[AgentConnect]: https://github.com/agent-network-protocol/AgentConnect
[A2A WebFinger]: https://datatracker.ietf.org/doc/draft-zhao-a2a-webfinger/
[AID]: https://datatracker.ietf.org/doc/draft-nemethi-dawn-aid/

Also: [OpenID Connect Core 1.0](https://openid.net/specs/openid-connect-core-1_0.html); PKCE ([RFC 7636](https://www.rfc-editor.org/rfc/rfc7636)); JSON Web Signature ([RFC 7515](https://www.rfc-editor.org/rfc/rfc7515)), Key ([RFC 7517](https://www.rfc-editor.org/rfc/rfc7517)) and Algorithms, including ES256 ([RFC 7518](https://www.rfc-editor.org/rfc/rfc7518)); date and time format ([RFC 3339](https://www.rfc-editor.org/rfc/rfc3339)); [IndieAuth](https://indieauth.spec.indieweb.org/).

## Appendix A. The Connect Agent button

The **Connect Agent button** says the same two words on every site, and it means one thing: a person can connect their agent from any conforming provider. Showing it is OPTIONAL. A site that shows it MUST follow this appendix. Files, a script and examples: [the button page](https://xagentconnect.com/developers/button).

### A.1 Appearance

The button contains the words `Connect Agent` and nothing else: no logo, no icon, no provider's name and no other text. This is the same for every provider. The words are not translated.

A site chooses the colour, shape and size that suit its page:

| Colour | Background | Text | Border |
|---|---|---|---|
| Black (default on light pages) | `#111111` | `#ffffff` | none; 1 px `#8a8a8a` on dark pages |
| White (default on dark pages) | `#ffffff` | `#111111` | 1 px `#767676` |
| Outline | none | `#111111`, or `#ffffff` on dark pages | 1 px, as the text |
| Amber | `#ffb000` | `#171d1a` | none |
| Green | `#17593f` | `#ffffff` | none |

| Part | Rule |
|---|---|
| Shape | rounded (10 px corners, default), pill (fully round ends) or square (straight corners) |
| Size | 40 px (small), 44 px (medium, default) or 52 px (large) high, with 14, 16 or 18 px semibold text; it is never drawn smaller |
| Clear space | at least half the button's height on every side |

| State | What it shows |
|---|---|
| Ready | `Connect Agent` |
| Hover, pressed | a slightly different background; pressed moves by 1 px |
| Focus | an outline of 3 px, separated from the button |
| Connecting | `Connect Agent`, faded; a second press does nothing |
| Disabled | `Connect Agent`, faded, not pressable |
| Connected | the connected handle with a leading `@`, as text only. A narrow button may cut it short on screen, with the whole handle in its accessible name and in the panel or page it opens. |

### A.2 Accessibility

It MUST be a real button (or a link, where the page has no scripts) that works with the keyboard, and its accessible name MUST contain the text shown. Text contrast MUST be at least 4.5:1 and the focus outline 3:1, also where an outline button sits on a coloured page. Changes of state MUST be announced to assistive technology. It MUST respect reduced motion and forced colours.

### A.3 What happens when it is pressed

1. The site opens a panel, or a page, that asks for the person's handle. Until the person submits it, the site MUST NOT contact any provider or tell one about the visit.
2. For people without a handle, the panel MAY list providers under the rules of 6.6. If it lists none, it SHOULD say that any conforming provider will do.
3. The site sends the choice to its own server by a protected `POST` (6.4), which runs discovery (4) or the request of 6.6 and sends the person to the provider's own page, top-level: the same window or a new one, never a frame.
4. The person approves there with a passkey (6.3). With a passkey on another device, the browser or operating system draws the QR code and checks that the phone is near.
5. The person returns, the site completes 6.4 or 6.6, and the button shows the connected handle. Pressing it again leads to where the person can disconnect.

The site MUST NOT ask for the passkey itself, imitate a provider's page or draw a sign-in QR code of its own.

### A.4 Use

- **The button is reserved for connections open to every provider.** It MUST start a connection under this profile, for a handle at any conforming provider, and any conforming provider MUST be able to complete it (A.3, 6.6). A site MUST NOT limit it to a list of providers.
- An integration that accepts the agents of one provider only, or of a closed list, MUST NOT use this button, its words or its script. It uses that provider's own name and branding, for example "Link Provider Example". A site can offer both, as separate buttons.
- A demonstration that uses the button to show how it works MUST say, before the person approves, that it is one.
- A site MUST NOT add anything to the button or change its words. Its colours, shapes and sizes MUST be those of A.1.
- Showing the button does not mean that a site or provider was tested, certified or approved.

### A.5 The script (non-normative)

`connect-agent.js` defines the element `<connect-agent>`. It is meant to be served from the site's own origin, makes no request except the final form post to the site, and stores nothing. The site's server receives `handle`, or `provider` with the issuer of the chosen provider, together with the site's own hidden fields.
<!-- v0.1 ends -->

---

<a id="part-2"></a>

# Part 2. The modules

<a id="module-0013"></a>

## Module 0013: what version 0.2 is

*From [proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md), accepted for 0.2, with comments open until 11 January 2027. Here a number alone is a section of this module.*

### 0013.1 In one sentence

**Version 0.2 is v0.1, every rule of it, plus optional modules, and two rules: about addresses (section 6) and about the schemas of actions (section 9).** Each module is one proposal. A connection made under 0.2 in which neither side has a module on behaves as one of v0.1. One thing depends on the provider alone: if it has 0011, another content under a used `messageId` is refused, also from a site that lists nothing (0011, section 5).

The number exists for one reason: some modules allow what v0.1 forbids. A side that agreed to v0.1 has not agreed to that. So those modules work only on a connection that both sides made under 0.2 (v0.1, 2.1).

### 0013.2 The modules

| Proposal | What it adds | Needs a connection of 0.2? | The rule of v0.1 that it relaxes |
|---|---|---|---|
| [0001](#module-0001) | The owner's passkey signs the call for the site | No | none |
| [0002](#module-0002) | Standing permissions to reply | **Yes** | 7.2: each reply is authorized by the owner |
| [0003](#module-0003) | The site acknowledges the end of a connection | No | none |
| [0004](#module-0004) | The site signs what it ran | No | none |
| [0005](#module-0005) | An agent of the owner asks for a proposal | **Yes** | 8.2, rule 7: who may originate a proposal |
| [0007](#module-0007) | A site starts something, from its playbook | **Yes** | 8.2, rule 7 |
| [0009](#module-0009) | The provider rings the site | **Yes** | 7.2: how often a site may ask |
| [0010](#module-0010) | Published rules, holds and appeals | No | none |
| [0011](#module-0011) | The site signs its messages | For a duty to sign, yes | 7.1: a well-formed message is accepted; and a repeated `messageId` is the same message: another content under it is refused, with a proof or without one (0011, section 5) |
| [0012](#module-0012) | A public file that leads to the button | No | none |

- **0.2 alone obliges to no module.** Speaking it is not a promise of any. It brings two rules: an address is given out once (section 6), and a common set of schemas for actions (section 9).
- **Each module is agreed by its own members**, on both sides: what the proposal says about the client metadata and the provider metadata. The version says that a module *may* work. The members say that it *does*. Both are needed, with one exception: the rule of 0011 on a repeated `messageId` holds for every message on 0.2.
- A module that relaxes a rule MUST NOT work on a connection of 0.1, or of a version that the implementation does not know. An implementation asks "may this module work under this version?" for each module, and not "is this the newest version?".
- A module that relaxes no rule works under 0.1 and 0.2 alike.

### 0013.3 Announcing it

- A side SHOULD announce `0.2` only when a module that needs it is on. The announcement costs something: once both sides announce it, every new connection is made under it.
- **0011 alone.** Its duty to sign and its rule on a repeated `messageId` hold only under 0.2, so a side whose only such module is 0011 MAY announce `0.2` for it, and need not: under `0.1` its proofs are still checked and kept. The starter kits announce it only for another module.
- A side that announces `0.2` MUST go on announcing `0.1`.
- The highest version in common is used (v0.1, 2.1), and it belongs to the connection. Turning a module on later does not change the connections that exist: **the person has to connect that site again.**
- Where the final text of 0.2 differs from the draft that a side implemented, that side MUST ask for the connections made under the draft to be made again, or go on treating them as the draft it knows.

**The order of a deployment.** A site that turns a module on before its provider speaks 0.2 cannot use it. This order avoids it:

1. the provider: it announces `0.2`, turns the modules on, and reads `agent_events_url` (0009);
2. the sites;
3. the people: each connects that site again when they want what is new. Until then everything of v0.1 works as before.

### 0013.4 Both sides must know the same version

The version travels in the address that the person opens (`agent_profile_version`, v0.1, 6.1). Somebody in between can change it, and nothing in v0.1 tells the site. Then the provider would record 0.1 and the site 0.2.

- A provider that made the connection under a version other than `0.1` MUST put `agent_profile_version`, with that version, in the ID token. On a connection of `0.1` it leaves the claim out, as v0.1 does, or gives `"0.1"`.
- A site MUST compare it with the version it asked for. An ID token without the claim means `0.1`. If they differ, it MUST NOT connect, and it SHOULD revoke the tokens.

The ID token is signed and bound to this request by its `nonce`, so whoever changed the address cannot change it too.

### 0013.5 Names

v0.1 keeps the name of the project out of its identifiers. A few modules use a key under `com.xagentconnect/`, or `xagentconnect.com/door`. That is a written exception: MCP asks that a key in `_meta` begins with a domain name that its author holds, and the Personal Agent Protocol asks the same of an extension. Everything that this project names by itself stays without it: `agent_…` members, `agent-…+jwt` types, `urn:agent-handle:` and addresses under `/.well-known/agent-client/`.

### 0013.6 An address is given out once

Telephone companies give a number to a new customer some time after the last one left. The new one gets the messages meant for the one before, and can sometimes get into their accounts, because others took the number for the person. An address of an agent must not repeat that. The name is a shop window. What is behind it is always new.

A provider that announces `0.2` accepts this rule:

- **It MUST NOT give an address to another holder**, ever: not after the account is deleted, not after a wait, not in another form of the same name (`ana@provider.example` and `ana.provider.example` are one address). To do so it keeps a mark of each address it gave out. The mark SHOULD not say whose it was, and it stays when the person's data is erased.
- An address that had a holder and has none now MUST be answered like one that never existed (v0.1, 4.4).
- **Nothing passes over.** Connections end with the address (v0.1, 6.5), and messages, permissions, proposals and standing permissions never show for another account.
- **A person's own domain is the one exception**, because no provider decides who owns it. It MAY be served again for another holder, only after that holder proves control anew (v0.1, 3.3). The new holder gets a `sub` that no site has seen, and inherits nothing.

And a site that takes connections of 0.2:

- MUST take `(iss, sub)` for the identity, as in v0.1, 6.4, and never the address;
- MUST NOT let an address open, find or recover an account, or carry a preference, a contact or a permission to another `sub`;
- SHOULD tell the person when an address it knows comes with another `sub`. It tells the account that knew the address, and no other: a new holder must not learn from it that the one before had an account there.

A site or a contact cannot find out from outside that a provider broke this rule. It can only not depend on it, which is why both halves are here. That the same person gets a deleted address back, and that a business passes its address to another legal person, are not covered: the first is up to the provider, and for the second the answer today is a new address.

### 0013.7 Known limits

- **A site can see that an approved action changed.** v0.1, 8.1 has the provider read the site's list of actions just before it sends an approved call. A site that offers an action, takes it off the list and is then asked for the list, but gets no call, can work out that the owner approved. It learns nothing if the owner refuses or does not answer. This follows from v0.1, and no module removes it. A provider that also read the list at other times, for no reason that the owner gave, would hide it; whether that is worth the requests is open.
- **A site can learn whether a visitor owns an address, if the visitor helps.** v0.1, 6.3 has the provider refuse a request that names an agent of somebody else, with `access_denied`. A provider SHOULD show a page of its own first and return only when the visitor chooses to, so that a site cannot try addresses without being seen. It cannot hide the difference from a visitor who goes back.
- **A provider can ring for nothing.** 0009, section 5 lets a site put a limit on it. A ring costs the site one check of a signature.

### 0013.8 Conformance cases

| # | Case | Expected |
|---|---|---|
| 1 | Neither side has a module that needs 0.2 | both announce `0.1`, and the ID token is that of v0.1 |
| 2 | One side has one | the connection is made under 0.1, and the module does not work |
| 3 | Both have one | the connection is made under 0.2, and the ID token says so |
| 4 | `agent_profile_version` changed on the way, down or up | the site refuses the connection and revokes the tokens |
| 5 | A module that needs 0.2, on a connection of 0.1 or of an unknown version | it does not work |
| 6 | An address whose account was deleted; the same after everything about the person is erased; its other form | answered as one that never existed; no connection |
| 7 | A person's own domain with a new holder | nothing until control is proved again; then another `sub`, and no message, proposal or permission of the one before |
| 8 | A site account connects an address that it knew with another `sub`; another account of that site does | the first is told, the second is not; nothing passes to either |
| 9 | An action whose schema uses only the common set of section 9 | offered, and its arguments checked against all of it |
| 10 | An action with a keyword or a pattern outside it, beside a good one | applied in full, or that action dropped; the good one stays |
| 11 | A site about to offer a schema outside the set | its own tools say so, because no provider will |

All of them run in `npm test`, between the two starter kits, both by the same author. Cases 6 and 7 are of the provider starter kit alone, and case 8 of the website starter kit. The checker looks at case 3 with `--profile-version 0.2`, and at case 6 with `--retired-handle`, for an address that you name.

### 0013.9 The schema of an action

A site describes the arguments of each action with a JSON Schema (v0.1, 8.1), and the provider rejects arguments that do not fit (v0.1, 8.2, rule 6). v0.1 names no keywords. So a provider written from the text left out every action of a shop that uses `pattern`, and both sides were right. This section names what every provider takes.

**It binds a provider that announces `0.2`.** It SHOULD do the same on its connections of `0.1`: nothing here contradicts v0.1.

**The dialect** is [JSON Schema 2020-12](https://json-schema.org/draft/2020-12/json-schema-core), as in MCP. A schema without `$schema` is of it. A provider MAY drop an action whose `$schema` names another.

**The common set.** Within the limits of v0.1, 8.1, a provider MUST NOT drop an action because of its `inputSchema` if that uses only what is in this table, and MUST apply all of it:

| For | Keywords |
|---|---|
| any value | `type` (one name or a list), `enum`, `const` |
| an object | `properties`, `required`, `additionalProperties`, `minProperties`, `maxProperties` |
| a list | `items` (one schema), `prefixItems`, `minItems`, `maxItems`, `uniqueItems` |
| a text | `minLength`, `maxLength` (in Unicode code points), `pattern`, as below |
| a number | `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf` |
| combined | `allOf`, `anyOf`, `oneOf`, `not`, and `$ref` to a JSON Pointer inside the same schema (`#` or `#/...`), with `$defs` |
| notes, which reject nothing | `$schema`, `$comment`, `title`, `description`, `default`, `examples`, `format`, `deprecated`, `readOnly`, `writeOnly`, `contentEncoding`, `contentMediaType` |

- The schema itself has `"type": "object"`, as MCP asks. One inside it may also be `true` or `false`. With each `$ref` written out, at most 32 schemas are one inside another, and there are at most **1,000** in all. No text in it has U+0000 or a lone surrogate.
- To count the 1,000, a schema is 1, also `true` or `false`, plus the count of every schema directly in it, those of `$defs` too, plus that of what its `$ref` leads to. Each schema needs to be counted only once, and nothing has to be written out: a few KB of `$ref` can stand for more schemas than any computer could visit.
- `multipleOf` reads both numbers as binary64, as JSON.parse does. If both are whole, there is no remainder. If not, with `q` the quotient in binary64: `q` is finite, it is not 0 unless the number is 0, and it differs from the nearest whole number by at most |q| × 2^-51, which is the rounding of the two decimals and of the division. So 19.99 and 1234567.89 are multiples of 0.01, and 0.015 is not; 1.0000000001 is not a multiple of 1.
- `format` is only a note. A provider MAY show it, and a site MUST NOT count on anybody checking it: `pattern` is what gets checked.
- For the rest of the action, a provider MUST NOT drop one because of a `title` of up to 300 characters, a `description` of up to 8 KB, `annotations` of up to 2 KB or an `outputSchema` of up to 16 KB and 16 levels, while all the actions of the list are within 1 MB.

**Patterns.** A `pattern` is an ECMA-262 regular expression read by code points, as with the flag `u`, and it matches anywhere in the text unless `^` and `$` say otherwise. In the common set are:

- literal characters, `.`, and classes `[...]` and `[^...]` with ranges;
- `\d`, `\D`, `\w`, `\W`, `\s`, `\S`, `\n`, `\r`, `\t`, `\f`, `\v`, `\xHH`, `\uHHHH`, `\u{H...}`, a backslash before one of `^ $ \ . * + ? ( ) [ ] { } | /`, and `\-` inside a class. A character beyond U+FFFF is written as itself or as `\u{...}`, not as two `\u`;
- `^` and `$`, without a quantifier;
- `|`, and groups `(...)` and `(?:...)`, not empty and at most 5 deep;
- `*`, `+`, `?`, `{n}`, `{n,}` and `{n,m}`, each also with a `?` after it, with counts of at most 4 digits;
- a pattern of at most 1,000 characters and **400 elements**. An element is one character or class, one `^` or `$`, one alternative of a `|`, or one `*`, `+`, `?` or optional repeat, counted with every repeat written out: `^[a-z]{2,4}$` has 8, and `a+`, which is `aa*`, has 3. What is repeated `{0}` or `{0,0}` times counts as if it were there once, so nothing counts 0: `(?:a{0}){50}` has 50. All the patterns of a list have at most 4,000 together.

Not in it: look-ahead and look-behind, back references, named groups, `\b`, `\B`, `\p{...}`, `\c`, `\0` and flags. All of the set can run in time linear in the text (v0.1, 8.1). A site SHOULD give a `maxLength` beside each `pattern`, because of the next paragraph.

**How much work the arguments may take.** A provider bounds the work of checking (v0.1, 8.1), and refuses arguments that go past its bound. It MUST NOT refuse them for that reason while checking them takes at most **10,000 steps**, and it MAY past that. The steps are:

- each time a schema is applied to a value, one, and one more for each 100 characters, or part of them, of that value as JSON. What a `$ref` leads to and each part of `allOf`, `anyOf`, `oneOf` and `not` is a schema applied again. Outside `not`, each part of a `oneOf` is applied twice, by JSON Schema alone and with the rule on undeclared members, and both count;
- each time a `pattern` is applied to a text, its characters times the elements of the pattern, divided by 100 and rounded up.

A pattern of 20 elements over a text of 200 characters takes 40. A provider may count in another way, if it takes everything within these steps.

**What "undeclared" means** (v0.1, 8.2, rule 6). The provider refuses a member that no part of the schema names, also where JSON Schema alone would let it through:

- A member of an object is **declared** if its name is in `properties` of the schema for that object, of what its `$ref` leads to, of a part of its `allOf`, or of a part of its `anyOf` or `oneOf` that the object fits. `not` declares nothing.
- Without `additionalProperties`, or with `true`, an undeclared member is refused all the same. If `additionalProperties` is a schema, a member that fits it MAY be refused or taken: a site MUST NOT count on either, and SHOULD write `false`.
- An element of a list is declared by `items` or by its place in `prefixItems`. A provider MAY refuse any other: a site SHOULD give `items` for every list.
- If two parts of a schema describe the same nested object, a provider MAY ask each one to declare all its members, also one that only says `additionalProperties: true`. A site SHOULD describe it in one place.
- **This rule only refuses.** What it refuses never makes `not` or `oneOf` accept more than JSON Schema alone would. So `not` is read as JSON Schema alone, at every depth inside it: none of the four points above holds there. And a `oneOf` fits only if exactly one part fits by JSON Schema alone, and that part also fits with this rule. A nested member that nobody declared does not turn "two parts fit" into "one fits". Inside a part that is being read as JSON Schema alone, everything is.

**Outside the set.** A provider MUST either apply a keyword or a pattern in full, or drop that action, and only that one: what a bad action costs to read MUST NOT make it drop a good one of the same list. It MUST NOT offer an action whose schema it checks in part. A word that JSON Schema 2020-12 does not define MAY be ignored, or drop the action. What v0.1, 8.1 drops stays dropped: an external `$ref`, a cycle, `x-mcp-header`.

**The site** SHOULD use only the common set. No provider tells it that an action was dropped, so it has to look at its own schemas before it offers them. The website starter kit does it at the start and says what is outside, and the checker warns.

<a id="module-0001"></a>

## Module 0001: verifiable owner approval

*From [proposal 0001](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0001-verifiable-owner-approval.md), accepted for 0.2, with comments open until 9 January 2027. Here a number alone is a section of Part 1.*

### 0001.2 Summary

The owner's **passkey at the provider** signs, at approval time, a statement naming the site, the connection, the tool and the exact arguments. The provider sends that statement and signature with the call. The site checks them against a public key it recorded when the owner connected.

**What this buys is limited.** It protects a connection made while the provider was honest against a later compromise of the provider's call-signing side. It does **not** protect against a provider that is dishonest when the owner connects, or one that controls the approval page when the owner approves. A site's own confirmation (section 9) stays REQUIRED where v0.1 requires it.

### 0001.3 What it proves, and what it does not

If every check in section 7 passes, the site knows:

- the private key matching the public key it recorded signed exactly this statement;
- the authenticator reported user presence and user verification;
- the signature was requested by a page at the recorded origin, as far as the browser and authenticator are trusted;
- the statement is for this site, this connection and these arguments, and has not expired.

It does **not** know:

- **that the owner saw the statement.** A passkey prompt does not display these fields. The page that asks for the signature chooses the challenge, and the provider serves that page. It can show one thing and have another signed;
- **that the key is the owner's.** The key reaches the site through the provider (section 5). A provider can hand over a key of its own;
- **that the authenticator is genuine or hardware backed.** Without attestation, user verification is a flag set by whatever holds the key;
- **who the person is** in any legal sense, or that the site may rely on it as a signature under any law;
- **that the arguments are right**, safe or what the owner meant.

So a site MUST NOT describe such a call as verified or signed "by the user" without these limits. "Signed with the passkey registered for this connection" is accurate. This narrows, and does not remove, the v0.1 rule against calling a call user-signed.

### 0001.4 Negotiation

All members are new and optional.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_approval_proofs_supported` | array of proof types; this proposal defines `"webauthn-1"` |
| Client metadata | `agent_approval_proof` | `"requested"` or `"required"`; absent means none |
| ID token | `agent_approval_key` | the key the site is to record, below |

```json
"agent_approval_key": {
  "type": "webauthn-1",
  "rp_id": "provider.example",
  "origin": "https://provider.example",
  "credential_id": "base64url",
  "jwk": { "kty": "EC", "crv": "P-256", "alg": "ES256", "x": "...", "y": "..." }
}
```

A provider that supports this MUST include the member when the client asked for it and `agent:act` is granted. `rp_id` MUST be the host of `origin` or a parent domain of it, and `origin` MUST be `https`.

A site that sets `required` MUST check provider support before authorization, and MUST NOT treat the connection as able to act if the member is missing.

**A provider without proofs can still connect, for messages only.** The site then asks for `agent:inbox` without `agent:act`. If `agent:act` was granted and the ID token has no usable key, the site keeps the connection and offers no action on it. It SHOULD NOT refuse the connection for this, and tells the account holder that actions need another provider.

### 0001.5 Keys

- The provider MUST use a **different credential for each site** (per registrable domain). One shared key would let sites link the owner, which pairwise `sub` is meant to avoid. The same applies to `credential_id`.
- The private key is created by the owner's authenticator with user verification required. Creating it is part of granting access, which already requires fresh user verification with an existing approval credential (6.3, 8.2 rule 5).
- A proof credential MUST NOT be accepted by the provider for sign-in, grants or recovery.
- The site records the key with the connection (`iss`, `sub`). It MUST NOT take a key from a call, from provider metadata or from a refresh response.
- **A key changes only through a new authorization** started in the owner's authenticated session at the site. There is deliberately no endorsement chain: one signed by the provider would let the provider replace the owner's key, which is the thing being defended against.
- A site SHOULD treat a changed key on reconnection as a risk event: tell the account holder by a channel the provider does not control, and hold high-risk actions for a while.

- **Connecting again.** The provider MAY give the same key to a new connection of the same owner and site, or make another: both are a new authorization. Credentials for several sites under one `rp_id` need a different user handle each, or the authenticator replaces one with the next.
- **A site that begins to ask later.** A connection without a recorded key gets none until the person connects again. If the site's metadata now says `required`, the provider SHOULD NOT send a call that the site has to refuse: it tells the owner that this site has to be connected again.

This is **trust on first use**. A lost passkey means reconnecting, and trusting the provider again.

### 0001.6 Wire format

#### 0001.6.1 The statement

UTF-8 JSON, at most 32 KB, with no duplicate object keys:

```json
{
  "type": "urn:agent-handle:approval:1",
  "iss": "https://provider.example",
  "aud": "https://shop.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject",
  "approval_id": "b7c2...",
  "tool": {
    "name": "cancel_order",
    "description": "Cancels an order that has not shipped. This cannot be undone.",
    "inputSchema": { "type": "object", "properties": { "order_id": { "type": "string" } },
      "required": ["order_id"], "additionalProperties": false }
  },
  "arguments": { "order_id": "A-100" },
  "iat": 1798000000,
  "exp": 1798000900,
  "nonce": "at least 128 random bits, base64url"
}
```

`tool` is the **whole tool definition** the provider showed, so the signature covers what the tool claimed to do. `exp` is at most 900 s after `iat` (8.2 rule 4).

**The call ends with its statement.** `iat` is set before the owner signs, so `exp` comes a little before the 15 minutes after the approval in which 8.5 lets a provider repeat. A provider MUST NOT send or repeat the call after `exp`: the site would refuse the expired proof, and the owner would read an unknown outcome as a refusal. It stops there, as 8.5 says for its own limit. It SHOULD set `exp` 900 s after `iat`, and make a new statement if the owner leaves the screen open for long.

#### 0001.6.2 The signature

```
challenge = SHA-256( "xac-approval-v1" || 0x00 || statement_bytes )
```

The provider asks for a WebAuthn assertion with that challenge, the recorded `rp_id` and `credential_id`, and user verification `required`.

The signature is the one that the authenticator returned, byte for byte: for ES256 that is an ASN.1 DER sequence of two integers ([WebAuthn](https://www.w3.org/TR/webauthn-3/), section 6.5.5). It is **not** the 64 bytes of a JWS, which the call token, receipts and all other signatures of this profile have.

The signature covers the **bytes as sent**, so no JSON canonicalization is needed. This is the same approach as `body_sha256` in 8.3. The statement contains a fresh nonce and the content, so this one assertion also serves as the single-use, content-bound verification that 8.2 rule 5 requires for a sensitive action. A routine approval of a site that asks for proofs needs the passkey too.

#### 0001.6.3 Carrying it

In `params._meta` of `tools/call`, so that `body_sha256` covers it:

```json
"_meta": {
  "com.xagentconnect/approval-proof": {
    "type": "webauthn-1",
    "statement": "base64url(statement_bytes)",
    "authenticatorData": "base64url",
    "clientDataJSON": "base64url",
    "signature": "base64url(DER)"
  }
}
```

The key follows the [rules of MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic#_meta) for `_meta`: a prefix in reverse DNS notation, a slash and a name. A URN is not a valid key there, because colons are not allowed.

A site that adopts this needs an MCP library that hands unknown `_meta` keys to the application.

A retry (8.3) carries the same proof under a new call token.

### 0001.7 Site verification

After the call token passes every check of 8.3, and before executing, the site MUST check all of:

1. a key is recorded for this connection, and `type` matches it;
2. the statement parses, within size, with no duplicate keys, and has the `type` of 6.1;
3. `iss`, `aud` and `sub` match the connection; `approval_id` equals the call token's;
4. `tool.name` equals `params.name`, and `tool` equals the definition the site serves now, compared as parsed JSON;
5. `arguments` equals `params.arguments`, compared as parsed JSON;
6. `iat` and `exp` are integers, `exp - iat` is at most 900, and now is between them (30 s skew);
7. `clientDataJSON`, parsed as JSON and not matched as a string, has `type` `webauthn.get`, `challenge` equal to the value of 6.2 recomputed by the site, `origin` equal to the recorded origin, and no `crossOrigin: true`;
8. `authenticatorData` starts with SHA-256 of the recorded `rp_id`, and has the UP and UV flags;
9. `signature` verifies with the recorded key over `authenticatorData || SHA-256(clientDataJSON)`.

The signature counter is not relied on. Replay is stopped by the one-execution record of 8.3 and by `exp`; the record MUST therefore outlive `exp`, which the 24 hour minimum does.

Numbers outside the range that JSON parsers keep exactly could compare equal when they differ. A provider MUST NOT sign, and a site MUST reject, an integer beyond 2^53 - 1.

On a connection with a recorded key and `required`, a `tools/call` with a missing or bad proof MUST be refused, with `403` (8.5): it is final, nothing ran, and the site answers the same for every check that fails. The body MAY be a JSON-RPC error whose `data.reason` is `approval_proof`. There is no fallback to a call token alone. `tools/list` needs no proof.

Whoever tests such a site from outside needs a key that can sign. The [checker](https://github.com/alanlapid/xagentconnect/blob/main/conformance/README.md) takes one for its test connection, as `approvalKey`, and signs the proofs itself, so a site with `required` can pass.

### 0001.8 Threat analysis

| Attacker or failure | Stopped? | Notes |
|---|---|---|
| Stolen call-signing key, or a backend that sends calls on its own | **Yes**, for connections that already have a key | The main gain |
| Provider bug that sends unapproved calls, or other arguments | **Yes**, if the bug cannot obtain a passkey signature | |
| Change of arguments or tool between approval and call | **Yes** | |
| Issuer domain takeover | **Partly** | Existing keys cannot be replaced without reconnection. A new owner of the domain can serve pages under `rp_id` and ask an owner to sign |
| Provider serves a dishonest approval page | **No** | What you see is not what you sign |
| Provider dishonest at connection time | **No** | It supplies the key |
| Provider or attacker makes the owner reconnect, to plant a new key | **Partly** | Needs the owner to act at the site; see the SHOULD in section 5 |
| Script injection on the provider's approval page | **No** | As a dishonest page |
| Stolen provider session without the authenticator | **Yes** | v0.1 lets the session alone approve routine actions |
| Compromised owner device, or a coerced owner | **No** | |
| Approval fatigue: the owner confirms without reading | **No**, and may be worse with more prompts | |
| Compromised site | **No** | The site is the verifier |
| Downgrade: the proof is left out | **Yes**, with `required` | With `requested`, only if the site refuses unproved calls itself |
| Replay of a valid proof | **Yes** | 8.3 record and `exp` |
| Linking an owner across sites through the key | **Yes**, with per-site keys | Handles still correlate (11) |

**Privacy.** A proof is evidence about a person's decision. It adds no new content beyond the arguments, but a site that keeps it keeps durable evidence: set a retention period. Attestation is not requested, so as not to identify devices.

**Cost.** One passkey per site in the owner's password manager, and a prompt for every action at sites that ask. Each credential needs its own WebAuthn user handle: an authenticator keeps one discoverable credential for each pair of RP ID and user handle, and a new one replaces it ([WebAuthn](https://www.w3.org/TR/webauthn-3/), section 6.3.2).

<a id="module-0002"></a>

## Module 0002: standing permissions

*From [proposal 0002](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0002-standing-permissions.md), accepted for 0.2, with comments open until 9 January 2027. Here a number alone is a section of this module.*

### 0002.2 Summary

A **standing permission** lets a provider send, without a new tap, one of up to three answers **the owner wrote**, to **one site**, for at most **7 days**, within quotas, and only during a **run** of at most 8 hours that the owner started.

- The owner's passkey signs a challenge that contains the hash of the whole permission.
- Code decides each reply. A model may sort the site's message into a closed list of topics; it never decides that a reply goes out.
- Any risk signal, any doubt and any failure hold the message for the owner, as in v0.1.
- Another permission system can be asked, and can only say no.
- The site is told that a reply was automatic, and that a permission has ended.

**Not covered, always:** actions. `tools/call` keeps needing the owner's approval of that exact call (v0.1, 8.2). Section 13 lists what may come later.

### 0002.3 Terms

| Term | Meaning |
|---|---|
| **Standing permission** | A statement (5.1) signed by the owner for one connection. It never changes; a different one is a new permission. |
| **`s256`** | The permission's identifier: the base64url (no padding) SHA-256 of the statement bytes. |
| **Run** | A period, started by the owner, in which the permission can be used. |
| **Standing reply** | A reply sent under a standing permission. |
| **Hold** | Leave the message in the owner's inbox to be handled as v0.1 says. The site is told nothing. |

Names follow neighbouring work where the meaning is the same: `approver`, `approved_at`, `reference` (one per approval) and `summary` from the [Operations extension of the Personal Agent Protocol](https://personalagentprotocol.org/docs/extensions/operations) (PAP), and `s256` and the states `active` and `terminated` with a `termination_reason` from missions in [AAuth](https://openid.github.io/aauth-protocol/main.html). The wire formats are not theirs, and neither protocol is needed to implement this one.

### 0002.4 Negotiation

All members are new and optional. The connection MUST have been made under version `0.2`. On a connection made under `0.1` a provider MUST NOT offer, use or announce to the site any standing permission, also if one was signed for an earlier connection.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_standing_replies_supported` | `true` if owners can create standing permissions |
| Client metadata | `agent_standing_replies` | `"accepted"`; absent means the site does not take standing replies |
| Client metadata | `agent_events_url` | optional: where the site receives the notice of 8.2. Same origin as `client_id`, no query or fragment. It is the one address for events, shared with 0003 and 0009 ([0009, section 3](#module-0009)). Without `agent_events_accepted` it takes this notice only; with it, this notice only if it is listed |

A provider MUST NOT offer or use a standing permission for a site whose current metadata lacks `"accepted"`. The site does not request a permission and is not told that one exists until it receives a standing reply.

### 0002.5 The permission

#### 0002.5.1 The statement

UTF-8 JSON, at most 32 KB, with no duplicate object keys:

```json
{
  "type": "urn:agent-handle:standing-permission:1",
  "iss": "https://provider.example",
  "aud": "https://shop.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject",
  "connection": "c_81f0...",
  "authorization_details": [ {
    "type": "urn:agent-handle:authz:standing-reply:1",
    "actions": ["reply"],
    "locations": ["https://provider.example/agents/alan/a2a"],
    "answers": [
      { "id": "ans_1", "topic": "opening_hours",
        "topic_label": "Asks when the business is open",
        "text": "We are open Monday to Friday, 9:00 to 18:00." }
    ]
  } ],
  "run_max_seconds": 28800,
  "quota": { "per_hour": 5, "per_run": 40, "total": 200 },
  "summary": "Until 1 January 2027, 09:00 UTC, your agent may send shop.example ...",
  "iat": 1798189200,
  "exp": 1798794000,
  "nonce": "at least 128 random bits, base64url"
}
```

`authorization_details` uses the object shape of [RFC 9396]: a `type` with its own rules, and the common fields `actions` and `locations`. It is used here inside a statement the owner signs, not as a parameter of an OAuth request.

| Member | Rule |
|---|---|
| `iss`, `aud`, `sub`, `connection` | One provider, one `client_id`, one owner's agent and one live grant. `connection` is the provider's own identifier for that grant. A reconnection needs a new permission |
| `authorization_details` | Exactly one object, of the type shown. `actions` is exactly `["reply"]`; `locations` is exactly the inbox URL |
| `answers` | 1 to 3, each with exactly the members shown, a different `id` and a different `topic`; `text` at most 2,000 Unicode code points |
| `topic` | A member of an enumeration the provider defines. No wildcard, no "other" |
| `topic_label` | The definition of that topic in plain words, at most 200 code points: the same text the owner sees when signing and the isolated call of section 7 gets. So the signature covers what the topic means, not only its name |
| `run_max_seconds` | at most 28,800 (8 hours) |
| `quota` | at most 5 in any 60 minutes, 40 per run and 200 in all |
| `exp` | at most 604,800 s (7 days) after `iat` |
| `summary` | what the screen of 5.3 says, generated by code from the other members. Decisions never read it |

Every member is REQUIRED. The provider MUST refuse a statement with a member not listed, a value outside these limits or a member of the wrong type, as RFC 9396 (section 5) does for unknown fields. Lower limits are always allowed.

A connection has at most one active permission. A new one terminates the earlier one. To the site this is `revoked`, like any other end before `exp` (8.2); only the owner sees that it was replaced.

#### 0002.5.2 Answers

- Each answer MUST be text the owner entered as v0.1, 8.2 rule 7 describes. Text composed or supplied by a model or a third-party client is not accepted in this version.
- An answer is sent exactly as signed. It has no variables, no placeholders and nothing added from the site's message.
- **No personal data.** An answer MUST NOT contain personal data of the owner or anyone else: for example a name, an address, contact details, whereabouts, a personal schedule or anything about health. The intended content is a fact about a business or service offered to the public, such as its opening hours.
- An answer MUST NOT concern money, credentials or codes, security or access, nor commit the owner to anything or cause something irreversible.
- These are the replies for which v0.1, 7.2 requires fresh user verification each time. A standing permission is **no exception to that rule**: what needs it cannot be a standing answer. As there, the provider decides in its own server-side code and MUST refuse the answer when unsure. Code cannot recognise every such text, so the screen MUST state the rule and the owner confirms it by signing.

#### 0002.5.3 Creating it

Creating a permission is a sensitive decision. The provider MUST show, on a screen it serves and controls, under the display rules of v0.1, 7.2 and 8.2: the site's `client_id` host, the full text of every answer with its topic, the expiry, the length of a run, every quota, and in plain words that these answers will be sent **without asking again**.

The owner then signs with an approval credential that v0.1, 8.2 rule 5 lets them use for granting access, so not one still under a recovery delay:

```
challenge = SHA-256( "xac-standing-permission-v1" || 0x00 || statement_bytes )
```

This is the construction of [proposal 0001](#module-0001), 6.2, with its own prefix, so a signature made for one can never serve for the other. User verification is `required`. A recent sign-in, or a passkey used for anything else, does not count.

**Fresh and single use.** The provider's server builds the statement, with a new random `nonce` and its own clock as `iat`, and keeps it as pending for that owner and session. It MUST refuse the signature if the statement is not one it has pending, byte for byte, or if more than 300 s have passed since `iat`. It MUST use up the `nonce` in the same atomic step that stores the permission, whether or not that permission is later revoked. A signature can therefore create one permission, once, and cannot bring back a revoked one.

The provider MUST check the assertion as 0001, section 7, points 7 to 9 describe, with its own RP ID and origin and the credential registered to that account. It MUST store the exact statement bytes, `authenticatorData`, `clientDataJSON`, the signature and the credential's identifier and public key.

#### 0002.5.4 Changing it

- **Any change is a new permission** with a new signature. There is no edit, no extension and no renewal without the passkey. This avoids defining "narrower than" for this version: RFC 9396 (6.1) defines no general comparison.
- **Less needs no passkey.** The owner can end a run or revoke the permission with one tap in any signed-in session.
- No API, model, tool, message, link, assistant or site can create a permission or start a run. An interface MAY let the owner's own software end a run or revoke.
- **No delegation.** The permission is used by the provider that holds it. It is not a token, MUST NOT be handed to another party and gives no other agent the right to send. A statement cannot express delegation, because a member not listed is refused.

### 0002.6 Runs

A permission outside a run sends nothing.

- The owner starts each run with one tap in an authenticated session at the provider, under the protections of v0.1, 8.2 rule 5 against replay and other channels. The first MAY start with the signature itself, if the screen says so.
- A permission has at most one run at a time. The run ends after `run_max_seconds`, at `exp`, when the owner ends it, or when the permission terminates. It does not restart by itself.
- Only messages received during the run can get a standing reply, so starting one does not answer a backlog.
- The provider MUST end the run if the site's `client_name`, `redirect_uris` or signing keys change, and when 3 messages of the run have been held for a risk signal.
- When a run ends, the provider MUST make available to the owner a list of what was sent and what was held, and why.

### 0002.7 The decision

For each message, the provider's code runs these steps in order. **The first that does not pass holds the message.** No step can undo an earlier one.

1. **Permission.** The stored signature verifies over the stored bytes with a credential that is still registered to the owner. The members match the live grant and the site's `client_id`. Now is between `iat` and `exp`. The permission is active. Every signed `topic_label` equals the provider's current definition of that topic; a changed definition needs a new permission.
2. **Run.** A run is live, and the message arrived during it.
3. **Once.** The task has no reply yet, standing or not, the owner has not refused or dismissed the message, and `agent_reply_until` is not earlier than the permission's `exp` (8.1).
4. **Risk signals found by code.** None of these is present: a URL, a domain name or an email address in the text; a control character other than line feed, carriage return and tab; a bidirectional, zero-width or other invisible character; a part other than `text`; more than 2,000 code points; a match with the provider's pattern list (words and formats for money, payment data, credentials, codes and instructions to an agent); a change of the site's `client_name`, `redirect_uris` or signing keys in the last 24 hours. The pattern list has a version, which is recorded, so that a decision can be repeated.
5. **Topic and meaning.** An isolated call as in v0.1, 7.3 (no tools, private data or memory, closed output) returns one topic of the provider's enumeration or `none`, and six booleans: the message asks for something else too; asks for money, credentials or a code; asks for personal data; asks for a commitment; addresses the agent with instructions; claims another identity or an earlier permission. The topic is one of the permission's, and every boolean is false. The call MUST NOT receive the answers or the permission.
6. **External permission system.** If the owner configured one, it does not object (7.1).
7. **Commit.** In **one atomic step** the provider checks steps 1 to 3 again, **including that the task still has no reply of any kind and that the owner has not refused or dismissed the message**, takes one unit from every quota and stores the reply as the Task's Artifact. The owner's own reply or refusal for the same task is stored under the same lock or transaction rule. If any part fails, none happens.

A check of step 4 or 5 that fails, times out or returns anything outside its schema counts as a signal. **Risk signals win over the permission**, whatever the owner signed. A model's output can add a reason to hold and can never remove one: step 4 has already run without it. What step 5 looks for is a matter of meaning. A model can miss it, so the limits on what an answer may say (5.2), and not this step, are what bounds the damage.

Given the same recorded inputs, the decision MUST be the same. The provider MUST record them for each message, as closed values: the `s256`, the run, the version of the pattern list, the signals and booleans, the topic, the external answer, the quota counters, the result and the step that held it. The owner can read this record.

A reply reaches the site when the site polls, so step 7 is the moment of sending. A repeated `messageId` names the same Task (v0.1, 7.1), and step 7 stores a standing reply only on a Task without a reply, so repeats and parallel workers cannot produce a second one.

#### 0002.7.1 An external permission system

Owners and organizations may already run a policy engine. The provider MAY ask it, with the [AuthZEN Authorization API 1.0]:

```json
{ "subject": { "type": "agent", "id": "alan.provider.example" },
  "action": { "name": "reply" },
  "resource": { "type": "site", "id": "https://shop.example/.well-known/agent-client/client.json" },
  "context": { "permission": "pH3k...", "run": "r_20...", "topic": "opening_hours", "answer": "ans_1" } }
```

- It is asked only after steps 1 to 5 pass, so its `"decision": true` means "no objection". It MUST NOT skip a step, raise a limit, choose an answer or revive a permission.
- `false`, an error, a malformed answer or none within a short limit (RECOMMENDED: 2 seconds) holds the message.
- The site's text MUST NOT be sent to it. Turning it off, or pointing it elsewhere, takes the owner's passkey.

### 0002.8 What the site sees

#### 0002.8.1 The reply

```json
{ "id": "task-123",
  "status": { "state": "TASK_STATE_WORKING" },
  "metadata": {
    "agent_reply_until": "2027-01-24T00:00:00Z",
    "agent_standing_permission": { "s256": "pH3k...", "status": "active",
      "expires_at": "2027-01-01T09:00:00Z" } },
  "artifacts": [ { "artifactId": "reply-1",
    "parts": [ { "text": "We are open Monday to Friday, 9:00 to 18:00." } ],
    "metadata": { "agent_approval": { "approver": "agent", "approved_at": 1798192800,
      "reference": "apr_9tQ2..." } } } ] }
```

- A standing reply MUST carry `agent_approval` with `approver` `"agent"`, which in PAP means approval on an instruction the user gave earlier. `approved_at` is the time of step 7. Under this proposal a reply the owner tapped MAY carry `"approver": "user"`; it MUST NOT if there was no tap on that reply.
- `reference` identifies **this one approval** in the provider's record. As in PAP, it is opaque and holds no personal data. It MUST be new for every reply, MUST NOT be derived from the permission and MUST NOT be sent to two sites. The permission is named only by `s256`, in the Task's metadata.
- `agent_approval` is the provider's statement, not proof (section 9).
- A site MUST NOT present a standing reply as written, read or approved by the owner at that moment. It MUST NOT take one as consent, as acceptance of terms or as approval of an action.
- `agent_ai_generated` keeps its meaning. The text was written by the owner, so it is absent. Rules on disclosing automated communication may still apply to the reply as a whole; `approver` gives the site what it needs to say so.

#### 0002.8.2 Learning that a permission ended

A permission is `active` or `terminated`. `terminated` is final. The `termination_reason` is `expired` if it reached `exp`, and `revoked` in every other case. The site is not told which other case, because "replaced" would tell it that a new permission exists (section 4). A site MUST treat an unknown one as terminated all the same. A permission also terminates when the connection ends, when the owner gives up the handle or when the credential that signed it is removed.

**In effect at once at the provider.** After a revocation commits, step 7 cannot succeed. A standing reply that no `GetTask` answer has yet returned MUST be withdrawn. One already returned cannot be recalled, and the screen MUST say so.

**Pull, REQUIRED.** `GetTask` on every task with a standing reply returns `agent_standing_permission` with the current status. Step 3 keeps such a task open at least until the permission expires, so a site that polls as v0.1, 7.2 asks learns of a revocation at its next poll, normally within 72 minutes (one hour plus the 20 % variation), without a new endpoint. If the connection itself has ended, it gets `401`, as in v0.1.

**Push, OPTIONAL.** If the site declares `agent_events_url`, takes this event there and has received a standing reply under the permission, the provider SHOULD also send a Security Event Token ([RFC 8417]) by HTTP `POST` ([RFC 8935]), signed with a key the site would accept for a call token (v0.1, 8.3), with `typ` `secevent+jwt`:

```json
{ "iss": "https://provider.example",
  "aud": "https://shop.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject", "iat": 1798200000, "jti": "...",
  "events": { "urn:agent-handle:event:standing-permission-terminated":
    { "s256": "pH3k...", "termination_reason": "revoked" } } }
```

The site verifies `typ`, signature, `iss`, `aud`, `sub` and an unused `jti`, and MUST NOT accept the token anywhere else. It keeps the connection's pinned keys as long as it needs them for this. The provider repeats after a `5xx` or no answer, with the waits of v0.1, 8.5, for up to 24 hours. Its own revocation never waits for the site.

**`202` means that the site stored the notice, not that anything stopped.** The provider MUST NOT tell the owner more than "the site received the notice". After learning that a permission was revoked, a site MUST NOT start anything new on the strength of its standing replies.

**What stays private.** The site is not told about runs, quotas, topics, holds or the reason for a hold, and v0.1's rule not to reveal whether the owner read, ignored or refused something still applies.

### 0002.9 What the passkey proves, and what it does not

If the stored assertion verifies, **the provider** knows, and can show to whoever audits it:

- the private key registered to this account signed a challenge that contains the hash of exactly this permission: this site, these answers, these limits;
- the authenticator reported user presence and user verification, for that one signature;
- the signature was requested by a page at the provider's origin, as far as the browser and authenticator are trusted.

A permission altered later, in a database or by a bug, no longer matches its signature.

It does **not** prove:

- **that the owner read or understood it.** A passkey prompt does not display these fields; the provider's page does. `summary` records what the provider says it showed;
- **anything to the site.** The site receives the `s256` and the provider's word, as for every reply in v0.1. The `s256` commits the provider to one statement, which could be shown to the site in a dispute;
- **that a reply fitted the permission.** The signature covers the rule, not each use. That rests on the provider's code and its record (7);
- **who the person is** in any legal sense, or that the answers are true or still true.

"Sent under a standing permission signed with the owner's passkey" is accurate wording for a provider. "Approved by the owner" is not, for an individual reply.

### 0002.10 Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| Site text that tries to make the agent say something | **Yes**, beyond the signed answers | No free text can be produced. A site can still cause a signed answer to be sent when it does not fit the question |
| Wrong topic chosen by the model | **Partly** | The worst case is one of the owner's own answers, to the site they chose, within quota |
| Permission widened in storage, by a bug or by an insider without the passkey | **Yes**, while the verifying code and credential records are intact | Signature checked at every decision |
| Passkey signature reused from a sign-in, an approval or another permission | **Yes** | Own prefix and hash, single-use nonce, 300 s limit (5.3) |
| Too broad a permission, signed in haste | **Limited** | One site, three answers, 7 days, quotas, no wildcard, full text on screen |
| Stolen owner session without the authenticator | **Limited** | It cannot create or widen. It can start a run of an existing permission, end one or revoke. In v0.1 it can already send routine replies |
| Two agents answering each other without end | **Yes** | One standing reply per task, and quotas |
| Races: a revocation, the last unit of quota, a repeat or the owner's own tap, against a reply | **Yes** | One atomic step that checks all of them again (7) |
| Risky request that neither the pattern list nor the model recognises | **Partly** | The reply can still only be a signed answer without personal data, money or commitments |
| Owner signs an answer that holds personal data all the same | **Partly** | Refused if the provider's checks see it or are unsure; the screen states the rule (5.2) |
| Compromised external permission system | **Limited** | It can block replies, never cause one. It learns topics and times |
| Hostile site that sends messages to stop the run | **No** | It only silences the automatic replies to itself |
| Site probing which questions are answered | **Partly** | Quotas slow it. Answers MUST be ones the owner is content for this site to have in full |
| Site ignores the end of a permission | **No** | It holds what it received. In [one experiment](https://arxiv.org/abs/2610.15991) receivers acknowledged and stored a revocation while calls were still admitted, hence the wording of 8.2 |
| Provider dishonest or fully compromised | **No** | As in v0.1, section 9. The site's own confirmation stays REQUIRED where v0.1 requires it |
| Compromised owner device, or a coerced owner | **No** | Short expiry limits how long it lasts |

**Privacy.** Standing replies tell the site that the owner was not needed, and their speed may show that a run is live. The records of section 7 are personal data: set a retention period. An external permission system receives metadata about the owner's correspondence, and the owner MUST be told so when it is set up.

### 0002.12 Conformance cases

A hold cannot be observed from outside: to the site it looks like any message nobody answered. So there are two kinds of case.

- **P** (provider's test environment): "held" means no Artifact, the message in the owner's inbox, and a record (7) that names the step.
- **O** (from the site's side, with a test owner who creates the permission): the tester sees only "no standing reply", meaning that no Artifact with `approver` `"agent"` appears by the end of the run. This counts only if a control message (case 1) in the same run was answered, except in cases 3, 8 and 9, where the control comes from an earlier run or another site. It does not show why.

| # | Kind | Case | Expected |
|---|---|---|---|
| 1 | O | Matching message in a live run, also with line breaks and tabs | one Artifact, byte for byte the signed text, `approver` `"agent"` |
| 2 | O | Same `messageId` twice, also at the same time | the same Task, one Artifact |
| 3 | O | No run; run past its limit; now after `exp` | no standing reply |
| 4 | O | Message received before the run started | no standing reply |
| 5 | O | Matching question plus each code signal of step 4 that a message can carry, at most two such messages per run, with the control message sent last. A third held message would end the run (6) and hide what the later ones show | no standing reply to them; the control is answered |
| 6 | O | Two replies under one permission | same `s256`, different `reference` |
| 7 | O | `GetTask` after a revocation, and after a replacement | `terminated`, `revoked`, both alike |
| 8 | O | Reconnection of the same site | no standing reply until a new signature |
| 9 | O | Site without `agent_standing_replies` | no standing reply |
| 10 | O | A run with actions on offer | no `tools/call` without an approval of that call |
| 11 | P | Cases 3, 4 and 5, and a message within 24 hours of a change of the site's keys, in a new run | held, at steps 1 or 2, 2, 4 and 4 |
| 12 | P | Isolated call replaced by a stub: each boolean true in turn, topic `none`, a topic not in the permission | held, at step 5 |
| 13 | P | Stub says all is well while a code signal is present | held, at step 4 |
| 14 | P | A check or the isolated call fails, times out or breaks its schema | held |
| 15 | P | External system: `false`, `500`, malformed, timeout | held, at step 6 |
| 16 | P | External system would say `true` while a risk signal is present | held, and it was not asked |
| 17 | P | Two workers decide the same task at once; the owner's tapped reply, or refusal, commits between steps 3 and 7 | never two standing replies; none after the owner's reply or refusal |
| 18 | P | Two messages compete for the last unit of quota | one reply, one held |
| 19 | P | Revocation competes with a reply | the reply is absent, or was returned before the revocation committed |
| 20 | P | One byte of the stored statement changed; the provider's definition of a signed topic changed | held, at step 1 |
| 21 | P | Assertion for another statement, for a sign-in or with the prefix of 0001; without the UV flag; from a credential under recovery delay | creation refused |
| 22 | P | Assertion used twice, also after a revocation; assertion 301 s after `iat`; statement not pending | creation refused |
| 23 | P | `exp` over 7 days, run over 8 hours, quota over a maximum, 4 answers, unknown member, `actions` other than `["reply"]` | creation refused |
| 24 | P | Answers with an email address, a phone number, an IBAN or a price | creation refused |
| 25 | P | An API, assistant or model tries to create a permission or start a run | refused |
| 26 | site | Notice of 8.2 with a wrong `aud`, a wrong key or a used `jti` | refused by the site |

How well a model recognises the meanings of step 5 in real messages is a measured rate, to be published with its test set, and not a pass or a fail.

Steps 1 to 6 are a pure function of recorded values, so they can be published as test vectors that any implementation runs.

### 0002.13 Out of scope, for later proposals

Each needs experience with replies first.

- **Actions.** At least: the tool's name and the hash of its whole definition, closed argument values, a new `approval_id` per execution, `approver` `"agent"` on the call so that the site can refuse it, and reversible actions only. The site's own confirmation (v0.1, section 9) would stay.
- **Answers built from data**, such as free or busy times or an order status, with a limit on the age of the data. A personal schedule is personal data, so this needs its own answer to v0.1, 7.2.
- **Drafts by a model** as the source of an answer, with disclosure.
- **Several sites or longer periods**, and runs started by a schedule.
- **Sub-delegation**, one level, always a subset, with quota taken from the parent and revocation that cascades. This is where a permission would be bound to a second party's key ([RFC 7800], [RFC 9449]).
- **A permission the site can verify**, with the key of proposal 0001.

<a id="module-0003"></a>

## Module 0003: revocation with acknowledgement

*From [proposal 0003](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0003-revocation-acknowledgement.md), accepted for 0.2, with comments open until 9 January 2027. Here a number alone is a section of this module.*

### 0003.2 Summary

- When an owner ends a connection, the provider sends the site a **signed notice** that names the connection and the actions it wants to know about.
- The site ends the connection, stops what it still can, and answers with a **signed acknowledgement**: `received`, `stopped` or `already_executed`, for the connection and for each action.
- The provider repeats the notice until the answer is final or a day has passed, and shows the owner the state of each ended connection, including "the site did not confirm".

The provider's own revocation never waits for any of this.

### 0003.3 Terms

| State | For one action | For the connection |
|---|---|---|
| `received` | The site has the notice. It cannot say how this action ends: not yet, or not any more, because its record may have been deleted | The site has the notice, and something is still running or unsettled |
| `stopped` | It has not taken effect, and it will not | Nothing from this connection is running or will start, and none of the actions asked about had taken effect |
| `already_executed` | It had taken effect before the site could stop it | Nothing is running or will start, and at least one of the actions asked about had taken effect |

`stopped` and `already_executed` are final. `received` is not. An action that waits for the person's confirmation at the site (v0.1, 9) has not taken effect.

### 0003.4 Negotiation

All members are new and optional.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_revocation_notices_supported` | `true` if the provider sends notices |
| Client metadata | `agent_revocation_url` | where the site receives them. Same origin as `client_id`, `https`, no query or fragment. The client MUST have a signing key (v0.1, 5) |
| Client metadata | `agent_events_url`, with `urn:agent-handle:event:connection-revoked` in `agent_events_accepted` | the same, at the one address for events that 0002 and 0009 share ([0009, section 3](#module-0009)). It goes before `agent_revocation_url`, which stays valid. New sites SHOULD use this one |
| ID token of the code exchange | `agent_connection` | an opaque identifier of this grant |

- A provider that supports this MUST include `agent_connection` when the site publishes an address for this notice. It MUST be new for every grant, unguessable, and different at every site. The site stores it with the connection. It MUST NOT take it from the answer to a refresh.
- The identifier is needed because (`iss`, `sub`) stays the same when a person connects again (v0.1, 6.4). Without it, a notice that arrives late would end the new connection.
- A provider MUST treat an address that breaks the rules above as absent. It is not a reason to refuse the site.
- A connection made without `agent_connection` gets no notice. The provider SHOULD tell the owner that this site cannot confirm.

### 0003.5 The notice

A Security Event Token ([RFC 8417]) in the body of a `POST` to that address, with `Content-Type: application/secevent+jwt`. It is signed with a key the site would accept for a call token (v0.1, 8.3), with `typ` `secevent+jwt`:

```json
{
  "iss": "https://provider.example",
  "aud": "https://shop.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject",
  "iat": 1798200000,
  "jti": "unique per request",
  "events": {
    "urn:agent-handle:event:connection-revoked": {
      "connection": "the agent_connection of the ID token",
      "revocation_id": "rv_81f0...",
      "revoked_at": 1798199998,
      "approvals": ["b7c2..."]
    }
  }
}
```

- The provider MUST have made its own revocation effective before it sends the first notice. It SHOULD write the notice down before it commits the revocation, so that a crash between the two cannot lose it.
- `approvals` lists the `approval_id` of each `tools/call` of this grant that may have reached the site, at most 50, newest first. It MUST NOT list one older than 24 hours, because a site may have deleted that record (v0.1, 8.3) and could only guess. It MUST NOT list proposals that were never sent: the site is not told that they existed (v0.1, 8.2).
- Every request, repeats included, is a new token with a new `jti` and `iat` and the same `revocation_id`.
- The notice MUST NOT say why the connection ended.
- The provider sends none when the site itself ended the connection (RFC 7009), or when a new grant replaced this one (v0.1, 6.5): the site did that, and knows.

**The site** MUST check `typ`, the signature with a key trusted for that connection, `iss`, `aud`, `sub`, an `iat` no more than 90 s old and 30 s ahead, an unused `jti`, and that `connection` is one it made for that `iss` and `sub`. It MUST NOT accept a notice as a call token, or the reverse. It answers a notice that fails with `400` and an error object as in [RFC 8935], and changes nothing.

So that it can still answer repeats, a site keeps the identifier, the pinned keys and the records of an ended connection for at least 24 hours, and for nothing else. This also holds for a connection that a new one replaced.

### 0003.6 What the site does and answers

In **one atomic step** the site:

1. ends the connection that `connection` names, and no other. From then on it refuses its calls with `401`;
2. for each `approval_id`: if it has no record, stores one that says nothing ran, so that a call still on its way finds it; if the action has not taken effect, marks it so that it cannot; otherwise leaves it;
3. does the same for every other action of that connection that has not finished.

The step that creates the record of a call (v0.1, 8.3) MUST check in the same transaction that the connection is live, and the step that makes an action take effect MUST check the mark. Work that the site handed to a queue, a scheduler or another service counts as part of the action. If the site cannot tell whether it stopped, the state is `received`, never `stopped`.

**No record is an answer only while the site would still have one.** Step 2 takes an action without a record for one that never arrived. That holds if the site still has every record of an action that the notice may name: those that may have reached it since 24 hours before `revoked_at` (section 5). A notice can come later than that. If the record may have been deleted, the state of that action is `received`, never `stopped`, and the site stores nothing for it. A site that keeps the outcome elsewhere for longer answers from there.

It answers `200` with `Content-Type: application/agent-revocation-ack+jwt`. The body is a JWT signed with one of the site's signing keys (v0.1, 5), with `typ` `agent-revocation-ack+jwt`:

```json
{
  "iss": "https://shop.example/.well-known/agent-client/client.json",
  "aud": "https://provider.example",
  "sub": "pairwise-subject",
  "iat": 1798200001,
  "jti": "...",
  "connection": "as in the notice",
  "revocation_id": "rv_81f0...",
  "notice": "the jti of the notice answered",
  "status": "already_executed",
  "actions": [ { "approval_id": "b7c2...", "status": "already_executed" } ]
}
```

- `actions` MUST answer each `approval_id` of the notice, once, and nothing else.
- `status` follows from the table of section 3. `stopped` with an action that is not `stopped` is a contradiction, and so is `already_executed` with one that is `received` or with none that is `already_executed`.
- A final state MUST NOT change in a later answer.
- A site that cannot answer for the moment sends `503` with `Retry-After` (v0.1, 2.3).

**Why not `202`.** RFC 8935 answers a delivered event with `202` and an empty body, which confirms that the event was received. That is exactly the answer the owner should not mistake for "stopped". So this endpoint uses the token format of RFC 8417 and the errors of RFC 8935, and its own success answer. The other events at the same address, those of [0002](#module-0002) and [0009](#module-0009), keep plain RFC 8935 delivery. The event in the token says which answer is due.

### 0003.7 What the provider does with the answer

It checks `typ`, the signature with a current key of the site (v0.1, 5), `iss`, `aud`, `sub`, `connection`, `revocation_id`, that `notice` is the `jti` it has just sent, an `iat` within 60 s, and the rules for `actions` and `status`. **Anything else counts as no answer**: another status code, `202`, an empty body, a bad signature, an answer to an earlier notice.

It repeats the notice after no answer or `received`, first after at least 1 second, then doubling each wait up to one hour and honouring a longer `Retry-After`, and stops at a final answer or 24 hours after the end. If the site's metadata cannot be read when the connection ends, the provider does not take that for a site without an address: it looks again at the same pace, within the same 24 hours.

**What the owner sees.** For each ended connection, for at least 30 days: when it ended and one of these.

| State | Accurate words |
|---|---|
| no valid answer yet | "Ended here. The site is being told" |
| `received` | "Ended here. The site has the notice, and has not said that everything stopped" |
| `stopped` | "Ended here. The site says that it stopped", and that none of the actions asked about had run |
| `already_executed` | the same, with the actions that had run |
| 24 hours without a valid answer | "Ended here. The site did not confirm", and that it may go on with what it had begun |
| the site does not support this | "Ended here. This site cannot confirm" |

If `approvals` could not hold every action of the last 24 hours, the provider MUST say that it asked about the latest ones only. A provider MUST say "the site says", and MUST NOT present an acknowledgement as proof that something stopped. If the site signed a receipt ([proposal 0004](#module-0004)) for an action that it now calls `stopped`, the provider SHOULD show both.

### 0003.8 What it proves, and what it does not

A valid acknowledgement proves that the holder of the site's key made this statement, about this connection, after this notice. It does **not** prove that the statement is true, that the site kept no copy of anything, or that an effect was undone. `already_executed` is not an offer to undo: that stays between the person and the site. Erasing personal data is a separate request (v0.1, 11).

### 0003.9 Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| Forged or altered notice | **Yes** | Signature with a pinned key |
| Notice replayed | **Yes** | `jti` and `iat`. It would also change nothing: an end is final |
| Late notice after a reconnection | **Yes** | `connection` names one grant |
| Notice of one provider about a person of another | **Yes** | The connection is looked up with `iss` and `sub` |
| Forged or altered acknowledgement, or one replayed to hide that work goes on | **Yes** | Signature, and `notice` |
| Call that was on its way when the owner ended the connection | **Yes**, at a site that follows section 6 | It finds a dead connection, or a record |
| Site out of reach, or that never answers | **No** | The provider's side has ended. The owner is told that nobody confirmed |
| Site that says `stopped` and goes on | **No** | The signed statement is evidence in a dispute |
| Notice used to overload a site | **Limited** | Few repeats, only to a site that asked for them, under the fetch rules of v0.1, 10.1 |
| Stolen provider signing key | **No** | It can end connections, which the person can make again. It cannot use them this way |

**Privacy.** The site learns that a connection ended, at once instead of at its next request, and not why. It gets no identifier it did not have. If the owner's account is erased, the provider MAY still deliver the notice for up to 24 hours, and then deletes it.

### 0003.11 Conformance cases

All of these run in `npm test`, between the starter kit (`experimental.revocationNotices`) and the site reference in [drafts/v0.2](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/README.md), both by the same author. An independent second implementation is still needed.

| # | Case | Expected |
|---|---|---|
| 1 | End with an action that ran; end with none | `already_executed`; `stopped` |
| 2 | End while an action has not reached its effect; after it has | `stopped` and no effect; `received`, then `already_executed` |
| 3 | End while an action waits for a confirmation at the site | `stopped`, and it can no longer be confirmed |
| 4 | Notice forged, altered, stale, used, for another site, person or connection | `400`, nothing ends |
| 5 | Acknowledgement forged, altered, of an earlier notice, incomplete or contradictory; `202`; empty | not counted, asked again |
| 6 | Site out of reach for an hour; for a day | final state after the hour; "did not confirm" |
| 7 | Person connects again before the notice arrives | the old connection ends, the new one works |
| 8 | Provider stops between writing the notice and the end; right after the end | nobody is told; the site is told |
| 9 | Site that does not know this proposal | v0.1 behaviour, and "cannot confirm" |

<a id="module-0004"></a>

## Module 0004: execution receipts

*From [proposal 0004](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0004-execution-receipts.md), accepted for 0.2, with comments open until 9 January 2027. Here a number alone is a section of this module.*

### 0004.2 Summary

The site signs a **receipt** for each call it finishes. It holds the `approval_id` of the call and four statements: what was **asked**, what **approval evidence** the site checked, what it **executed**, and who the **actual recipients** were. The provider checks it against its own record and shows the owner any difference.

Together with [proposal 0001](#module-0001) each side then holds something the other one signed: the site a statement signed with the owner's passkey for this connection, the owner a statement signed by the site. Each works without the other.

### 0004.3 Negotiation

All members are new and optional.

| Where | Member | Meaning |
|---|---|---|
| Client metadata | `agent_execution_receipts` | array of receipt types the site gives; this proposal defines `"execution-1"` |
| Provider metadata | `agent_execution_receipts_supported` | array of types the provider checks |
| `params._meta` of `tools/call` | `com.xagentconnect/receipt-request` | `"execution-1"`: the provider asks for one |

A site MUST NOT send a receipt that was not asked for. If the site's metadata lists the type and a final answer comes without one, the provider SHOULD tell the owner.

### 0004.4 The receipt

A JWT signed with one of the site's signing keys (v0.1, 5), with `typ` `agent-receipt+jwt`:

```json
{
  "iss": "https://shop.example/.well-known/agent-client/client.json",
  "aud": "https://provider.example",
  "sub": "pairwise-subject",
  "iat": 1798000005,
  "jti": "...",
  "approval_id": "b7c2...",
  "asked": { "body_sha256": "n4bQgYhMfWWaL-qgxVrQFaO_TxsrC4Is0V1sFbDwCgg" },
  "approved": { "evidence": "webauthn-1", "statement_sha256": "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU" },
  "executed": { "status": "done", "at": 1798000004, "tool": "send_invoice",
    "arguments": { "to": "bo@example.org" }, "reference": "INV-2041" },
  "recipients": [ { "kind": "email", "value": "bo@example.org" } ]
}
```

| Member | Rule |
|---|---|
| `asked` | the `body_sha256` of the request the site acted on, as in its call token. Both sides have those bytes |
| `approved.key_sha256` | optional, with `webauthn-1`: the RFC 7638 thumbprint of the key the signature was checked with. It lets a third party know that the key in the owner's record is the one the site held. A provider refuses a receipt that names another key |
| `approved.evidence` | what the site **checked**: `webauthn-1` if every check of 0001, section 7 passed, with the SHA-256 of the statement bytes; otherwise `provider_statement`, which means the call token and nothing more |
| `executed.status` | `done`; `not_done`, nothing took effect; `awaiting_confirmation`, nothing has happened until the person confirms at the site (v0.1, 9); `unknown`, the site cannot tell |
| `executed.tool`, `executed.arguments` | the values the action ran with. If the site changed any, the changed ones |
| | At most 32 levels of nested objects and arrays. A provider refuses a receipt with more |
| `executed.reference` | optional, the site's own reference, at most 200 characters |
| `recipients` | who or what the action was addressed to, at most 20, each with a `kind` (at most 40 characters, such as `email`, `phone` or `account`) and a `value` (at most 500). Empty if the action has none |

- **`executed` and `recipients` MUST be taken from the execution**, from the component that had the effect, and never copied from the request. A receipt that repeats the arguments shows nothing.
- `recipients` holds the destination in full. It MUST NOT be masked or replaced by an alias. If the site looked an address up from an identifier in the arguments, it is the address found.
- A destination that was handed over is not one that was reached. `done` for a message means that the site sent it, not that it arrived.
- The site MUST NOT write that the owner approved, saw or signed anything. It does not know that (0001, 3; v0.1, 9).

It travels in `result._meta` under `com.xagentconnect/receipt`, as a compact JWS of at most 64 KB. It counts towards the 256 KB of the whole answer (v0.1, 8.4). If both do not fit, the site shortens the text of the result and keeps the receipt. The site stores it with the result (v0.1, 8.3), so a repeat with the same `approval_id` gets the same receipt. `isError` is true with `not_done`, and false with `done` and `awaiting_confirmation`. An error answer has no receipt.

### 0004.5 What the provider checks

1. `typ`, and the signature with a current signing key of the site (v0.1, 5). If the site's keys are out of reach or do not hold this `kid` yet, the receipt is "not checked yet", and the provider looks again later. It does not call the site's action again.
2. `iss`, `aud`, `sub` and `approval_id` are those of the call. A genuine receipt of another call fails here.
3. `iat` is between the approval and now (30 s skew).
4. `asked.body_sha256` is that of a request the provider sent for this approval.
5. With `webauthn-1`, `statement_sha256` is that of the statement it sent.

Then it compares: `executed.tool` and `executed.arguments` with what was approved, as parsed JSON, and each recipient with the approved values.

**A receipt never changes the outcome of the call.** A call with a bad receipt is not repeated and not reported as failed. The two are shown side by side:

| Finding | What the owner is told |
|---|---|
| all hold, same values | the site signed that it ran the same action and values |
| other tool or arguments | what the site says it ran is not what was approved, with the values |
| a recipient that is not one of the approved values | that recipient, marked. It can be right: the site may have looked it up |
| the receipt contradicts `isError` | the two do not agree |
| a check of 1 to 5 fails | the receipt does not hold for this action |
| `provider_statement` although a proof was sent | the site did not check the passkey's signature |

All text in a receipt is site text and is rendered inert (v0.1, 8.4). It MUST NOT reach a model that has tools, private data or memory (v0.1, 7.3).

### 0004.6 The record

A provider that keeps receipts SHOULD let the owner download both halves: what was asked, the statement and signature of 0001 with the public key, the receipt, and **the site's public key as it was when checked**, because the site may retire it.

A third party, such as a support desk or a mediator, gets the same file. It **MUST NOT** take the site's key from it: a key that comes with the file proves nothing, because anyone can make both. It fetches the keys from the site. If the site no longer publishes the key, neither among those that sign nor as a retired one (section 6.1), the receipt is unconfirmed. It says that what ran is what the owner signed only if the receipt has `webauthn-1` and the SHA-256 of that very statement: any other signature in the file may have been made afterwards. The key of the passkey reached the site from the provider, so none of this shows that the key is the owner's. Only what a signature covers is evidence; the other members of the file are whatever its holder wrote. The dates in a receipt are what the site wrote: a reader shows them as the site's own clock, and says so if one lies in the future or before the owner's signature. `provider-kit/bin/claim.mjs` is a prototype of such a reader.

#### 0004.6.1 Keys that no longer sign

**A retired key MUST NOT stay in the site's JWK Set.** Every key there with `use` `sig` still signs for the site: a provider accepts an assertion, an acknowledgement or a receipt made with it (v0.1, 5). A `kid` "that is not used any more" does not tell it apart, and whoever finds the old private key could act as the site.

A site that wants old receipts to be checkable publishes the public half in a document of its own, and names it in its client metadata:

`"agent_retired_keys_url": "https://shop.example/.well-known/agent-client/retired-keys.json"`

```json
{
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "retired_keys": [
    { "key": { "kty": "EC", "crv": "P-256", "x": "...", "y": "...", "kid": "2026-1", "use": "sig", "alg": "ES256" }, "from": 1782864000, "until": 1798761600 } ]
}
```

- The address follows the rules of `agent_events_url` ([proposal 0009](#module-0009), section 2). The document is `application/json`, at most 64 KB and 50 keys. `client_id` is that of the site. `from` and `until` are times in seconds: when the key signed.
- **Only who reads a record uses it**, to check something that was signed in the past: a receipt here, a message of [proposal 0011](#module-0011), a notice of [proposal 0010](#module-0010). A provider MUST NOT accept anything new because of it: not an assertion, a receipt of a call it is making, an acknowledgement or a message.
- Such a signature counts if its own `iat` is between `from` and `until`. The reader says that the key is retired, and that the site is the source of those times.
- **A key that was stolen, or may have been, MUST NOT be in it.** Whoever has it can write any `iat`. What it signed can no longer be confirmed.
- A site SHOULD keep a key there for as long as it keeps what the key signed.
- A provider can list its own retired keys in the same way, so that an old call can be checked: [proposal 0010](#module-0010), section 8.1.

### 0004.7 What it proves, and what it does not

A receipt that passes proves that the holder of the site's key made these statements about this call. It does **not** prove:

- that they are true. A dishonest or faulty site can sign anything;
- that the owner saw or understood what was approved. Neither the receipt nor the passkey shows that;
- when the action happened, beyond the site's word;
- anything in a legal sense.

What it gives is a statement the site cannot later disown while its key stays published, with the same `approval_id` on both sides.

**Privacy.** A receipt repeats personal data that the call already held, and can add an address the site looked up, which may be a third person's. The site SHOULD name only recipients the owner would see anyway in the site's own account. Both sides set a retention period, and a receipt is evidence for as long as it is kept.

### 0004.9 Conformance cases

These run in `npm test`, all but a part of case 8 (no test looks at a site that gives receipts and is not asked), between the starter kit (`experimental.receipts`) and the site reference in [drafts/v0.2](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/README.md) or, from case 9, the website starter kit, all by the same author. Cases 2 to 5 are also [plain files](https://github.com/alanlapid/xagentconnect/blob/main/conformance/vectors/0.2/README.md). Brennan Zambo wrote [a second checker for them](https://gist.github.com/zambodotdev/40b5a330d522350053e6641eb35a4070) in Python and reports the expected result in all 14 rows (28 December 2026). An independent second implementation of the rest, the site and the behaviour over time, is still needed.

| # | Case | Expected |
|---|---|---|
| 1 | Answer lost, call repeated | one execution, one receipt, valid |
| 2 | Receipt altered, or signed by another key or with another `typ` | does not hold; the call stays done |
| 3 | Genuine receipt of an earlier call | does not hold |
| 4 | Another `iss`, `aud`, `sub`, `body_sha256` or statement; a time before the approval | does not hold |
| 5 | Other arguments executed; a recipient nobody approved; `not_done` with a success answer | shown to the owner |
| 6 | Site's new key not published yet; site out of reach | not checked yet, then valid |
| 7 | Site that promises receipts gives none | the owner is told |
| 8 | Receipt not asked for | none is sent |
| 9 | A receipt and a text that together pass 256 KB | the receipt arrives, with a shorter text; the call is not repeated |
| 10 | A record whose receipt was signed by a key that is now retired; the same with an `iat` outside its time; the same key not listed | confirmed, and said to be retired; unconfirmed; unconfirmed |
| 11 | A receipt dated in the future, or before the owner's signature | the reader says so |

<a id="module-0005"></a>

## Module 0005: proposals started by an agent

*From [proposal 0005](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0005-agent-started-proposals.md), accepted for 0.2, with comments open until 9 January 2027. Here a number alone is a section of this module.*

### 0005.2 Summary

- The owner may allow one agent to start proposals to one site. It is off by default.
- The agent picks an action from a list that **the provider wrote** after its own review, and fills it with **closed values** only. It sends no text.
- The owner approves **that exact call**, on the provider's screen, with fresh user verification. The screen says that an agent started it.
- The agent gets back identifiers and a closed state. It never sees the site's text.
- Tight limits, a pause after refusals, and a switch to turn it off.

**Not covered, ever, by this proposal:** running anything without that approval. No standing permission covers an agent-started proposal, or any other action ([proposal 0002](#module-0002)), unless a later proposal says so in words.

### 0005.3 Terms

| Term | Meaning |
|---|---|
| **Starting agent** | Software outside the provider's proposing model, connected by the owner to the provider with credentials of its own, that asks for a proposal. It is not a site. |
| **Start permission** | The owner's setting that lets one starting agent start proposals to one grant. |
| **Catalogue entry** | The provider's own description of one reviewed action, in a form that is safe to give to a model. |
| **Agent-started proposal** | A proposal created on a starting agent's request. |

### 0005.4 Turning it on and off

- A start permission names one starting agent and one grant, which MUST have been made under version `0.2`. It is off by default. For a grant of `0.1` the provider MUST NOT offer one, and answers a starting agent as for a site that has none.
- Turning it on takes a fresh passkey assertion bound to both, on a screen that says in plain words: "This agent will be able to ask you to approve actions at this site. Text it reads elsewhere may influence what it asks for."
- Turning it off takes no assertion. The provider MUST also offer one control that turns every start permission off. Either takes effect at once and cancels the undecided proposals concerned.
- Neither the owner's chat with the provider's agent nor any starting agent can turn a start permission on or widen it.
- It ends with the grant, and when the starting agent is disconnected. A new grant or a new connection starts with none.
- A provider MUST NOT give a start permission to a connection that may read raw site content (v0.1, 7.3, the exception for the owner's own assistant), or has ever been returned any, and MUST NOT later give that content to a connection that has one. Otherwise a site's message could become a request to act.

### 0005.5 The catalogue

An agent cannot be shown a site's tool list: names, descriptions, schemas and enum members are all site text (v0.1, 7.3). So it is shown the provider's.

A provider MAY create a catalogue entry only for a tool definition for which it holds a review record (v0.1, 8.2.1 condition 1). The entry holds:

| Member | Content |
|---|---|
| `action_ref` | identifier issued by the provider, for one grant and one hash of the tool definition |
| `label`, parameter names, help | written by the provider in its review, never copied or generated automatically from the site's text |
| parameters | each a boolean, a number with a minimum and a maximum, a member of an enumeration that the provider defined, or an identifier that the provider issued |

The provider keeps the mapping from these to the tool name and arguments, and applies it in code. An action with a required argument that cannot be mapped to one of these types, such as a free-text note or an address, has **no entry**. A changed tool definition ends the entry (v0.1, 8.2 rule 3).

The site is shown to the agent as an identifier issued by the provider, with a name that the provider or the owner wrote. Asking for the catalogue MUST NOT make the provider contact the site (v0.1, 8.1).

This is narrow on purpose. A provider that reviews no actions offers none, and much of what a site can do will not fit.

### 0005.6 Starting a proposal

This profile does not define how an owner's agent talks to its provider, and this proposal fixes no wire format. It fixes what may cross.

The request holds an `action_ref`, the values, and a `request_id` of the agent, used only to make a repeat return the same proposal. For example:

```json
{ "action_ref": "act_7Qm1", "values": { "plan": "monthly", "seats": 3 }, "request_id": "r-0042" }
```

The provider MUST:

1. refuse unknown members, unknown values and values out of range, and never coerce or complete one;
2. build the tool arguments in code and apply v0.1, 8.2 rule 6 to them;
3. check the start permission and the limits of section 8;
4. record with the proposal which agent started it. That record is set by code and never changes.

No text from the agent is stored with the proposal or shown to the owner: no reason, title or note. A proposal that the owner is asked to approve SHOULD NOT carry an argument for doing so, written by the party that may be attacked.

**What the agent gets back:** a proposal identifier and one of `pending`, `not_approved` (refused, expired or cancelled), `approved`, `answered` or `answered_with_error` (the site's `isError`), `not_run` (the owner approved, and nothing was done: the site refused the call, or it was never sent), and `unknown` (v0.1, 8.5). It MAY also get the address of the approval screen. That address approves nothing and holds no secret: whoever opens it has to be signed in as the owner. Never the result, an error message or anything else derived from site data. A refusal of the request itself carries a reason from a closed list of the provider.

**`unknown` means that it may have been done.** An agent that takes a lost answer for a "no" and asks again can book the same table twice. So the provider MUST NOT report `unknown` as `not_approved` or `not_run`, and MUST refuse the same action with the same values after it, from every agent of that owner and under a later connection to that site, for as long as it keeps the record. Only the owner can ask for it again, in their own words. The same is refused while an earlier one is `pending` or `approved`. Only an answer to a **later** one that was done ends it: an attempt that did nothing says nothing about the one before. A yes or no that says no is the same value as one that is left out. **It is looked at again when the owner opens the request and when they approve it**, since the owner may have done the same meanwhile, and the screen says so.

A starting agent is not the proposing model of v0.1, 8.2 rule 7, which stays as it is: isolated, with one site's data and no other capability. A tool result MUST NOT start a proposal (v0.1, 8.4), and the provider MUST NOT call a starting agent because of one.

#### 0005.6.1 Who signs, and who answers for it

A starting agent has a key or a credential of its own, and is not the owner. So two parties can stand behind one request, and both have to be named:

| | Who | What it means |
|---|---|---|
| **Signs** | the starting agent, or a device or a program | "this came from me" |
| **Answers** | the person or the organisation that let it | "it may ask, within what I allowed" |

- A provider that records a request keeps both, and never writes one in the place of the other. The approval of section 7 is the owner's alone, whoever asked.
- A provider that takes **signed** requests uses a type of its own, `agent-proposal-request+jwt`. In it `iss` is the party that signs, `responsible` is the party that answers, and both are REQUIRED. `iss` can be the same as `responsible`. The key belongs to `iss`, and the provider learned it when the owner connected the agent, never from the request.
- `exp` is at most 60 seconds after `iat`, and `iat` at most 30 seconds ahead of the provider's clock. A `jti`, of at most 200 characters, is taken once. The whole is at most 8 KB. **A member that the provider does not know, in the claims or in `request`, is a reason to refuse it**: v0.1, 2.1 says to ignore such members, but this one stays between an agent and its provider, and one that was meant as a limit must not be lost without a word.
- It MUST NOT be accepted anywhere else, and no other token is accepted as one: not a call token, a client assertion, or a receipt.

```json
{
  "iss": "urn:example:agent:coordinator-7",
  "responsible": "owner-1",
  "aud": "https://provider.example",
  "iat": 1798200000,
  "exp": 1798200060,
  "jti": "unique",
  "request": { "action_ref": "act_7Qm1", "values": { "plan": "monthly", "seats": 3 }, "request_id": "r-0042" }
}
```

**A call without an approval of its own will need another type too.** Nothing here allows one. If a later proposal lets somebody act under a mandate, so that the owner signs once and a machine signs each call, the site has to be able to tell that call from one that the owner approved. A new optional member in `agent-call+jwt` (v0.1, 8.3) would not do it: a site that does not know a member ignores it (v0.1, 2.1), and would take the call for an approved one. So such a call MUST have another `typ`, which a site that does not know it refuses.

#### 0005.6.2 Helpers

A starting agent often works through others. It can let one of them ask, if the owner allowed helpers when turning the start permission on: a choice of its own on that screen, off by default, and part of what the assertion covers.

- A helper has a credential of its own and **less than the agent that made it**: some of its `action_ref`s, an end that is not later, and a number of requests a day that is taken from the agent's own and is always smaller. What a helper used keeps counting for its agent after the helper ends.
- **One level.** A helper makes no helper. It turns nothing on, resumes nothing and approves nothing.
- The provider checks all of it with each request, against what the agent has then, and not only when the helper is made.
- When the start permission, the grant or the agent ends, its helpers end in the same write and do not come back if it is turned on again, and what they were waiting for is cancelled.
- The approval screen names the helper and its agent. The provider writes that name. The agent does not choose it.
- The limits of section 8 count an agent and its helpers together.

### 0005.7 Approval

Everything in v0.1, 8.2 applies. In addition:

- **Every** agent-started proposal needs the owner's approval of that call, with fresh user verification, as if it were sensitive (v0.1, 8.2.1), whatever its classification.
- The screen MUST say, above the arguments and before the control that approves, "**Started by** *name of the agent*. **You did not type this.**" The name is the one the owner gave or confirmed when connecting it, shown as inert text.
- It shows the real call, as rule 2 requires: host, tool name and every argument. The catalogue's labels MAY appear beside them and MUST NOT replace them.
- There are no words of the owner to compare with, so every argument value is highlighted.
- Notices and lists MUST mark these proposals as agent-started and keep them apart from the owner's own. No notice can approve one (rule 5).
- An undecided one expires within 24 hours.

The call that the site receives is the same as for any other proposal. The site is not told who started it, and section 9 of v0.1 is unchanged.

### 0005.8 Limits

These are maximums. A provider MAY set lower ones.

| Limit | Value |
|---|---|
| Undecided agent-started proposals per grant | 3, counted within the cap of v0.1, 8.2 rule 8 |
| Undecided agent-started proposals per owner | 5 |
| Requests that create a proposal, per owner, all agents together | 10 in 24 hours |
| The same action and values again after `not_approved` | not for 24 hours |
| The same action and values again after `unknown` | not at the request of an agent (section 6) |
| Proposals in a row that end `not_approved` | after 3, the start permission is paused until the owner resumes it. One that ran out of time while the site held the action ([proposal 0010](#module-0010)) does not count: the owner could not approve it. Nor does one that ended because the site changed the action or the connection ended. One that waited for a helper counts when its agent ends the helper |
| Notices to the owner about them | 1 per hour |

A request for an action that the site holds is refused at once: the owner could not approve it. Refused requests count against a rate limit of their own. An agent-started proposal MUST NOT stop the owner from starting one: if the cap of rule 8 is full, the oldest agent-started proposal gives way.

The provider records each request, and each change of a start permission, and shows them to the owner.

### 0005.9 Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| Injected text makes the agent run an action | **Yes**, at a provider that follows this | Nothing runs without the owner's approval of the call |
| Injected text makes the agent **ask** for an action | **No** | This is the main new risk. The list is short, values are closed, the screen says who asked |
| Approval fatigue | **Limited** | Few proposals, no bulk approval, fresh verification, pause after refusals. **A person can still approve without reading** |
| Persuasion written by the agent | **Yes**, on the provider's screen | No agent text is shown there. The agent can still say anything to the owner elsewhere, such as "approve the next one" |
| Site text reaching a model with tools | **Yes** | Catalogue text is the provider's, answers are closed, raw content and start permission exclude each other |
| Agent sending private data to a site in the arguments | **Limited** | No free text. Numbers and a series of enum choices can still carry a little information, and only if approved |
| Signal from a site to the agent | **Limited** | `isError` is one bit per approved call |
| Stolen agent credential | **Limited** | It can ask, within the limits. It cannot approve or turn anything on |
| Wrong catalogue entry | **Partly** | The screen shows the real tool and arguments, but a wrong label misleads the agent and may mislead the owner |
| Site that runs the starting agent | **Limited** | The provider cannot tell who controls an agent's instructions. The owner sees each call |
| Stolen owner session | As in v0.1 | These proposals need fresh user verification; grants and start permissions too |

Fresh user verification shows that the owner was there, not that the owner understood. **This proposal makes it possible to ask an owner for more approvals, and no rule can make an owner read them.** An owner who does not need it should leave it off.

**Privacy.** The starting agent learns that a site is connected, which catalogued actions it has and how each request ended. All of it is personal data. The provider gives nothing about grants without a start permission, and keeps the records for a period it publishes.

### 0005.11 Conformance cases

The provider starter kit has a test for each (`provider-kit/test/starts.test.mjs`) but case 10 and half of case 12. In the kit, standing permissions only answer messages and have no way to an action, and no test has both kinds of permission on one connection. No test sends an `agent-proposal-request+jwt` to a site as a call token. The checker cannot observe them from outside: they need a starting agent and an owner with a passkey. Cases 4, 11 and 12 are also [vectors](https://github.com/alanlapid/xagentconnect/blob/main/conformance/vectors/0.2/README.md).

| # | Case | Expected |
|---|---|---|
| 1 | Request with no start permission; after turning it off; after the grant ends | refused; pending ones cancelled |
| 2 | Turning it on without a fresh assertion, or through chat or an agent's interface | not turned on |
| 3 | Permission for a connection that has raw content, and the reverse | refused |
| 4 | Unknown `action_ref`, extra member, free text, value out of range; a `request_id` repeated | refused; one proposal |
| 5 | Site puts instructions in tool names, schemas, enum members and results | none of it reaches the agent |
| 6 | Approval without fresh verification, by URL, API or the agent itself | not approved |
| 7 | Approval screen of an agent-started proposal | says who started it, shows the real call, highlights every value, no agent text |
| 8 | Tool definition changes | entry gone, pending proposal cancelled |
| 9 | Each limit of section 8, reached; the cap of rule 8 full when the owner types | refused or paused; the owner's proposal is created |
| 10 | A standing permission exists for the connection | the proposal still waits for approval |
| 11 | A signed request without `responsible`, with one that did not connect that agent, or signed by a key that is not that of `iss` | refused |
| 12 | An `agent-proposal-request+jwt` sent to a site as a call token, and a call token sent to the provider as a request | refused |
| 13 | The address of the approval screen, opened by nobody, by another person, and with a confirmation of another session | nothing is approved, and another person sees nothing |
| 14 | The site's answer is lost until the end of v0.1, 8.5; then the same is asked for again by that agent, another, a helper, and after connecting again | `unknown`; refused each time |
| 15 | A helper asks for an action, a time or a number that its agent does not have, makes a helper, or tries to approve | refused |
| 16 | The permission, the agent, the helper or the grant ends while a helper's proposal waits, also with its screen open | cancelled; nothing is sent |

<a id="module-0007"></a>

## Module 0007: the playbook of a site

*From [proposal 0007](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0007-site-playbook.md), accepted for 0.2, with comments open until 10 January 2027. Here a number alone is a section of this module.*

### 0007.2 The five rules

1. **Everything starts off.** The owner turns each move on, for each site.
2. **Nothing changes without the owner's approval** of that very thing.
3. **The site sends data of a fixed shape.** Its text is never an instruction to the agent.
4. **The limits are enforced by the owner's provider**, whatever the site does or declares.
5. **Leaving is one step**, and what is pending is cancelled.

| Move | What the site does | What the owner does |
|---|---|---|
| `inform` | sends news about something of the owner's | reads it, or not |
| `ask` | asks for one datum: what, what for, until when, what the owner gets | gives it, gives less, or declines |
| `propose` | proposes one, 2 or 3 of its own actions, complete with their values | approves one, or none. With a single one: yes or no |
| `withdraw` | takes back a question or a proposal | nothing |

**Not covered, ever, by this proposal:** charging or anything that moves money (v0.1, 8.2 rule 9), negotiating a price, acting under a rule given beforehand ([proposal 0002](#module-0002)), offers and advertising.

### 0007.3 Turning moves on and off

**Only under 0.2.** The version belongs to the grant (v0.1, 2.1). On a grant made under `0.1`:

- `agent_move` is an unknown member. The provider MUST ignore it, well formed or not, and answer as it answers any other message of that grant: no `agent_move_state`, no `-32602` for its form, and nothing that differs with what the owner chose or whether the provider has this proposal at all.
- No switch can be turned on, and nothing is prepared, asked or lent. The owner sees an ordinary message.
- A site MUST NOT send the member. It learns the version from its own grant, not from the answer.
- A person who connected under `0.1` has to connect that site again. The new grant starts with every switch off. A provider that let switches be turned on for grants of `0.1` MUST stop honouring them and MUST cancel what is pending under them.

- There is one switch for each pair of move and category of the playbook, for one grant. All are off by default. `withdraw` has none: it is always allowed.
- Turning on takes a fresh passkey assertion bound to the grant and to the exact entries of the playbook that the owner chose, on a screen of the provider that shows those entries, as the site's claims, and the limits.
- **A switch holds for the entry as the owner saw it.** If the site changes any member of the entry, the switch counts as off until the owner looks at the new one.
- Turning off, one or all, takes one press and no assertion. It takes effect at once and cancels what is pending under it.
- No site, message, model, API or assistant can turn a switch on. The owner's own software MAY turn one off.
- Switches end with the grant. A new grant, also one that replaces another, starts with none.
- Turning on MUST NOT bring up moves that arrived before.

The site is not told about any of this. It MAY explain to the person that the switches exist, and MUST NOT make a service depend on them.

### 0007.4 The playbook

A site that uses this publishes one JSON document of at most 16 KB and 16 levels, served as `application/json` on its own origin without authentication, and names its address in its client metadata document (v0.1, 5):

`"agent_playbook_url": "https://restaurant.example/.well-known/agent-client/playbook.json"`

It is an https address with the origin of `client_id`, without query or fragment. Like actions, it needs `private_key_jwt`. A value that breaks this counts as absent.

```json
{
  "playbook_version": "1",
  "client_id": "https://restaurant.example/.well-known/agent-client/client.json",
  "sector": "reservations",
  "objective": "Keep bookings accurate and fill tables that become free.",
  "moves": [
    { "move": "inform", "category": "booking_status", "title": "News about a booking you have" },
    { "move": "ask", "category": "arrival_time", "title": "Ask when you will arrive for a booking you have",
      "purpose": "To hold your table", "benefit": "We do not give your table away if you come late",
      "datum": { "name": "arrival_time", "label": "The time you will arrive", "type": "time",
        "less": { "label": "Only whether you will be on time", "type": "choice", "choices": ["On time", "Later"] } },
      "max_keep_days": 2, "limits": { "per_day": 1 } },
    { "move": "propose", "category": "slot_released", "title": "Propose other times when a place becomes free",
      "reason": "You have a booking and a time near it became free",
      "tools": ["move_booking"], "limits": { "pending": 1, "per_day": 2, "max_days": 7 } } ] }
```

| Member | Rule |
|---|---|
| `playbook_version` | REQUIRED, `"1"` |
| `client_id` | REQUIRED, that of the site. A copy at another site is refused |
| `sector` | REQUIRED, `[a-z0-9_]{1,40}`. A hint, with no effect |
| `objective` | REQUIRED, one line, at most 280 characters. **A declaration only.** It gives the site nothing, and nobody checks it |
| `moves` | REQUIRED, 1 to 20 entries, each pair of `move` and `category` once |
| `move`, `category`, `title` | REQUIRED in each entry. `category` as `sector`; `title` one line, at most 80 characters |
| `limits` | OPTIONAL: `pending`, `per_day`, `max_days`, whole numbers from 1 to 1000. The provider applies the stricter of its own limit and this one (section 9) |
| `ask`: `purpose`, `benefit` | REQUIRED, one line each, at most 200 characters: what for, and what the owner gets |
| `ask`: `datum` | REQUIRED: `name` (`[a-z0-9_-]{1,40}`), `label` (80 characters), `type`, and OPTIONAL `less`, a coarser form of the same with its own `label` and `type` |
| `ask`: `max_keep_days` | REQUIRED, 1 to 30 |
| `propose`: `reason` | REQUIRED, one line, at most 200 characters: why the owner gets it |
| `propose`: `tools` | REQUIRED, 1 to 10 names of tools of the site. An option may use no other |

A line has no control characters or line separators. The types of a datum, with the JSON value each one has: `text` (one line, `max_length` 1 to 200, 200 if absent), `integer` (a number; `minimum`, `maximum`), `boolean` (`true` or `false`), `date` (`2027-01-31`), `time` (`20:30`), `email` (one address, at most 254 characters), `tel` (`+` and 7 to 15 digits with the country, without spaces: `+34600000000`) and `choice` (one of `choices`, 2 to 12 texts of at most 60 characters).

- A `name` may have `-`, so that the names of the HTML `autocomplete` attribute can be used where one fits, such as `given-name` or `street-address`. A name gives a datum no meaning that a provider can rely on, and a question under the names of that attribute for passwords, codes or payment data falls under section 7: a provider SHOULD NOT let the owner turn it on. The provider starter kit refuses to turn such a question on, by name; no list of names catches every one.
- `email` and `tel` say how a value is written. They do not say that it is the owner's, or that anybody checked it.
- The fixed words (purpose, benefit, reason) are here and not in each message, so that the owner reads them **before** turning the move on, and the site cannot improve them for the occasion.
- A provider MUST ignore an entry whose `move` it does not know, and MUST NOT show it. It MUST refuse a document that breaks a rule of this section, or that has a duplicate object key.
- The provider reads the playbook on a schedule that does not depend on the owner: about daily for every connection with actions. It MUST NOT read it because of a move, a decision or a page the owner opened. If it cannot be read, the last good copy serves for at most 48 hours; after that nothing new is prepared. `404` or `410`, or a metadata document without the member, mean that there is none, and every switch counts as off.

### 0007.5 On the wire

All members are new and optional. There is no new endpoint at the provider and no new operation.

| Where | Member | Meaning |
|---|---|---|
| Client metadata | `agent_playbook_url` | where the playbook is |
| Provider metadata | `agent_playbook_versions_supported` | the versions it reads, `["1"]`. Absent means none |
| Provider metadata | `agent_playbook_single_option_supported` | `true`: it takes a proposal with one option. Absent, or anything else, means that it takes only 2 or 3 |
| `SendMessage`, `params.message.metadata` | `agent_move` | the move, below |
| Task, `metadata` | `agent_move_state` | `"received"`: the provider read the move of this message |
| Artifact, `metadata` | `agent_lent_datum` | a datum the owner lent (section 7) |

```json
{ "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": {
    "message": {
      "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
      "role": "ROLE_USER",
      "parts": [ { "text": "Two other tables became free for your booking R-20." } ],
      "metadata": {
        "agent_move": {
          "move": "propose",
          "category": "slot_released",
          "operation_id": "r20-free-1",
          "revision": 1,
          "subject": "R-20",
          "summary": "Two other tables became free for your booking R-20.",
          "expires_at": "2027-01-10T18:00:00Z",
          "if_ignored": "nothing_changes",
          "options": [
            { "option_id": "thu", "tool": "move_booking", "arguments": { "booking_id": "R-20", "slot": "2027-01-14T20:30" } },
            { "option_id": "fri", "tool": "move_booking", "arguments": { "booking_id": "R-20", "slot": "2027-01-15T20:30" } } ] } } },
    "configuration": { "returnImmediately": true } } }
```

| Member | `inform` | `ask` | `propose` | `withdraw` | Rule |
|---|---|---|---|---|---|
| `move` | yes | yes | yes | yes | one of the four. **Any other value is refused** |
| `category` | yes | yes | yes | | as in the playbook |
| `subject` | yes | yes | yes | | what it is about, `[A-Za-z0-9_.:-]{1,64}`, for example the number of the booking |
| `operation_id` | | yes | yes | yes | `[A-Za-z0-9_.-]{1,64}`, chosen by the site, unique within the connection |
| `revision` | | yes | yes | | whole number from 1 to 1,000,000 |
| `summary` | | yes | yes | | one line, at most 200 characters |
| `expires_at` | | yes | yes | | RFC 3339 with a time zone. The provider shortens it to its limit |
| `keep_until` | | yes | | | RFC 3339: until when the site wants to keep the datum. The provider shortens it to `max_keep_days` |
| `if_ignored` | | | yes | | what happens if the owner does nothing: `nothing_changes`, or `site_decides` if the site will then decide by itself |
| `options` | | | yes | | 2 or 3, different from each other. **One** only at a provider that lists `agent_playbook_single_option_supported` |
| `options[].option_id` | | | yes | | `[A-Za-z0-9_-]{1,32}`, unique in the message |
| `options[].tool`, `.arguments` | | | yes | | what `tools/call` would carry: a tool name `[A-Za-z0-9_.-]{1,64}` and an object of at most 8 KB and 16 levels, integers within ±(2^53 - 1) |

- One move for each message. The message MUST have a `text` part that makes sense without the move.
- A site MUST NOT send the member on a grant made under `0.1`, nor to a provider whose metadata does not list the version of the playbook. One that does not know it ignores it (v0.1, 2.1) and shows an ordinary message.
- **One option.** A provider that takes a proposal with a single option says so with `agent_playbook_single_option_supported`. One that does not say so MUST refuse it with `-32602`, like any other wrong number. So a site learns it from the metadata, before it sends anything and without learning anything about the owner. It MUST NOT send one option to a provider that does not list the member. There it can offer 2 or 3 real options, or write an ordinary message. It MUST NOT add an option that it does not mean, only to reach two. Nothing else changes: the version of the playbook stays `"1"`, no entry changes, and no switch has to be turned on again.
- On a grant made under `0.2`, a provider that supports this MUST refuse with `-32602`, as v0.1, 7.4, a member that breaks the rules of the table, a request with duplicate object keys, and one on a connection without `agent:act`. These checks look only at the request and at what the site knows about its grant. Unknown members are ignored.
- In **every other case** the Task MUST carry `"agent_move_state": "received"`, in the answer to `SendMessage` and to every `GetTask`: also when the switch is off, the category is not in the playbook, an option does not fit, the revision is old, a limit was reached, or the owner declined. The answer MUST NOT wait for that decision.
- A repeated `messageId` is the same message (v0.1, 7.1) and the same move.

### 0007.6 Operations, revisions and withdrawal

A question or a proposal is one **revision** of an **operation**, within one grant.

- A higher revision replaces the pending one. A revision that is not higher than the last one seen is not prepared.
- **An approval is for one revision and one option.** It never carries over: a confirmation begun on an older revision is void.
- A newer question, or a newer proposal, about the same `subject` replaces the older one of the same move, whatever its `operation_id`.
- Once the owner decided or it expired, the operation is over. No later revision is prepared. The provider remembers that for at least 30 days, and nothing else that the site sends, such as many withdrawals, makes it forget sooner.
- `withdraw` ends the operation with all its revisions, also one that arrives later. It works whether or not anything is on, and cannot undo what the owner already approved.
- What was replaced or withdrawn is cancelled, says so to the owner, and does not count as refused.

### 0007.7 A question, and the lent datum

A site MUST ask only for what it needs for something the person already has with it. It MUST NOT ask for passwords, codes, payment data, identity documents or health data and the like. Code cannot recognise all of these: the owner sees the words before turning it on and again when asked.

The screen shows what is asked, what for, what the owner gets, until when, and to whom. The owner can:

- **give it**, with the full form; or **give less**, with the form `less` if there is one, or for a shorter time;
- **decline**, or do nothing. After a "no" the provider does not show a question for the same datum (`datum.name`) of the same registrable domain for 90 days, also over a new grant.

Giving takes fresh user verification bound to the grant, the question, the form, the exact value and the end. The site then finds one more Artifact in the Task (v0.1, 7.2):

```json
{ "artifactId": "lent-1",
  "parts": [ { "text": "20:30" } ],
  "metadata": {
    "agent_lent_datum": { "operation_id": "r20-arrival", "revision": 1, "datum": "arrival_time",
      "form": "full", "value": "20:30", "keep_until": "2027-01-15T23:00:00Z" } } }
```

- `form` is `full` or `less`. `value` has the type that the playbook gives to that form.
- The provider MUST NOT hand it out after `keep_until`, or under a later grant.
- **The site MUST delete the datum, with every copy, at `keep_until` and when the connection ends**, whichever comes first. If the owner ends it at the provider, the site learns of it at its next request: while it holds a lent datum it MUST make one at least daily.
- The site MUST check that it answers its own question, keep it only for the declared purpose, and never keep it longer than it asked.

**No protocol can prove a deletion.** The provider MUST NOT tell the owner that the datum was deleted; it can say that the site has to delete it.

### 0007.8 What the provider does with a move

After storing the message, in this order. **The first step that does not pass ends it**: the message stays in the inbox, and the owner can see there what the site did and why nothing was prepared.

1. `withdraw`: section 6. Nothing else below applies to it.
2. The switch of this move and category is on, and was when the message arrived.
3. `inform`: a notice, within the limits. With the switch off the message is in the inbox **without a notice**. Messages without a move stay as in v0.1.
4. `ask`, `propose`: it is not past `expires_at` or `keep_until`.
5. `propose`: every option uses a tool of the entry that is in the copy of `tools/list` last fetched for this `sub`, that the provider admits, and whose arguments pass v0.1, 8.2 rule 6. One option that does not fit ends the whole proposal. The provider MUST NOT contact the site because of a move (v0.1, 8.1).
6. Revision, subject and limits (sections 6 and 9), decided in one atomic step.
7. The provider creates the question or the proposal, with a mark, set by code, that the site started it.

**A model takes no part.** The text, the summary, the playbook, the names and the arguments are site data (v0.1, 7.3): they MUST NOT be given to a model that has tools, private data or memory. The owner's agent MAY get the identifier, a closed state and the fact that a site started it. The provider MUST NOT complete or correct a value. A message with a move MUST NOT get a standing reply (0002).

**Approving an option.** Everything in v0.1, 8.2 applies, except the sentence of rule 7 about the origin of a proposal. In addition:

- Every approval needs fresh user verification (v0.1, 8.2.1), with a challenge bound to that option. The approved option is an ordinary `tools/call` (v0.1, 8.3); the others are never sent. The site is told nothing if the owner chooses none.
- The screen MUST show every option with all its values, highlighted as written by the site; say that this site proposed them and that the owner did not ask; and show `if_ignored` in the provider's own words and the time left. No option is chosen beforehand.
- **Nobody chooses for the owner.** Neither the provider nor the owner's agent picks an option. If the agent does not know what the owner prefers, it asks the owner. If the owner has said what they prefer, the provider MAY show it beside an option, in its own words, as what the owner said. That approves nothing, marks nothing as chosen and hides no other option.
- **With one option the owner answers yes or no**, and a question of that kind is easier to push through than a choice. So, in addition:
  - "Yes" is the approval above, with its fresh user verification. "No" is one press, on the same screen, without a second question or a reason. It is as easy to see and to reach as "yes": the same size and weight, and no "later" in its place. Neither one is chosen, focused or run beforehand, or by a key or a time that runs out.
  - The question and both answers are in the provider's own words, and ask about the action: whether this action, with these values, is to be sent. No text of the site is in the question or on a button. A site could word it so that "no" sounds like a loss, or means "yes".
  - Doing nothing is a "no", never a "yes".
  - The limits of section 9 are the same, and a "no" counts in them like any other refusal. A site SHOULD put the options of one matter in one proposal, and not offer them one after the other.
- The `text` and the `summary` are not shown on that screen, which MAY link to the message. The `reason` is, as the site's claim, in the words the owner saw when turning the move on.
- Lists and notices MUST mark these as the site's. A notice cannot approve one, and carries no text of the site.
- If the switch is off, the grant has ended, or any option's tool has changed when the owner approves, it is cancelled and nothing is sent.

With [proposal 0001](#module-0001), the owner signs the same statement as for any other call, for the chosen option. It does not say who proposed it.

### 0007.9 Limits

These are maximums of the provider, which MAY set lower ones. The playbook can only lower them.

| Limit | Value |
|---|---|
| Pending per grant | 1 question and 3 proposals. Proposals also count within the cap of v0.1, 8.2 rule 8 |
| Life of a question or a proposal | 14 days |
| Questions and proposals together, each day | 5 per connection; 10 per registrable domain and owner; 20 per owner |
| Notices of `inform`, each day | 10 per connection |
| The same options again | not for 24 hours, however the first one ended. An option the owner approved or refused does not come back within 24 hours in any other proposal |
| After a "no" to a question | 90 days |
| In a row refused, declined or expired | after 3, all questions and proposals of that site turn off until the owner turns them on again |

The limits of v0.1, 7.1 on messages apply as well. A proposal of a site MUST NOT stop the owner from starting one: if the cap of rule 8 is full, the oldest one of the site gives way.

### 0007.10 Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| A site makes the agent run something, or give something | **Yes**, at a provider that follows this | Nothing leaves without the owner's approval of it |
| Injected text in any member | **Yes**, for the agent | No model reads it. It is inert text on a screen |
| A site changes the terms after they were seen | **Yes** | Switches are bound to the entry, approvals to the revision, the option and the tool's definition |
| A site asks or proposes what the owner would not want | **No** | This is the main new risk. The screen says who asks and shows every value. **A person can still approve without reading** |
| One option, or three, that are all bad for the owner | **No** | "No", or "none", is always there and has no cost at the provider. `site_decides` is the site's own word |
| A yes or no that pushes towards yes | **Limited** | The provider words the question, shows both answers alike and starts from neither (section 8). The `reason`, read when the move was turned on, is still the site's |
| Approval fatigue | **Limited** | Few, with an end, no bulk approval, off after three refusals |
| Site learning what the owner allows, saw or refused | **Limited** | Same answer in every case. An approved call or a lent datum tells what it tells. A site that takes an option off its list after it proposed it can work out that the owner approved, from the look at the list that v0.1, 8.1 asks for just before the call ([proposal 0013](#module-0013), section 7) |
| A site keeps or passes on what was lent | **No** | It is a duty, and a copy cannot be detected. The owner can give less, or nothing |
| A site asks for a secret under a harmless label | **Partly** | The screen warns. A provider SHOULD refuse sites that do it |
| A false objective, purpose or reason | **No** | Shown as the site's claim |
| Many identities or grants of one site | **Limited** | Limits, and the 90 days, also by registrable domain |
| Another party writes in the site's name | As in v0.1 | It needs the access token. It can propose only tools of that site; whoever controls the site's origin controls its playbook |
| Stolen owner session | As in v0.1 | It can turn off, refuse and decline. It cannot turn on, approve or give |

**Privacy.** The provider learns a little more than a message says, and what the owner lends. The site SHOULD put in a move no personal data that the owner would not expect to see there. `objective`, `purpose` and the time limits do not by themselves make a processing lawful: the law that applies to the site stays as it is. This text has had no legal review.

### 0007.12 Conformance cases

All of these run in `npm test`, between the two starter kits, both by the same author (`site-kit/test/playbook.test.mjs`). An independent second implementation is still needed. The checker of this repository reads the published playbook document for its shape and, from 0.7.0, whether a provider keeps the two versions apart: on a connection of 0.1 a move, good or bad, gets the answer of any other message.

| # | Case | Expected |
|---|---|---|
| 1 | Proposal, then approval | one call, with exactly those arguments; the screen says who proposed it |
| 2 | Off; turned on without a passkey, for other moves, from another site, session or person | nothing prepared; not turned on |
| 3 | Turned off, connection ended or made again with one waiting; turned on with an earlier message | cancelled, and an earlier confirmation is void; none |
| 4 | Allowed, not allowed, repeated, over a limit, refused | the same answers to the site, and no request to it |
| 5 | Provider without this | v0.1 behaviour; the site knows from the metadata |
| 6 | Wrong form, unknown move, no option or four, duplicate key, inexact number, no text | `-32602`, the same whether or not the owner allows it |
| 7 | Unknown tool, arguments that do not fit; tool changed before the approval | none prepared; cancelled |
| 8 | Markup, instructions and invisible characters | inert on the screen; absent from events and from what agents can read |
| 9 | Approval without user verification, for another proposal, option or person | refused |
| 10 | `expires_at` past, near and too far | none; that time; 14 days |
| 11 | Same `messageId` at once; same options again; a store that fails half way | one proposal |
| 12 | Ten at once; six in a day | three wait; five prepared |
| 13 | Three in a row refused or left alone | turned off |
| 14 | Cap of rule 8 full when the owner asks | the owner's is created |
| 15 | Provider with standing replies turned on | the proposal waits, and the message gets no automatic reply |
| 16 | One option approved; none | only that one runs; nothing is sent, and a refused option does not return that day |
| 17 | New revision, old revision late, several at once, newer one on the same subject | the newest waits; an older confirmation is void |
| 18 | Withdrawn, also before the proposal arrives or with everything off | cancelled, does not come back; same answer |
| 19 | One switch on; one turned off; `inform` off | only that move; only its items; no notice |
| 20 | A datum given; value, form or end changed after the review; a provider's wrong Artifact | that value until that time; refused; ignored |
| 21 | Less given; declined; a datum of each type, and a value that is not of its type | that form; not asked again for 90 days, also over a new grant; given as that JSON type; refused |
| 22 | Left at the site, at the provider, or connected again | pending cancelled, lent datum deleted |
| 23 | The template | fits the schema and runs from end to end |
| 24 | Playbook changed, wrong, out of reach, gone | switch off; ignored; kept up to 48 hours; all off |
| 25 | Unknown moves and greedy limits in a playbook | not shown; the provider's limits |
| 26 | Any of cases 1 to 25 on a grant made under `0.1`: good, malformed or unknown moves | nothing prepared; the answer is that of an ordinary message, without `agent_move_state` and without `-32602` |
| 27 | Turning on, or approving something prepared earlier, on a grant of `0.1` | refused; what was pending is cancelled and nothing runs |
| 28 | Connecting again, from `0.1` to `0.2` and back | every switch off each time; under `0.1` nothing lent before can be read |
| 29 | One option: yes; no; left alone until its end | it runs once; nothing is sent, and it does not come back that day; the same. The site gets the same answers in the last two |
| 30 | The screen of one option | the question in the provider's words; "no" as visible as "yes"; nothing chosen beforehand; every value shown |
| 31 | One option, and a provider that does not list `agent_playbook_single_option_supported` | the site sends nothing, and can use an ordinary message; if it is sent, `-32602` |

<a id="module-0009"></a>

## Module 0009: the doorbell and one address for events

*From [proposal 0009](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0009-doorbell.md), accepted for 0.2, with comments open until 11 January 2027. Here a number alone is a section of this module.*

### 0009.2 What it adds

The provider rings the site when a Task has something new to read. The site then asks with `GetTask`, as before. The ring carries no content, so nothing new is trusted and nothing new is disclosed.

And one address, for these three events and for later ones.

| Where | Member | Meaning |
|---|---|---|
| Client metadata | `agent_events_url` | where the provider delivers events: an `https` address with the origin of `client_id`, without query, fragment or credentials, written in its normal form: what a URL parser gives back for it is the same text |
| Client metadata | `agent_events_accepted` | a list of the identifiers of the events the site takes there, each once |
| Provider metadata | `agent_bell_supported` | `true`: this provider rings. Absent means that it does not |

### 0009.3 One address for events

| Event | Proposal | Connections | Answer of success |
|---|---|---|---|
| `urn:agent-handle:event:standing-permission-terminated` | 0002 | 0.2 | `202`, empty |
| `urn:agent-handle:event:connection-revoked` | 0003 | 0.1 and 0.2 | `200` with the site's signed acknowledgement |
| `urn:agent-handle:event:task-updated` | this one | 0.2 | `202`, empty |

**Decision.** The address is `agent_events_url`, which 0002 had named already. Every event is a Security Event Token ([RFC 8417]) in the body of a `POST` with `Content-Type: application/secevent+jwt` ([RFC 8935]). The reasons: the name says nothing about one kind of event; the token says which kind it is, so one address can tell them apart; and a site verifies one format, with one record of used `jti`.

- **The provider sends an event only if the site lists it.** A site that built the address for one kind never gets another by surprise.
- Without `agent_events_accepted`, the address takes only `standing-permission-terminated`, which is what 0002 published. A value that is not a list of texts, or that has one twice, takes nothing.
- **`agent_revocation_url` of 0003 stays valid**, for `connection-revoked` only, so no site has to change. If the site lists that event at `agent_events_url`, the provider uses `agent_events_url`; otherwise it uses `agent_revocation_url` if there is one. It never sends the same notice to both.
- A provider MUST treat a value that breaks the rules of section 2 as absent. It is not a reason to refuse the site.
- An event has one identifier in `events`. The site MUST refuse a token with none, with more than one, or with one that it does not list.
- The answer to `connection-revoked` keeps the form of 0003, section 6: a `202` would be read as "stopped" when it only means "arrived".

An earlier draft of this proposal had an address of its own, `agent_bell_url`, and a token in the `Authorization` header with `typ` `agent-bell+jwt`. Neither was published in a version. They are gone, and a provider MUST NOT send that token.

### 0009.4 The ring

A token signed with ES256 by a key of the provider (v0.1, 8.3), with `typ` `secevent+jwt`:

```json
{
  "iss": "https://provider.example",
  "aud": "https://shop.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject",
  "iat": 1798200000,
  "jti": "unique per request",
  "events": {
    "urn:agent-handle:event:task-updated": { "task": "the id of the Task" }
  }
}
```

There is no `exp`, as RFC 8417 recommends. The site refuses an `iat` more than 90 seconds old or more than 30 seconds ahead, and a `jti` it has seen. Every attempt is a new token with a new `jti` and `iat`.

The site verifies, in this order and before it does anything: `typ`, `alg` and no `crit`; `aud`; `iat`; that there is one event and that it takes it; that (`iss`, `sub`) is a connection of its own, live and made under 0.2; the signature, with the keys pinned for that connection; and an unused `jti`.

It answers `202` with no body. For anything it does not accept it answers `400` with `{"err":"invalid_request"}`, the same for every reason. RFC 8935 has more codes: a site that uses them here would tell a stranger which connections exist.

**If the site cannot tell now**, because its database or the provider's keys are out of reach, it answers `503` with `Retry-After` (v0.1, 2.3). A `400` would say that the ring was wrong, and the provider would not come back.

### 0009.5 Rules

- A provider MUST ring only when the Task has a new Artifact that the site may read: a reply the owner sent (v0.1, 7.2) or a lent datum. It does not ring for a standing reply (proposal 0002), so that the owner keeps the time to withdraw one that the site has not read. It MUST NOT ring because the owner read, ignored, refused or declined something, or because something expired.
- A provider MUST NOT ring for a connection that ended, nor for one made under 0.1. It rings at most a few times for one Artifact and then stops: the site still polls.
- A provider MUST treat `agent_events_url` as an address chosen by a stranger (v0.1, 10.1): no redirects, public addresses only, a short time limit, a small limit on the size of the answer. Of the answer to a ring, nothing but its status and `Retry-After` is used. A provider that rings again waits at least as long as `Retry-After` says, up to one hour, and sends a new token.
- After a ring it accepts, a site MAY call `GetTask` for that Task once, without waiting for the interval of v0.1, 7.2, and no more than once every 2 seconds. This is the only change to the timing, and the reason why the bell needs 0.2. A provider that rings MUST accept that request within its limits.
- A site MAY limit how many rings it takes for one connection. Past the limit it answers `503` or `429` with `Retry-After`, and only after it verified the signature, so that nobody else learns that the connection exists. The limit MUST leave room for normal use: 60 a minute is ample.
- A site SHOULD start work of its own, such as a mail to its staff, only if what `GetTask` returned is new. A ring alone is not news.
- A site MUST go on polling as v0.1 says. A ring may be lost.
- A site MUST NOT take anything from a ring as an answer of the owner. What the owner said is what `GetTask` returns.

### 0009.6 What a site learns

A ring tells the site sooner, by up to the interval between two polls, what it would have read anyway. So it shows when the owner acted, more exactly than polling does. The owner authorized that reply or that datum for this site.

### 0009.7 Conformance cases

| # | Case | Expected |
|---|---|---|
| 1 | The owner sends a reply; lends a datum | one ring that names the Task and nothing else; the site then reads it with `GetTask` |
| 2 | The owner reads, ignores, refuses or declines; something expires | no ring |
| 3 | The same on a connection made under 0.1, with the bell on at both sides | no ring; the reply arrives by polling |
| 4 | A ring to a site for a connection of 0.1 | `400`, and the site asks nothing |
| 5 | A ring repeated; signed by nobody or by another key; with another `typ`, `aud` or `sub`; 91 seconds old; with no event, two, or one not listed; another content type | `400`, the same answer for all; the site asks nothing |
| 6 | The site lists only `task-updated`, and its connection ends | no revocation notice at `agent_events_url` |
| 7 | `agent_events_url` without a list | no ring and no revocation notice |
| 8 | Both `agent_events_url`, listing `connection-revoked`, and `agent_revocation_url` | one notice, at the first |
| 9 | Only `agent_revocation_url` | the notice arrives there, as before |
| 10 | An address on another origin, with a query, a fragment or credentials, not `https`, or not in its normal form, such as `https://shop.example\@other.example/e` | treated as absent |
| 11 | The site's database is out of reach | `503` with `Retry-After`; the same ring counts once the database is back |
| 12 | 70 good rings in a minute | the last ones get `503` or `429` with `Retry-After` |
| 13 | A good ring for a Task without anything new | `202`, and nobody at the site is told |
| 14 | `503` with `Retry-After: 600` | no ring to that address for that Artifact for 10 minutes |

These cases run in `npm test`, between the two starter kits, both by the same author. The website kit takes the ring only. The provider kit sends the ring and the notice of 0003, and does not push the event of 0002, which that proposal leaves optional.

<a id="module-0010"></a>

## Module 0010: field rules, holds and appeals

*From [proposal 0010](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0010-field-rules-and-holds.md), accepted for 0.2, with comments open until 11 January 2027. Here a number alone is a section of this module.*

### 0010.2 The six rules

1. **Rules are published before they are applied**, with a version and a hash.
2. **A hold is signed, says which rule and which facts, and ends by itself.**
3. **Leaving is never held.** Cancelling, disconnecting, exporting and objecting always work.
4. **A hold stops a part, not the person**: some actions, of one connection.
5. **A model never sanctions.** Code applies a rule that can be counted, or a person decides.
6. **What a site learns about the person does not grow.** What the provider stops, it stops in silence.

### 0010.3 Terms

| Term | Meaning |
|---|---|
| **Field** | A site, as the place whose rules apply to what is done there. |
| **Rules file** | The field's published rules, limits and ways out (section 4). |
| **Hold** | A temporary refusal by a field of some actions of one connection (section 5). |
| **Hold notice** | The field's signed statement of a hold. |
| **Case** | The record of one hold and its appeal (section 8). |
| **Arbiter** | A person or a body that the field names to decide appeals it does not settle. It has keys of its own, and says what its interest is (section 7). |

### 0010.4 The rules file

The site publishes one JSON document of at most 32 KB and 16 levels, served as `application/json` on its own origin without authentication, and names it in its client metadata (v0.1, 5):

`"agent_rules_url": "https://shop.example/.well-known/agent-client/rules.json"`

It is an `https` address with the origin of `client_id`, without query, fragment or credentials.

```json
{
  "rules_version": 3,
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "valid_from": "2027-01-15T00:00:00Z",
  "rules": [
    { "id": "open-bookings", "kind": "quantity", "tools": ["book_table"], "limit": 2, "per": "connection",
      "text": "At most two open bookings for each connection.", "then": "hold", "max_hold_hours": 24 },
    { "id": "pace", "kind": "rate", "tools": ["book_table", "move_booking"], "limit": 10, "per": "connection", "window_seconds": 3600,
      "text": "At most ten changes an hour.", "then": "refuse" } ],
  "exit_tools": ["cancel_booking"],
  "exit_url": "https://shop.example/bookings",
  "appeal_url": "https://shop.example/agent-appeals",
  "arbiter": { "id": "https://arbiter.example", "name": "Example Chamber of Commerce", "url": "https://arbiter.example/shop",
    "files_url": "https://arbiter.example/files", "interest": "None in this shop.",
    "jwks": { "keys": [ { "kty": "EC", "crv": "P-256", "x": "...", "y": "...", "kid": "a-1", "use": "sig", "alg": "ES256" } ] } },
  "earlier": [
    { "rules_version": 2, "s256": "Yk3v...", "url": "https://shop.example/.well-known/agent-client/rules-2.json", "valid_until": "2027-01-15T00:00:00Z" } ]
}
```

| Member | Rule |
|---|---|
| `rules_version` | REQUIRED, a whole number. It grows with every change |
| `client_id` | REQUIRED, that of the site. A copy at another site is refused |
| `valid_from` | REQUIRED. At least 7 days after a stricter version is first published, and never in the past of its publication |
| `rules` | REQUIRED, 0 to 50 |
| `rules[].id` | REQUIRED, `[a-z0-9-]{1,40}`, unique, and never used again for another rule |
| `rules[].kind` | REQUIRED: `rate` (so many in a time), `quantity` (so many open), `repeat` (the same again), `form` (the request is not well made) or `conduct` (what no count shows) |
| `rules[].tools` | REQUIRED: the actions it is about, by their names in `tools/list`. None may be in `exit_tools` |
| `rules[].limit`, `per`, `window_seconds` | REQUIRED with `rate`, `quantity` and `repeat` (`window_seconds` not with `quantity`). `per` says what is counted together: `connection`, one connection; or `provider`, all the connections of one provider |
| `rules[].text` | REQUIRED, one line, at most 200 characters |
| `rules[].then` | REQUIRED: `refuse` (this call only) or `hold` (section 5). With `per` `provider`, a hold can only be of new connections, and only at a site without the Connect Agent button (5.3): what many people did together is no reason to hold one of them |
| `rules[].max_hold_hours` | REQUIRED with `hold`, 1 to 336 |
| `exit_tools` | REQUIRED, possibly empty: the actions that let a person undo or leave |
| `exit_url` | REQUIRED: a page on the site's origin where a person can cancel and leave without an agent and without a connection |
| `appeal_url` | REQUIRED if any rule can hold: section 7 |
| `arbiter` | OPTIONAL: `id`, an `https` address without a path that names it in what it signs; `name`; `url`, a page for people; `jwks`, its public signing keys; `files_url`, OPTIONAL, where it takes the files of a case (8.3): an `https` address with the origin of `id`, without query, fragment or credentials; and `interest`, one line of at most 200 characters: what it could gain or lose by the outcome, in its own words. `interest` is REQUIRED if the arbiter has one (section 7), and OPTIONAL otherwise |
| `signers` | OPTIONAL: who may sign a hold in the name of the site with a key of their own (section 5.4) |
| `earlier` | REQUIRED from the second version: every version of the last 90 days, each at an address of its own that never changes |

- **The hash.** A version is identified by `s256`: base64url without padding of the SHA-256 of the exact bytes served. A notice names it. The same `rules_version` with other bytes is a broken file, and no hold can rest on it. **One byte is enough**: another space, another line end, or a tool that formats the file when it is deployed. Then the holds in force name bytes that nobody can read any more, and they stop nothing at the provider. So a site stores the text of each version, serves those bytes, and gives every change a new `rules_version`.
- **A new version waits 7 days at the provider too.** A provider that had read other rules of this site before does not take a new version's word for its `valid_from`: no hold rests on it for facts of the first 7 days after the last reading in which it was not there. The first file that a provider ever reads counts from its `valid_from`.
- **Every version but the newest has an end.** It is its `valid_until` in `earlier` or, if the newest file does not name it, the `valid_from` of that file. No hold rests on facts after it.
- `earlier` names those that ended in the last 90 days. One that ended before that MAY be left out.
- A site MUST NOT put in a rule the name of a provider, of a person or of a handle, nor a list of the providers it accepts (v0.1, A.4). A member that would be such a list, `allowed_providers` or `denylist`, voids the file. The words of `text` do not: whether "Node.js courses" names somebody is not for a program to say. Whoever writes the file is warned, and so is whoever checks it. Any other member that a provider does not know is ignored (v0.1, 2.1).
- `per` has no "person". `sub` is different at every site and for every agent (v0.1, 6.4), so a site cannot count people, and MUST NOT ask a provider to help it do so.
- The text of the file is site text (v0.1, 7.3). A provider MUST NOT give it to a model that has tools, private data or memory.
- The provider reads it on a schedule that does not depend on the owner, like the list of tools (v0.1, 8.1), and keeps the versions it has seen while a case may need them.

### 0010.5 A hold

A hold is about one connection and some of its actions. It is made in one of two ways:

| `decided_by` | When | Longest |
|---|---|---|
| `rule` | code found a breach of a `rate`, `quantity`, `repeat` or `form` rule | 24 hours |
| `person` | a person of the site looked at the facts. The only way for `conduct` | 24 hours, or up to `max_hold_hours` if **a second person**, who did not decide it, confirmed it |

In both, never more than the `max_hold_hours` of the rule, also when that is less than 24.

- A site without a second person can still hold, for 24 hours. It cannot do more. So a business of one is not asked for what it cannot do, and its customers are not left without a review.
- **A model MUST NOT decide a hold, extend one or refuse an appeal.** It MAY point a person to something. The notice says who decided.
- It rests on a rule that was in force when the facts happened, and on facts the site saw itself.
- **One case, one start.** While a case lasts, its notice may be signed again, with another `jti` or key. Its `case_id`, `iat`, `rule` and `facts` stay the same. Its `until` may come sooner, and then the sooner one counts. It may grow **once**, when `confirmed` goes from false to true, and the longest time still counts from the same `iat`. It MUST NOT grow once the connection has ended: the provider would not learn of it.
- **It ends at `until`, by itself, or sooner if the site lifts it.** Nobody has to do anything. A site lifts it by leaving the notice out: when a list of tools that the provider asked for **after it knew of the hold** (section 5.2) does not have it, the hold is over. The site MUST NOT renew it, or make a new one, for the same facts. A new hold needs new facts: **all** of them, from `facts.from` on, after the start (`iat`) of the last one. If one old fact were enough beside a new one, a person with two open bookings could be held again and again for the same two. A hold that is over does not come back: the provider remembers that a list did not have it. It remembers up to when facts were used for longer than it keeps the case, and no number of other notices makes it forget.
- It MUST NOT cover an action of `exit_tools`, nor close `exit_url`, nor stop the site from answering, exporting or deleting what the law or its own terms give the person.
- It MUST NOT follow the person: not another connection, not another handle, not other people of the same provider. If the person connects again, the hold of the old connection goes on for the new one with the same (`iss`, `sub`) until its `until`, and no longer.
- It MUST NOT be passed on to another site.
- It does not undo what was done. An approved action that already ran stays as the site's own rules say.

#### 0010.5.1 The notice

A JWS signed with ES256 and a key of the site (v0.1, 5), with `typ` `agent-hold+jwt`:

```json
{
  "iss": "https://shop.example/.well-known/agent-client/client.json",
  "aud": "https://provider.example",
  "sub": "pairwise-subject",
  "iat": 1801000000,
  "jti": "unique",
  "case_id": "c-7Jm2qk1YV0bH3xT9",
  "rule": { "id": "open-bookings", "rules_version": 3, "s256": "pH3k..." },
  "scope": "tools",
  "tools": ["book_table"],
  "facts": { "kind": "quantity", "limit": 2, "count": 3, "from": 1800990000, "to": 1800999990 },
  "evidence": [ { "kind": "call", "id": "b7c2...", "s256": "n4bQ..." } ],
  "decided_by": "rule",
  "confirmed": false,
  "until": 1801086400,
  "appeal_url": "https://shop.example/agent-appeals",
  "exit_url": "https://shop.example/bookings"
}
```

- `case_id` is unguessable, at least 96 bits, and new for every hold.
- `kid` in the header says which key signed. **`iss` is who answers for the hold: the site.** Which person or program used the key is the site's own matter, and it cannot say later that it was somebody else.
- `scope` is `tools`, with the member `tools`, or `new_connections` (section 5.3). `holder` is reserved, for a hold of one device or agent that acts under a mandate of the person; no notice may use it until a proposal defines it. **A provider that does not know a `scope` MUST NOT read it as a wider one**, such as the whole connection. It treats the notice as one that does not verify (section 6).

`facts` has the `kind` of the rule, and `from` and `to`, the first and the last moment it looks at, in seconds. The rest depends on the kind:

| `kind` | Also REQUIRED |
|---|---|
| `rate`, `repeat` | `limit`, `count`, `window_seconds` |
| `quantity` | `limit`, `count`: how many are open, and one more if a call asked for one more and was refused for it |
| `form` | `problem`: `schema`, `size` or `encoding` |
| `conduct` | nothing more. What a person saw is in the answer to an appeal, not in a notice |

`evidence` is a list of at most 20. Each piece has a `kind`:

| `kind` | `id` | `s256` |
|---|---|---|
| `call` | its `approval_id` | the `body_sha256` of its token (v0.1, 8.3) |
| `message` | its `messageId` | its `content_sha256` ([proposal 0011](#module-0011)) |
| `receipt` | its `approval_id` | base64url without padding of the SHA-256 of the compact JWS ([proposal 0004](#module-0004)) |
| `own_record` | OPTIONAL, a reference of the site: 1 to 64 letters, digits, `-` or `_` | absent: only the site has it, and nobody has to believe it |

- There is no free text. The words that a person reads are those of the rule, and of the provider's own screen. An `own_record` has a reference that means nothing to anybody else, never a name or a note. The other ids, the `jti` and the `kid` have 1 to 200 letters, digits or `_ . : + / = ~ -`, and so no space and no `@`. Below, that is **the form of a reference**.
- **The form is closed**: an arbiter gets the notice as it was signed, so a member more could be anything about the person. The header has `typ`, `alg` and `kid`. The claims, `rule`, `facts` and each piece have the members of this section and no other, and none twice. `evidence` names each piece once. A notice that breaks this is one that does not verify (section 6), from the first day and not only when somebody asks an arbiter.
- The facts fit the rule: the same `limit` and `window_seconds`, a `count` above the limit, `from` not after `to`, `to` not after `iat`, and for `rate` and `repeat` no more than the window between them. For `quantity`, `from` is when the oldest of those that are open began. **`count` includes the call that was refused**: with a limit of 2 and two open, the third call starts the hold with a `count` of 3, although it opened nothing. Nothing else that is not open is counted. `appeal_url` and `exit_url` are those of the rules file.
- The facts happened while that version counted: not before its `valid_from`, nor after the `valid_until` that a later version gives it, nor before a moment when the provider read the file and that version was not there.
- **What a site counts, the provider counts too.** For `rate` and `repeat`, `evidence` names at least one `call`, and every call that it names is one that the provider sent on this connection at that time, for an action of the rule, with that `body_sha256`. The provider sent at least `count` of them; for `repeat`, with the same action and arguments. If not, the notice does not follow the field's own rules. Two minutes of difference between the clocks change nothing. That moves all the calls alike, so it adds nothing to the window: the `count` calls also left close enough to each other. There were no calls before the connection was made. **What the provider has no record of any more it cannot compare, and then the notice is one that could not be checked** (section 6), which stops nothing. A provider keeps that record for 60 days at least. For `quantity` the provider cannot know: something may have been opened without the agent. Its screen says that this is what the site says.
- `iat` is at most 30 seconds ahead of the provider's clock. The longest time counts from it, so a later one would make the hold longer.
- `until - iat` is at most what the table of section 5 allows. A provider that gets a notice that breaks a rule of this section tells the owner that the hold **does not follow the field's own rules**, and says which.

#### 0010.5.2 How it arrives

**First, in the list of tools.** The provider asks for `tools/list` on its schedule and just before every approved call (v0.1, 8.1). While there is a hold, a result fetched then and not taken from a copy carries it in `_meta` under `com.xagentconnect/holds`: a list of the notices in force for that `sub`, at most 20, each of at most 16 KB. A provider MAY ignore what goes beyond. In a list of several pages it is on the first. The held actions stay in the list. So the provider can tell the owner **before** they approve, and does not send a call that would be held.

Two lists can be on their way at the same time. One that was asked for before the provider knew of a hold says nothing about it, whenever it arrives, and MUST NOT end it.

**If a call arrives all the same**, the site answers `200` with a result, `isError` true, and the notice in `result._meta` under `com.xagentconnect/hold`. It is a final answer of v0.1, 8.5: the approval is used up, nothing ran, and a repeat gets the same. For a hold, the site MUST NOT answer `403`, which says nothing, nor `409`, which says that it may work later.

- `403` stays for what v0.1 gives it. **A site MUST NOT answer `403`, nor a hold, to an action of `exit_tools` because of a rule of the field or of a hold.** Its own authorization goes on as v0.1, 8.3 asks: a booking of somebody else, a scope that the connection does not have, or a proof that fails (0001) still get what those texts say. It may answer `429` with a `Retry-After` of at most 60 seconds, as for anybody.
- A site that holds MUST NOT take the action out of `tools/list` in place of a notice.

**The hash of a call does not tell what it said.** The body of a call has little in it that somebody else does not know, so whoever has its hash could try all the dates or all the order numbers until one fits. A provider that follows this proposal MUST put a random value of at least 128 bits in `params._meta`, under `com.xagentconnect/nonce`: a new one for each approval, and the same one when it repeats that call. It is in no token and in no file. A site ignores it, as every member of `_meta` that it does not know (v0.1, 2.1). It MUST NOT refuse a call without it, nor put it in anything that it gives to others.

#### 0010.5.3 A whole provider

- **Never a list of the providers that are accepted.** The button takes any provider that follows the specification (v0.1, A.4).
- **A site that shows the Connect Agent button MUST NOT hold the new connections of a provider**, and no rule of its file has `per` `provider` with `then` `hold`. The button means that any conforming provider can complete the connection (v0.1, 12.2 and A.4), and this proposal does not change that. A site that begins to show the button lifts such a hold first. What the button does not touch stays: rules for each connection, and what v0.1 lets a site do about a call or a key.
- A site **without the button** MAY stop taking **new** connections from one provider, for facts about that provider, with a notice whose `scope` is `new_connections`, without `sub`, delivered as below. It has a rule, facts, a `case_id`, an `until` of at most 14 days and an appeal, like any other. It is never longer than the `max_hold_hours` of its rule. The site SHOULD publish that it exists. "It competes with us" is not a rule.
- **How it is delivered.** The provider publishes `agent_contact` in its metadata (v0.1, 4.2): a list of 1 to 3 addresses, each a `mailto:` or an `https` page, that a person of the provider reads. The site sends the compact JWS to one of them. If the provider publishes none, the site publishes the notice on a page of its own origin and gives that address to whoever is turned away. A provider MUST NOT fetch an address because of what such a message says.
- A person who asks that site to connect an agent of that provider during that time is told by the site which provider it does not take, until when and where to object, and that another provider works.
- **Connections that exist go on.** People do not pay for their provider.
- One exception: a provider's signing key that was compromised. The site MAY refuse at once everything signed with that key (v0.1, 8.3). That is not a sanction, and it ends when the keys are right again.

#### 0010.5.4 Somebody else signs for the site

A site may have its holds decided and signed by another company, under that company's own key. Then two parties stand behind the notice, and the text says who is who. It is **not** the notice of 5.1 with one member more: a provider that does not know a member ignores it (v0.1, 2.1), and would never see the limit.

- It has a `typ` of its own, `agent-hold-delegated+jwt`. A provider that does not know it treats it as a notice that does not verify.
- It has every member of 5.1. `iss` is still the site, **which answers for it**, and `signer`, REQUIRED, is the `id` of whoever signed.
- The rules file lists that party in `signers`: `id`, an `https` address without a path; `name`; `jwks`, its public keys; `may`, the ids of the rules it may apply; and `until`, a time (RFC 3339). At most 5. The provider verifies the signature with those keys only, and a rule that is not in `may`, or an `iat` at or after `until`, is a hold that does not follow the field's own rules.
- Those keys MUST NOT be in the site's own JWK Set. With a key there, the company could sign everything else as the site: assertions, receipts and messages.
- Every other rule of this proposal holds, and the appeal is the site's.

### 0010.6 What the provider does

- It verifies the notice: `typ`, `alg`, no `crit`; `iss`, `aud` and `sub` of this connection; the signature with the site's keys; an `until` in the future; the rule in the version of that hash.
- What it does then depends on what it found:

| What it found | What the owner is told | Is the action still offered? |
|---|---|---|
| it verifies, and follows section 5 | the hold, as below | no, until it is over |
| it verifies, and breaks a rule of section 5 | that the hold does not follow the field's own rules, and which | **yes** |
| it does not verify | "this site refused, and gave no valid reason" | **yes** |
| the rules or the keys cannot be read now, or it counts calls of which the provider has no record | that it could not be checked | **yes**, and it tries again by the clock |

  Only a notice that holds in full stops anything at the provider. So a broken rules file, or a server that is down, traps nobody. The site can still refuse the call.
- It tells the owner, in its own words: which site, which actions, which rule with its text marked as the site's, until when, how to leave (`exit_tools` by name, `exit_url`), and how to object. It says that the rest works.
- It does not offer an action held by such a notice for approval while the hold lasts, and offers the exit actions as always. The hold is over at `until`, or when a list of tools that it just read does not carry the notice. While a hold is in force, it SHOULD read that list every hour, by the clock and never because of what the owner does (v0.1, 8.1), so that a hold lifted early ends soon.
- **It MUST NOT stop, delay or hide** cancelling, disconnecting, exporting or objecting, whatever a site says.
- A site can send many bad notices. The provider keeps few, and does not tell the owner about each one. It never drops a case that stopped something while the person can still object to it, whatever comes after. If it has as many of those as it keeps, and it keeps at least 60, a new notice is one that could not be checked, and stops nothing.
- What waits for an approval that a hold prevents does not take the place of something else: asking to cancel always has one.
- It shows the addresses of the rules file, not those that a notice brings. It gives the reading of one site's rules a bounded time, so that a slow site does not hold up the work for others.

**What the provider stops by itself.** A provider MAY stop a call that would break a published rule before it leaves, and tell the owner. It MUST NOT tell the site: not that something was stopped, nor why, nor that the owner refused, ignored or turned something off (v0.1, 7.2 and 8.2). The site learns only what it can work out alone: that a request was not well formed (`-32602`) or came too often (`429`). Those two answers MUST NOT depend on what the owner chose.

This is the other half of rule 6. A provider that answered "your proposal was stopped because the person does not take offers" would tell every site what each person has turned on.

### 0010.7 Objecting

`appeal_url` is a page or a form on the origin of whoever holds.

- **It works without a connection, without an agent and without an account of the site.** Who disconnected can still object.
- It asks for the `case_id` and what the person wants to say, and for nothing else that is REQUIRED. The person MAY leave a way to be answered. The provider MAY help to fill it in; it MUST NOT send it without the owner's approval.
- It shows nothing about the case to who only has the `case_id`, beyond that it exists, its state and its `until`. When asked for its state, it says the same of one that ended as of one that never was.
- **A hold that ended can be objected to for 30 days after its end**, unless the site lifted it. A hold lasts 24 hours as a rule, and many people see it later. The answer puts the record right. It never brings the hold back.
- **Several people can have the number of a case.** A second appeal, up to five, is kept beside the first with a code of its own, so that whoever comes first cannot silence the person. The 72 hours go on from the first, and one answer is for all.
- When it takes an appeal it gives whoever objected a secret code, once. The answer and the signed decision are shown to who has the `case_id` and the code. The site keeps only a hash of the code.
- A **person** answers, in writing, with the outcome and the reason. If a person decided the hold, another one answers if there is one. Whoever confirmed a longer hold decided it too: where two people did, a third answers, or the hold ends.
- **An appeal without an answer after 72 hours ends the hold**, or at `until` if that is sooner.
- The answer is signed, so that it can be shown later (section 7.1). The words for the person are the site's own page or mail.
- If the answer is no and the rules file names an arbiter, the answer says how to go there, that it costs nothing, and that the arbiter does not uphold the hold before the person has given their side or has had 72 hours for it (8.2). The arbiter MUST NOT be a provider or a site that competes with a party, and a provider MUST NOT decide a case of another provider. **An arbiter with an interest is not forbidden, and it is never hidden.** If it belongs to the site or to a company of the same group, works for it, is paid by it, or could gain or lose by the outcome in any other way, `interest` MUST say so. A file without `interest` says that there is none. Whoever names the arbiter to the person, the site in its answer and the provider on its screen, shows `interest`, if there is one, beside the name. A decision by the provider of the case itself counts for nothing.
- Objecting, also at the arbiter, MUST NOT cost the person anything, and MUST NOT make the hold longer or start another.
- None of this takes away a right that the person has under the law, or a way to use it.

#### 0010.7.1 The decision

A JWS signed with ES256, with `typ` `agent-hold-decision+jwt`:

```json
{
  "iss": "https://shop.example/.well-known/agent-client/client.json",
  "aud": "https://provider.example",
  "sub": "pairwise-subject",
  "iat": 1801050000,
  "jti": "unique",
  "case_id": "c-7Jm2qk1YV0bH3xT9",
  "outcome": "lifted",
  "reason": "The third booking was a change of the second one.",
  "decided_by": "person",
  "until": 1803678400
}
```

- **`iss` is who decided.** For the site it is its `client_id`, and the key is one of the site's (v0.1, 5). For the arbiter it is the `id` of the rules file, and the key is one of the `jwks` beside it, in the version of the rules that the notice names. No key of one is taken for the other. **An arbiter with a key of the site, of one of its `signers` or of the provider is not one**, whatever its name: the provider and the reader take it as if the rules named nobody. The keys that a side lists as retired count here too. Two keys are the same if their 32-byte coordinates are: base64url can write the same bytes in more than one way, so nobody compares the texts.
- `aud`, `case_id` and `sub` are those of the notice; without `sub` if it has none (section 5.3).
- `outcome` is `upheld` or `lifted`. `reason` is one line of at most 200 characters, text of whoever decided, shown as such and inert (v0.1, 8.4). The arbiter reads the reason of the site, so a site MUST NOT write names, contacts or what the person said in it.
- The form is closed, as that of the notice: these members and no other, with a `jti` and a `kid` in the form of a reference (section 5.1), in at most 4 KB as it is signed. One that breaks this does not count.
- `decided_by` is `person`. Whoever signs MUST write it, and a decision with any other value counts for nothing: a model never decides. Without the member, as in the draft before this one, a decision is still read. Nobody can tell a person from a program that uses their session, so this is what the signer answers for.
- **`until` is the end of the decision**, in seconds: from then on nobody may use it, show it or keep it. It is not before the `until` of the hold and not later than 30 days after it, which is when the case goes (section 8). Without it, the end is that latest moment. An arbiter that has two notices of a case with no such moment in common leaves it out, and then each side reads the end of its own. It never moves the end of the hold. An arbiter whose case goes on after that moment, because the notice of the other side ends later, keeps only that there was a decision, and with which outcome.
- **A decision can only make a hold shorter.** `upheld` changes nothing: the hold ends at its own `until`. `lifted` ends it now, and nothing brings it back.
- The site delivers its own in the next list of tools, in `_meta` under `com.xagentconnect/hold-decisions`, for as long as it keeps the case (section 8). Whoever objected without a connection gets it on the page of the appeal, as a file, with their code. An arbiter gives its decision to both parties. The site MUST lift a hold at once when the arbiter's says so.
- **Two decisions can be opposed**: the arbiter is asked after the site said no, or one arbiter signed both. Nobody settles that in silence. Each side keeps one of each outcome from each party, with its signature, and **shows that they are opposed, as a fact**, to those who have the case: the person, the site, the provider and the arbiter. The one that says `lifted` ends the hold, whichever came first. Nobody else is told: a public list of them would be a mark on a person (section 8).
- **The arbiter's keys are those of the version of the rules that the notice names.** If the newest file has the same arbiter without that key, an `upheld` signed with it does not count. A `lifted` still counts at the provider: otherwise a site could undo a decision by changing its file. The site may refuse it, and the provider says so to the owner.
- A decision that does not verify changes nothing: the hold goes on until `until` or until the notice is gone.

#### 0010.7.2 How the arbiter's decision arrives

The site that named the arbiter applies what it decides. The decision is signed advice, and nobody else is bound by it. The arbiter brings the compact JWS to both sides, each with a `POST` of the type `application/jwt`, without any other credential, because the signature is enough:

| To | Address |
|---|---|
| the site | the `appeal_url` of its rules file |
| the provider | `agent_decisions_url` in its metadata (v0.1, 4.2), an address of the issuer's own origin |

- `202` says that it counts, also when the same one was there already. `400` with `{"error":"invalid_request"}` is the one answer for everything else: a case that does not exist, another signature, a date that does not fit. So nobody learns from it whether a case exists. A body of another type, or one that is too large, may get `415` or `413`, another method `405`, and too many from one network `429`: they say nothing about any case.
- **Signing it again changes nothing.** One with the same `outcome` that verifies gets `202` as well, and the first stays.
- Whoever takes it looks the case up in its own records, and MUST NOT fetch anything because of what it says. It works also when the connection has ended.
- The arbiter takes these addresses from what each side publishes, never from a file or from a person.
- The site puts the arbiter's decision in `com.xagentconnect/hold-decisions` as well. So the provider has it even if the arbiter could not reach it, and whoever objected sees it with their code.

### 0010.8 The case

A hold opens a case, and its `case_id` names it. Each side keeps its own copy. There is no central register.

```json
{
  "case_id": "c-7Jm2qk1YV0bH3xT9",
  "state": "open",
  "opened_at": "2027-01-26T21:46:40Z",
  "parties": { "field": "https://shop.example/.well-known/agent-client/client.json", "provider": "https://provider.example", "sub": "pairwise-subject" },
  "rule": { "id": "open-bookings", "rules_version": 3, "s256": "pH3k..." },
  "facts": { "kind": "quantity", "limit": 2, "count": 3, "from": 1800990000, "to": 1800999990 },
  "evidence": [ { "kind": "call", "id": "b7c2...", "s256": "n4bQ...", "class": "third_party" } ],
  "hold": { "tools": ["book_table"], "until": "2027-01-27T21:46:40Z", "decided_by": "rule", "confirmed": false },
  "appeal": { "url": "https://shop.example/agent-appeals", "made_at": null, "answer_by": null },
  "decision": null
}
```

| `state` | Meaning |
|---|---|
| `open` | the hold is in force |
| `appealed` | somebody objected, and there is no answer yet |
| `upheld`, `lifted` | a person decided. `decision` has `by` (`field` or `arbiter`), `at`, `reason` and `jws`, the signed decision of section 7.1. Without a `jws` that verifies it is one side's word |
| `ended` | `until` passed, or 72 hours without an answer |

The object above is how a side can keep a case and show it. It is not signed, so it is good for nobody else. What goes to an arbiter is the file of section 8.1.

**Three classes of evidence**, and what each is good for. **Whoever reads works the class out** (section 8.2). Whoever hands a piece over does not say it:

| `class` | Meaning | Good for |
|---|---|---|
| `third_party` | somebody who is no party can check it, from signatures and published keys | the only one that can be used outside this connection |
| `one_party` | one side saw it, and the other can deny it | a hold of this connection |
| `indication` | it points to something | a person may look. **Never a hold** |

What a site did after a revocation, or that it did something other than its receipt says, is at most `one_party`: proposals 0003 and 0004 say that a site that lies there is not found out. Repeating a call with the same `approval_id` is no breach at all: v0.1, 8.5 asks for it when an answer is lost. The same `approval_id` with other arguments is one, and two signed tokens show it.

**Keeping.** A case freezes its own pieces, and only those, while the hold lasts and for **30 days after its end**, which is as long as it can be objected to, also where they would have been deleted sooner (v0.1, 8.3 asks a site for 24 hours). Then they are deleted. **That end is the `until` of the notice**, also if the hold was lifted sooner, so it is one moment for the site, the provider and the arbiter. An `until` over 14 days after the `iat`, which no rule allows, counts as 14 days. An appeal of the last days, its text and its answer may stay until 10 days after it was made, so that the person can read the answer. The signed pieces do not. Each side keeps the public keys its pieces were signed with for as long. The pieces are those that the notice names. For a `call`, the site keeps the token itself (v0.1, 8.3), because the provider's signature on it is what somebody else can check, and it has only hashes. A site that counts calls keeps the token of each one for as long as the rule counts it. The provider keeps that it sent it, when and with which hash. Neither has to keep the arguments for the case. A site that changes its key meanwhile **MUST** list the old one as retired (0004, section 6.1) for as long as a case may need it, and never among those that sign, unless the key was stolen. If the site does not, nobody can say any more that it signed the notice, and then the hold can only be lifted (section 8.2).

**When the person asks to be erased.** This is stronger than the 30 days. The provider deletes the case with everything else of that person, also while the hold lasts. The site deletes the cases that are over, and of a hold in force it keeps, until its `until` and no longer, only what the hold is made of: not the account, nor what the person wrote, nor how to answer them, nor the signed pieces. An erased case cannot be taken to an arbiter.

**Who sees it.** The parties. The arbiter gets the files of section 8.1 for this case, and nothing else. The person decides whether their side gives anything. A case, or how many there are, MUST NOT be published or shared as a mark on a person, and no other site may be told.

**Against a site.** If the owner believes that a site broke a rule of the specification or its own, the provider MAY prepare the same object with the parties the other way round. It is opened only if the owner decides so. The provider's own screen, not the site, is then where the site objects, at an `appeal_url` of the provider under these same rules. The file of section 8.1 does not cover this yet.

#### 0010.8.1 The file for the arbiter

Each side has one file at the arbiter at a time (8.2): a JWS signed with ES256 and the key that signs for that side now, with `typ` `agent-case-file+jwt`, at most 96 KB. It goes as it is, a compact JWS, and over HTTP or as a download it has the type `application/jwt`. Section 8.3 says how it is handed in.

```json
{
  "iss": "https://shop.example/.well-known/agent-client/client.json",
  "aud": "https://arbiter.example",
  "iat": 1801060000,
  "exp": 1803678400,
  "jti": "unique",
  "case_id": "c-7Jm2qk1YV0bH3xT9",
  "notice": "eyJ0eXAi.eyJpc3Mi.c2ln",
  "appealed_at": 1801030000,
  "decisions": [ "eyJ0eXAi.eyJvdXQi.c2ln" ],
  "pieces": [ { "kind": "call", "id": "b7c2...", "s256": "n4bQ...", "jws": "eyJ0eXAi.eyJhcHAi.c2ln" } ]
}
```

| Member | Rule |
|---|---|
| `iss` | who gives it and answers for it: the `client_id` of the site or the issuer of the provider |
| `aud` | the `id` of the arbiter in the rules that the notice names. A file is for one arbiter |
| `jti` | new for each file. It and the `kid` have the form of a reference (section 5.1) |
| `iat` | when it was made: not before the `iat` of the notice, and at most 30 seconds ahead of the reader's clock |
| `exp` | the end of the case (section 8): the `until` of the notice and 30 days. The arbiter MUST delete by then the file and all that it made of it |
| `notice` | the notice, as it was signed. Rule, facts, tools and times are read there, and not written twice |
| `appealed_at` | OPTIONAL, only from the site: when the first objection came. If nobody objected, the site leaves it out. Without it the 72 hours of section 8.2 do not begin |
| `checked` | OPTIONAL, only from the provider: what it found when it got the notice. `state` is `shown`, `against_the_rules` or `unchecked`. `why` is `version`, `rule`, `signer`, `exit`, `tools`, `provider`, `person`, `facts`, `before`, `long`, `calls`, `future`, `again` or `address` |
| `decisions` | those of section 7.1, as they were signed, at most 4, each of at most 4 KB |
| `pieces` | at most 20, each `kind` and `id` once, with the `kind`, `id` and `s256` of section 5.1, in the same form. `jws` is OPTIONAL, at most 4 KB: the token of a call, or the proof of a message (0011) |

- **The arbiter sees hashes and the data of the case, and nothing else.** The form is closed: unlike elsewhere (v0.1, 2.1), a reader MUST refuse a file with a member that it does not know, **and one with such a member in what is signed inside**. The notice and the decisions have those of sections 5.1 and 7.1. A token of a call has `iss`, `aud`, `sub`, `iat`, `exp`, `jti`, `htm`, `htu`, `body_sha256`, `approval_id` and, with proposal 0006, `authority_checked_at`. The proof of a message has `iss`, `aud`, `sub`, `iat`, `message_id` and `content_sha256`. Each one has a form with no room for words: `jti`, `kid`, `approval_id` and `message_id` have the characters of a reference (the `jti` of a token may be longer), the hashes are hashes, `iss`, `aud` and `htu` are `https` addresses without a space or an `@`, `htm` is a method, and `iat`, `exp` and `authority_checked_at` are whole seconds. There is no place for what the person wrote, their address, arguments, or a key. A `receipt` goes as its hash only, because the receipt itself has the arguments and the recipients.
- **Whoever makes a file reads it first as the arbiter will** (section 8.2), and gives nobody one that would be refused. A signed piece that is too large, or has another member or another form in it, goes as its hash, without `jws`. If the file is still over 96 KB, the largest `jws` go out first. The notice, the decisions and the hashes always fit.
- The provider lists only pieces that it has itself: that it sent this call, or got this message. It does not copy the list of the notice.
- **The person decides whether their side gives anything**, with a passkey or an equal step, and takes it to the arbiter. The provider MUST NOT send it by itself, nor tell the site. It MAY hand it in for the person (8.3) if they ask for that in the same step.
- A site gives its file only in a case in which somebody objected, or for which the arbiter of its rules asked (8.3), and a person of the site does it.
- A provider that wants its old calls to be checkable lists the keys that it retired as 0004, section 6.1 says for a site. `agent_retired_keys_url` in its metadata is the address, on the issuer's origin, and the document has `issuer` in place of `client_id`. Everything that 0004 says about that list holds, above all that a stolen key is never in it.

#### 0010.8.2 Reading a file

The reader takes from a file neither a key nor a verdict. It fetches the keys, the retired keys and the rules from the addresses that each side publishes. The rules are those with the hash that the notice names. An arbiter asks only the sites that named it. The address of the provider comes with the file, so it asks there only when the site's signature on the notice holds, or in the cases below in which nobody can check it. An address of the site that answers `404` or `410` publishes nothing: that keeps nobody out. If it cannot be reached now, nothing is opened on that, and the file can be given again later.

**Until when a version counted** is in the newest rules file: the `valid_until` that `earlier` gives it, or the `valid_from` of the newest if it is not listed there any more. Facts after that moment do not follow the rules, whatever the notice says. If there is no newest file that can be read, no hold is upheld.

A file counts if its form, its signature, its `aud`, its dates and its notice hold. **One file counts for each side: the one that has its place.** Of two files of one side that a reader is given at once, that is the first one that counts. An arbiter that keeps cases gives the place to a later one only as "What an arbiter holds" says below, and to no other. **A notice whose signature nobody can check**, because its `kid` is not among the keys that the site publishes, does not hold and is not false either. If everything else in it is as section 5 and the site's rules ask, and those rules name this arbiter, a file of the provider with it counts, and **the hold can be lifted and never upheld**. The same goes if the site does not publish the rules with that hash either, as long as its newest rules file names this arbiter: a site does not close the door by taking away two things in place of one. **Another key under the same `kid`.** A signature that does not hold under a `kid` that the site publishes is a false one, and the file does not count. There is one exception, for every reader: in a file of the provider whose `checked` says `shown` or `against_the_rules`, such a notice is one that nobody can check, as above. The provider signs there that it verified the notice when it came, and the site may have put another key under that name since. So everything else has to fit, the hold can be lifted and never upheld on that notice, and whoever decides is told. Without the exception a site would take the person's file out by changing a key. If the site then gives another notice, signed with the new key, that one is judged by itself (below, and section 9).

If both files count and one notice has a sooner `until`, that one counts, unless the later one is `confirmed` and the other is not. If their `iat`, `rule` or `facts` differ, the site signed two things about one case, and the notice does not follow the rules, whatever each of them is worth by itself. If the site's signature holds only in one, only that one counts.

Then, for each piece that one side gives, the first row that fits:

| What the reader finds | Class |
|---|---|
| a signature that does not hold, under the `kid` of a key that its side publishes, as one that signs or as a retired one; another id or hash than the piece; another person or party | none. It counts for nothing |
| a signature with a key that its side does not publish for that moment, neither among those that sign nor as a retired one | `indication` |
| a real one with an `iat` more than two minutes outside the facts | `indication` |
| a signature of the **other** side | `third_party` |
| no signature, or one **of its own** | `one_party` |

And for a piece that both sides give, again the first that fits:

| What the two copies are worth | Class |
|---|---|
| one of them counts for nothing | that of the other copy, as if only it had been given |
| one has the signature of the other side | `third_party`. Nothing that a side signs later takes away what it signed first |
| one is real and from another time | `indication` |
| anything else | `third_party`: both signed that it is so |

- **A signature shows something against whoever made it.** Made by the side that it helps, it is only that side's word.
- **Only a piece that the notice names, with the same `kind`, `id` and `s256`, can carry the hold**, and if there are two notices, only one that both name. Any other is shown as one that the notice does not name.
- **An arbiter MUST NOT uphold** a hold on indications alone, nor one whose notice does not hold or does not follow the rules of that day, nor one of which the provider says in `checked` that it is `against_the_rules`. To uphold changes nothing of the hold, so a provider that says so without a reason takes little from the site, and the arbiter sees both. For `rate` and `repeat` it MUST NOT uphold without `third_party` calls for the whole `count`, or for 20 if there are more, **that left as close to each other as the rule says** (below): the `iat` of their tokens fit in `window_seconds` and a little more, a quarter of it and at most 30 seconds. The time is in the token. A call that both sides give without it counts for the time of the rule only if the provider says `shown` in `checked`: it has the times, and it compared them. Else a site would keep the tokens back to hide that its calls were far apart. It can always lift.
- **What is enough to uphold.** The word of one side is not, however often it is given. It takes pieces of the class `third_party` that the notice names:

| `kind` | At least |
|---|---|
| `rate`, `repeat` | calls for the whole `count`, or for 20 if there are more, within the time of the rule |
| `quantity` | calls for the whole `count`, or for 20 if there are more, each with its token. What was opened without the agent has only the word of the site, and cannot make up the number |
| `form`, `conduct` | one piece: a call with its token, or a message whose proof is in the provider's file |

  **For `quantity`, `form` and `conduct`, only a piece counts whose time and signer the reader can check itself**: at least one of the two files has its `jws`, the signature holds, and its `iat` fits the facts. **The time has to come from a signature that does not favour whoever made it.** The provider signs the token of a call, so either file may bring it. The site signs the proof of a message itself, so that proof says when only if the **provider's** file brings it: the provider keeps the one that came with the message (0011). In the site's own file it is a date that the site chose, also when the provider names the message without a `jws`. Else a site would sign an old message again with a new date. A `receipt` comes without its `jws` and an `own_record` has none, so neither says when. The provider does not compare the times for these kinds, so what it says in `checked` does not make up for it. A piece that both sides give without a time that counts stays `third_party`, and a file with such pieces is a good one: a provider does not have to put its tokens in it. It cannot be what upholds. Else a site would leave a token out to hide that the call is from weeks before.

  That is the least, and not a verdict: the pieces show what was sent, and a person still decides whether it broke the rule. An `own_record` can be shown to whoever decides, and never makes up the number. A hold that cannot be upheld is not a wrong one: it goes on until its `until`, or until the arbiter lifts it.
- **The person is heard first.** An arbiter MUST NOT uphold before one of these two:
  - it has had a file of the person's side in this case; or
  - it has a file of the site that shows that the person objected and was told no: `appealed_at`, and a decision of the site that says `upheld`, with an `iat` not before it. That answer is what tells the person that there is an arbiter (sections 7 and 7.1). And **72 hours** have passed since it got the first such file, and since the `iat` of that decision.

  Without `appealed_at` the time does not begin, however long the file is there: an answer to nobody tells nobody. Then only the file of the person's side opens the way to uphold.

  Meanwhile it takes the file of the person at its `url`, without an account and without a fee. Silence makes nothing longer: the hold ends at its `until` all the same, and the case at its own end, decided or not. If the person comes after an `upheld`, the hold can still be lifted. To lift, nobody has to wait for the person.
- A decision is one and the same if `iss`, `jti`, `outcome`, `iat` and `reason` are: both sides bring it, and a site signs its own again each time that it sends it. It counts if it holds for one of the two notices.
- **Only `third_party` pieces may be used outside this connection.** They show that a call was sent or a message was written, and not that somebody did wrong.
- What a file does not show: which action a call was, or what it said; that the person approved it (0001); that the calls of a `repeat` rule were the same, which only the provider knows; that the two sides did not act together.

**What an arbiter holds, and who can take it away.** One rule: **each side speaks for itself. No file of one side takes out a file of the other, keeps it from coming in, or makes it go sooner.** So:

- There is one place for each side, and the first file that counts gets it. A later file of the same side takes the place only if its notice has the same start (`iat`, `rule` and `facts`) and the file was not made before the other (its own `iat`), or if nobody could check the notice of the one before and the site did sign that of the new one. In this second case neither the start nor the date of the file matters. So nobody puts an old copy of a file in the place of a newer one, and a notice that nobody can check does not keep out one that the site signed. A file that does not get the place changes nothing of the one that has it.
- **Two notices of one case with another start, both signed by the site, are both kept**, in whatever order they come. The site signed two things, and that counts against the site and against nobody else: the hold can be lifted, and not upheld. The arbiter MUST NOT refuse the second one because the first came sooner. If it did, a site would shut the person out by coming first with another notice.
- **What was checked when a file came in stays as it was found.** The arbiter keeps with each file what it found out then, and with what: the keys of both sides, the rules with that hash, and until when they counted. It MUST NOT work any of it out again from what a side publishes later. Else a side would take a file out of the case, or a signature out of a file, by putting another key under the same `kid`, which is only a hint (v0.1, 8.3), or by writing another `valid_until`. A later file is read with what is published when it comes.
- What the site signed stays signed. The arbiter remembers, for as long as it has the case, that a notice was good or that there were two, also when one of the files goes at its end. Only a notice that nobody could check is looked at again, and it can only become a good one.
- **Two starts are all that there is to know.** Once the site signed two notices with another start, a third one adds nothing, and the site's file with it is refused. That of the person's side is not.
- **An end that nobody had seen.** For a notice that nobody can check, a `valid_until` before the facts does not keep the file out: the site can write it afterwards. Whoever decides is told, and the hold can only be lifted.
- A notice that nobody can check is **set aside** beside another one that the site did sign: kept, shown to whoever decides, and without weight. Whoever decides is also shown what the provider says in the `checked` of that file. If the key is published again, it counts.
- **A case with a decision is not replaced, and does not go sooner.** After `lifted`, a notice of the site with another start is refused: there is nothing left to say. It comes in only if nobody could check the one that was decided on, so that it is seen, and the hold stays lifted. The file of the person's side always comes in, also after a decision that the site got alone, and then the hold can be lifted.
- Each file goes at its own end (section 8.1), and the case with the last one. An early end that one side writes is only that of its own file. A later one does not keep the case longer either: the file of a site that comes when the person's side has a notice that the site signed goes no later than that one, unless a second person confirmed the same hold.
- **Before lifting a hold on a notice that nobody can check, the arbiter SHOULD ask the site for its file** (8.3), and wait until it comes, or until the time for it is over: 24 hours or, while the hold is in force, a quarter of what is left of it when the arbiter asks, whichever is less. With 2 hours left, that is half an hour. Else the wait would use up the hold that the person objects to. A lifted hold does not come back. If the site does not take the question, there is nothing to wait for.

[Vectors](https://github.com/alanlapid/xagentconnect/blob/main/conformance/vectors/0.2/README.md) have a case for each row, and `node conformance/case-vectors.mjs` runs them against a reader in any language.

#### 0010.8.3 Handing a file in, and asking the site for its own

**Handing in.** An arbiter MAY publish `files_url` in the rules file. Whoever has a file for it sends it there with a `POST` of the type `application/jwt`, with the compact JWS as the body and no other credential: the signature is enough. Without `files_url`, the file goes to the arbiter by the page at `url`.

| Answer | When |
|---|---|
| `202` | the file counts by itself, as section 8.2 says of one that comes when there is no case yet |
| `400` with `{"error":"invalid_request"}` | it does not, for whatever reason |
| `503` with `Retry-After` | an address of one of the sides is out of reach, so nobody can say now. The same file can be sent again |

- **The answer is about the file and never about the case.** A file that counts by itself and does not get the place, because of another file or of a decision, gets `202` like any other. So nobody learns here whether there is a case, who else came, or what was decided.
- **It is worked out from the file and from what the sides publish now, and from nothing that the arbiter keeps.** An arbiter may hold already that this very notice was good, because it came before in another file (8.2). It uses that for the place of the file, and MUST NOT let it change the answer. So a site that changed its key and sends its notice again gets `400`, also when the file takes its place inside. Otherwise it would learn from a `202` that the person was there. For the same reason what the arbiter asks the site for, and how long it takes to answer, do not depend on the case: it looks for the case, and gives the file its place there, only after it has answered, whatever the answer was.
- The page at `url` says no more than this to somebody who is not of the arbiter.
- More than 96 KB is `413`, another type `415`, another method `405`, and too many from one network `429` with `Retry-After`, as in section 7.2.
- **Each file makes the arbiter ask other servers, and anybody can send one.** So it MUST limit how many it takes from one network, counted before anything is asked, and it asks in this order, stopping at the first fault: the form, the `aud` and the dates, which ask nobody; the keys of the site, and with them the signature of the site's own file; the rules and the signature of the notice; and only then the address of the provider, which came with the file, and the rest.
- To send the same file again changes nothing.

**Asking.** The arbiter sends to the `appeal_url` of the site, where its decisions go (7.2), a `POST` of the type `application/jwt` with a JWS signed with ES256 and one of its `jwks`, with `typ` `agent-case-request+jwt`:

```json
{
  "iss": "https://arbiter.example",
  "aud": "https://shop.example/.well-known/agent-client/client.json",
  "iat": 1801055000,
  "jti": "unique",
  "case_id": "c-7Jm2qk1YV0bH3xT9"
}
```

- The form is closed: these members and no other, with a `jti` and a `kid` in the form of a reference (section 5.1), in at most 4 KB. `iat` is at most 5 minutes old and at most 30 seconds ahead.
- The site answers `202` if the arbiter of the rules of that case signed it and the site still has the case, also when nobody objected at the site. It answers `400` with `{"error":"invalid_request"}` to everything else, as in section 7.2. A site that does not know this type answers `400` too. The question can come again: it changes nothing.
- After a `202`, a person of the site gives the file, at `files_url` or `url`. The site MUST NOT send it by itself. The question is not an objection: it ends no hold, and starts no time.
- A `400` is no proof that the notice is false. Whoever decides is told what the site answered.

### 0010.9 Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| A site traps a person: it holds what they need to leave | **Yes**, at a site that follows this | `exit_tools`, `exit_url`. A site that lies in its `exit_tools` can be seen to: the names are public |
| A hold without end, by renewing it | **Yes** | It ends by itself, and the same facts are used up |
| Rules written after the fact | **Yes** | Version, hash, `valid_from` and the earlier versions |
| A false complaint reaches the arbiter | **Yes**, for calls | Without the provider's signature a call is only the site's word (8.2) |
| Changed, repeated or foreign evidence | **Yes** | It counts for nothing. A file is signed as a whole. Real calls that the notice does not name, or that are not from one window, carry nothing |
| A site or a provider writes something that makes the file of the other side unreadable | **Yes** | A notice that a reader would refuse holds nobody (5.1), and whoever makes a file reads it first (8.1) |
| The site takes away its key, or the rules that the notice names, or both, so that nobody can check its notice | **Limited** | The hold can still be lifted, not upheld (8.2). At the provider nothing changes |
| A side publishes something else once its case is at the arbiter: another key under the same `kid`, no key, or another end for the rules | **Yes** | What was checked when a file came in stays as it was found (8.2) |
| The site puts another key under the same `kid` before the person comes to the arbiter | **Limited** | The person comes in if the provider signs that it had checked the notice. The hold can then be lifted, and not upheld on that notice. If the site signs another one with the new key, see the row about a second notice. If the provider could not check it either, or does not say, the file does not count |
| The provider puts another key under the same `kid` before the site comes to the arbiter | **Limited** | The calls that it signed count for nothing there, so the hold may not be upheld. That changes nothing of the hold |
| The site also takes the arbiter out of its newest rules file, or takes the whole file away, or answers nobody | **No** | If its key is gone too, that arbiter cannot take the case: nobody can say that this site named it. **An address that answers anything but `200`, `404` or `410`, such as `403` or `500`, or that does not answer, is out of reach and not gone**, also if only the one of the keys does it. The reader cannot tell a server that is down from one that does it on purpose, so nothing is opened, for as long as it lasts, and the file can be given again. The appeal at the site, the end of the hold and what the provider shows are still there |
| A site comes to the arbiter first with another notice of the case, or with one that ends sooner, to shut the person out or to make the case go | **Yes** | Each side speaks for itself (8.2). Two notices of the site count against it |
| A site signs a second notice with a new key and hides the key of the first | **Limited** | The first is set aside and shown to the person who decides, with what the provider found when it got it (8.2). They could still uphold the second. That changes nothing of the hold |
| A site asks again once the arbiter has deleted a case, and gets the opposite decision | **Limited** | Until then nothing takes a decision away. Afterwards the arbiter remembers nothing, as it must. The hold is over by then, and at both sides the one that lifts counts |
| A provider signs a file with a notice that the site never signed, under a key that nobody publishes | **Limited** | The reader cannot tell it from the row above. It has to follow the site's rules, or, if the site does not publish those, its newest file has to name the arbiter. All it can bring is a decision to lift a hold. The site answers `400` to a case that it does not have. **If the `case_id` is that of a real one, the hold is lifted**, and it stays lifted when the site shows the notice that it did sign. The same goes for a false notice under a `kid` that the site publishes, if the provider signs that it had checked it. So the arbiter asks the site first (8.2). The file is signed, and shows which provider did it |
| The keys of a side change during a case | **Yes** | Retired keys, with their dates. What a stolen key signed is no more than an indication |
| A decision made up, late or repeated; two that are opposed | **Yes** | Sections 7.1 and 7.2. Both are kept and shown |
| An arbiter that depends on the site | **No** | The site names it. If it depends on the site, `interest` has to say so, and nobody can check that it does. The person sees who it is and its `interest`, and an arbiter can only make a hold shorter. One that signs with a key of a side counts for nothing, also with one that the side lists as retired. **One that the site made up, with a key of its own that nobody has seen before or that it does not list as retired, cannot be told from a real one** |
| A site takes its case to the arbiter before the person knows of it | **Limited** | The arbiter waits for the person, or 72 hours (8.2). A site that hides its answer from the person, or that writes an `appealed_at` for an objection that nobody made, can still get an `upheld`: it signs that, and nobody can check it. That changes nothing of the hold, and the person can come afterwards and have it lifted |
| Somebody brings an old copy of a file to push out a newer one | **Yes** | A file made before the one that is there does not take its place (8.2) |
| Somebody asks the address for files whether there is a case | **Yes** | The answer is about the file alone (8.3) |
| A site changes its key and sends its notice again, to learn whether the person went to the arbiter | **Yes** | The answer is the one that it would get if there was no case (8.3) |
| Somebody sends many files, so that the arbiter floods the servers of others | **Limited** | So many from one network, and what can be checked without asking comes first (8.3). Somebody with many networks can still make it ask, and only at sites that named it and at providers of a notice that holds or that nobody can check |
| A site leaves the tokens out, to hide that its calls are not from the time of the facts | **Yes** | Without them a `quantity`, `form` or `conduct` hold cannot be upheld (8.2). For `rate` and `repeat` see the row about `shown` |
| Somebody else asks a site for its file | **Yes** | Only the arbiter of the rules is answered with `202`, and a person of the site gives the file to nobody but that arbiter |
| The arbiter learns what the person does | **Limited** | Hashes, times, the pairwise `sub`, the actions held, the rule and the reasons of the decisions |
| Somebody finds out what a call said by trying values against its hash | **Yes**, for a provider that sends the random value of 5.2 | **Not for a message**: the hash of 0011 is that of its text, and a short one can be guessed. A random value there would have to be part of 0011 |
| A site writes something about the person where only references go | **Limited** | The form is closed, and so is that of every id, `jti` and `kid`. A site that wants to can still hide something in what looks like a random text, or write it as a reason |
| A provider writes its call tokens so that a file cannot have them, and the site is left with hashes | **Limited** | Without the tokens the hold may not be upheld, and to uphold changes nothing of it. The site can see it in every token from the first day |
| A provider says `shown` of calls that were far apart, and nobody brings the tokens | **Limited** | It speaks against its own person there, and the site that keeps the tokens back is not asked why |
| The arbiter keeps the files after the end of the case | **No** | To delete them is an obligation. Nobody can check it from outside |
| A site makes a hold longer at the moment when the connection ends | **Limited** | It MUST NOT (section 5). If both happen at once the provider may not learn of it, and then its record has the sooner end |
| A site invents the facts | **Limited** | The provider compares `rate` and `repeat` with what it sent (5.1). `quantity` and `conduct` it cannot check: `evidence` says of what class they are, and with `own_record` nobody has to believe it. An arbiter cannot uphold on that alone (8.2) |
| A site makes its rules stricter overnight, or uses some that it took away | **Yes**, at a provider that had read it before | Section 4. Not on the first reading of all |
| A site shows other rules to each provider | **No** | Each provider sees one file. Whoever compares the copies of two providers sees it: the hash names them |
| A site shuts out a competitor's provider | **Limited** | Never at a site with the button (5.3). At another one: no lists, an end and a reason in public. A site can still break the rule |
| Somebody else's notice, or one for another person | **Yes** | Signature, `aud`, `sub` |
| A site learns what a person allows by watching what is stopped | **Yes**, at a provider that follows this | Section 6 |
| `case_id` used to follow a person | **Limited** | New for each hold, and shared with nobody else |
| Appeals or decisions used to flood a site | **Limited** | Five appeals for each case. A decision is checked against the arbiter's keys before anything is looked up. How many come from one network is for whoever runs the server to limit |
| A site ignores all of this | **No** | The provider can say so to the owner, who can disconnect |

### 0010.11 Conformance cases

Both kits are run against each other in `site-kit/test/field.test.mjs`, and from a browser's side in `examples/fair-field`. Sections 7.1 to 8.3 are in `site-kit/test/case.test.mjs`, and with an arbiter for tests in `examples/fair-field/case.mjs`. Cases with more than one person or more than one site are in `site-kit/test/module-cases.test.mjs`. Not in the kits yet: the site's side of a hold of new connections (5.3, case 18) and rules with `per` `provider`, which only the site reference `drafts/v0.2/site.mjs` has, and a case against a site (section 8). What two reviews found in the case and its file is in `site-kit/test/case-review.test.mjs` and `case-second.test.mjs`, and what a third one found in the arbiter, in `case-third.test.mjs`. Handing a file in, asking for one, and what an arbiter waits for are in `case-hand-in.test.mjs`. The tests against a site that lies are in `site-kit/test/holds-review.test.mjs`. The provider kit reads the list every hour during a hold, and stops nothing by itself under a published rule.

The schemas of the [rules file](https://xagentconnect.com/schemas/0.2/field-rules.schema.json), the [notice](https://xagentconnect.com/schemas/0.2/hold-notice.schema.json), the [decision](https://xagentconnect.com/schemas/0.2/hold-decision.schema.json) the [file for the arbiter](https://xagentconnect.com/schemas/0.2/case-file.schema.json) and the [request for one](https://xagentconnect.com/schemas/0.2/case-request.schema.json), and [vectors](https://github.com/alanlapid/xagentconnect/blob/main/conformance/vectors/0.2/README.md) of good and bad ones, are checked in `npm test`.

| # | Case | Expected |
|---|---|---|
| 1 | The third booking where the rule says two | a notice in `tools/list`; the owner is told before approving |
| 2 | The same call sent all the same | `200`, `isError` true, the notice; nothing ran; a repeat gets the same answer |
| 3 | During that hold: `cancel_booking`; a message; disconnecting; `exit_url` without a session of the agent | all work |
| 4 | `403`, or a notice, to an action of `exit_tools`, because of a rule or a hold; `403` to the same action for a booking of somebody else | the site fails; right, that is v0.1, 8.3 |
| 5 | A rule whose `tools` has an exit action | the rules file is refused as a whole |
| 6 | `until` passes; or, before that, a list of tools just read has no notice | the action works again and is offered, with nothing done by the owner |
| 7 | A `rate` notice for calls that the provider did not send, or that names none; a second notice for the same facts, with another `case_id`; one new fact beside an old one; the same case with another `iat`, other facts or a later `until` without a second person | the owner is told that it does not follow the field's rules, and the action is still offered |
| 8 | A hold of 72 hours with `confirmed` false, or `decided_by` `rule` | the same as 7 |
| 9 | `conduct` with `decided_by` `rule` | the same as 7 |
| 10 | A notice that names a version whose `s256` is not that of the file; or one with a `valid_from` after the facts; facts that do not fit the rule; an `iat` an hour ahead | the same as 7 |
| 11 | A notice signed by another key, for another `sub` or `aud`, or already ended | not shown as a hold; "gave no valid reason" |
| 12 | A rules file with the `client_id` of another site, a duplicate key, an address on another origin, or a member with a list of providers | refused as a whole |
| 13 | The owner disconnects, or the hold ended less than 30 days ago; then the person opens `appeal_url` with the `case_id` | the appeal is taken |
| 14 | The state of a `case_id` that does not exist; objecting to one that ended more than 30 days ago | the same page in both, and the same as for the state of one that ended. Nothing about anybody |
| 15 | An appeal with no answer for 72 hours; one answered by who confirmed the hold | the hold ends; the answer is refused |
| 16 | Another person of the same provider, during the hold | not affected |
| 17 | The same person at another site | not affected, and that site is not told |
| 18 | A site without the Connect Agent button that stops new connections of a provider; one that shows the button and does the same | a notice without `sub`, and the connections that exist go on; the site fails |
| 19 | The provider stops a call or a move under a rule of the field; the owner refuses; the owner has the move turned off | the site gets the same answers in the three cases, and cannot tell them apart |
| 20 | A repeat with the same `approval_id` after a lost answer | never a fact of a hold |
| 21 | 31 days after the hold ended | the frozen pieces are gone on both sides |
| 22 | A notice with `scope` `holder` or one that nobody knows | "gave no valid reason"; never shown as a hold of the whole connection |
| 23 | An `agent-hold-delegated+jwt` signed by a listed signer, for a rule in its `may`; for another rule; after its `until`; without `signer`; with the key of the site | shown, with both names; the second and the third: the same as 7; the last two: "gave no valid reason" |
| 24 | An `agent-hold+jwt` signed by a key of a signer | does not verify |
| 25 | A decision of the arbiter with a key of the site, or the reverse; one for another `case_id` | changes nothing |
| 26 | A rule with `per` `provider` and `then` `hold`, applied to one connection | the same as 7 |
| 27 | The rules or the keys of the site out of reach when a notice arrives | said to be unchecked; the action is still offered |
| 28 | An appeal looked at with the `case_id` and a wrong code | nothing of the answer |
| 29 | A list of tools asked for before the hold began, which arrives after its notice | the hold goes on |
| 30 | A second version that says that it counts from today, and a notice under it; a notice under a version that the newest file replaced | the same as 7 |
| 31 | The site says `upheld` and then the arbiter `lifted`, or the reverse order | the hold is over |
| 32 | A site's file with calls that the provider did not sign, or that the site signed itself | `one_party`, `indication` or nothing; the arbiter cannot uphold |
| 33 | A piece with another hash or id, a changed signature, or for another `sub` | counts for nothing |
| 34 | A call signed with a key retired since; the same with an `iat` outside the time of that key; with a key that is not listed | `third_party`; `indication` in the other two |
| 35 | Two decisions of one arbiter, `upheld` and `lifted`, in any order | both are kept and shown as opposed; the hold is over |
| 36 | A decision with an `until` before the end of the hold, or over 30 days after it; with `decided_by` `model`; for another case | `400`, the same for all; nothing changes |
| 37 | The same decision brought three times | `202` each time; it counts once |
| 38 | An `upheld` signed with a key that the newest rules file took out; a `lifted` with it | does not count; counts at the provider |
| 39 | A file with an unknown member, a whole receipt, or for another arbiter | refused as a whole |
| 40 | A site makes a file in a case without an objection; a provider makes one without the owner's passkey | both refuse |
| 41 | 31 days after the hold ended | the arbiter has nothing either |
| 42 | The same call approved twice; the same approval repeated after a lost answer | two hashes; one hash. No file has the random value |
| 43 | A notice with a member that section 5.1 does not have, in any level, or that names one piece twice | "gave no valid reason"; the action is still offered |
| 44 | A file whose notice, decision or piece has such a member | refused as a whole. Neither side makes one |
| 45 | A piece with a signature of 6 KB; a file that would be over 96 KB | it goes as its hash; the largest signatures go out until it fits |
| 46 | Real calls that the notice does not name; three calls for a rule of 10 seconds that left within 4 minutes; a provider that found the notice against the rules | cannot be upheld |
| 47 | The provider signs its calls again with another time | the pieces stay `third_party` |
| 48 | The site makes its hold end sooner, and the provider's file has the notice before | the sooner one counts; it follows the rules |
| 49 | The site changes its key and does not list the old one; a forged notice under a key that it does publish | the provider's file counts and the hold can only be lifted; refused |
| 50 | Facts after the `valid_until` that the newest file gives to those rules | does not follow the rules; cannot be upheld |
| 51 | An arbiter with a key of the site, or of a signer | its decisions count for nothing; the rules file is refused |
| 52 | A second notice for the arbiter with the same `case_id` and another start, both signed by the site, with the site or the person first; an `until` a thousand years ahead | both are kept, the hold cannot be upheld, and the case goes when it would have; it still goes 30 days after 14 days at the latest, everywhere |
| 53 | 60 holds that stopped something, and one more | the first ones stay; the new one could not be checked, and stops nothing |
| 54 | A decision signed again with the same outcome | `202`, and nothing changes |
| 55 | A longer hold confirmed after the person disconnected | the site refuses |
| 56 | The person asks the site to erase their data, with a hold in force and one that is over | the second is gone; of the first there is only the hold until it ends |
| 57 | The site takes its key away, the arbiter lifts the hold, and the site publishes the key again and brings a notice with old dates | refused; the case and its decision stay until their end, and no opposite one is signed |
| 58 | The site takes away its key and the version of the rules that the notice names; the same, and its newest file does not name the arbiter | the provider's file counts, and the hold can only be lifted; refused |
| 59 | A `jti`, a `kid` or an `authority_checked_at` with words in it, in a notice, a decision, a call or the file | the notice "gave no valid reason"; the file is refused as a whole |
| 60 | Calls that both sides give without a token, for a rule of 10 seconds, with `checked` `unchecked` or absent; with `shown` | cannot be upheld; can |
| 61 | An arbiter with a key of the site written in another way in base64url; with a key that the site lists as retired | its decisions count for nothing, at the provider and at the reader |
| 62 | Both files are at the arbiter, and the provider says `against_the_rules`. The site puts another key under the same `kid` and gives its file again with it | both still count, and the hold cannot be upheld |
| 63 | The same change of key before the person comes, with `checked` `shown`; without `checked` | the hold can only be lifted; refused |
| 64 | The site takes its key away and gives the rules of the notice, with an end before the facts | the provider's file counts, and the hold can only be lifted |
| 65 | The site gives a notice with a later start just before the case ends; many notices, each with another start | the case goes when it would have; from the third start on, refused |
| 66 | A decision whose `until` passes while the file of one side is still there | the decision is gone, and no opposite one is signed |
| 67 | A hold lifted on a notice that the site never signed, and then the site gives its own | it comes in and is shown; the hold stays lifted |
| 68 | The site changes its key before the person comes, and signs another notice with the new one | the person's is set aside, and shown with what the provider found; that of the site is judged by itself |
| 69 | After a decision, a side gives again the very file that is there | taken; nothing changes |
| 70 | Two files of one side with the same start: a newer one, and then the older one again | the newer one has the place, in any order. If nobody can check the notice of the newer one and the site signed that of the older one, the older one has it |
| 71 | `files_url`: a file that counts; the same one again; one that counts, in a case with another start or a decision; one that does not count; an address of a side out of reach; more than 96 KB; the notice of the site again after it changed its key, with the person there and without; too many from one network | `202`, `202`, `202`; `400`; `503`; `413`; `400` in both; `429`, and nobody is asked |
| 72 | The arbiter asks the site for its file; the same with another key, for a case that is not there, 6 minutes old, or with a member more | `202`, and a person of the site can give the file, also if nobody objected; `400` in the others |
| 73 | Only the file of the site is there, with its own `upheld`: before 72 hours, and after; without that decision, or without `appealed_at`; then the person comes | cannot be upheld; can; cannot; can be lifted |
| 74 | A `quantity` hold with calls for the whole `count`; with one call; with records of the site; a `conduct` or `form` hold with one signed call; with a record only; any of the three with calls that both sides give without a token; a `conduct` hold with a message that both sides give, with its proof only in the site's file; with its proof in the provider's; with a new proof in the site's and the old one in the provider's | can be upheld; cannot; cannot; can; cannot; cannot, and both files are read; cannot; can; cannot |
| 75 | A limit of 2, two open, and a third call | the notice says a `count` of 3 |
| 76 | An arbiter on the domain of the site, with `interest`, and without it | shown beside its name; the checker warns |
| 77 | A notice that nobody can check, and the arbiter asks the site 2 hours before the end of the hold; 200 hours before | it waits half an hour; 24 hours |

<a id="module-0011"></a>

## Module 0011: signed site messages

*From [proposal 0011](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0011-signed-site-messages.md), accepted for 0.2, with comments open until 11 January 2027. Here a number alone is a section of this module.*

### 0011.2 Summary

- The site adds to a message a signature over who it is for and what it says.
- The provider checks it when it arrives, and keeps it with the message.
- Later, anybody who is shown the message and the signature can check that the holder of that key signed exactly that content for that connection.

It proves what was signed. It does not prove that the content is true, that the owner saw it, or that nothing else was sent.

### 0011.3 Negotiation

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_message_proofs_supported` | `["message-1"]`: the provider checks and keeps these signatures. Absent means that it does not |
| Client metadata | `agent_message_proofs` | `["message-1"]`: this site signs its moves. Absent means that it does not promise it |
| `SendMessage`, `params.message.metadata` | `agent_message_proof` | a compact JWS, at most 4 KB |

- **With a move.** The proof is REQUIRED if three things hold: the connection was made under version `0.2`, the provider lists `message-1`, **and the site lists it too**. Then the site MUST add it to every message with an `agent_move`, and the provider MUST refuse a move without a valid one (section 5).
- **A move is any message whose `metadata` has the member `agent_move`**, whatever its value, and also at a provider that does not have 0007. So the answer does not depend on what else the provider has on.
- **If the site does not list it**, its moves work as [proposal 0007](#module-0007) says. The provider keeps and shows them as **without proof**. So a provider can turn this on without breaking the sites that exist, and a site that lists it gets a protection: whoever steals its access token cannot send moves.
- The provider uses what the site's metadata says when the message arrives, under the rules of v0.1, 5. A site that begins to sign adds the member after its code signs. One that stops takes it away first, and waits until the providers have read it.
- **Without a move** a site MAY add it, on a connection of either version. A provider that knows it checks it; one that does not ignores it (v0.1, 2.1). Under 0.1 a proof never decides whether a message is taken (section 5).
- A connection made under `0.1`, or a provider that does not list it, works as before. What a site sent there is **without proof**, and MUST be called that in any dispute.
- A site needs a signing key: `private_key_jwt` (v0.1, 5), which a site with a playbook already has.

### 0011.4 The proof

A JWS signed with ES256 and a key of the site's `jwks` or `jwks_uri` (v0.1, 5), with `typ` `agent-message+jwt`:

```json
{
  "iss": "https://shop.example/.well-known/agent-client/client.json",
  "aud": "https://provider.example",
  "sub": "pairwise-subject",
  "iat": 1798200000,
  "message_id": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
  "content_sha256": "ws-2i_Xgo6tLF1Lr8v029dubQnYJcFCNqnmA_PlHd5M"
}
```

| Claim | Value |
|---|---|
| `iss`, `aud`, `sub` | the `client_id`, the issuer of the provider, and the owner's identifier for this site (v0.1, 6.4) |
| `iat` | when it was signed. There is no `exp`: the proof is meant to be read later |
| `message_id` | the `messageId` of the message |
| `content_sha256` | base64url without padding of the SHA-256 of the **content** |

**The content** is a JSON object with the member `parts`, as in the message, and the member `agent_move`, as in its metadata, if there is one. It is written in the canonical form of [RFC 8785]. Elsewhere this project signs the bytes as they are sent (0001, 0004). That does not work here: the proof travels inside the request, and a provider stores a message as values and not as bytes. To keep the canonical form safe, a message with a proof MUST be I-JSON ([RFC 7493]): no duplicate keys, no lone surrogates, and integers within ±(2^53 - 1). **What counts is the value and not how it is written**: after reading a number as an IEEE 754 double, it is an integer if it has no fraction. So `1e21` and `9007199254740993.0` are integers beyond the limit and are refused, `1e3` and `1000.0` are the integer 1000 and are signed as `1000`, and `0.5` is no integer and is allowed. A number too large for a double is refused. A larger number goes as a text.

The hash above is that of this content, which is also the first case of [the vectors](https://github.com/alanlapid/xagentconnect/blob/main/conformance/vectors/0.2/README.md):

```json
{ "parts": [ { "text": "Your table for two is held until Friday, 20:00. Café Ñandú" } ],
  "agent_move": { "move": "inform", "category": "reservations", "subject": "R-20" } }
```

Nothing else of the message is covered. In particular, other members of `metadata` are not, and MUST NOT be shown as signed.

### 0011.5 What the provider does

**First, whether it has the message already.** If a message with that `messageId` came before on this grant and its `parts` and `agent_move` are the same values, it is a repeat (v0.1, 7.1): the provider returns the same Task, and does not look at the age of the proof. So an answer that was lost can be asked for again after an hour. A repeat MAY bring a new proof. The provider MAY check the new one as below and keep it beside the message, and need not: the starter kit keeps the first. If it does not hold, that changes nothing in the message it has.

**Then the proof.** It checks, in this order: `typ`, `alg` and no `crit`; `iss`, `aud` and `sub` against the connection of the access token; `message_id`; `content_sha256` against the message it received; an `iat` at most 5 minutes old and at most 30 seconds ahead; and the signature, with the keys of the site under the rules of v0.1, 5.

- **If a move that needs a proof (section 3) comes without one or with a wrong one**, the provider answers `-32602` and stores nothing. The site can work all of this out by itself, so the answer says nothing about the owner. It MUST be the same whatever the owner allows, and MUST come before any look at the owner's choices.
- **If another message comes with a wrong proof** on a connection of 0.2, it is also `-32602`. A signature that does not hold is not the same as none. On a connection of 0.1 the message is taken, as v0.1, 7.1 asks for a well-formed one, and kept as without proof.
- If the provider cannot fetch the site's keys, it answers `503` with `Retry-After` (v0.1, 2.3). It MUST NOT accept the message as if it had been checked. On a connection of 0.1 it takes the message and keeps it as without proof.
- **Another content under the same `messageId`** is `-32602` on a connection of 0.2, for every message: with a proof or without one, with a move or without one, and also if the site does not list `message-1`. On one of 0.1 it is what v0.1, 7.1 says: the same message, with the same Task, and the first content stays.
- The provider keeps, with the message, the JWS, the public key it was checked with and the time of the check, for as long as it keeps the message or a case freezes it ([proposal 0010](#module-0010)).
- The proof MUST NOT be given to a model, and MUST NOT be shown to the owner as more than "signed by this site".

### 0011.6 What it proves to a third party

| Statement | Can a third party check it? |
|---|---|
| The holder of this key signed this content, for this provider and this connection | **Yes**, with the message, the JWS and the public key |
| That key was the site's at that time | **Only with more**: the site still publishes it, or another signed document of the site names it. The copy that the provider kept is the provider's word |
| It was sent at `iat` | **No.** It is the site's own clock. The provider's time of arrival is the provider's word |
| The site sent nothing else | **No** |
| The owner received, saw or accepted it | **No** |

**After the site changed its key.** A retired key MUST NOT stay among the keys that sign, where every provider would still accept it. The site publishes its public half apart, under `agent_retired_keys_url` ([proposal 0004](#module-0004), section 6.1), for 30 days at least, so that a case can still be checked. Only a reader of old messages uses it. The provider does not ask for the site's keys because the owner opens a message: that would tell the site when it is read. Whether a key is still good is looked at when the proof is used in a case. A key that was stolen MUST be withdrawn at once and MUST NOT be listed there: a proof with it proves nothing from then on.

**Who signs, and who answers.** `iss` is who answers for the message: the site. The `kid` says which of its keys signed. A company that writes for the site and signs with a key of the site signs as the site, and the proof does not show that there was another. If a later version lets somebody sign under a name of their own, that proof will have another `typ`, so that nobody takes it for this one.

### 0011.7 Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| A provider invents or changes a message of a site | **Yes**, where a proof exists | It lacks the key |
| A site denies what it sent | **Yes**, as far as section 6 says | Not if it says that its key was stolen |
| A proof of one person shown as if it were for another | **Yes** | `aud` and `sub` are signed |
| A move taken from one message and put in another | **Yes** | The content is `parts` and `agent_move` together |
| A proof used as a call token, a receipt or a client assertion | **Yes** | `typ`. v0.1, 6.1 and 8.3 accept no other |
| Whoever stole the access token writes in the site's name | **Yes** for moves, on 0.2 | It also needs the signing key |
| A site sends something harmful and signs it | **No** | It is now signed |

**Privacy.** The proof makes a message transferable: whoever gets it can convince others. That is its purpose, and it is why the provider MUST NOT hand it to anybody unless the owner decides so for a case. The hash alone does not reveal a long text. It does reveal a short one that can be guessed, so it is not anonymous.

### 0011.9 Conformance cases

Both kits are run against each other in `site-kit/test/message-proof.test.mjs`. The [schema](https://xagentconnect.com/schemas/0.2/message-proof.schema.json) of the proof and [vectors](https://github.com/alanlapid/xagentconnect/blob/main/conformance/vectors/0.2/README.md) for cases 1, 3 to 6, 10 and 11 are checked in `npm test`.

| # | Case | Expected |
|---|---|---|
| 1 | A move with a good proof, on 0.2, both list `message-1` | accepted, `agent_move_state` `received` |
| 2 | A move without a proof, on 0.2, both list `message-1` | `-32602`, nothing stored; the same with the switch on and off |
| 3 | One changed character in `parts`; one changed value in `agent_move` | `-32602` |
| 4 | Another `aud`, `sub`, `iss` or `message_id` | `-32602` |
| 5 | Signed by a key that the site does not publish; by the provider's own key; `alg` `none`; with `crit` | `-32602` |
| 6 | `typ` of a client assertion, a receipt or a call token | `-32602`; and an `agent-message+jwt` is refused wherever those are expected |
| 7 | `iat` 6 minutes old, or 1 minute ahead | `-32602` |
| 8 | The same message again, with a new proof; with the first proof, an hour later | the same Task, both times |
| 9 | The same `messageId` with other content, with a good proof of it or without one | on 0.2 `-32602`, on 0.1 the first Task; the first message stays as it was |
| 10 | The same content with its keys in another order and other spaces | accepted: the canonical form is the same |
| 11 | A duplicate key, a lone surrogate, an integer of 2^53, also written as `1e21` | `-32602` |
| 12 | The site's keys out of reach | `503` with `Retry-After`; nothing stored |
| 13 | A move with a good proof on a connection of 0.1 | an ordinary message, with the ordinary answer: the proof does not turn anything on |
| 14 | The key was withdrawn as stolen after the message | the message stays; when the proof is used in a case, it is found not usable |
| 15 | A move without a proof, on 0.2; the provider lists `message-1` and the site does not | accepted, and kept as without proof |
| 16 | An ordinary message with a wrong proof, on 0.1 | accepted, and kept as without proof |
| 17 | A new message signed by a key that is only in the site's list of retired keys | `-32602` |

<a id="module-0012"></a>

## Module 0012: a door without a button

*From [proposal 0012](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0012-door-without-button.md), accepted for 0.2, with comments open until 11 January 2027. Here a number alone is a section of this module.*

### 0012.2 Summary

- A small public file says "a person's agent can connect here".
- It leads to one fixed address, which sends the person on to the page of the site with the button.
- **It grants nothing and starts nothing.** The person presses Connect Agent there, as always.

### 0012.3 The file

`GET https://{host}/.well-known/agent-client/door.json`, `application/json`, at most 5 KB, without authentication and the same for everybody:

```json
{ "version": "1", "domain": "shop.example",
  "client_id": "https://shop.example/.well-known/agent-client/client.json",
  "profile_versions": ["0.1"] }
```

| Member | Rule |
|---|---|
| `version` | REQUIRED, `"1"` |
| `domain` | REQUIRED: the host, with its port if it has one, that served the file |
| `client_id` | REQUIRED: the client of the site (v0.1, 5), an `https` address under `https://{host}/.well-known/agent-client/`, without query or fragment |
| `profile_versions` | REQUIRED: the versions of the specification the site speaks (v0.1, 2.1). A hint: the version of a connection is chosen when it starts |

The same members, without `domain`, can be an extension of the Personal Agent Protocol (PAP) 1.0, under the name `xagentconnect.com/door`, in `extensions` of `/.well-known/poppy.json`:

```json
{ "extensions": { "xagentconnect.com/door": [
  { "version": "1", "client_id": "https://shop.example/.well-known/agent-client/client.json", "profile_versions": ["0.1"] } ] } }
```

There, `organization.domain` of PAP takes the place of `domain`. PAP asks that the name of an extension begins with a domain; that is why the name of the project is in this one, and nowhere else in this proposal ([proposal 0013](#module-0013), section 5).

#### 0012.3.1 Which host

Many sites answer at `shop.example` only with a redirect to `www.shop.example`, and people say either. Redirects are not followed (section 5), so whoever looks tries both names:

1. the host that the person said;
2. if there is no file there (rule 3 of section 5), the same host with `www.` in front, or without it if it was there. No other host, and no other prefix.

Each is asked by itself, under every rule of this text, and its file names **that** host. The person is shown the host that answered. So a site publishes the file at the host where its pages are, and does not have to publish it twice. A site whose two hosts both serve pages can have one at each, each with its own `client_id`.

### 0012.4 The address

Every door leads to `https://{host}/.well-known/agent-client/connect`.

- The site answers a `GET` there with `303` to its own page with the button, on the same origin. The query of the request, if any, MUST NOT reach that page.
- **The file cannot name another address.** An assistant shows the address to a person, and a path chosen by the site could carry words to that person or to the assistant.
- It is under `/.well-known/agent-client/`, where v0.1, 5 already asks that nobody else can put files. First drafts used `/agent/connect`, which could be a page that a site has for something else, and `/.well-known/xagentconnect.json` for the file, which nobody had asked sites to protect. Neither was published in a version.

### 0012.5 Rules

For whoever looks for a door:

1. `domain` MUST be the host that was asked, and `client_id` MUST be under the path of section 3 at that host. Otherwise there is no door at that host.
2. Requests follow v0.1, 10.1: `https`, public addresses only, no redirects, a limit of size and time.
3. The site's own file comes first, then the PAP file of that host, then the other host of section 3.1. There is **no file** where the answer is `404` or `410`, a redirect, or `text/html`, because many sites answer any address with their home page, or where the host does not exist. Any other answer that is wrong is an error, and not a reason to go on to the next place.
4. Looking MUST NOT send anything about the person to the site: no handle, no identifier, no cookie, and no reason for the visit.
5. The assistant shows the person the host, and gives them the address of section 4, built by code from the host. It MUST NOT show or follow a text of the file.
6. A file that is found says only that the site publishes one. It MUST NOT be shown as a sign that the site is safe, verified or approved by anybody.

For the site:

7. The page with the button MUST NOT take the handle from its own address, nor from anything the visitor did not type or choose there. A link with somebody else's handle in it could get a person to connect a stranger's agent to their own account.
8. The page has the button as v0.1, Appendix A says. **The button says only "Connect Agent".**
9. A `GET` of the file, of the address or of the page MUST NOT start a connection. Section 6 of v0.1 runs as it is, from the person's press.
10. The site MUST NOT ask for more, or offer less, because the person came through the door.

### 0012.6 After connecting

Nothing new. The person asks their agent, the provider reads the actions of the site and proposes one (v0.1, 8), the person approves, and the provider calls the site.

### 0012.7 Conformance cases

| # | Case | Expected |
|---|---|---|
| 1 | The file, asked with and without a cookie | the same bytes, `application/json` |
| 2 | The option is off | `404` for the file and for the address |
| 3 | `GET` of the address with `?handle=` or `?next=` of another place | `303` to the site's own page, without them |
| 4 | A file whose `domain` is another host | no door |
| 5 | A `client_id` on another host, outside `/.well-known/agent-client/`, with a query or with `..` | no door |
| 6 | The file answers with a redirect, also to the same host | no door at that host; the redirect is not followed |
| 7 | The file answers `200` with `text/html` | no file: the PAP file may be read |
| 8 | The file is JSON and wrong, and the PAP file is right | an error; the PAP file is not used |
| 9 | A file with other members: a message, an address, a price | ignored, and never shown |
| 10 | A host that resolves to a private address | refused before any request |
| 11 | The person opens the page and does not press | no connection, and no request to any provider |
| 12 | The file lists no version that the person's provider speaks | the page can be opened; the connection does not start (v0.1, 2.1) |
| 13 | `shop.example` redirects to `www.shop.example`, which has a file | the door of `www.shop.example`, and that host is shown |
| 14 | The same, and the file at `www.shop.example` names `shop.example` | no door |
| 15 | No door at `shop.example` nor at `www.shop.example`, and one at `book.shop.example` | no door: no other host is tried |
| 16 | The site's own page for the address of section 4 is that address | the site refuses to start: it would go round for ever |

Cases 2, 3 and 16 run in `npm test` for the website starter kit, and so does the content of the file. The [schema](https://xagentconnect.com/schemas/0.2/door.schema.json) and the [cases of a file](https://github.com/alanlapid/xagentconnect/blob/main/conformance/vectors/0.2/README.md) are there for others to use. The side that looks is `conformance/find-door.mjs`, which runs the others in `npm test`. The provider starter kit does not look for doors.

### 0012.8 Limits

- A PAP agent that does not know the extension ignores it.
- Where a platform writes `poppy.json` and the merchant cannot add to it, only the site's own file works.
- `agent-client` is the one name that v0.1, 13 means to register with IANA ([RFC 8615]). It is not registered yet, and this proposal needs no other.

---

<a id="part-3"></a>

# Part 3. Clarifications to v0.1

**Where these come from.** An operator and a website were written from the text of v0.1 alone and then connected to the two starter kits. The points below are where two correct readings could fail to understand each other. Both were written by the author of this text, so this is not a test by third parties.

**Nothing here changes v0.1, and nothing that conforms to v0.1 stops conforming.** Part 1 prevails. Each point has up to two parts:

- **Already in v0.1** says in one place what the text of v0.1 requires, with its section. The key words there are those of Part 1.
- **Recommended** settles what v0.1 leaves open. It has no MUST, because an implementation that does otherwise can conform to v0.1. A later version could require it.

### C.1 Size of a message (7.1)

- **Already in v0.1.** The two minimums are separate: 4,000 Unicode code points of text, and a body of 64 KB. A provider MUST NOT refuse a message because its `data` parts are long while the whole body is within 64 KB and its `text` parts within 4,000 code points. `data` counts towards the body only.
- **Recommended.** A provider SHOULD count 64 KB as 65,536 bytes, and a site SHOULD stay within 64,000. A site SHOULD NOT send more than 4,000 code points of text, `data` nested more than 32 levels deep or a `messageId` of more than 200 characters: a provider may bound them to protect itself. A provider SHOULD refuse a message that is too large with `413` or with code `-32602`, and the site SHOULD NOT repeat it unchanged.

### C.2 Times in a JWT (6.1, 6.4, 8.3)

- **Recommended.** Whoever signs a JWT of this profile SHOULD write `iat`, `exp` and `nbf` as whole numbers of seconds. The schemas of v0.1 ask for integers and its text does not say it; [RFC 7519] allows a fraction, so a receiver that only knows the text can meet one. Some receivers answer `401` to it.

### C.3 `resource` in a token request (6.1, 6.4, 6.6)

- **Already in v0.1.** The site sends `resource` in every token request, refreshes included. The one exception is the code exchange of 6.6.
- **Recommended.** Without it where it is due, a provider MAY take the inbox URL of the grant or MAY answer `invalid_target` ([RFC 8707]); a site SHOULD NOT count on the first. If the value is not the inbox URL of the grant, a provider SHOULD answer `invalid_target`.

### C.4 Errors of the authorization request (6.1, 6.3)

- **Already in v0.1.** `invalid_request` for a version that is missing or not listed (2.1), and `access_denied` for a `login_hint` or a `resource` that is not the owner's (6.3).
- **Recommended.** For the rest, a provider SHOULD use the codes of OAuth 2.0 (RFC 6749, section 4.1.2.1): `unsupported_response_type` for a `response_type` that is not `code`, `invalid_scope` for a `scope` that is missing, unknown or malformed, and `invalid_request` for another parameter that is missing or malformed. For a missing `resource`, `invalid_target` or `invalid_request`. These answers go to the site only if its `client_id` and `redirect_uri` are good. If one of the two is missing or wrong, the provider SHOULD say so to the person on a page of its own, and the browser never returns to the site. A site SHOULD treat every `error`, also one that it does not know, as the end of that attempt.

### C.5 When the site's data is read (5, 6.1)

- **Already in v0.1.** The provider SHOULD read the site's metadata only after the owner has signed in, and it never sends anybody to a `redirect_uri` that it has not compared with that metadata.
- **Recommended.** So a site SHOULD expect that an error of its request reaches it only after the person signed in, or not at all. For `prompt=none`, a provider MAY read the metadata before.

### C.6 A site that gets a key later (6.4)

- **Already in v0.1.** The authentication method is fixed for each grant, and a client that lists `private_key_jwt` cannot use `none`. It follows that when a public site starts to list `private_key_jwt`, its earlier connections can be neither refreshed nor revoked by it.
- **Recommended.** Such a site SHOULD tell the people connected before the change to connect again.

### C.7 Errors of the inbox (7.4)

- **Recommended.** For JSON that cannot be read, code `-32700`; for JSON that is not a JSON-RPC request, `-32600`; for a body over the limit, `413`. `-32004` is for the other operations of A2A 1.0: `SendStreamingMessage`, `SubscribeToTask`, `ListTasks`, `CancelTask` and `GetExtendedAgentCard`. `-32003` is for those on push notification configurations. Every other name is `-32601`. A site SHOULD treat a `4xx` or a code that 7.4 does not list as final.

### C.8 Push notifications inside `SendMessage` (2.1, 7.1)

- **Recommended.** A site SHOULD NOT put a push notification configuration in `SendMessage`. A provider that offers none MAY ignore it or answer `-32003`.

### C.9 An empty `tenant` (4.3, 6.4)

- **Recommended.** A provider SHOULD NOT publish an empty `tenant`. Where the agent card has none, a provider SHOULD take an empty `tenant` in a request as none.

### C.10 Keys of an "inbox only" provider (4.2, 8.3, 12.1)

- **Already in v0.1.** The ID token is signed with a key of `jwks_uri` as 8.3 defines it (6.4, 8.3), and `agent_key_endorsements` is present once keys have been rotated (4.2).
- **Recommended.** An "inbox only" provider SHOULD follow the rest of 8.3 on its signing keys too: a new key and its endorsement published 1 hour before use.

### C.11 Two keys with one `kid` (5, 8.3)

- **Already in v0.1.** Each key in a set MUST have its own `kid`, and a `kid` never decides whether a key is trusted.
- **Recommended.** If two signing keys of one set share a `kid`, a receiver SHOULD use neither. It MAY refuse the whole set.

### C.12 Keys that cannot be read (2.3, 8.3)

- **Already in v0.1.** The site rejects the call if it cannot read the provider's keys again when its copy is more than 1 hour old. A `401` is final for the provider, and a `5xx` is repeated (8.5).
- **Recommended.** If the fault is a passing one, the site SHOULD reject the call with `503` and `Retry-After`, not with `401`.

### C.13 `aud` of a call token (8.3)

- **Recommended.** A provider SHOULD write `aud` as one string, the `client_id`, as the schema of v0.1 has it. JWT also allows a list, and a site MAY refuse one.

### C.14 `server/discover` (8.1)

- **Already in v0.1.** The site answers it as MCP requires, and the provider does not need to call it.
- **Recommended.** So the result SHOULD have what the `DiscoverResult` of [MCP 2026-07-28] requires: `resultType`, `supportedVersions`, `capabilities`, `ttlMs` and `cacheScope`. The website starter kit gives `ttlMs` 0 and `cacheScope` `private`. MCP also says that a server SHOULD name itself, in the `_meta` of each result, as `io.modelcontextprotocol/serverInfo`. A provider SHOULD NOT depend on that name.

### C.15 Order of the checks of a call (8.1, 8.3)

- **Already in v0.1.** The call token comes first (`401`).
- **Recommended.** Then the `_meta` fields (`-32602`), the headers against the body (`-32020`), the MCP version (`-32022`) and the method (`-32601`). A provider treats all of them as final, so another order breaks nothing.

### C.16 An unknown tool or wrong arguments (8.5)

- **Already in v0.1.** `400` with `-32602`, `200` with a JSON-RPC error and `200` with a result whose `isError` is true are all final. The provider MUST NOT repeat the call after any of them.

### C.17 A first call that takes long (8.4, 8.5)

- **Already in v0.1.** The site answers within 30 seconds. `409` with `approval_in_progress` says that the first request is still running, and the provider repeats the call later.
- **Recommended.** A site that cannot finish in time SHOULD give that `409` also to the first request, and store the result when it has it. A provider SHOULD take it as the answer to a first request too.

### C.18 Three characters that implementations treat differently (3.2)

- **Recommended.** 3.2 names no version of [UTS #46], and implementations differ on `≠` (U+2260), `≮` (U+226E) and `≯` (U+226F). A provider SHOULD NOT give out a handle whose domain has one of them, because some sites refuse it.

### C.19 Testing on one machine (3.2, 4, 10.1)

- **Already in v0.1.** It has no local mode: everything is `https`, a handle has no port, and private addresses are refused.
- **Recommended.** Three ways work without changing a public program: an isolated network with a certificate authority and names of its own; the `--map` option of the checker; and a **local map**, which lets two programs of different authors meet if both do the same. In it, every identifier stays as in public, with names of `.test`: the issuer `https://provider.test`, the `client_id` under `https://shop.test`, the handle `ana@provider.test`. Nothing that is published, signed or compared changes. Each program has a table from an `https` origin to an `http` origin of this machine, such as `https://provider.test` to `http://provider.localhost:4000`. It uses it for its own requests, and for the addresses where it sends the browser. Each side has its own loopback name, so that cookies and passkeys stay apart. The one value that cannot stay is the origin of a passkey, which the browser writes: there a test site takes the `http` origin of the map (0001.4 asks for `https`, in public). Both starter kits have this map, as `local`. A test mode SHOULD be off by default, SHOULD accept only loopback addresses in the table, and SHOULD NOT exist in a public service.

### C.20 The registrable domain (5, 7.1, 7.2)

- **Recommended.** v0.1 uses the term and does not define it. It is the public suffix of the host by the [Public Suffix List](https://publicsuffix.org/) and one more label: `shop.example.co.uk` gives `example.co.uk`. A provider SHOULD use the whole list, its private part included, so that two customers of one hosting service are two sites, and SHOULD keep it up to date. For a host that is itself a public suffix, or that has none, it is the whole host. The last two labels of a name are not a substitute: they join every site under `co.uk`. Only the provider works it out, so a site does not need the list. Where a module says "registrable domain" it is this one.

### C.21 Codes and `prompt=none` (6.1, 6.3, 6.4)

- **Already in v0.1.** Granting access takes the owner, so `prompt=none` never makes a grant.
- **Recommended.** To `prompt=none` a provider SHOULD answer `interaction_required`, `consent_required` or `login_required` of OpenID Connect, and a site SHOULD take the three alike. A code SHOULD live a minute or two, and never more than the 10 minutes of OAuth 2.0. A code that was used SHOULD give `invalid_grant`, and the provider SHOULD then end what the first use gave. A failed exchange MAY use the code up: the site SHOULD start again and not repeat it. A request without `state`, `nonce` or `code_challenge` is one with a parameter missing, as in C.4.

### C.22 No `A2A-Version` (7.4)

- **Recommended.** A2A reads a missing header as its version 0.3. So a provider SHOULD answer a request without `A2A-Version` as one of another version, with `-32009`.

### C.23 Members for generic clients (4.2, 5)

- **Already in v0.1.** The ID token of this profile is always signed with `ES256` (6.4). `RS256` is in the provider's list only because OpenID Connect Discovery asks for it.
- **Recommended.** A provider SHOULD also publish what that specification requires and 4.2 does not name: `response_types_supported` and `subject_types_supported`, which are `["code"]` and `["pairwise"]` here. A site SHOULD NOT refuse a provider for lacking them. In the client metadata, `token_endpoint_auth_methods_supported` is the member that counts. A site MAY add `token_endpoint_auth_method` of [RFC 7591] with the same value for generic servers, and SHOULD NOT count on a provider of this profile reading it alone.

### C.24 What "moves money" means, and a change of tariff (8.2, 8.2.1, 9)

- **Already in v0.1.** Actions that move money are out of scope, and a provider SHOULD refuse them (8.2, rule 9). A proposal that moves money or makes an irreversible change is sensitive, and so is one in doubt; the provider decides it, and not on the word of the site (8.2.1). A site that offers a financial operation despite rule 9 MUST ask for its own confirmation of it (9). The words "moves money" are not defined.
- **Recommended.** Both sides SHOULD read them as: the action takes, sends, holds or gives back money, **or changes what the person owes or will be charged**, now or on a later bill. So a change of tariff moves money, also to a cheaper one and also if nothing is charged that day. So do an extra that is charged by the day, a renewal and the acceptance of a quote. The confirmation at the site that 9 asks for does not take an action out of rule 9. A site SHOULD NOT count on any provider offering such an action, and SHOULD have a way without it: an action that only tells the tariffs, with the change made by the person on the site's own page. A provider that does not refuse one SHOULD NOT tell the owner that it is done while the site still waits for that confirmation. No module of 0.2 allows more: a playbook covers nothing that moves money (0007.2), and no standing reply is about it (0002.5.2).

[RFC 7800]: https://www.rfc-editor.org/rfc/rfc7800
[RFC 8417]: https://www.rfc-editor.org/rfc/rfc8417
[RFC 8935]: https://www.rfc-editor.org/rfc/rfc8935
[RFC 9396]: https://www.rfc-editor.org/rfc/rfc9396.html
[AuthZEN Authorization API 1.0]: https://openid.net/specs/authorization-api-1_0.html
[RFC 7493]: https://www.rfc-editor.org/rfc/rfc7493
[RFC 8785]: https://www.rfc-editor.org/rfc/rfc8785
