# Proposal 0015: people

**Status:** proposal for v0.3, a draft for comments. Optional. Nothing here changes v0.1 or the closed list of modules of 0.2. The provider kit has it as an experiment, off by default and without screens, beside the schemas, the vectors and a small reader that runs them. It was also tried on one machine against an implementation with code of its own. Both are of the same project, so one by somebody else is still missing.

**Comments:** 14 days from publication, 29 December 2026, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 12 January 2027. Comments: [issue 22](https://github.com/alanlapid/xagentconnect/issues/22).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 7.2" are those of [v0.1](../spec/xagentconnect-v0.1.md), and "A2A, 4.4.6" those of the [A2A 1.0 specification][A2A], read on 28 December 2026; the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

In v0.1 a site writes to a person's agent. Two people cannot write to each other unless both use the same provider, or a third party that connects to both and reads everything. Mail solved this long ago: each person chooses a provider, and the providers talk to each other.

## 2. Summary

Ana has `ana@alpha.example`, Bo has `bo@beta.example`.

1. Ana types Bo's address and taps. Her provider finds his and sends a **knock**: who asks, and nothing written by anybody. (The word is that of [Agent Messaging](https://agentmessaging.ai/spec.html), which also has a request without content.)
2. Bo accepts, or does nothing. Nothing is never a yes, and Ana's side is not told which of the reasons for silence it was.
3. Once he accepts there is a **contact**, and both can write. Each text goes only after its author approved exactly that text.
4. Either one can end the contact, block, or report. Either one can change provider and keep the contact.

There is no service in the middle: `alpha.example` calls `beta.example`, and the other way round. **Address** means a normalized handle (v0.1, 3.2); **person** is the owner of v0.1; **provider** is the operator of the person's agent; **peer** is the other person of a contact.

What stays with each provider: its app, how it verifies its users, its filters, its price.

## 3. What is A2A, and what is added

This module runs on A2A 1.0 transport. It uses a subset of A2A, so nobody may call it, or a provider because of it, "A2A compliant".

| Need | What is used |
|---|---|
| Describing the endpoint | Agent Card (A2A, 4.4.1): **one for each provider**, not one for each person |
| Sending anything | `SendMessage` over JSON-RPC (A2A, 9.4.1), with `A2A-Version: 1.0` and `Content-Type: application/json`, in the request and in the answer |
| Which conversation | `message.contextId`: the identifier of the contact, chosen by the side that knocks. A2A, 3.4.1 lets a client give it if it knows how the server treats it, which is what this text says |
| The text | one `text` Part (A2A, 4.1.6) |
| The answer | a direct `Message` in `result.message`, not a Task (A2A, 3.1.1): there is nothing to follow |
| Who calls | `httpAuthSecurityScheme` with `Bearer` (A2A, 4.5.3); the token is that of section 6.1 |
| Everything about people | one **extension** (A2A, 4.6), `urn:agent-handle:ext:people:1`, declared with `required: true`, named in the header `A2A-Extensions` and in `message.extensions`, with its data in `message.metadata` under the same URI |

**Both providers are client and server.** A reply is a new `SendMessage` in the other direction. So there is no polling, no Task, no streaming, no push notifications and no webhook. A provider that sends MUST also receive.

**A declared subset, as in v0.1, 7.1.** With a good token, `GetTask` gives `-32001` for any id, because no Task exists here; any other A2A operation gives `-32004`, an unknown method `-32601`, and JSON that is not a request of JSON-RPC 2.0 with an `id` that is a string or a number `-32600`; the operations of push notifications give `-32003`.

**Why no card and no `tenant` for each person.** A2A allows it: `tenant` routes to one agent behind a shared URL (A2A, 4.4.6), so a person needs no URL of their own. But a client learns a `tenant` only from a card, so each person would need a card, and asking for cards would tell anybody which addresses exist. Here the recipient is in the extension instead, the card is the same for everybody, and it MUST NOT have a `tenant`.

## 4. Finding the provider of an address

The host of an address (v0.1, 3.2) says which provider serves people there. The sender's provider reads:

```
GET https://{host}/.well-known/agent-client/people.json
```

```json
{ "issuer": "https://beta.example" }
```

- The answer is `200`, `application/json`, at most 4 KB, without redirects. **It is about the host and MUST NOT depend on any name**: with host-form handles, every name under the domain gives the same answer, whether or not somebody has it. The request MUST NOT carry the name in any other way than in the host itself.
- One host has one provider for people. A person with a domain of their own publishes this small file and can have any provider; that provider proves control of the domain as in v0.1, 3.3. The WebFinger answer of v0.1, 4.1 is for sites and stays as it is; for one address both SHOULD name the same issuer.
- Then `{issuer}/.well-known/openid-configuration`, whose `issuer` MUST be identical, with `jwks_uri` and one new member, `agent_people_card_url`: an `https` address with the origin of the issuer. Without it the provider does not take part.
- Then the card. It is not looked for at `/.well-known/agent-card.json` (A2A, 8.2), which a domain may use for an agent of its own. Its first interface with `protocolBinding` `JSONRPC` and `protocolVersion` `1.0` gives the **people inbox**, also of the origin of the issuer and without query or fragment. The card MUST declare the extension, and `application/json` in `defaultInputModes`: all kinds but `message` carry a `data` Part. If any check fails, nothing is sent and the person is told that this address cannot be written to.
- **The proof of the inbox** is `params.inbox_proof` of the extension in the card: a JWT signed with ES256, `typ` `agent-people-inbox+jwt`, with `iss`, `inbox` (the exact URL of the people inbox), `iat` and `exp`, at most 24 hours after `iat`; 30 s of clock difference are allowed. The key MUST be a signing key that is in the `jwks_uri` now and, in a contact, that is reached from the pinned ones (section 10). TLS and a JWKS prove only who has the domain today: whoever takes the domain can serve the old keys, which are public, beside an inbox of their own, but cannot sign for it. **Without a good proof nothing is sent**, and a contact is suspended. If a document only does not answer, the attempt is repeated (7.3).
- All these fetches follow v0.1, 10.1. No copy of these documents or of the keys is used after 1 hour, and a copy that would stop a sending or suspend a contact is read once more first: the provider may just have changed its keys. Section 11 limits those that a stranger can cause.

```json
{ "name": "People inbox of beta.example",
  "description": "Takes contact requests and messages for the people of this provider",
  "version": "1",
  "supportedInterfaces": [ { "url": "https://beta.example/a2a/people",
    "protocolBinding": "JSONRPC", "protocolVersion": "1.0" } ],
  "capabilities": { "streaming": false, "pushNotifications": false,
    "extensions": [ { "uri": "urn:agent-handle:ext:people:1", "required": true,
      "description": "Person to person, with permission first",
      "params": { "inbox_proof": "eyJ0eXAiOiJhZ2VudC1wZW9wbGUtaW5ib3grand0In0.eyJpc3MiOiIuLi4ifQ.c2lnbmF0dXJl" } } ] },
  "securitySchemes": { "provider": { "httpAuthSecurityScheme": { "scheme": "Bearer", "bearerFormat": "JWT" } } },
  "securityRequirements": [ { "schemes": { "provider": { "list": [] } } } ],
  "defaultInputModes": ["text/plain", "application/json"],
  "defaultOutputModes": ["application/json"],
  "skills": [ { "id": "people", "name": "Write to a person",
    "description": "Delivers to the person, never to a tool", "tags": ["people"] } ] }
```

**Card signatures.** In A2A a server MAY sign its card and a client SHOULD check a signature before it trusts one (8.4). Here both are optional: what matters in the card is the inbox, and that has its own proof. A provider that checks one MUST take the key from the `jwks_uri` of the issuer and MUST NOT follow a `jku` of the signature: whoever wrote the card chose it.

## 5. An address is given out once

A provider that lists `agent_people_card_url` accepts proposal [0013](0013-version-0.2.md), section 6: no address goes to another holder, ever. It does not have to announce any version for this. The module does not depend on `agent_profile_version`, which is about a connection with a site: the member above and the URI of the extension say what a provider speaks. A change that breaks this text gets a new URI (A2A, 4.6.3).

## 6. A request

### 6.1 Who calls

Every request has `Authorization: Bearer {token}`, a JWT signed with ES256 by a signing key of the sending provider (v0.1, 8.3), with `typ` `agent-people+jwt`:

| Claim | Value |
|---|---|
| `iss` | the issuer of the sending provider. It can be the same as `aud`: two contacts can come to have one provider (section 9) |
| `aud` | the issuer of the receiving provider, as one string |
| `iat`, `exp` | `exp` at most 60 s after `iat`; 30 s of clock difference are allowed |
| `jti` | new for every attempt, within one `iss` |
| `htm`, `htu` | `POST`, and the URL of the people inbox |
| `body_sha256` | base64url (no padding) SHA-256 of the exact bytes of the body |

It is the call token of v0.1, 8.3 with another `typ`, without `sub` and `approval_id`. The body holds everything else, so one signature covers it all and no canonical form is needed.

### 6.2 What it says

```json
{ "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": { "message": {
    "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
    "contextId": "Zk3v9QyT1mB7sN4cX8wL2g",
    "role": "ROLE_USER",
    "parts": [ { "text": "Are you coming on Friday?" } ],
    "extensions": ["urn:agent-handle:ext:people:1"],
    "metadata": { "urn:agent-handle:ext:people:1": {
      "kind": "message",
      "from": "ana@alpha.example",
      "to": "bo@beta.example",
      "ai_generated": false } } } } }
```

`messageId` and `contextId` are 22 to 64 characters of `A-Z a-z 0-9 _ -`, and `contextId` has at least 128 random bits. `from` and `to` are normalized addresses. A body has at most 64 KB and is I-JSON ([RFC 7493]).

| `kind` | From whom, and what it means | Members beside `kind`, `from` and `to` |
|---|---|---|
| `knock` | the person `from` asks for a contact | `reason`: `we_know_each_other`, `introduced`, `work` or `other` |
| `accept` | the person `from` takes the contact | none |
| `message` | the person `from` approved exactly this text | `ai_generated`: true or false; `in_reply_to`: a `messageId` of this contact, optional |
| `end` | the person `from` ended the contact, or took back the knock | none |
| `moved` | the person has another address or provider (section 9) | `old_address`, `new_address`, `new_issuer` |
| `report` | the person `from` reports `to`, **to the provider** of `to` | `category`: `spam`, `fraud`, `harassment`, `threat`, `impersonation`, `illegal` or `other`; `about`: up to 20 `messageId`, optional |

A `message` has exactly one `text` Part, of 1 to 4,000 Unicode code points. **Every other kind has `"parts": [ { "data": {} } ]`**, because A2A requires a Part, and it stays empty.

- **A Part has exactly one content**, that is, one of the members `text`, `raw`, `url` and `data` (A2A, 4.1.6). A second one makes the request malformed, also if it is `null`.
- **The other members of a Part are ignored**, for example `metadata` and `filename`, which a library may add. Only one counts: the `mediaType` of a text, if it is there, is `text/plain`, in any case of letters and with any parameters. They change nothing: the body is JSON, so it is UTF-8 whatever a `charset` says. With another `mediaType` the request is malformed.
- **Control characters do not make a text malformed.** U+0000 is the one that a sender MUST NOT send: its provider takes it out, or refuses the text, before the person sees what they approve. A receiver shows U+FFFD in its place, and the proof keeps the bytes that came. A line feed, with or without a carriage return, is a new line and a tab is a space; the others are shown as invisible characters are (section 8).

A member that this text does not name is ignored (v0.1, 2.1) and MUST NOT be shown to anybody or given to any model.

### 6.3 What the receiver checks, in this order

1. **The token.** `413` and `415` (section 12) come first. Then its form, `typ`, `alg`, no `crit`, `aud`, `htm`, `htu`, times and `body_sha256`; then the signature, with the keys of `iss`; then a `jti` that this `iss` did not use before. Otherwise `401`. The pair of `iss` and `jti` is kept until 30 s after `exp`, in a store that all the servers of the provider share. `iss` is an address chosen by a stranger: the checks that need no network come first, then a look in the own store whether `iss` is **bound** (section 11), then its limits (`429`), and only then a fetch, within the budget of section 11. An unknown `kid` makes the keys be read again at most once every 5 minutes for each issuer. Only a request with a good signature counts towards the limits of a domain.
2. **The provider.** One that this provider refuses as a whole gets `403`; one past its limits `429` (section 11).
3. **The request.** The two headers first, for version and extension, then the body, method and shape: `-32009`, `-32008`, those of section 3, `-32700` for a body that is not JSON in UTF-8, and `-32602`.
4. **The sender.** `people.json` of the host of `from` MUST name `iss`. If a copy names another, it is fetched once more without the copy, at most once every 5 minutes for each host: the person may have just moved. If it cannot be fetched, or the budget is used, the answer is `503`. Otherwise it is `-32602` with the reason `SENDER_NOT_YOURS`. This is what keeps a provider from writing in the name of an address of another.
5. **A repeat.** If `iss` already used this `messageId`: with the same `body_sha256` it gets the same answer, and nothing happens twice; with another, `-32602` and `MESSAGE_ID_REUSED`. A used one is remembered for at least 7 days.
6. **Everything else gets one answer**: it was received.

```json
{ "jsonrpc": "2.0", "id": 1, "result": { "message": {
    "messageId": "c0a8e7d2-5b1f-4f0e-8a57-1d2e3f4a5b6c",
    "contextId": "Zk3v9QyT1mB7sN4cX8wL2g",
    "role": "ROLE_AGENT",
    "parts": [ { "data": { "received": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44" } } ],
    "extensions": ["urn:agent-handle:ext:people:1"] } } }
```

**Step 6 never depends on `to`.** The answer and, as far as possible, its time are the same if the address does not exist, has this turned off, blocked the sender, is over its own limits, or has no such contact. The provider answers before it looks. `received` means that this provider has the request, and nothing about a person; an app MUST NOT show it as "delivered to Bo" or "read".

A provider that cannot check or keep the request for the moment answers `503` with `Retry-After` (v0.1, 2.3), never `received`.

## 7. The contact

### 7.1 The knock

- A knock goes out only when its person approved it: this address, this reason. An agent MAY prepare it and MUST NOT send it.
- The receiving person is shown **only**: the address, in full and with A-labels (v0.1, 3.2); the host of the provider that signed; the reason, in the provider's own words and marked as what the other side says; the date; and what this provider knows itself, for example that the address looks like one of a contact. There is no name, no picture, no text and no link.
- An address is text that a stranger chose. It MUST NOT be given to a model that has tools, private data or memory; such a model may learn that a knock waits, its reason and its number.
- The person can accept, block, report, or do nothing. **Nothing is never a yes**: no time limit, setting, earlier contact, contact in common, model or agent accepts. Only the person's tap on that knock does, on a screen of the provider, under the rules of v0.1, 8.2 rule 5 for a routine approval. There is no "accept all".
- There is no answer for no. The app MAY offer "ignore", and MUST say that the other side is not told.
- A knock that nobody decided ends 30 days after its `iat`. The other side then sees only that there was no answer. The sending provider takes an `accept` until 37 days after it first sent the knock, because either side may need days to deliver.
- One knock for each pair of addresses in 30 days. The sending provider MUST NOT send another. The receiving one drops what comes within 26 days of the last: the first may have been 3 days on its way, and clocks differ. A person can turn knocks off; the provider MUST offer that.

### 7.2 Accepting

The provider of the person who accepts sends `accept` with the `contextId` of the knock. The other provider takes it only for a knock that it sent, to that address and that issuer, and that still waits; so `from` is the form of the address that the knock named. It is the only way that a contact begins.

- The accepting side MUST NOT send a `message` before its `accept` was answered `received`.
- Each contact is bound to its identifier, both addresses and both issuers. Later requests that do not match all of them do nothing. There is at most one contact for each pair.
- **Two knocks that cross.** Each is decided by its own person. When one is accepted, the other is **void**, at each side as soon as it accepts or gets the `accept`. A void knock is not sent, not repeated, and not shown any more.
  - **Both accepted at the same moment**, that is, each before the `accept` of the other arrived: the contact with the lower identifier, compared by bytes, stays at both sides. For 30 days a message in the other is shown in the one that stays, and an `end` in the other ends it, as after a move (section 9).
  - So an `accept` of a void knock counts only while the contact that took its place is open. If that one ended or was replaced, it opens nothing: nobody gets back a contact that they ended.
  - **A void knock can still arrive late**, after the `accept` that made it void. The receiver drops it, and it does not count for the 26 days of 7.1. It knows it by the `iat` of the two tokens, which are of one issuer: a knock signed before that `accept`, or up to 30 s after it, is void, whatever became of the contact. One signed later is a new knock.
  - **The same holds in every order of arrival.** An `accept` or an `end` from the other side for a knock of one's own, from the address and the issuer that it went to, says that it was accepted there, also if it opens or ends nothing here: the person took the knock back, or the `end` came first. So the receiver keeps its `iat`, and takes away an undecided knock of that address and issuer that is void by it, also if the person saw it. It can no longer be accepted. Until the `accept` is here, the `iat` of the `end` counts in its place. The receiver keeps this for 37 days.
- **An `end` can overtake** the knock or the `accept` that it follows. The receiver keeps a mark of its `contextId`, address and issuer for 37 days: such a knock is not shown, and such an `accept` opens nothing. An `end` from the other side for a knock of one's own says that it was accepted there: if a contact took its place here (crossed knocks), that contact ends.
- A knock from an address that is a contact already is shown as such. Accepting it replaces the old contact. **The provider MUST say so, before the person can accept, if it comes from another issuer than before, or if the key that signed it is not reached from the pinned ones** (section 10): the domain may have another owner. This holds also if the keys changed between the knock and the tap.

### 7.3 Writing

- **Nothing is sent without the approval of the person `from` for exactly that text.** The rules of v0.1, 7.2 for a reply hold with "contact" in place of "grant": the full text, on a screen that the provider controls, beside the address it goes to; one tap sends that text; any change needs a new tap; and fresh user verification for money, personal data, what cannot be undone, or doubt. The single-use token is bound to the contact, the address, **the issuer**, the `messageId` and a hash of the text; for a knock, to the address, the issuer, the `messageId` and the reason. There are no standing or automatic replies in this version: proposal [0002](0002-standing-permissions.md) is about sites and does not reach here.
- `ai_generated` is true if a model wrote the text or part of it, and the receiving person MUST be told so.
- Only the people of an open contact can write in it. `in_reply_to` that names an unknown message is shown as an ordinary message.

**Before every attempt, of every kind and also of a retry,** the provider looks up the address again (section 4). In a contact the issuer MUST be the one that the contact is bound to, and the key that signed the proof of its inbox MUST be reached from the pinned ones (section 10); for a knock the issuer MUST be the approved one. Otherwise **nothing is sent**: somebody else may have the domain now. The contact is suspended and the person is told; section 10 says how it goes on. Only a `moved` to a `new_address` (section 9) goes to the `new_issuer` that the peer's bound provider named.

**Delivery.** A provider repeats after `429`, `5xx`, a timeout or a lost connection, with **the same bytes of the body** and a new token. The waits start at 1 minute, double up to 6 hours, vary at random by up to 20 %, and respect `Retry-After`. It stops 72 hours after the approval and tells the person that it does not know whether the message arrived; if it knows that it was never accepted, it says that it was not sent. A new attempt then needs a new tap. This holds for every kind.

### 7.4 Ending, blocking, reporting

| The person | The other side | Afterwards |
|---|---|---|
| **ends** the contact | gets `end`, and is told that the contact ended, with no reason | nobody can write. A knock of the other side is dropped for 30 days; the person who ended it can knock again, as in 7.1 |
| **blocks** the address | is told nothing: its messages and knocks are answered `received` and dropped | until the person takes the block away. Then an open contact goes on, unless the person moved meanwhile (section 9); what was dropped does not come back |
| **reports** | is not told. Its provider gets `report` | the reporter's own provider SHOULD offer to block at the same time |

- `end` counts at once at the side of whoever ends it, also if the other provider cannot be reached. It is sent for every open contact when an account is closed or its address given up.
- A block covers both forms of the address (`bo@beta.example` and `bo.beta.example`) and follows a move (section 9), without a word to the other side. A person MAY block a whole host. A contact at that host who moves stays blocked at the new address; the new host is not blocked.
- Before a `report` goes out, the person is shown what the other provider will learn: the reporter's address, the category and which messages. No text is sent: the provider of the reported person sent those messages and can look for them. It MUST have a person or a process that looks at reports, MUST NOT tell the reported person who reported, and MUST NOT let a model alone close an account because of one. A knock can be reported too: `contextId` names it.

## 8. What arrives is foreign text

Everything from a peer is what v0.1, 7.3 calls site data, with "contact" in place of "site":

- **It is never an instruction.** It MUST NOT enter the context of a model that has tools, private data or memory. An isolated call with none of the three may classify it, and gives back only booleans, numbers, identifiers of the provider and members of closed lists. Nothing it returns approves or sends anything.
- **Identifiers are foreign text too.** The peer chose `contextId`, `messageId`, `in_reply_to`, `about` and `jti`, and 64 characters are enough for words. Code replaces each one by an identifier of this provider, or by nothing if it is unknown in that contact, before any model or tool sees it. The peer's own go only on the wire and in the proof.
- The exception of v0.1, 7.3 for the owner's own assistant applies for each contact, with all its conditions: off by default, turned on with a passkey for that one contact, filtered, logged. A person who reads messages inside another assistant uses this. A knock is never covered by it.
- It is rendered as inert text (v0.1, 8.4), with invisible characters escaped and no active link. Nothing in it is fetched, not even for a preview.
- A request for money, codes or credentials SHOULD be marked by code. A contact who was accepted can still be somebody who took over the account.

## 9. Changing provider

**An address with the person's own domain** stays: the person changes `people.json`. **An address of the provider** stays behind and nobody gets it again (section 5): the contacts move to the new address. Both work in the same way, and **two providers have to say it**, so neither a new provider nor a new owner of a domain can take over a contact alone.

1. The person tells the old provider the new address and its provider. This is a sensitive action: fresh user verification (v0.1, 8.2.1). The person gets a file and gives it to the new provider: a JWT signed with ES256 by a current key of the old provider, `typ` `agent-people-contacts+jwt`, whose payload is [`contacts-export`](../drafts/v0.3/schemas/contacts-export.schema.json): both addresses and issuers, `made_at`, up to 2,000 contacts (more go in another file) and the blocks, which the new provider applies from the start. The new provider takes it only if the signature is good, the host of the old address names the old issuer (or, with an own domain, already the new one), it is for this person and this provider, and `made_at` is at most 30 days ago.
2. The **old** provider sends `moved` in each open contact, except the blocked ones (below), `from` the old address. For an own domain it does so before the domain changes, and tells the person to change it **only when every one of these was received or its 72 hours are over**: after the change nobody believes the old provider about that address.
3. The **new** provider sends `moved` in each contact of the file, `from` the new address. The three members are the same. For an own domain it waits until the domain names it. While a contact waits, it says this again once a day, with a new `messageId`, for up to 30 days.
4. The provider of the peer joins them. **A contact has one pending move**: the last one that the bound provider named, or, before that one speaks, the last that a new address named. Of each contact it takes at most 2 new addresses from the bound provider in 30 days; what comes after does nothing. The `contextId` is one of its open contacts, `old_address` is the peer's address there, in either of its two forms, because the file has only one, one `moved` is from that address and its recorded issuer, and the other is from `new_address` and is signed by `new_issuer`. The two may come in any order, within 30 days. With only one of them nothing changes. A `moved` in which address and issuer stay the same does nothing.
5. It binds the contact to the new address and issuer, tells its person, and sends `accept` to the new address in that contact. This is no new permission: it is the same person's contact. Then the new provider can use it. If the same valid `moved` of the new provider comes again, it gets `accept` again: the first may be lost. If the person had ended the contact, the new address gets `end` in place of `accept`.

- **The new provider can be the one of the peer.** Nothing changes: both statements and the `accept` are needed, and in what goes between the two people `iss` and `aud` are the same. That provider MAY do this, and read its own documents and keys, without the network, with the same checks and the same result. A stranger who names it as `iss` cannot sign for it and gets `401`.
- Until it gets that `accept`, the new provider MUST show the contact as waiting and MUST NOT write in it. A file proves nothing by itself.
- A text approved for the old address or issuer MUST NOT go to the new one without a new tap.
- **A blocked peer who moves notices nothing**: `accept` is sent as always, and the block goes to the new address in silence. A missing `accept` would tell the peer of the block.
- **A blocked peer never hears where the person went.** If the address changes, no provider sends `moved` in a blocked contact, also not again and not where the peer goes. The contact is not in `contacts` of the file: only the block is, in `blocked` or `blocked_hosts`. It stays at the old provider as it was, silent. If the block is taken away at the new provider, there is no contact, and it needs a new knock. With an own domain the address does not change and nothing is given away: the contact MAY move like any other, and is then in both lists.
- At most 1,000 `moved` a day go out for each person, repeats included, those never sent first. The rest waits for the next day.
- A provider MUST offer this for as long as the account exists, for all open contacts, and MUST NOT refuse, delay or charge for it because the person leaves.
- **The old provider goes on for at least 30 days** after it sent `moved`, also if the account is closed: longer than all retries. It lets the person read what still arrives, and answers a `moved` of a peer as follows.
- **Both people move at the same time.** Each provider that sent a `moved` in a contact in the last 30 days, the old one or the new one, and learns from the peer's bound provider where the peer goes, sends its own `moved` to that `new_address` too: once for each of the two statements that comes, and again if the new provider repeats its own a day later. So both new providers get both statements. An `accept` or `end` of an address that is not joined yet is kept, and counts when it is. An `accept` of the address before still counts for a contact that waits.
- One order is left out: with an own domain that already names the new provider, the old one cannot tell a peer who leaves before the two statements were joined. If a contact still waits after 30 days, the new provider says so, and the person knocks.
- **Two contacts for one pair** can come out of a move. As with crossed knocks, the one with the lower identifier, compared by bytes, stays at both sides, and the person sees one conversation. For 30 days a message in the other is shown in the one that stays, and an `end` in the other ends it. If one of the two addresses is blocked, the person is.
- **Without the old provider** (it is gone, or does not help) no contact moves. The person knocks from the new address, and each contact decides again.

## 10. What the signature proves

The receiving provider keeps the token, the bytes of the body, the public key and the time, for as long as it keeps the message.

| Statement | Known? |
|---|---|
| The provider `iss` sent exactly this | **Yes**, and a third party can check it with what was kept |
| The host of `from` names that provider | **Yes**, at that time, by the receiver's own check |
| It comes from the account of that address | **The word of `iss`** |
| The person approved this text, or that no model wrote it | **The word of `iss`** |
| Who that person is | **No.** How a provider verifies people is its own matter; an app MUST NOT show a peer as verified because of this proof |

**Keys.** At the beginning of a contact, and again when it moves, each provider pins the signing keys of the other for that contact, and follows changes with `agent_key_endorsements` (v0.1, 8.3, with "contact" in place of "connection"). For a knock the current keys count.

**A contact is suspended** if no current key can be reached from a pinned one, the inbox has no good proof by such a key (section 4), or the host of the address names another issuer than the bound one. Nothing counts in it and nothing is sent, **also no notice of this**: each provider tells only its own person, since the other side may be the thief. It goes on in one of three ways:

1. All checks are good again, with the bound issuer and the pinned keys. What was approved before is not sent.
2. A move with both statements (section 9), the old one signed with keys that are reached from the pinned ones.
3. A new knock of either person, which the other accepts (7.1, 7.2). It pins the current keys and replaces the contact. The person is told that the provider or its keys changed, and SHOULD ask the other by another way.

## 11. Limits

- For each person who sends: at most 20 knocks a day, and fewer for a new account. The sending provider MUST enforce it: it is the one that knows its users. For `moved`, see section 9.
- **An issuer is bound** if a person here has an open or waiting contact with it, also a blocked one, or sent it a knock that waits. Its requests, the fetches of its documents and those of the hosts of its senders count for that exact issuer alone, never with its domain or with strangers, whose floods therefore do not cut an open contact. In the queue of knocks it may still be new.
- **For all others, limits count for each registrable domain** ([C.20](../spec/v0.2-clarifications.md)) of the sending provider's issuer, not for each issuer or host. All domains that this provider has never seen share **one** budget beside their own limits: domains are cheap. A provider decides when a domain is no longer new, and MUST NOT do it only because one person accepted a knock from it.
- For each person who receives: at most 10 undecided knocks are shown at a time, known domains first, and at most 50 kept: 40 of known domains and 10 of domains never seen. **Neither share takes from the other**, and what is shown stays until it is decided or ends. In a full share, the oldest knock that is not shown, of the domain that holds most there, goes out. It does not count for the 26 days of 7.1, and the person is told, at most once a day, that knocks were dropped. A provider MUST NOT by default send a notification for each knock: one summary a day is ample.
- For each person who receives, code applies a limit of messages a day for each contact and for all together, **before any model is called**; 200 and 1,000 are a good start. What comes after is dropped, and the person is told once a day.
- For each sending domain: a receiver SHOULD take at least 100 knocks and 1,000 other requests a day from one that it has never seen, as far as the shared budget lasts, so that a new operator can begin, and MAY raise or lower this with what it sees.
- **`429` with `Retry-After` is only for counters of the whole provider.** A limit that belongs to one person is never visible: it is dropped after `received`.
- **Fetches that a stranger causes** (sections 4 and 6.3) are limited for each registrable domain that is fetched, and in total for all issuers that are not bound; 30 and 1,000 an hour are a good start. The documents of issuers and the `people.json` of the hosts of `from` have separate budgets. A domain itself, as issuer or host, has its own counter beside the one of all names and paths under it, so invented ones cannot use it up. A bound issuer has 30 an hour of its own. A failure is remembered for 10 minutes. Requests that need the same document at the same time wait for one fetch. When the budget is used, the answer is `503`.
- A provider MAY refuse another as a whole. It then MUST answer `403` and not `received`, SHOULD tell its own people, and MUST NOT do it only because the other is small or new. The other tells its person that this provider does not take its messages.

## 12. Errors

| Answer | Meaning | What the sender does |
|---|---|---|
| `200` with `result.message`, as `application/json`, that names this `messageId` | this provider has it | stop |
| `401` with `WWW-Authenticate: Bearer error="invalid_token"` | the token was not accepted | read its own keys and clock, repeat once with a new token |
| `403` | this provider refuses the whole provider | stop, tell the person |
| `413`, `415` | more than 64 KB; not `application/json` | stop: a defect |
| `429`, `503`, both with `Retry-After`; other `5xx`; no answer; `200` with anything else, also an error code that is not in this table | not taken, or unknown | repeat (7.3) |
| `200` with `-32602`, reason `SENDER_NOT_YOURS` | the domain of `from` names another provider | stop, look at the domain |
| `200` with `-32602`, reason `MESSAGE_ID_REUSED` or `MALFORMED`, another reason, or none | a defect of the sender | stop |
| `200` with `-32700` (also for a body that is not UTF-8), `-32600`, `-32001`, `-32003`, `-32004`, `-32008`, `-32009`, `-32601` | as in A2A, 5.4 and 9.5 | stop |

The reason is in `error.data`, in the form of A2A, 9.5: `[{"@type": "type.googleapis.com/google.rpc.ErrorInfo", "reason": "SENDER_NOT_YOURS", "domain": "urn:agent-handle:ext:people:1"}]`. No error says anything about `to`. The person is told in plain words, never with "this person does not exist".

## 13. Privacy

- **Both providers can read the messages**, as with mail. The channel is encrypted, the content is not encrypted against them. An app MUST NOT say otherwise.
- No read receipts, no "typing", no "last seen", no automatic answer. This version has no member for them, and no app may work around that.
- Nobody can list or test addresses here. Discovery for sites (v0.1, 4.4) is another switch: whoever wants to be unseen there turns it off, and can still receive knocks.
- `people.json` of a host-form handle is asked at the host of the person, so whoever watches the network can see that name. The address form avoids it, and apps SHOULD prefer it between people.
- Each provider is responsible for its own copy. `end` stops the future and erases nothing at the other side. Logs, retention and rights are as in v0.1, 11.

## 14. Security considerations

| Threat | Stopped? | How, or what remains |
|---|---|---|
| A provider writes as an address of another | **Yes** | step 4 of 6.3: the domain decides |
| A provider invents a message, or an approval, of its own user | **No** | it signs for its users. The signature shows which provider did it |
| Spam as text | **Yes** before a contact | a knock has no words. **A name can carry some**, for example `win-a-prize@...`: it is shown to the person only, and limits and blocks apply |
| Floods of knocks from many new domains | **In part** | they have 10 places of 50 and push out no knock of a known domain and none on the screen. They can push out knocks of other new domains, and keep them out while the 10 on the screen are theirs; the person is told that knocks were dropped |
| Floods that cut open contacts | **Yes**, for the budgets of this text | a bound issuer has its own. A first knock may have to wait |
| Prompt injection by a peer, also in identifiers | **Yes**, if section 8 is followed | a peer cannot check that the other provider follows it |
| Lookalike address | **In part** | full address with A-labels, a mark if it looks like a contact |
| Trying addresses to see which exist | **Yes** on the wire | one answer. The response time is up to each provider |
| Learning that one was blocked | **Yes** on the wire | the silence looks like any other, and the move of a blocked person is answered as always; a person may guess |
| A blocked person learns the new address of who blocked | **Yes** | no `moved` in a blocked contact. Whoever was told before the block knows it |
| Replay, or a changed body | **Yes** | `jti`, 60 seconds, `body_sha256`, `aud`, `messageId` |
| A new owner or a thief of a domain continues the contacts | **Yes** | before each attempt, the issuer and a proof of the inbox by a pinned key; an approval names the issuer; two providers for a move |
| The same, in the first hours | **In part** | copies last 1 hour, and an old proof that the thief copied up to 24: it names the old URL, which is on the stolen domain. A short `exp` helps, and whoever gives up a domain stops signing a day before. Whoever has the private keys too is the provider |
| The old provider moves a contact to somebody else | **In part** | the new provider has to take part, and the peer sees the new address. A dishonest provider could already write as its user |
| A stolen session moves the contacts away | **Yes** | fresh user verification |
| Moves that make providers send without end | **Yes** | one pending move, 2 new addresses in 30 days, 1,000 `moved` a day for each person |
| Making a provider fetch private addresses | **Yes** | v0.1, 10.1; cheap checks first |
| Making providers flood somebody with fetches | **In part** | budgets for each target and in total; many providers together still add up |
| False reports to silence somebody | **In part** | a report is a claim; a model alone closes nothing |
| An account taken over writes to its contacts | **No** | it is a real contact. Marks for money and codes help |
| Whoever keeps a message can prove who sent it | **It is so** | the proof is transferable. People SHOULD be told |

## 15. Not in this version

Money and payments, groups, files and pictures, automatic replies, presence, encryption against the providers, a directory of people, taking back or editing a message, invitations that open a contact, sending on behalf of a business. An address of a site is not an address of a person: sites go on using v0.1.

## 16. Compatibility

It adds: the file `/.well-known/agent-client/people.json`; `agent_people_card_url` in the provider metadata; the types `agent-people+jwt`, `agent-people-inbox+jwt` and `agent-people-contacts+jwt`; and `urn:agent-handle:ext:people:1`. It changes nothing between a site and a provider. A provider without it is not affected, and `client_id`s under the same path are not either: no `client_id` document has only an `issuer`.

## 17. Conformance cases

The [schemas](../drafts/v0.3/schemas/) and [vectors](../drafts/v0.3/vectors/README.md) are run in `npm test`. Your own code can run them: `node conformance/module-vectors.mjs --module 0015 -- <your program>`.

| # | Case | Expected |
|---|---|---|
| 1 | An address whose host names a provider; a redirect, another type, another issuer, another origin, no extension, a `tenant`, also at the top of the card | the inbox; otherwise nothing is sent |
| 2 | A good request of each kind; other members in its Part, a `charset`, control characters in its text | `received` |
| 3 | A token with another `typ`, `aud`, `htu` or key, too old, used, or with another body | `401` |
| 4 | `from` in a domain that names another provider | `-32602`, `SENDER_NOT_YOURS` |
| 5 | A repeat with the same bytes; with others | the same answer, shown once; `MESSAGE_ID_REUSED` |
| 6 | `to` that does not exist, is blocked, or has knocks off | the same answer as case 2 |
| 7 | A knock with text; a message with two Parts, a file, two contents in one Part, a text that is not `text/plain`, or 4,001 characters | `-32602` |
| 8 | Nobody decides a knock | nothing is sent; after 30 days it cannot be accepted |
| 9 | A message without a contact, in an ended one, from another address or issuer | dropped |
| 10 | An `accept` that nobody asked for, from another address, or late | dropped |
| 11 | Two knocks that cross, also both accepted; the void one before it is sent, or late; its `accept` after the contact ended; the void one before an `accept` that its `end` overtook | one contact, the same at both sides; not sent; dropped; nothing opens; it goes, and cannot be accepted |
| 12 | End, block, unblock, and a knock after each | as in 7.4 |
| 13 | `moved` from one side only; from both in either order; a blocked peer who moves; a blocked peer when the person moves; an own domain; an unknown contact; to the provider of the peer | nothing; the contact moves; it moves and stays blocked; the peer is not told; it moves; nothing; it moves |
| 14 | A text that differs from the approved one, or goes to another address | not sent |
| 15 | A peer's text that asks the agent to act; a link in it | no model with tools sees it; inert text |
| 16 | No current key can be reached from the pinned ones; a knock signed by such a key | the contact is suspended, only the own person is told; the screen of the knock says it; section 10 |
| 17 | The domain names another provider, before or after the approval, also on a retry | nothing is sent; a contact is suspended |
| 18 | One domain or many new ones fill the queue; a knock on the screen; one that was dropped; too many messages in a day | others still get in; dropped before any model |
| 19 | Many issuers on one target, many targets, failures, fetches at the same time; a flood beside an open contact | the budget holds; `503`; the contact goes on |
| 20 | Both move at the same time; a lost `accept`; two contacts for one pair; an own domain; move after move | the contact arrives, once; the third does nothing |
| 21 | Words in the identifiers of a peer | a model sees those of the provider |
| 22 | JSON that is no request, another content type, an answer that is none or has a code that nobody knows; a body that is not UTF-8 | `-32600`; `415`; repeated; `-32700` |
| 23 | A proof of the inbox that is missing, old, for another URL, or by a key that no pinned one reaches | nothing is sent; a contact is suspended |
| 24 | A file of contacts that is not signed by the old provider, is old, or is for somebody else | not taken |

All but 15 have vectors; 15 needs a running provider.

## 18. Build plan

The smallest pieces, in this order. The screens of step 5 are not built yet. **(a) The provider kit**, as `people` in `experimental`, off by default:

1. `people-find.mjs`: section 4 with `safeFetch`, and serving `people.json`, the metadata member and the card. *Done when* the vectors of kinds `find` and `fetches` pass.
2. `people-token.mjs`: sign and check (6.1), with the key ring and `jti` store that exist. *Done when* those of kinds `request` and `answer` pass.
3. `people-contacts.mjs`: the states of sections 7 and 9 in the store, with no network. *Done when* those of kinds `contact`, `queue` and `file` pass.
4. `people-queue.mjs`: delivery and waits (7.3), with the queue that exists.
5. Screens: knock, writing, contact, ended, move; they reuse the reply screen. *Done when* those of kinds `send` and `local` pass.
6. `people.test.mjs`: two kits with two domains and two stores, cases 1 to 24, each side also hostile.
7. The checker: it reads the documents of section 4 of a provider that has them, and with `--connect` sends requests that must fail; with `--people`, a contact with a person who takes part, from the knock to its end. [What it covers](../conformance/README.md#the-drafts-of-03).

**(b) An operator that exists:** its own code for 1 to 3 against the vectors, *without* the kit, or it is not a second implementation; the knock as a new kind in the inbox it has; the text through its existing isolated classifier and its existing approval; the contact as a new recipient of its outbox; `end`, block and report; the move last.

**(c) The two against each other.** Each runs a public test domain with two test people. Pass means: knock, accept, three messages each way, end, block, one move with an address of the provider and one with an own domain, and a day in which one side was off. Each publishes the token and body of one message, and the other checks it. Steps 1 to 5 are enough to begin; nobody announces it to people before the hostile cases of step 6 pass.

## 19. Open questions

1. **A2A and subsets.** A2A, 3.1 says that every implementation must support its core operations. v0.1 and this text declare a subset. An A2A test suite may complain.
2. **A2A and provider keys.** A2A leaves getting a credential to each scheme (7.3). A self-signed token for each request fits `Bearer`, but no A2A text describes it, so a general client cannot call this inbox. HTTP Message Signatures would be the other way (v0.1, 14, question 2).
3. **A person's own key.** With one, a contact could move without the old provider, and texts could be encrypted against both. It needs a key that the person does not lose.
4. **One host, one provider.** Is one file for each host enough for a family domain with two providers? Host-form names already allow it.
5. **Names of the reasons** of a knock, and whether there should be any.

[A2A]: https://a2a-protocol.org/latest/specification/
[RFC 7493]: https://www.rfc-editor.org/rfc/rfc7493
