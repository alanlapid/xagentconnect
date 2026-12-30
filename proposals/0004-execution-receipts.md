# Proposal 0004: execution receipts

**Status:** proposal for v0.2, open for comments. Optional, and not part of v0.1. A first implementation of both sides is in this repository, off by default (section 9).

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 9 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 9 January 2027. Discussion and decision: [issue 7](https://github.com/alanlapid/xagentconnect/issues/7).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 8.3" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

After an action, the provider has a record of what the owner approved, and the site has a record of what it ran. Nothing ties the two together. If an invoice went to the wrong person, neither side can show the other what happened, and the answer of the call is free text that nobody signed.

The recipient is the part that gets lost. In [a replay of 1,409 archived sends](https://arxiv.org/abs/2612.27678), the redacted logs of 94 of the 163 wrong ones could not be told apart from those of the right ones.

## 2. Summary

The site signs a **receipt** for each call it finishes. It holds the `approval_id` of the call and four statements: what was **asked**, what **approval evidence** the site checked, what it **executed**, and who the **actual recipients** were. The provider checks it against its own record and shows the owner any difference.

Together with [proposal 0001](0001-verifiable-owner-approval.md) each side then holds something the other one signed: the site a statement signed with the owner's passkey for this connection, the owner a statement signed by the site. Each works without the other.

## 3. Negotiation

All members are new and optional.

| Where | Member | Meaning |
|---|---|---|
| Client metadata | `agent_execution_receipts` | array of receipt types the site gives; this proposal defines `"execution-1"` |
| Provider metadata | `agent_execution_receipts_supported` | array of types the provider checks |
| `params._meta` of `tools/call` | `com.xagentconnect/receipt-request` | `"execution-1"`: the provider asks for one |

A site MUST NOT send a receipt that was not asked for. If the site's metadata lists the type and a final answer comes without one, the provider SHOULD tell the owner.

## 4. The receipt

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

## 5. What the provider checks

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

## 6. The record

A provider that keeps receipts SHOULD let the owner download both halves: what was asked, the statement and signature of 0001 with the public key, the receipt, and **the site's public key as it was when checked**, because the site may retire it.

A third party, such as a support desk or a mediator, gets the same file. It **MUST NOT** take the site's key from it: a key that comes with the file proves nothing, because anyone can make both. It fetches the keys from the site. If the site no longer publishes the key, neither among those that sign nor as a retired one (section 6.1), the receipt is unconfirmed. It says that what ran is what the owner signed only if the receipt has `webauthn-1` and the SHA-256 of that very statement: any other signature in the file may have been made afterwards. The key of the passkey reached the site from the provider, so none of this shows that the key is the owner's. Only what a signature covers is evidence; the other members of the file are whatever its holder wrote. The dates in a receipt are what the site wrote: a reader shows them as the site's own clock, and says so if one lies in the future or before the owner's signature. `provider-kit/bin/claim.mjs` is a prototype of such a reader.

### 6.1 Keys that no longer sign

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

- The address follows the rules of `agent_events_url` ([proposal 0009](0009-doorbell.md), section 2). The document is `application/json`, at most 64 KB and 50 keys. `client_id` is that of the site. `from` and `until` are times in seconds: when the key signed.
- **Only who reads a record uses it**, to check something that was signed in the past: a receipt here, a message of [proposal 0011](0011-signed-site-messages.md), a notice of [proposal 0010](0010-field-rules-and-holds.md). A provider MUST NOT accept anything new because of it: not an assertion, a receipt of a call it is making, an acknowledgement or a message.
- Such a signature counts if its own `iat` is between `from` and `until`. The reader says that the key is retired, and that the site is the source of those times.
- **A key that was stolen, or may have been, MUST NOT be in it.** Whoever has it can write any `iat`. What it signed can no longer be confirmed.
- A site SHOULD keep a key there for as long as it keeps what the key signed.
- A provider can list its own retired keys in the same way, so that an old call can be checked: [proposal 0010](0010-field-rules-and-holds.md), section 8.1.

## 7. What it proves, and what it does not

A receipt that passes proves that the holder of the site's key made these statements about this call. It does **not** prove:

- that they are true. A dishonest or faulty site can sign anything;
- that the owner saw or understood what was approved. Neither the receipt nor the passkey shows that;
- when the action happened, beyond the site's word;
- anything in a legal sense.

What it gives is a statement the site cannot later disown while its key stays published, with the same `approval_id` on both sides.

**Privacy.** A receipt repeats personal data that the call already held, and can add an address the site looked up, which may be a third person's. The site SHOULD name only recipients the owner would see anyway in the site's own account. Both sides set a retention period, and a receipt is evidence for as long as it is kept.

## 8. Compatibility, and what v0.2 would change

Nothing in v0.1 changes. A side that does not know the `_meta` members ignores them. If accepted, v0.2 would add the members of section 3, the result member to 8.4, and answer question 5 of v0.1, 14. New identifiers: `agent_execution_receipts`, `agent_execution_receipts_supported`, `com.xagentconnect/receipt-request`, `com.xagentconnect/receipt`, `agent-receipt+jwt` and `agent_retired_keys_url`.

## 9. Conformance cases

These run in `npm test`, all but a part of case 8 (no test looks at a site that gives receipts and is not asked), between the starter kit (`experimental.receipts`) and the site reference in [drafts/v0.2](../drafts/v0.2/README.md) or, from case 9, the website starter kit, all by the same author. Cases 2 to 5 are also [plain files](../drafts/v0.2/vectors/README.md). Brennan Zambo wrote [a second checker for them](https://gist.github.com/zambodotdev/40b5a330d522350053e6641eb35a4070) in Python and reports the expected result in all 14 rows (28 December 2026). An independent second implementation of the rest, the site and the behaviour over time, is still needed.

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

## 10. Alternatives considered

1. **Sign the HTTP answer** ([RFC 9421](https://www.rfc-editor.org/rfc/rfc9421)). It covers all bytes, but it says nothing about recipients or evidence, and has to be kept with the whole answer.
2. **A hash of the arguments and recipients instead of the values.** Better for privacy, and useless to an owner who asks "who got it?". The provider already has the arguments.
3. **A public log of receipts.** It would show third parties when people act. Not needed between two parties that both hold a copy.

## 11. Open questions

1. A receipt with `awaiting_confirmation` stays as it is after the person confirms. Should the site be able to send a second one?
2. Should it cover the text of the result?
3. Should `kind` have a shared list of values?
4. Should a site that offers actions with a recipient be required to give receipts?
