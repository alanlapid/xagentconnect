# Proposal 0014: delegated approvers

**Status:** proposal for v0.3, a draft for comments. Not part of v0.1, and not one of the modules that [proposal 0013](0013-version-0.2.md) lists for version 0.2: it is meant for version 0.3, and **works only on a connection made under 0.3** (section 4). Both starter kits implement it, off by default, by the same author. It has had no independent security or cryptographic review, and no legal review.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 12 January 2027. Comments: [issue 18](https://github.com/alanlapid/xagentconnect/issues/18).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 8.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); "0001, 7" is one of a proposal; a bare number is one of this text. Capitalised key words apply only to implementations that adopt this proposal. What it shares with [0016](0016-mandates.md) (version, sizes, canonical form, events, answers) works the same way in both.

## 1. The problem

In v0.1 only the owner of a connection approves an action (v0.1, 8.2). Many accounts are looked after by more than one person: a daughter moves her father's clinic appointments, a parent changes the other parent's pick-up time, an employee moves a delivery for the owner of a shop. Today they share a password, share a device, or wait.

Where a site has its own users and roles, nothing here is needed: each person connects their own agent to their own user. This is for one account at a site that more than one person looks after.

## 2. Summary

The owner lets **one other person** approve **listed actions** on **one connection**, until a date.

1. The owner signs a **delegation** with a passkey. It names the actions and holds the delegate's public key. The site is told at once, and lists it on the person's page.
2. The delegate asks for an action from their own account at the same provider, sees the exact call, and signs it with their own passkey.
3. The site checks **both signatures** before it runs anything.
4. The owner is told of every use. The owner, the delegate or the person at the site ends it with one step.

Nobody shares a password, a passkey or a session. Every use is approved by a person at the time.

## 3. Terms

| Term | Meaning |
|---|---|
| **Owner** | As in v0.1: the person whose connection it is |
| **Delegate** | Another person, with their own account at the same provider |
| **Delegation** | The statement of 5.1, signed by the owner. It never changes; a different one is a new delegation |
| **`s256`** | The delegation's identifier: the base64url (no padding) SHA-256 of its bytes |
| **Delegated call** | A `tools/call` that the delegate approved |

Times are whole seconds since 1970, and 1 KB is 1,024 bytes.

## 4. Negotiation

This relaxes v0.1, 8.2, rules 1, 5 and 7: somebody other than the owner approves, and the instruction is not the owner's. So it needs a connection of version 0.3, which is 0.2 and two modules, this one and 0016 ([0016](0016-mandates.md), 4, has the rules of that version). A delegation MUST NOT work on a connection of 0.1, of 0.2 or of a version that the implementation does not know. 0013, 4 applies.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_delegates_supported` | array of types; this proposal defines `"delegation-1"` |
| Client metadata | `agent_delegates` | array of the types that the site takes; absent means that it takes no delegated calls |

A site that lists `delegation-1` MUST also have all of this:

- `agent_approval_proof` `"required"` ([0001](0001-verifiable-owner-approval.md), 4), so that it has the owner's passkey key and no call runs on the call token alone;
- `agent_execution_receipts` with `"execution-1"` ([0004](0004-execution-receipts.md));
- `agent_events_url` ([0009](0009-doorbell.md), 3), with `urn:agent-handle:event:connection-revoked`, `urn:agent-handle:event:delegation-created` and `urn:agent-handle:event:delegation-ended` in `agent_events_accepted`. So the ID token has `agent_connection` ([0003](0003-revocation-acknowledgement.md), 4).

A provider that lists it MUST have the same three proposals on. If anything is missing, or the connection has no `agent_approval_key` or no `agent_connection`, the provider MUST NOT offer or use a delegation there. **A provider MUST NOT send a delegated call to a site that does not list `delegation-1`.**

**Sizes.** A site that lists `delegation-1` MUST take a body of up to 128 KB at `agent_events_url` and at its MCP address. That holds the largest objects of this text. It MAY answer `413` to a larger one without reading it, and then nothing ran.

## 5. The delegation

### 5.1 The statement

A JSON object in the **canonical form** of 0016, 6 ([RFC 8785], UTF-8), at most 32 KB: who gets it writes that form again, and one byte of difference refuses it. The other rules of 0016, 6 on the form, and its table of what is signed, hold too. Laid out for reading:

```json
{
  "type": "urn:agent-handle:delegation:1",
  "iss": "https://provider.example",
  "aud": "https://clinic.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject-of-the-owner",
  "connection": "the agent_connection of the ID token",
  "delegate": {
    "id": "d_7Qm1...",
    "cnf": { "type": "webauthn-1", "rp_id": "provider.example",
      "origin": "https://provider.example", "credential_id": "base64url",
      "jwk": { "kty": "EC", "crv": "P-256", "alg": "ES256", "x": "...", "y": "..." } }
  },
  "actions": [
    { "tool": { "name": "move_appointment", "description": "...", "inputSchema": {} },
      "sensitive_allowed": true }
  ],
  "summary": "Until 31 March 2027, ...",
  "iat": 1798794000,
  "exp": 1806530400,
  "nonce": "at least 128 random bits, base64url"
}
```

| Member | Rule |
|---|---|
| `iss`, `aud`, `sub`, `connection` | One provider, one site, one live grant (`connection` is that of 0003, 4). A reconnection needs a new delegation. `iss` and `aud` have at most 1,000 characters, `sub` and `connection` 1 to 255 |
| `delegate.id` | 22 to 64 of `[A-Za-z0-9_-]`, random, new for every delegation and never the same at two sites. No name, handle or address |
| `delegate.cnf` | The key that will sign the delegate's approvals, in the form of 0001, 4, with exactly these members. `rp_id` and `origin` are those of the owner's recorded key. **A credential of its own**: by RFC 7638 thumbprint it is not the owner's recorded key, a signing key of the provider or of the site, nor the key of another delegation or mandate that this side has on record |
| `actions` | 1 to 10, each with the **whole tool definition**, as in 0001, 6.1. No two have the same `tool.name`. No wildcard |
| `sensitive_allowed` | `true` only if the owner marked this action on the signing screen (5.3) |
| `iat`, `exp` | `exp` is after `iat`, by at most 7,776,000 (90 days). Each side also refuses an `iat` more than 30 s ahead of its own clock, which would stretch those days, and an `exp` that is past |
| `summary` | 1 to 1,000 characters, generated by code from the other members, for people. No decision reads it |
| `nonce` | 22 to 200 characters of base64url |

Every member is REQUIRED. A member not listed (outside `tool`, which is the site's), or a value outside these limits, is refused. A connection has at most **3** delegations that have not ended. Both sides count them.

### 5.2 The delegate's key

1. The owner names the delegate by handle, and the actions. The provider asks that account. It MUST NOT be the owner's own account.
2. The delegate accepts on the provider's screen, which shows the owner's handle, the site, the actions and what the owner will see. The delegate creates the new passkey there, which REQUIRES fresh user verification with an existing approval credential of the delegate that is under no recovery delay (v0.1, 8.2, rule 5).
3. The delegate's screen then shows a **code**: 8 characters from `ABCDEFGHJKMNPQRSTVWXYZ23456789`, chosen at random after the key was made, for this key and this delegation only. The provider does not show it to the owner. **The owner gets it from the delegate outside the provider**, in person or by telephone, and types it next to the delegate's handle.
4. The acceptance and its code last **24 hours**, which gives them time to talk. **Three wrong entries**, counted for the acceptance and not for the session, void it, and the delegate has to accept again. The provider says only that the code is wrong or void, and tells the delegate when it is void.
5. Only with the right code does the provider build the statement and open the signing screen (5.3).

The delegate accepting, the key and the code give no power. Only the owner's signature does.

### 5.3 Signing it

Creating a delegation is a sensitive decision (v0.1, 8.2). The provider MUST show, on a screen it serves and controls: the site's host, the delegate's handle, each action with the site's words marked as the site's, which actions may be sensitive, the end date, that the site will be told that another person can approve, and in plain words that **this person will be able to do these things without asking you**.

The owner signs with the proof key that the site recorded for this connection (0001, 5), user verification `required`, over

```
challenge = SHA-256( "xac-delegation-v1" || 0x00 || delegation_bytes )
```

The provider's server builds the statement **when the owner opens this screen**, with the code already typed. It is pending for that owner and session, single use, and refused 300 s after its `iat`, as in [0002](0002-standing-permissions.md), 5.3. The time the code took does not count. The provider MUST refuse the signature while a recovery delay runs for the account, and checks it as 0001, 7, points 7 to 9 describe, with this challenge.

Any change is a new delegation. There is no edit, extension or automatic renewal.

### 5.4 Telling the site

Once it is signed, the provider sends `urn:agent-handle:event:delegation-created` to `agent_events_url`: a Security Event Token as in 0003, 5, with this event:

```json
"events": {
  "urn:agent-handle:event:delegation-created": {
    "connection": "the agent_connection of the ID token",
    "delegation": {
      "statement": "base64url(delegation_bytes)",
      "authenticatorData": "base64url",
      "clientDataJSON": "base64url",
      "signature": "base64url(DER)"
    }
  }
}
```

**No delegated call exists before the site took it.** Until the `202` the delegation is `pending`, and the delegate is offered nothing.

**The site** checks the token as 0003, 5 says, for a live connection made under 0.3 with a recorded key. Then all of this:

1. the form (5.1), with `iat` and `exp` against its own clock;
2. the owner's assertion and the four members of this connection, as checks 5 and 6 of 7.2;
3. the delegate's key is one of its own, with the `rp_id` and `origin` of the owner's (5.1);
4. each `tool` equals the definition served now;
5. this `s256` has not ended here (8), **however often it is sent again**, and the person has not refused all delegations (8);
6. there are fewer than 3 others on this connection that have not ended, and room to keep an end for it (8).

It records the delegation, lists it on the account page (8) and answers `202` with no body. The same bytes again get `202` and change nothing. It answers `400` as in 0009, 4 to whatever fails, the same for every reason, and `503` if it cannot tell now. The site SHOULD tell the account holder by a channel of its own: a dishonest provider would not.

**The provider** repeats, gives up and orders its events as 0016, 6.4 says for a mandate: any other answer than `202`, or 24 hours without one, ends the delegation. An end of another delegation of this connection that waits for a valid answer goes first, and holds a `delegation-created` back for one hour after that end at most. Of older ends, at most 5 are asked about again with it. The screen of 5.3 says which ends the site has not confirmed.

## 6. Asking and approving

- The delegate's instruction is text the delegate entered on a provider surface, in a session the provider has authenticated as the delegate's. v0.1, 8.2, rule 7 applies to it in full. A delegated proposal originates **only** from such text: no module that lets a site or an agent originate a proposal ([0005](0005-agent-started-proposals.md), [0007](0007-site-playbook.md)) applies to it.
- **The provider records who originated each proposal, and only that person approves it.** The delegate cannot approve one of the owner, of an agent, of a site or of another delegate. The owner cannot approve one of the delegate: the owner asks for the action in their own words.
- The proposal is made on the **owner's** connection and offers **only** the actions of the delegation. A model that reads for this proposal MUST NOT see the owner's data, messages, history or other sites.
- The screen of v0.1, 8.2 is shown to the delegate, and says for whom they act.
- Every delegated approval needs fresh user verification, whether or not the action is sensitive.
- A proposal that is sensitive (v0.1, 8.2.1) is allowed only if the action has `sensitive_allowed`.
- **Never delegated**, whatever the statement says: moving money, granting or widening access, deleting an account or a connection, anything about the delegation itself, and delegating to a third person.
- **The delegate approves nothing but a `tools/call`**: no reply, standing permission, mandate, resuming of a mandate (0016) or other object that needs a person.
- No assistant, API, tool, message or link approves for the delegate (v0.1, 8.2, rule 5).
- **At the provider the first difference counts.** When a definition in `tools/list` is not the one of the delegation any more, that action is gone from it for good, also if the site puts the old definition back.

**Where the values come from.** A delegation may list actions that only read, for example a list of appointments. Their results are shown to the delegate, who may choose a value from them for a later proposal; a chosen value counts as data the delegate explicitly selected (v0.1, 8.2, rule 7) and is highlighted. Such an action discloses personal data, so it needs `sensitive_allowed`. Without one, the delegate types every value.

The delegate sees their own proposals, the arguments and the results of the calls they approved. They see nothing else of the owner, and nothing of another delegate: **each read and each write at the provider checks who acts and under which delegation.** A result may hold the owner's data, and the signing screen MUST say so.

## 7. The call

### 7.1 What the provider sends

The `tools/call` of v0.1, 8.3, with the owner's `sub` and these differences:

- The `typ` of the call token is **`agent-delegated-call+jwt`**. A site that does not know it answers `401`, and never takes the call for one that the owner approved. `tools/list` keeps `agent-call+jwt`.
- The token has the claim `act` of [RFC 8693], `{"sub": "<delegate.id>"}`, and no other member in it.
- `params._meta` has, beside the members of MCP:

```json
"_meta": {
  "com.xagentconnect/delegated-approval": {
    "type": "delegation-1",
    "delegation": {
      "statement": "base64url(delegation_bytes)",
      "authenticatorData": "base64url",
      "clientDataJSON": "base64url",
      "signature": "base64url(DER)"
    },
    "approval": {
      "statement": "base64url(approval_bytes)",
      "authenticatorData": "base64url",
      "clientDataJSON": "base64url",
      "signature": "base64url(DER)"
    }
  },
  "com.xagentconnect/receipt-request": "execution-1",
  "com.xagentconnect/nonce": "as in 0010, 5.2: the same in each repeat of this call"
}
```

The provider MUST send the `nonce`, and a site MUST NOT refuse a call without it (0010, 5.2). There is no other member in `delegated-approval`. `authenticatorData` and `clientDataJSON` have at most 1,024 bytes each, and each signature at most 80. A call carries **exactly one** kind of approval, and for such a call this one satisfies 0001, 7 in place of `approval-proof`.

**The approval** is the statement of 0001, 6.1, in canonical form and at most 32 KB, with `type` `urn:agent-handle:delegated-approval:1` and one more member, `delegation`: the `s256`.

```json
{
  "type": "urn:agent-handle:delegated-approval:1",
  "iss": "https://provider.example",
  "aud": "https://clinic.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject-of-the-owner",
  "approval_id": "b7c2...",
  "delegation": "the s256 of the delegation",
  "tool": { "name": "move_appointment", "description": "...", "inputSchema": {} },
  "arguments": { "appointment": "A-100", "to": "2027-01-12" },
  "iat": 1799083800,
  "exp": 1799084700,
  "nonce": "at least 128 random bits, base64url"
}
```

It has exactly these members. `approval_id` is new and has 1 to 200 characters; `arguments` have at most 8 KB; `nonce` is as in 5.1. The delegate signs it with the key of `delegate.cnf`, user verification `required`, over

```
challenge = SHA-256( "xac-delegated-approval-v1" || 0x00 || approval_bytes )
```

The prefix differs from 0001, so a delegate's signature can never pass as the owner's.

**Before it sends the call** the provider, in one atomic step, checks that the delegation and the connection are live, records the call, and **writes the notice for the owner** (7.3). It MUST NOT send or repeat the call after the `exp` of the approval or after the end of the delegation.

### 7.2 What the site checks

In this order:

| # | Check | If not |
|---|---|---|
| 1 | v0.1, 8.3, with that `typ`; the connection was made under 0.3 and has a recorded key and `agent_connection` | `401` |
| 2 | exactly one kind of evidence: `delegated-approval` and `act` with this `typ`, and no `approval-proof` or `mandate-use` (0016); and with any other `typ`, neither `act` nor `delegated-approval`. **This half holds with the module off too**, at a site that speaks 0.3. A call with none or with two is refused, and never falls back to another kind | `403` |
| 3 | **a record of this `approval_id`**, before anything that depends on the clock: the same approval bytes **and** the same delegation bytes get the stored answer, or `approval_in_progress`. Other bytes, or a record of a call of another `typ`, get `approval_conflict`. A record that an end left (8; 0003, 6) gives its answer to any call | `409` |
| 4 | the form of both statements and of `delegated-approval` (5.1, 7.1), and a `receipt-request` | `403` |
| 5 | the assertion of the delegation, as 0001, 7, points 7 to 9, with the challenge of 5.3 and the owner's key **recorded for this connection**, never one that came with the call | `403` |
| 6 | `iss`, `aud`, `sub` and `connection` of the delegation, and `iss`, `aud` and `sub` of the approval, are those of this connection; `rp_id` and `origin` of the delegate's key are those of the recorded key | `403` |
| 7 | the assertion of the approval, as 0001, 7, points 7 to 9, with the challenge of 7.1 and `delegate.cnf` | `403` |
| 8 | the approval: `delegation` is the `s256`, `approval_id` equals that of the token, `act.sub` is `delegate.id`, `tool.name` and `arguments` equal those of `params`, as parsed JSON | `403` |
| 9 | the dates of the approval (30 s skew at both ends), at most 900 s apart and, without skew, within those of the delegation; the `iat` of the delegation at most 30 s ahead | `403` |
| 10 | **a receipt can be signed**: the key is at hand now. If not, nothing runs and nothing is recorded | `503` |
| 11 | the delegation did not end here | `ended` |
| 12 | the site recorded this delegation when it was told of it (5.4). **A good signature is not enough**: the person must have been able to see it on their page | `403` |
| 13 | `tool` is one of `actions`, and equals both that definition and the one served now, as parsed JSON; the arguments pass the `inputSchema` | `not_covered` |
| 14 | its own rules, holds and authorization for this account. **A delegation gives no right that the owner does not have.** A tool that the site has marked as moving money, changing access or deleting the account is refused, whatever the delegation says | as below |
| 15 | in **one atomic step**: the connection is live and the delegation did not end; then create the record of v0.1, 8.3 | `ended` |

A connection that ends while its call is being checked gets `ended`, not `401`. No check is skipped because an earlier call passed it. A store that changes one record at a time does check 15 as 0016, 8.2 describes, without a unit.

**Two kinds of refusal**, as in 0016, 8.2. `403` has a JSON-RPC error whose `data.reason` is `delegation`, code `40303`, the same for every check; it is not recorded. The others are a final result, recorded for this `approval_id`, with a receipt that says `not_done`. A call that finds the record that an end left (check 3) gets a receipt only if it passes checks 4 to 9:

```json
{ "resultType": "complete", "isError": true,
  "content": [ { "type": "text", "text": "Nothing was done." } ],
  "_meta": { "com.xagentconnect/delegation-refused": "ended", "com.xagentconnect/receipt": "..." } }
```

| `delegation-refused` | Meaning |
|---|---|
| `ended` | the delegation ended here. The provider that gets it ends it too, and tells both people |
| `not_covered` | the tool is not in the delegation, its definition changed, or the arguments do not fit it |
| `needs_person` | the site wants the account holder for this: a tool marked as in check 14, or any reason of its own |

A hold or a refusal by a published rule is answered as in [0010](0010-field-rules-and-holds.md), 5.2; the site's own authorization answers as in v0.1.

A delegation replaces no confirmation of v0.1, 9: only the account holder, signed in at the site, confirms. The code of the site MUST be told what approved the call (`delegated-webauthn-1`, and not `webauthn-1`), and the site MUST NOT present it as approved by the account holder. It MAY show "approved by a person the holder authorized".

**While it runs.** The step that makes the action take effect MUST check that neither the connection nor the delegation ended meanwhile, as 0003, 6 asks for a connection.

### 7.3 Telling the owner

The provider MUST tell the owner of every delegated call, with the action, the arguments, who approved and the result, and keep it in the owner's record. **The notice exists before the call leaves** (7.1), so a crash cannot hide a call; the result is added when there is one.

## 8. Ending it

A delegation ends at `exp`; when the owner or the delegate ends it, in one step from any signed-in session, with no passkey; when the person ends it at the site; when the connection ends; when either signing credential is removed or either account is in recovery; and when either handle is given up. An ended delegation never comes back. No hold, full store or lost network stops anybody from ending one.

- **At the provider** it takes effect at once: after it commits, no delegated call or repeat is sent.
- **At the site.** The site MUST list every delegation that it recorded (5.4) on the account page and, once the person is signed in there, at `exit_url` if it has one (0010, 4), **also one that was never used**, and for 30 days after its end: the first 8 characters of its `s256`, the provider's host, that another person can approve, each action, the end date, the calls that arrived, and whether it ended. There is **one control to end each one**, and one to **refuse all**: it ends every delegation of this connection and refuses those that come later, until the person, signed in at the site, takes that back. This works even if the provider is down or dishonest, and an end is final.
- **The two ends do not mix.** `delegation-ended` never ends a connection, and the owner's own calls go on. `connection-revoked` ends the connection **and** every delegation and mandate of it, without a notice for each.

**Telling the site.** If a `delegation-created` may have reached the site, the provider sends an event when the delegation ends, and no `delegation-created` of it any more. It sends none for an end that the site knows: by `exp`, by an answer `ended`, or with the whole connection. It is a Security Event Token as in 0003, 5, with this event:

```json
"events": {
  "urn:agent-handle:event:delegation-ended": {
    "connection": "the agent_connection of the ID token",
    "delegation": "s256",
    "exp": 1806530400,
    "notice_id": "dn_81f0...",
    "approvals": ["the approval_ids of delegated calls that may have reached the site in the 24 hours before the end"]
  }
}
```

- `approvals` has at most 50, newest first, each once. `notice_id` is the same in every repeat. The event MUST NOT say why the delegation ended.
- The site checks it as 0003, 5 says, for a connection made under 0.3, and an `exp` at most 90 days and 30 s ahead. Anything else is `400`, as in 0009, 4.
- In one atomic step it records the end, **also for an `s256` that it does not know**, and keeps it until `exp` plus 24 hours. That end wins over a `delegation-created` that arrives later. Then it does 0003, 6, step 2, for each `approval_id` of the list, and the same for any other call of this delegation that has not finished. An `approval_id` without a record gets one that answers `ended`. If the event comes days after the end, the site answers from what it keeps until `exp` plus 30 days (9), and says `received`, never `stopped`, of what it cannot tell any more, as 0016, 9.3 says.
- The site keeps up to 100 ends for each connection of an `s256` that it never saw; the ends of recorded ones always have room, and so do those of one that it refused, as 0016, 9.3 says. When the 100 are taken it still answers, and takes no new delegation on that connection. An end that finds no room keeps new ones out until it would have lapsed, as 0016, 9.3 says for a mandate. What the owner tries meanwhile does not renew that wait.

**The answer** is `200` with `Content-Type: application/agent-delegation-ack+jwt`, never `202`. It is a JWT signed by the site as in 0003, 6, with that `typ` and these claims:

```json
{
  "iss": "https://clinic.example/.well-known/agent-client/client.json",
  "aud": "https://provider.example",
  "sub": "pairwise-subject-of-the-owner",
  "iat": 1800000001,
  "jti": "...",
  "connection": "as in the event",
  "delegation": "as in the event",
  "notice_id": "dn_81f0...",
  "notice": "the jti of the event answered",
  "status": "already_executed",
  "actions": [ { "approval_id": "...", "status": "already_executed" } ]
}
```

`status` and `actions` have the values, the meaning and the rules of 0003, 3 and 6, read for the delegation in place of the connection. The provider checks the answer, and tells the owner in the words of 0003, 7: "the site says". It repeats and stops as 0016, 9.3 says for a mandate: **without a valid answer, until the `exp` of the delegation**, and for 24 hours at least. If the connection ends before the site confirmed, `connection-revoked` is repeated until the last `exp`, as 0016, 9.3 says. That holds also when an account was erased, of the owner or of the delegate, and when the provider stopped offering this module.

**A limit.** Recovery, a removed credential or a given-up handle are known only to the provider. If its notice never arrives, the site accepts the delegation until `exp`, though an honest provider sends no more calls.

A call that committed before the end counts as executed. Ending does not undo it.

## 9. Receipts, and what they prove

The provider asks for a receipt of 0004 in every delegated call, and the site MUST give one for every result, also for a refusal of 7.2 that is a result. This adds to 0004 the evidence `delegated-webauthn-1`, which means that checks 1 to 9 and 12 of 7.2 passed (or 1 to 9, in a receipt for `ended`):

```json
"approved": {
  "evidence": "delegated-webauthn-1",
  "statement_sha256": "the SHA-256 of the approval bytes",
  "delegation_sha256": "the s256 of the delegation",
  "key_sha256": "the thumbprint of the owner's key that the site recorded"
}
```

All four are REQUIRED. The provider compares the last three with what it sent and recorded: another value fails check 5 of 0004, 5. A receipt that is missing or does not hold is shown to the owner. Both sides keep both statements and their assertions with the receipt until `exp` plus 30 days, or until an open case closes (0010, 8).

| Question | Can a third party check it? |
|---|---|
| The recorded key signed this delegation; the key it names signed exactly this call | **Yes**, from the signatures |
| The call was inside the delegation | **Yes** |
| The delegate's key is really the delegate's, or the owner understood what they signed | **No** |
| It ran after the delegation ended | **Partly**: the times are each side's word |
| Whether the delegate had the right, in law, to act for the owner | **No** |

As with 0001, a site MUST NOT describe a call as signed "by the user". "Signed with a passkey that the holder's passkey authorized" is accurate.

## 10. Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| Pressure, deceit or abuse of trust, so that someone signs a delegation, above all an older person | **Limited** | Listed actions, 90 days, notice of each use, one-step end. **A protocol cannot tell consent from pressure** |
| The delegate does something the owner does not want, within the list | **Limited** | Each use is reported. Irreversible actions need the owner's mark |
| The delegate's account or device is taken | **Limited** | A passkey per use; only listed actions |
| Somebody else accepts in place of the delegate | **Mostly** | The code comes from the delegate outside the provider; three tries, 24 hours. Not if the owner takes it from the wrong person |
| The owner's session is stolen | **Yes** for creating one | It needs the owner's passkey |
| Provider dishonest at connecting or at signing | **No** | It supplies the keys and draws the screens (0001, 3). It could put its own key as the delegate's |
| Provider compromised afterwards, inventing a signature | **Yes** | It cannot forge either one |
| Provider compromised afterwards, showing the delegate one call and having another listed action signed, or withholding an end and sending calls | **No** | It draws the delegate's screen (0001, 3). The person can still end it at the site |
| A delegate's signature used as the owner's, for another kind of object, or at another site or connection | **Yes** | Own type and prefix, `aud`, `connection`, `delegation` |
| A delegation that the person never saw at the site | **Mostly** | The site takes no call of one that it was not told of, and lists it at once. The person has to look, or be told |
| A site that does not know this proposal receives a delegated call | **Yes** | Never sent (4), and answered `401` (7.1) |

**Privacy.** The site learns that someone other than the holder can approve, when the delegation is made, and an identifier that holds no name. It learns nothing else about the delegate. The owner and the delegate learn each other's handle, which they already gave.

**Out of scope:** children, and people who cannot consent; anything that needs a legal power of representation.

## 11. Compatibility, and new names

Nothing in v0.1 or v0.2 changes. A side that does not implement this ignores the new members, and no delegation is offered.

New identifiers: `agent_delegates_supported`, `agent_delegates`; `delegation-1`, `delegated-webauthn-1`; `com.xagentconnect/delegated-approval`, `com.xagentconnect/delegation-refused`; `urn:agent-handle:delegation:1`, `urn:agent-handle:delegated-approval:1`, `urn:agent-handle:event:delegation-created`, `urn:agent-handle:event:delegation-ended`; `agent-delegated-call+jwt`, `agent-delegation-ack+jwt`; and the prefixes `xac-delegation-v1` and `xac-delegated-approval-v1`. It uses the claim `act` of RFC 8693, and version `0.3`, which 0016 describes.

The [schemas](../drafts/v0.3/schemas) check the shape of each object, and no more: this text prevails.

## 12. Test vectors

[`delegation-cases.json`](../drafts/v0.3/vectors/delegation-cases.json) has the cases marked **V**, with real signatures and no private key ([how to read it](../drafts/v0.3/README.md)). A small reader written from this text runs them in `npm test`, and so does the code of each kit. The others are about behaviour over time or between the two sides: each kit has tests of its own for its side, and [`examples/mandates`](../examples/mandates/README.md) plays both kits against each other. "Refused" means that nothing ran.

| # | | Case | Expected |
|---|---|---|---|
| 1 | V | A good delegated call | it runs |
| 2 | V | Delegation signed with another passkey, without the UV flag, or with the prefix of 0001 or 0016; one byte changed | `403` |
| 3 | V | Approval signed by a key that the delegation does not name, by the owner's, with the prefix of 0001, without the UV flag, or from another origin | `403` |
| 4 | V | `act.sub` differs; no `act`; an `approval-proof` or a `mandate-use` beside it; the `typ` of an approved call; `act` in an ordinary call; a connection of 0.2 | `403`; the last one `401` |
| 5 | V | A delegation with an unknown member, a key twice, 90 days and a second, eleven actions, the same tool twice, a private key, no `sensitive_allowed`; one that is not canonical | refused |
| 6 | V | A good delegation of another connection, site or person | `403` |
| 7 | V | Tool not listed; definition changed; an argument that the tool does not admit | `not_covered` |
| 8 | V | The approval ran out, is from the future, lasts 901 s, or goes past the delegation's `exp` | `403` |
| 9 | V | The arguments of the call are not those of the approval; the same signed approval under a new `approval_id`; an approval of another delegation | `403` |
| 10 | V | The same call again, also after the end; the same `approval_id` with other arguments or another delegation | the stored answer; `approval_conflict` |
| 11 | V | The delegation ended here; it was never told; its end arrived first | `ended`; `403`; `ended` |
| 12 | V | The site cannot sign a receipt now | `503`, and nothing ran |
| 13 | V | `delegation-created`: a good one; the same again; with an `iat` 31 s ahead; past its `exp`; for another connection; signed with another passkey; with a tool that the site does not serve so; with another `rp_id`; on a connection of 0.2 | `202`, `202`; the others `400` |
| 14 | V | `delegation-created` after its end or after the person refused all; as the fourth; without room for its end; with the owner's key, a site's key or the key of another delegation as the delegate's | `400` |
| 15 | V | A delegation and a call of the largest size | taken |
| 16 | | Delegated call to a site without `agent_delegates`, or on a connection of 0.1 | never sent |
| 17 | | Sensitive action without `sensitive_allowed`; an action that moves money with it | not proposed |
| 18 | | An end while a call commits; an end notice, then a call of the owner; `connection-revoked` with two delegations | `already_executed` in the answer; it runs; both end |
| 19 | | A proposal that the owner, a site, an agent or another delegate originated, offered to the delegate; one of the delegate offered to the owner | not shown, and refused if sent |
| 20 | | The delegate reads the owner's record or another delegate's; signs a reply, a permission or a mandate | refused |
| 21 | | A code wrong three times, after 24 hours, or of another acceptance; the right code after 20 minutes, signed within 300 s | void or refused; it is created |
| 22 | | The process stops just after the call left | the owner's notice is there |
| 23 | | A delegate with the owner's own account | cannot be created |
| 24 | | More than 100 ends of delegations that the site never knew; a site that never confirms an end | as cases 34, 35, 40, 42, 45 and 46 of 0016 |

## 13. Open questions

1. **Delegate at another provider.** Left out: the two providers would need a way to talk. It is the largest limit of this draft.
2. **Asking upwards** (the delegate asks, the owner approves) and **two signatures** are left out. Which first?
3. **Organizations.** When the person who signed leaves, what happens to the delegations they signed?
4. **Are 90 days, 10 actions and 3 delegations right?** They are cautious starting points, not measurements.

[RFC 8693]: https://www.rfc-editor.org/rfc/rfc8693
[RFC 8785]: https://www.rfc-editor.org/rfc/rfc8785
