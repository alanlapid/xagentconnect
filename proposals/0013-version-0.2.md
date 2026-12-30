# Proposal 0013: what version 0.2 is

**Status:** proposal for v0.2, a draft for comments. Nothing here changes v0.1. Both starter kits implement it. Changed on 28 December 2026, while open for comments: sections 6 and 9 are new, two rules for whoever announces 0.2: an address is given out once, and which schemas of actions every provider takes. Sections 1 and 3 say more exactly what 0011 changes.

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 11 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number. One paragraph here is not in it, because it is only about a later version: “A later version that has the rules of 0.2” (section 2).

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 11 January 2027. Changed on 29 December 2026, while open for comments: what a later version says of these modules (section 2). Comments: [issue 16](https://github.com/alanlapid/xagentconnect/issues/16).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 7.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. In one sentence

**Version 0.2 is v0.1, every rule of it, plus optional modules, and two rules: about addresses (section 6) and about the schemas of actions (section 9).** Each module is one proposal. A connection made under 0.2 in which neither side has a module on behaves as one of v0.1. One thing depends on the provider alone: if it has 0011, another content under a used `messageId` is refused, also from a site that lists nothing (0011, section 5).

The number exists for one reason: some modules allow what v0.1 forbids. A side that agreed to v0.1 has not agreed to that. So those modules work only on a connection that both sides made under 0.2 (v0.1, 2.1).

## 2. The modules

| Proposal | What it adds | Needs a connection of 0.2? | The rule of v0.1 that it relaxes |
|---|---|---|---|
| [0001](0001-verifiable-owner-approval.md) | The owner's passkey signs the call for the site | No | none |
| [0002](0002-standing-permissions.md) | Standing permissions to reply | **Yes** | 7.2: each reply is authorized by the owner |
| [0003](0003-revocation-acknowledgement.md) | The site acknowledges the end of a connection | No | none |
| [0004](0004-execution-receipts.md) | The site signs what it ran | No | none |
| [0005](0005-agent-started-proposals.md) | An agent of the owner asks for a proposal | **Yes** | 8.2, rule 7: who may originate a proposal |
| [0007](0007-site-playbook.md) | A site starts something, from its playbook | **Yes** | 8.2, rule 7 |
| [0009](0009-doorbell.md) | The provider rings the site | **Yes** | 7.2: how often a site may ask |
| [0010](0010-field-rules-and-holds.md) | Published rules, holds and appeals | No | none |
| [0011](0011-signed-site-messages.md) | The site signs its messages | For a duty to sign, yes | 7.1: a well-formed message is accepted; and a repeated `messageId` is the same message: another content under it is refused, with a proof or without one (0011, section 5) |
| [0012](0012-door-without-button.md) | A public file that leads to the button | No | none |

- **0.2 alone obliges to no module.** Speaking it is not a promise of any. It brings two rules: an address is given out once (section 6), and a common set of schemas for actions (section 9).
- **Each module is agreed by its own members**, on both sides: what the proposal says about the client metadata and the provider metadata. The version says that a module *may* work. The members say that it *does*. Both are needed, with one exception: the rule of 0011 on a repeated `messageId` holds for every message on 0.2.
- A module that relaxes a rule MUST NOT work on a connection of 0.1, or of a version that the implementation does not know. An implementation asks "may this module work under this version?" for each module, and not "is this the newest version?".
- A module that relaxes no rule works under 0.1 and 0.2 alike.
- **A later version that has the rules of 0.2 says so in its own text.** 0.3 does (0016, section 4): for an implementation that speaks 0.3, each module above works on a connection of 0.3 as on one of 0.2. For one that does not, 0.3 is a version that it does not know, and it never agrees on it.

## 3. Announcing it

- A side SHOULD announce `0.2` only when a module that needs it is on. The announcement costs something: once both sides announce it, every new connection is made under it.
- **0011 alone.** Its duty to sign and its rule on a repeated `messageId` hold only under 0.2, so a side whose only such module is 0011 MAY announce `0.2` for it, and need not: under `0.1` its proofs are still checked and kept. The starter kits announce it only for another module.
- A side that announces `0.2` MUST go on announcing `0.1`.
- The highest version in common is used (v0.1, 2.1), and it belongs to the connection. Turning a module on later does not change the connections that exist: **the person has to connect that site again.**
- Where the final text of 0.2 differs from the draft that a side implemented, that side MUST ask for the connections made under the draft to be made again, or go on treating them as the draft it knows.

**The order of a deployment.** A site that turns a module on before its provider speaks 0.2 cannot use it. This order avoids it:

1. the provider: it announces `0.2`, turns the modules on, and reads `agent_events_url` (0009);
2. the sites;
3. the people: each connects that site again when they want what is new. Until then everything of v0.1 works as before.

## 4. Both sides must know the same version

The version travels in the address that the person opens (`agent_profile_version`, v0.1, 6.1). Somebody in between can change it, and nothing in v0.1 tells the site. Then the provider would record 0.1 and the site 0.2.

- A provider that made the connection under a version other than `0.1` MUST put `agent_profile_version`, with that version, in the ID token. On a connection of `0.1` it leaves the claim out, as v0.1 does, or gives `"0.1"`.
- A site MUST compare it with the version it asked for. An ID token without the claim means `0.1`. If they differ, it MUST NOT connect, and it SHOULD revoke the tokens.

The ID token is signed and bound to this request by its `nonce`, so whoever changed the address cannot change it too.

## 5. Names

v0.1 keeps the name of the project out of its identifiers. A few modules use a key under `com.xagentconnect/`, or `xagentconnect.com/door`. That is a written exception: MCP asks that a key in `_meta` begins with a domain name that its author holds, and the Personal Agent Protocol asks the same of an extension. Everything that this project names by itself stays without it: `agent_…` members, `agent-…+jwt` types, `urn:agent-handle:` and addresses under `/.well-known/agent-client/`.

## 6. An address is given out once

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

## 7. Known limits

- **A site can see that an approved action changed.** v0.1, 8.1 has the provider read the site's list of actions just before it sends an approved call. A site that offers an action, takes it off the list and is then asked for the list, but gets no call, can work out that the owner approved. It learns nothing if the owner refuses or does not answer. This follows from v0.1, and no module removes it. A provider that also read the list at other times, for no reason that the owner gave, would hide it; whether that is worth the requests is open.
- **A site can learn whether a visitor owns an address, if the visitor helps.** v0.1, 6.3 has the provider refuse a request that names an agent of somebody else, with `access_denied`. A provider SHOULD show a page of its own first and return only when the visitor chooses to, so that a site cannot try addresses without being seen. It cannot hide the difference from a visitor who goes back.
- **A provider can ring for nothing.** 0009, section 5 lets a site put a limit on it. A ring costs the site one check of a signature.

## 8. Conformance cases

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

## 9. The schema of an action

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
