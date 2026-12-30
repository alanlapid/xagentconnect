# Proposal 0011: signed site messages

**Status:** proposal for v0.2, a draft for comments. Optional, and not part of v0.1. Both starter kits implement it behind an option that is off by default. Changed on 28 December 2026, while open for comments: a provider need not keep the proof of a repeat, and looks at the key again when a proof is used, not when a message is opened; and section 5 says that the rule about another content under one `messageId` is also for messages without a proof; section 4 says when a number is an integer.

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 11 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 11 January 2027. Comments: [issue 14](https://github.com/alanlapid/xagentconnect/issues/14).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 7.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

A site signs its client assertions, its receipts (proposal 0004) and its acknowledgements (0003). It does not sign what it **writes**. `SendMessage` carries an access token (v0.1, 7.1), and the token shows the provider who is calling, and shows nobody else anything.

So if a site sends a person something it should not, and later says "we never sent that", there is the word of one against the word of the other. The provider keeps the record, and the provider could have written it. This matters most for a move (proposal 0007), where the site proposes an action with its values.

## 2. Summary

- The site adds to a message a signature over who it is for and what it says.
- The provider checks it when it arrives, and keeps it with the message.
- Later, anybody who is shown the message and the signature can check that the holder of that key signed exactly that content for that connection.

It proves what was signed. It does not prove that the content is true, that the owner saw it, or that nothing else was sent.

## 3. Negotiation

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_message_proofs_supported` | `["message-1"]`: the provider checks and keeps these signatures. Absent means that it does not |
| Client metadata | `agent_message_proofs` | `["message-1"]`: this site signs its moves. Absent means that it does not promise it |
| `SendMessage`, `params.message.metadata` | `agent_message_proof` | a compact JWS, at most 4 KB |

- **With a move.** The proof is REQUIRED if three things hold: the connection was made under version `0.2`, the provider lists `message-1`, **and the site lists it too**. Then the site MUST add it to every message with an `agent_move`, and the provider MUST refuse a move without a valid one (section 5).
- **A move is any message whose `metadata` has the member `agent_move`**, whatever its value, and also at a provider that does not have 0007. So the answer does not depend on what else the provider has on.
- **If the site does not list it**, its moves work as [proposal 0007](0007-site-playbook.md) says. The provider keeps and shows them as **without proof**. So a provider can turn this on without breaking the sites that exist, and a site that lists it gets a protection: whoever steals its access token cannot send moves.
- The provider uses what the site's metadata says when the message arrives, under the rules of v0.1, 5. A site that begins to sign adds the member after its code signs. One that stops takes it away first, and waits until the providers have read it.
- **Without a move** a site MAY add it, on a connection of either version. A provider that knows it checks it; one that does not ignores it (v0.1, 2.1). Under 0.1 a proof never decides whether a message is taken (section 5).
- A connection made under `0.1`, or a provider that does not list it, works as before. What a site sent there is **without proof**, and MUST be called that in any dispute.
- A site needs a signing key: `private_key_jwt` (v0.1, 5), which a site with a playbook already has.

## 4. The proof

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

The hash above is that of this content, which is also the first case of [the vectors](../drafts/v0.2/vectors/README.md):

```json
{ "parts": [ { "text": "Your table for two is held until Friday, 20:00. Café Ñandú" } ],
  "agent_move": { "move": "inform", "category": "reservations", "subject": "R-20" } }
```

Nothing else of the message is covered. In particular, other members of `metadata` are not, and MUST NOT be shown as signed.

## 5. What the provider does

**First, whether it has the message already.** If a message with that `messageId` came before on this grant and its `parts` and `agent_move` are the same values, it is a repeat (v0.1, 7.1): the provider returns the same Task, and does not look at the age of the proof. So an answer that was lost can be asked for again after an hour. A repeat MAY bring a new proof. The provider MAY check the new one as below and keep it beside the message, and need not: the starter kit keeps the first. If it does not hold, that changes nothing in the message it has.

**Then the proof.** It checks, in this order: `typ`, `alg` and no `crit`; `iss`, `aud` and `sub` against the connection of the access token; `message_id`; `content_sha256` against the message it received; an `iat` at most 5 minutes old and at most 30 seconds ahead; and the signature, with the keys of the site under the rules of v0.1, 5.

- **If a move that needs a proof (section 3) comes without one or with a wrong one**, the provider answers `-32602` and stores nothing. The site can work all of this out by itself, so the answer says nothing about the owner. It MUST be the same whatever the owner allows, and MUST come before any look at the owner's choices.
- **If another message comes with a wrong proof** on a connection of 0.2, it is also `-32602`. A signature that does not hold is not the same as none. On a connection of 0.1 the message is taken, as v0.1, 7.1 asks for a well-formed one, and kept as without proof.
- If the provider cannot fetch the site's keys, it answers `503` with `Retry-After` (v0.1, 2.3). It MUST NOT accept the message as if it had been checked. On a connection of 0.1 it takes the message and keeps it as without proof.
- **Another content under the same `messageId`** is `-32602` on a connection of 0.2, for every message: with a proof or without one, with a move or without one, and also if the site does not list `message-1`. On one of 0.1 it is what v0.1, 7.1 says: the same message, with the same Task, and the first content stays.
- The provider keeps, with the message, the JWS, the public key it was checked with and the time of the check, for as long as it keeps the message or a case freezes it ([proposal 0010](0010-field-rules-and-holds.md)).
- The proof MUST NOT be given to a model, and MUST NOT be shown to the owner as more than "signed by this site".

## 6. What it proves to a third party

| Statement | Can a third party check it? |
|---|---|
| The holder of this key signed this content, for this provider and this connection | **Yes**, with the message, the JWS and the public key |
| That key was the site's at that time | **Only with more**: the site still publishes it, or another signed document of the site names it. The copy that the provider kept is the provider's word |
| It was sent at `iat` | **No.** It is the site's own clock. The provider's time of arrival is the provider's word |
| The site sent nothing else | **No** |
| The owner received, saw or accepted it | **No** |

**After the site changed its key.** A retired key MUST NOT stay among the keys that sign, where every provider would still accept it. The site publishes its public half apart, under `agent_retired_keys_url` ([proposal 0004](0004-execution-receipts.md), section 6.1), for 30 days at least, so that a case can still be checked. Only a reader of old messages uses it. The provider does not ask for the site's keys because the owner opens a message: that would tell the site when it is read. Whether a key is still good is looked at when the proof is used in a case. A key that was stolen MUST be withdrawn at once and MUST NOT be listed there: a proof with it proves nothing from then on.

**Who signs, and who answers.** `iss` is who answers for the message: the site. The `kid` says which of its keys signed. A company that writes for the site and signs with a key of the site signs as the site, and the proof does not show that there was another. If a later version lets somebody sign under a name of their own, that proof will have another `typ`, so that nobody takes it for this one.

## 7. Security considerations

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

## 8. Compatibility, and what v0.2 would change

Nothing in v0.1 changes. If accepted, v0.2 would add the member of the provider metadata to v0.1, 4.2, the proof to 7.1, `-32602` for a wrong one to 7.4, and `agent-message+jwt` to 13. It would add `agent_message_proofs` to 5, make the proof REQUIRED for a move where both sides list it, and give `-32602` to another content under a `messageId` already seen, with or without a proof (section 5).

## 9. Conformance cases

Both kits are run against each other in `site-kit/test/message-proof.test.mjs`. The [schema](../drafts/v0.2/schemas/message-proof.schema.json) of the proof and [vectors](../drafts/v0.2/vectors/README.md) for cases 1, 3 to 6, 10 and 11 are checked in `npm test`.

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

## 10. Open questions

1. Is the canonical form worth its cost? The other way is a header that signs the bytes of the body, as `body_sha256` in v0.1, 8.3. Then the provider has to keep those bytes.
2. Should ordinary messages need the proof too in a later version?
3. Should the list of tools be signed as well? Today a site can say that it never offered an action that the owner approved.

[RFC 7493]: https://www.rfc-editor.org/rfc/rfc7493
[RFC 8785]: https://www.rfc-editor.org/rfc/rfc8785
