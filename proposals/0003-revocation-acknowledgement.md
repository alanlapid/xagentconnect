# Proposal 0003: revocation with acknowledgement

**Status:** proposal for v0.2, open for comments. Optional, and not part of v0.1. It relaxes no rule of v0.1, so it works on connections made under 0.1 and under 0.2. A first implementation of both sides is in this repository, off by default (section 11).

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 9 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number. One paragraph here is not in it, because it is only about a later version: “A longer time for some connections” (section 7).

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 9 January 2027. Changed on 29 December 2026, while open for comments: a site that may have deleted a record answers `received` (sections 3 and 6), and a later proposal may ask for a longer time to repeat (section 7). Discussion and decision: [issue 6](https://github.com/alanlapid/xagentconnect/issues/6).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 6.5" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

In v0.1 a revocation takes effect at once **at the provider**: tokens, proposals and calls stop (v0.1, 6.5). The site is not told. It finds out at its next request, and until then it may go on with work it had already accepted, such as a queued job, a scheduled message or an action that waits for a confirmation. The owner has no way to see which.

Telling the site is not enough either. [One study of agent gateways](https://arxiv.org/abs/2610.15991) found calls still admitted after a revocation had been delivered and stored, and concludes that success of the transport is not a sign that the revocation is complete. So the answer has to say what stopped, and "I got your message" has to be a different answer.

## 2. Summary

- When an owner ends a connection, the provider sends the site a **signed notice** that names the connection and the actions it wants to know about.
- The site ends the connection, stops what it still can, and answers with a **signed acknowledgement**: `received`, `stopped` or `already_executed`, for the connection and for each action.
- The provider repeats the notice until the answer is final or a day has passed, and shows the owner the state of each ended connection, including "the site did not confirm".

The provider's own revocation never waits for any of this.

## 3. Terms

| State | For one action | For the connection |
|---|---|---|
| `received` | The site has the notice. It cannot say how this action ends: not yet, or not any more, because its record may have been deleted | The site has the notice, and something is still running or unsettled |
| `stopped` | It has not taken effect, and it will not | Nothing from this connection is running or will start, and none of the actions asked about had taken effect |
| `already_executed` | It had taken effect before the site could stop it | Nothing is running or will start, and at least one of the actions asked about had taken effect |

`stopped` and `already_executed` are final. `received` is not. An action that waits for the person's confirmation at the site (v0.1, 9) has not taken effect.

## 4. Negotiation

All members are new and optional.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_revocation_notices_supported` | `true` if the provider sends notices |
| Client metadata | `agent_revocation_url` | where the site receives them. Same origin as `client_id`, `https`, no query or fragment. The client MUST have a signing key (v0.1, 5) |
| Client metadata | `agent_events_url`, with `urn:agent-handle:event:connection-revoked` in `agent_events_accepted` | the same, at the one address for events that 0002 and 0009 share ([0009, section 3](0009-doorbell.md)). It goes before `agent_revocation_url`, which stays valid. New sites SHOULD use this one |
| ID token of the code exchange | `agent_connection` | an opaque identifier of this grant |

- A provider that supports this MUST include `agent_connection` when the site publishes an address for this notice. It MUST be new for every grant, unguessable, and different at every site. The site stores it with the connection. It MUST NOT take it from the answer to a refresh.
- The identifier is needed because (`iss`, `sub`) stays the same when a person connects again (v0.1, 6.4). Without it, a notice that arrives late would end the new connection.
- A provider MUST treat an address that breaks the rules above as absent. It is not a reason to refuse the site.
- A connection made without `agent_connection` gets no notice. The provider SHOULD tell the owner that this site cannot confirm.

## 5. The notice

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

## 6. What the site does and answers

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

**Why not `202`.** RFC 8935 answers a delivered event with `202` and an empty body, which confirms that the event was received. That is exactly the answer the owner should not mistake for "stopped". So this endpoint uses the token format of RFC 8417 and the errors of RFC 8935, and its own success answer. The other events at the same address, those of [0002](0002-standing-permissions.md) and [0009](0009-doorbell.md), keep plain RFC 8935 delivery. The event in the token says which answer is due.

## 7. What the provider does with the answer

It checks `typ`, the signature with a current key of the site (v0.1, 5), `iss`, `aud`, `sub`, `connection`, `revocation_id`, that `notice` is the `jti` it has just sent, an `iat` within 60 s, and the rules for `actions` and `status`. **Anything else counts as no answer**: another status code, `202`, an empty body, a bad signature, an answer to an earlier notice.

It repeats the notice after no answer or `received`, first after at least 1 second, then doubling each wait up to one hour and honouring a longer `Retry-After`, and stops at a final answer or 24 hours after the end. If the site's metadata cannot be read when the connection ends, the provider does not take that for a site without an address: it looks again at the same pace, within the same 24 hours.

**A longer time for some connections.** A proposal under which something at the site would go on showing as on after those 24 hours MAY ask the provider to go on repeating until that would have ended by itself, as [0016](0016-mandates.md), 9.3 does for mandates and delegated approvers. After the first 24 hours it repeats at least once a day and every hour at most, `approvals` is empty (section 5: the site may have deleted those records), and the owner reads that the site did not confirm and until when it is asked. If the site then answers, the owner also reads that it was not asked about single actions.

**What the owner sees.** For each ended connection, for at least 30 days: when it ended and one of these.

| State | Accurate words |
|---|---|
| no valid answer yet | "Ended here. The site is being told" |
| `received` | "Ended here. The site has the notice, and has not said that everything stopped" |
| `stopped` | "Ended here. The site says that it stopped", and that none of the actions asked about had run |
| `already_executed` | the same, with the actions that had run |
| 24 hours without a valid answer | "Ended here. The site did not confirm", and that it may go on with what it had begun |
| the site does not support this | "Ended here. This site cannot confirm" |

If `approvals` could not hold every action of the last 24 hours, the provider MUST say that it asked about the latest ones only. A provider MUST say "the site says", and MUST NOT present an acknowledgement as proof that something stopped. If the site signed a receipt ([proposal 0004](0004-execution-receipts.md)) for an action that it now calls `stopped`, the provider SHOULD show both.

## 8. What it proves, and what it does not

A valid acknowledgement proves that the holder of the site's key made this statement, about this connection, after this notice. It does **not** prove that the statement is true, that the site kept no copy of anything, or that an effect was undone. `already_executed` is not an offer to undo: that stays between the person and the site. Erasing personal data is a separate request (v0.1, 11).

## 9. Security considerations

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

**Privacy.** The site learns that a connection ended, at once instead of at its next request, and not why. It gets no identifier it did not have. If the owner's account is erased, the provider MAY still deliver the notice for up to 24 hours, or until the later date of section 7 if something at the site would go on showing as on, and then deletes it. For that it keeps only what it takes to send it: the site, `sub`, `connection`, the identifier of the notice and the times.

## 10. Compatibility, and what v0.2 would change

Nothing in v0.1 changes. A side that does not implement this ignores the new members. If accepted, v0.2 would change v0.1, 6.5 ("does not notify the site"), add the members of section 4 to 4.2 and 5, the claim to 6.4, and to section 13: `agent_revocation_notices_supported`, `agent_revocation_url`, `agent_connection`, `urn:agent-handle:event:connection-revoked` and `agent-revocation-ack+jwt`.

## 11. Conformance cases

All of these run in `npm test`, between the starter kit (`experimental.revocationNotices`) and the site reference in [drafts/v0.2](../drafts/v0.2/README.md), both by the same author. An independent second implementation is still needed.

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

## 12. Related standards

Corrections are welcome, with the section of the standard they refer to.

| Standard | Use here | Why it is not enough by itself |
|---|---|---|
| [RFC 7009] | The site ends a grant | From client to authorization server only |
| [RFC 8417], [RFC 8935] | Token format and errors of the notice | `202` confirms that the event was received |
| [CAEP](https://openid.net/specs/openid-caep-1_0.html) (OpenID Shared Signals) | Same idea, a stream of session events | Built for streams between organizations that set them up first. It has no answer that says what stopped |
| [OpenID Connect Back-Channel Logout](https://openid.net/specs/openid-connect-backchannel-1_0.html) | Closest shape: a signed token sent to the client | Ends sessions, not work, and its answer is a status code |

## 13. Open questions

1. Is a day the right limit? A longer one needs sites to keep their records longer.
2. Should the owner be able to ask again after the day has passed?
3. Should `approvals` also be allowed to be empty on purpose, to ask only about the connection?
4. (Answered: one address serves this and the events of 0002 and 0009, with two kinds of success answer. The address of this proposal stays valid. See [0009, section 3](0009-doorbell.md).)
5. Should a provider say in public, or in the directory, which sites never confirm?

[RFC 7009]: https://www.rfc-editor.org/rfc/rfc7009
[RFC 8417]: https://www.rfc-editor.org/rfc/rfc8417
[RFC 8935]: https://www.rfc-editor.org/rfc/rfc8935
