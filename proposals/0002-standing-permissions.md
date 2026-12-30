# Proposal 0002: standing permissions

**Status:** proposal for v0.2, open for comments. Optional, and not part of v0.1. Nothing here permits an automatic reply under v0.1. **It works only on a connection made under version 0.2** (v0.1, 2.1); a person who connected before has to connect that site again.

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 9 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 9 January 2027. Discussion and decision: [issue 5](https://github.com/alanlapid/xagentconnect/issues/5).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 7.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

In v0.1 every reply waits for the owner's tap (v0.1, 7.2). That is the right default. It also means that a shop asking at 3 a.m. for the opening hours, which its owner has answered twenty times, waits until morning, and that the owner spends attention on taps that carry no decision.

Section 14 of v0.1 names the way out: rules the owner signs with a passkey, that risk signals override, and that need a passkey again to widen. This proposal specifies the smallest useful form of it.

Rules are not safer by themselves. In [one experiment with 113 people](https://arxiv.org/abs/2608.27443), rules over four broad categories blocked less overreach than approving each action. Almost all the excess that got through under rules (133 of 148 actions) had been approved by the participants themselves when asked in the moment, because most rules said "ask". We take that as a warning about broad rules. This proposal does not offer "always allow". It offers a permission small enough to read in full before signing it.

## 2. Summary

A **standing permission** lets a provider send, without a new tap, one of up to three answers **the owner wrote**, to **one site**, for at most **7 days**, within quotas, and only during a **run** of at most 8 hours that the owner started.

- The owner's passkey signs a challenge that contains the hash of the whole permission.
- Code decides each reply. A model may sort the site's message into a closed list of topics; it never decides that a reply goes out.
- Any risk signal, any doubt and any failure hold the message for the owner, as in v0.1.
- Another permission system can be asked, and can only say no.
- The site is told that a reply was automatic, and that a permission has ended.

**Not covered, always:** actions. `tools/call` keeps needing the owner's approval of that exact call (v0.1, 8.2). Section 13 lists what may come later.

## 3. Terms

| Term | Meaning |
|---|---|
| **Standing permission** | A statement (5.1) signed by the owner for one connection. It never changes; a different one is a new permission. |
| **`s256`** | The permission's identifier: the base64url (no padding) SHA-256 of the statement bytes. |
| **Run** | A period, started by the owner, in which the permission can be used. |
| **Standing reply** | A reply sent under a standing permission. |
| **Hold** | Leave the message in the owner's inbox to be handled as v0.1 says. The site is told nothing. |

Names follow neighbouring work where the meaning is the same: `approver`, `approved_at`, `reference` (one per approval) and `summary` from the [Operations extension of the Personal Agent Protocol](https://personalagentprotocol.org/docs/extensions/operations) (PAP), and `s256` and the states `active` and `terminated` with a `termination_reason` from missions in [AAuth](https://openid.github.io/aauth-protocol/main.html). The wire formats are not theirs, and neither protocol is needed to implement this one.

## 4. Negotiation

All members are new and optional. The connection MUST have been made under version `0.2`. On a connection made under `0.1` a provider MUST NOT offer, use or announce to the site any standing permission, also if one was signed for an earlier connection.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_standing_replies_supported` | `true` if owners can create standing permissions |
| Client metadata | `agent_standing_replies` | `"accepted"`; absent means the site does not take standing replies |
| Client metadata | `agent_events_url` | optional: where the site receives the notice of 8.2. Same origin as `client_id`, no query or fragment. It is the one address for events, shared with 0003 and 0009 ([0009, section 3](0009-doorbell.md)). Without `agent_events_accepted` it takes this notice only; with it, this notice only if it is listed |

A provider MUST NOT offer or use a standing permission for a site whose current metadata lacks `"accepted"`. The site does not request a permission and is not told that one exists until it receives a standing reply.

## 5. The permission

### 5.1 The statement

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

### 5.2 Answers

- Each answer MUST be text the owner entered as v0.1, 8.2 rule 7 describes. Text composed or supplied by a model or a third-party client is not accepted in this version.
- An answer is sent exactly as signed. It has no variables, no placeholders and nothing added from the site's message.
- **No personal data.** An answer MUST NOT contain personal data of the owner or anyone else: for example a name, an address, contact details, whereabouts, a personal schedule or anything about health. The intended content is a fact about a business or service offered to the public, such as its opening hours.
- An answer MUST NOT concern money, credentials or codes, security or access, nor commit the owner to anything or cause something irreversible.
- These are the replies for which v0.1, 7.2 requires fresh user verification each time. A standing permission is **no exception to that rule**: what needs it cannot be a standing answer. As there, the provider decides in its own server-side code and MUST refuse the answer when unsure. Code cannot recognise every such text, so the screen MUST state the rule and the owner confirms it by signing.

### 5.3 Creating it

Creating a permission is a sensitive decision. The provider MUST show, on a screen it serves and controls, under the display rules of v0.1, 7.2 and 8.2: the site's `client_id` host, the full text of every answer with its topic, the expiry, the length of a run, every quota, and in plain words that these answers will be sent **without asking again**.

The owner then signs with an approval credential that v0.1, 8.2 rule 5 lets them use for granting access, so not one still under a recovery delay:

```
challenge = SHA-256( "xac-standing-permission-v1" || 0x00 || statement_bytes )
```

This is the construction of [proposal 0001](0001-verifiable-owner-approval.md), 6.2, with its own prefix, so a signature made for one can never serve for the other. User verification is `required`. A recent sign-in, or a passkey used for anything else, does not count.

**Fresh and single use.** The provider's server builds the statement, with a new random `nonce` and its own clock as `iat`, and keeps it as pending for that owner and session. It MUST refuse the signature if the statement is not one it has pending, byte for byte, or if more than 300 s have passed since `iat`. It MUST use up the `nonce` in the same atomic step that stores the permission, whether or not that permission is later revoked. A signature can therefore create one permission, once, and cannot bring back a revoked one.

The provider MUST check the assertion as 0001, section 7, points 7 to 9 describe, with its own RP ID and origin and the credential registered to that account. It MUST store the exact statement bytes, `authenticatorData`, `clientDataJSON`, the signature and the credential's identifier and public key.

### 5.4 Changing it

- **Any change is a new permission** with a new signature. There is no edit, no extension and no renewal without the passkey. This avoids defining "narrower than" for this version: RFC 9396 (6.1) defines no general comparison.
- **Less needs no passkey.** The owner can end a run or revoke the permission with one tap in any signed-in session.
- No API, model, tool, message, link, assistant or site can create a permission or start a run. An interface MAY let the owner's own software end a run or revoke.
- **No delegation.** The permission is used by the provider that holds it. It is not a token, MUST NOT be handed to another party and gives no other agent the right to send. A statement cannot express delegation, because a member not listed is refused.

## 6. Runs

A permission outside a run sends nothing.

- The owner starts each run with one tap in an authenticated session at the provider, under the protections of v0.1, 8.2 rule 5 against replay and other channels. The first MAY start with the signature itself, if the screen says so.
- A permission has at most one run at a time. The run ends after `run_max_seconds`, at `exp`, when the owner ends it, or when the permission terminates. It does not restart by itself.
- Only messages received during the run can get a standing reply, so starting one does not answer a backlog.
- The provider MUST end the run if the site's `client_name`, `redirect_uris` or signing keys change, and when 3 messages of the run have been held for a risk signal.
- When a run ends, the provider MUST make available to the owner a list of what was sent and what was held, and why.

## 7. The decision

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

### 7.1 An external permission system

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

## 8. What the site sees

### 8.1 The reply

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

### 8.2 Learning that a permission ended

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

## 9. What the passkey proves, and what it does not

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

## 10. Security considerations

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

## 11. Compatibility, and what v0.2 would change

Nothing in v0.1 changes, and a v0.1 connection never carries a standing reply. If accepted, v0.2 would:

| v0.1 | Change in v0.2 |
|---|---|
| 1, out of scope | "automatic replies" gains "except under a standing permission"; "standing approval of actions" stays out |
| 4.2, 5 | the members of section 4 |
| 7.2, "without the owner's tap on that reply" | one exception, for standing replies under this text. The rule on fresh user verification stays without exception (5.2) |
| 6.5, "does not notify the site" | the status and notice of 8.2 |
| 12, 13 | the cases of section 12, and the new identifiers |

8.2 and 8.3 of v0.1 (actions) do not change. Supporting this is optional for both sides: a provider or site without it keeps the behaviour of v0.1.

New identifiers: `agent_standing_replies_supported`, `agent_standing_replies`, `agent_events_url`, `agent_approval`, `agent_standing_permission` and three URNs. The `agent-handle` namespace is unregistered, as v0.1, section 13 says.

## 12. Conformance cases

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

## 13. Out of scope, for later proposals

Each needs experience with replies first.

- **Actions.** At least: the tool's name and the hash of its whole definition, closed argument values, a new `approval_id` per execution, `approver` `"agent"` on the call so that the site can refuse it, and reversible actions only. The site's own confirmation (v0.1, section 9) would stay.
- **Answers built from data**, such as free or busy times or an order status, with a limit on the age of the data. A personal schedule is personal data, so this needs its own answer to v0.1, 7.2.
- **Drafts by a model** as the source of an answer, with disclosure.
- **Several sites or longer periods**, and runs started by a schedule.
- **Sub-delegation**, one level, always a subset, with quota taken from the parent and revocation that cascades. This is where a permission would be bound to a second party's key ([RFC 7800], [RFC 9449]).
- **A permission the site can verify**, with the key of proposal 0001.

## 14. Related standards

Corrections are welcome, with the section of the standard they refer to. Drafts are described as read on 25 December 2026.

| Standard | Use here | Why it is not enough by itself |
|---|---|---|
| [RFC 9396], Rich Authorization Requests | The shape of the permission, and refusing unknown fields | Leaves each type to define its meaning, and does not cover a user signature |
| [WebAuthn Level 3](https://www.w3.org/TR/webauthn-3/) | The owner's signature | Signs a challenge; does not show what it stands for |
| [RFC 8417] and [RFC 8935], Security Event Tokens | The notice of 8.2 | Carry the notice. `202` confirms delivery |
| [AuthZEN Authorization API 1.0] | The question to an external system. Final, January 2026 | Transport for a decision; who prevails is defined here |
| [PAP Operations](https://personalagentprotocol.org/docs/extensions/operations) | Names and the `user` / `agent` distinction | For approvals an agent sends to a company, often on the user's instruction. It leaves open how that instruction is recorded. Signed approvals, and mandates built on them, are on [its roadmap](https://personalagentprotocol.org/docs/introduction#signed-approvals) |
| [AAuth](https://openid.github.io/aauth-protocol/main.html) missions (OpenID Foundation working group draft) | A hash over the exact bytes as identifier; states and reasons | A mission is prose that the person server interprets; here every limit is a closed value that code checks. A mapping between the two is worth writing |
| [Mission-Bound Authorization](https://datatracker.ietf.org/doc/draft-mcguinness-oauth-mission/) and [bounded work](https://datatracker.ietf.org/doc/draft-liu-mcguinness-oauth-bounded-work/) (individual Internet-Drafts) | Same goal: authority tied to a bounded task that can be ended | For tokens an authorization server issues to a client. No token is issued here. The natural reference if actions follow |
| [Token Status List](https://datatracker.ietf.org/doc/draft-ietf-oauth-status-list/) (in the RFC Editor queue) | Not used | Fits credentials shown to many parties. Here the only reader already polls the task |
| [AP2](https://ap2-protocol.org/ap2/specification/) v0.2 | Precedent for a mandate with constraints that is used while the user is away | For payments, which stay out of scope |

## 15. Alternatives considered

1. **Keep a tap for every reply.** It stays the default, and is right for anything that needs judgement.
2. **Let a model decide whether a reply fits a rule in plain words.** More flexible, but the site writes part of what that model reads. Rejected.
3. **Count a recent passkey sign-in as the signature.** Simpler, but it does not show which rule was accepted. Rejected.
4. **Let the site publish answers to common questions itself.** Better whenever the site can. It does not help with what only the owner knows.
5. **Give the permission to the site or to an orchestrator as a token.** It would need key binding, introspection and wider revocation, for no gain while only the provider sends. Deferred with sub-delegation.

## 16. Open questions

1. Are the maximums right (7 days, 8 hours, 5 per hour, 3 answers)? They are cautious starting points, not measured results.
2. Should software be able to start a run on a schedule the owner signed, or is a tap for each run worth its cost?
3. Should topics have a shared minimum list, so that sites can know what may be answered, or does that invite probing?
4. Should the site see the permission's `expires_at` before it ends, or only the status?
5. Is pull enough, so that this notice can wait? The address for push is settled: one for every event ([0009, section 3](0009-doorbell.md)).
6. Should `agent_approval` be REQUIRED on every reply in v0.2, so that its absence means nothing?
7. Does a run make owners more careful or just add a tap? This needs a test with real users before any claim that it is safer.
8. Test vectors, a run in the provider kit and a second implementation are needed before this enters a version of the specification.

[RFC 7800]: https://www.rfc-editor.org/rfc/rfc7800
[RFC 8417]: https://www.rfc-editor.org/rfc/rfc8417
[RFC 8935]: https://www.rfc-editor.org/rfc/rfc8935
[RFC 9396]: https://www.rfc-editor.org/rfc/rfc9396.html
[RFC 9449]: https://www.rfc-editor.org/rfc/rfc9449
[AuthZEN Authorization API 1.0]: https://openid.net/specs/authorization-api-1_0.html
