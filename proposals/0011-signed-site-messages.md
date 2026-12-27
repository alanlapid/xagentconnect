# Proposal 0011: signed site messages

**Status:** proposal for v0.2, a draft for comments. Optional, and not part of v0.1. Text only: nothing implements it yet, and no example here comes from running code.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). The closing date and the issue are added when it is published.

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
| `SendMessage`, `params.message.metadata` | `agent_message_proof` | a compact JWS, at most 4 KB |

- **With a move.** On a connection made under version `0.2`, a site that sends an `agent_move` to a provider that lists `message-1` MUST add the proof, and that provider MUST refuse a move without a valid one (section 5).
- **Without a move** a site MAY add it, on a connection of either version. A provider that knows it checks it; one that does not ignores it (v0.1, 2.1).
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
  "content_sha256": "47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU"
}
```

| Claim | Value |
|---|---|
| `iss`, `aud`, `sub` | the `client_id`, the issuer of the provider, and the owner's identifier for this site (v0.1, 6.4) |
| `iat` | when it was signed. There is no `exp`: the proof is meant to be read later |
| `message_id` | the `messageId` of the message |
| `content_sha256` | base64url without padding of the SHA-256 of the **content** |

**The content** is a JSON object with the member `parts`, as in the message, and the member `agent_move`, as in its metadata, if there is one. It is written in the canonical form of [RFC 8785]. Elsewhere this project signs the bytes as they are sent (0001, 0004). That does not work here: the proof travels inside the request, and a provider stores a message as values and not as bytes. To keep the canonical form safe, a message with a proof MUST be I-JSON ([RFC 7493]): no duplicate keys, no lone surrogates, and integers within ±(2^53 - 1).

Nothing else of the message is covered. In particular, other members of `metadata` are not, and MUST NOT be shown as signed.

## 5. What the provider does

It checks, in this order: `typ`, `alg` and no `crit`; `iss`, `aud` and `sub` against the connection of the access token; `message_id`; `content_sha256` against the message it received; an `iat` at most 5 minutes old and at most 30 seconds ahead; and the signature, with the keys of the site under the rules of v0.1, 5.

- **If a move comes without a proof or with a wrong one**, the provider answers `-32602` and stores nothing. The site can work all of this out by itself, so the answer says nothing about the owner. It MUST be the same whatever the owner allows, and MUST come before any look at the owner's choices.
- **If an ordinary message comes with a wrong proof**, it is also `-32602`. A signature that does not hold is not the same as none.
- If the provider cannot fetch the site's keys, it answers `503` with `Retry-After` (v0.1, 2.3). It MUST NOT accept the message as if it had been checked.
- A repeated `messageId` is the same message (v0.1, 7.1). A repeat MAY bring a new proof with a new `iat`; its `content_sha256` MUST be that of the first. Another content under the same `messageId` is `-32602`.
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

A site SHOULD keep the public part of a retired key published for 30 days, marked with `"use": "sig"` and a `kid` that it no longer uses to sign, so that a case can still be checked. A key that was stolen MUST be withdrawn at once: a proof with it proves nothing from then on.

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

Nothing in v0.1 changes. If accepted, v0.2 would add the member of the provider metadata to v0.1, 4.2, the proof to 7.1, `-32602` for a wrong one to 7.4, and `agent-message+jwt` to 13. It would make the proof REQUIRED for a move where both sides speak it.

## 9. Conformance cases

None of them runs anywhere yet.

| # | Case | Expected |
|---|---|---|
| 1 | A move with a good proof, on 0.2 | accepted, `agent_move_state` `received` |
| 2 | A move without a proof, on 0.2, provider lists `message-1` | `-32602`, nothing stored; the same with the switch on and off |
| 3 | One changed character in `parts`; one changed value in `agent_move` | `-32602` |
| 4 | Another `aud`, `sub`, `iss` or `message_id` | `-32602` |
| 5 | Signed by a key that the site does not publish; by the provider's own key; `alg` `none`; with `crit` | `-32602` |
| 6 | `typ` of a client assertion, a receipt or a call token | `-32602`; and an `agent-message+jwt` is refused wherever those are expected |
| 7 | `iat` 6 minutes old, or 1 minute ahead | `-32602` |
| 8 | The same message again with a new proof | the same Task |
| 9 | The same `messageId` with other content and a good proof of it | `-32602`; the first message stays as it was |
| 10 | The same content with its keys in another order and other spaces | accepted: the canonical form is the same |
| 11 | A duplicate key, a lone surrogate, an integer of 2^53 | `-32602` |
| 12 | The site's keys out of reach | `503` with `Retry-After`; nothing stored |
| 13 | A move with a good proof on a connection of 0.1 | an ordinary message, with the ordinary answer: the proof does not turn anything on |
| 14 | The key was withdrawn as stolen after the message | the message stays; its proof is shown as not usable |

## 10. Open questions

1. Is the canonical form worth its cost? The other way is a header that signs the bytes of the body, as `body_sha256` in v0.1, 8.3. Then the provider has to keep those bytes.
2. Should ordinary messages need the proof too in a later version?
3. Should the list of tools be signed as well? Today a site can say that it never offered an action that the owner approved.

[RFC 7493]: https://www.rfc-editor.org/rfc/rfc7493
[RFC 8785]: https://www.rfc-editor.org/rfc/rfc8785
