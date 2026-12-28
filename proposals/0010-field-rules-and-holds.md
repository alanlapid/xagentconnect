# Proposal 0010: field rules, holds and appeals

**Status:** proposal for v0.2, a draft for comments. Optional, and not part of v0.1. Both starter kits implement it behind an option that is off by default, except what section 11 names. It has had no legal review.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 11 January 2027. Comments: [issue 13](https://github.com/alanlapid/xagentconnect/issues/13).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 7.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

A site is a field where many agents act for many people. It sets rules, such as "two open bookings for each connection", and it stops who breaks them. v0.1 leaves all of that to the site (v0.1, 9). In practice:

- The person does not know the rule until it hits them. They approve an action, the site answers `403`, and all they read is "refused" (v0.1, 8.5).
- A site that stops a connection also stops **cancelling**. The person cannot leave.
- Nobody says how long it lasts, on what evidence, or where to object. Who disconnects loses the only channel there was.
- A site can stop one provider for "security" when the reason is that it competes with another.

This proposal gives the field a way to publish its rules, to hold part of a connection with a signed reason and an end, and to be answered back. It gives no new power to anybody. A site can already refuse; here it says why.

## 2. The six rules

1. **Rules are published before they are applied**, with a version and a hash.
2. **A hold is signed, says which rule and which facts, and ends by itself.**
3. **Leaving is never held.** Cancelling, disconnecting, exporting and objecting always work.
4. **A hold stops a part, not the person**: some actions, of one connection.
5. **A model never sanctions.** Code applies a rule that can be counted, or a person decides.
6. **What a site learns about the person does not grow.** What the provider stops, it stops in silence.

## 3. Terms

| Term | Meaning |
|---|---|
| **Field** | A site, as the place whose rules apply to what is done there. |
| **Rules file** | The field's published rules, limits and ways out (section 4). |
| **Hold** | A temporary refusal by a field of some actions of one connection (section 5). |
| **Hold notice** | The field's signed statement of a hold. |
| **Case** | The record of one hold and its appeal (section 8). |
| **Arbiter** | A person or a body, not a party, that the field names to decide appeals it does not settle. |

## 4. The rules file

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
| `rules[].then` | REQUIRED: `refuse` (this call only) or `hold` (section 5). With `per` `provider`, a hold can only be of new connections (5.3): what many people did together is no reason to hold one of them |
| `rules[].max_hold_hours` | REQUIRED with `hold`, 1 to 336 |
| `exit_tools` | REQUIRED, possibly empty: the actions that let a person undo or leave |
| `exit_url` | REQUIRED: a page on the site's origin where a person can cancel and leave without an agent and without a connection |
| `appeal_url` | REQUIRED if any rule can hold: section 7 |
| `arbiter` | OPTIONAL: `id`, an `https` address without a path that names it in what it signs; `name`; `url`, a page for people; and `jwks`, its public signing keys |
| `signers` | OPTIONAL: who may sign a hold in the name of the site with a key of their own (section 5.4) |
| `earlier` | REQUIRED from the second version: every version of the last 90 days, each at an address of its own that never changes |

- **The hash.** A version is identified by `s256`: base64url without padding of the SHA-256 of the exact bytes served. A notice names it. The same `rules_version` with other bytes is a broken file, and no hold can rest on it.
- **A new version waits 7 days at the provider too.** A provider that had read other rules of this site before does not take a new version's word for its `valid_from`: no hold rests on it for facts of the first 7 days after the last reading in which it was not there. The first file that a provider ever reads counts from its `valid_from`.
- **Every version but the newest has an end.** It is its `valid_until` in `earlier` or, if the newest file does not name it, the `valid_from` of that file. No hold rests on facts after it.
- `earlier` names those that ended in the last 90 days. One that ended before that MAY be left out.
- A site MUST NOT put in a rule the name of a provider, of a person or of a handle, nor a list of the providers it accepts (v0.1, A.4). A member that would be such a list, `allowed_providers` or `denylist`, voids the file. The words of `text` do not: whether "Node.js courses" names somebody is not for a program to say. Whoever writes the file is warned, and so is whoever checks it. Any other member that a provider does not know is ignored (v0.1, 2.1).
- `per` has no "person". `sub` is different at every site and for every agent (v0.1, 6.4), so a site cannot count people, and MUST NOT ask a provider to help it do so.
- The text of the file is site text (v0.1, 7.3). A provider MUST NOT give it to a model that has tools, private data or memory.
- The provider reads it on a schedule that does not depend on the owner, like the list of tools (v0.1, 8.1), and keeps the versions it has seen while a case may need them.

## 5. A hold

A hold is about one connection and some of its actions. It is made in one of two ways:

| `decided_by` | When | Longest |
|---|---|---|
| `rule` | code found a breach of a `rate`, `quantity`, `repeat` or `form` rule | 24 hours |
| `person` | a person of the site looked at the facts. The only way for `conduct` | 24 hours, or up to `max_hold_hours` if **a second person**, who did not decide it, confirmed it |

In both, never more than the `max_hold_hours` of the rule, also when that is less than 24.

- A site without a second person can still hold, for 24 hours. It cannot do more. So a business of one is not asked for what it cannot do, and its customers are not left without a review.
- **A model MUST NOT decide a hold, extend one or refuse an appeal.** It MAY point a person to something. The notice says who decided.
- It rests on a rule that was in force when the facts happened, and on facts the site saw itself.
- **One case, one start.** While a case lasts, its notice may be signed again, with another `jti` or key. Its `case_id`, `iat`, `rule` and `facts` stay the same. Its `until` may come sooner. It may grow **once**, when `confirmed` goes from false to true, and the longest time still counts from the same `iat`.
- **It ends at `until`, by itself, or sooner if the site lifts it.** Nobody has to do anything. A site lifts it by leaving the notice out: when a list of tools that the provider asked for **after it knew of the hold** (section 5.2) does not have it, the hold is over. The site MUST NOT renew it, or make a new one, for the same facts. A new hold needs new facts: **all** of them, from `facts.from` on, after the start (`iat`) of the last one. If one old fact were enough beside a new one, a person with two open bookings could be held again and again for the same two. A hold that is over does not come back: the provider remembers that a list did not have it. It remembers up to when facts were used for longer than it keeps the case, and no number of other notices makes it forget.
- It MUST NOT cover an action of `exit_tools`, nor close `exit_url`, nor stop the site from answering, exporting or deleting what the law or its own terms give the person.
- It MUST NOT follow the person: not another connection, not another handle, not other people of the same provider. If the person connects again, the hold of the old connection goes on for the new one with the same (`iss`, `sub`) until its `until`, and no longer.
- It MUST NOT be passed on to another site.
- It does not undo what was done. An approved action that already ran stays as the site's own rules say.

### 5.1 The notice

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
| `quantity` | `limit`, `count` |
| `form` | `problem`: `schema`, `size` or `encoding` |
| `conduct` | nothing more. What a person saw is in the answer to an appeal, not in a notice |

`evidence` is a list of at most 20. Each piece has a `kind`:

| `kind` | `id` | `s256` |
|---|---|---|
| `call` | its `approval_id` | the `body_sha256` of its token (v0.1, 8.3) |
| `message` | its `messageId` | its `content_sha256` ([proposal 0011](0011-signed-site-messages.md)) |
| `receipt` | its `approval_id` | base64url without padding of the SHA-256 of the compact JWS ([proposal 0004](0004-execution-receipts.md)) |
| `own_record` | OPTIONAL, a reference of the site | absent: only the site has it, and nobody has to believe it |

- There is no free text. The words that a person reads are those of the rule, and of the provider's own screen.
- The facts fit the rule: the same `limit` and `window_seconds`, a `count` above the limit, `from` not after `to`, `to` not after `iat`, and for `rate` and `repeat` no more than the window between them. For `quantity`, `from` is when the oldest of those that are open began. `appeal_url` and `exit_url` are those of the rules file.
- The facts happened while that version counted: not before its `valid_from`, nor after the `valid_until` that a later version gives it, nor before a moment when the provider read the file and that version was not there.
- **What a site counts, the provider counts too.** For `rate` and `repeat`, `evidence` names at least one `call`, and every call that it names is one that the provider sent on this connection at that time, for an action of the rule, with that `body_sha256`. The provider sent at least `count` of them; for `repeat`, with the same action and arguments. If not, the notice does not follow the field's own rules. Two minutes of difference between the clocks change nothing. That moves all the calls alike, so it adds nothing to the window: the `count` calls also left close enough to each other. There were no calls before the connection was made. **What the provider has no record of any more it cannot compare, and then the notice is one that could not be checked** (section 6), which stops nothing. A provider keeps that record for 60 days at least. For `quantity` the provider cannot know: something may have been opened without the agent. Its screen says that this is what the site says.
- `iat` is at most 30 seconds ahead of the provider's clock. The longest time counts from it, so a later one would make the hold longer.
- `until - iat` is at most what the table of section 5 allows. A provider that gets a notice that breaks a rule of this section tells the owner that the hold **does not follow the field's own rules**, and says which.

### 5.2 How it arrives

**First, in the list of tools.** The provider asks for `tools/list` on its schedule and just before every approved call (v0.1, 8.1). While there is a hold, a result fetched then and not taken from a copy carries it in `_meta` under `com.xagentconnect/holds`: a list of the notices in force for that `sub`, at most 20, each of at most 16 KB. A provider MAY ignore what goes beyond. In a list of several pages it is on the first. The held actions stay in the list. So the provider can tell the owner **before** they approve, and does not send a call that would be held.

Two lists can be on their way at the same time. One that was asked for before the provider knew of a hold says nothing about it, whenever it arrives, and MUST NOT end it.

**If a call arrives all the same**, the site answers `200` with a result, `isError` true, and the notice in `result._meta` under `com.xagentconnect/hold`. It is a final answer of v0.1, 8.5: the approval is used up, nothing ran, and a repeat gets the same. For a hold, the site MUST NOT answer `403`, which says nothing, nor `409`, which says that it may work later.

- `403` stays for what v0.1 gives it. **A site MUST NOT answer `403`, nor a hold, to an action of `exit_tools` because of a rule of the field or of a hold.** Its own authorization goes on as v0.1, 8.3 asks: a booking of somebody else, a scope that the connection does not have, or a proof that fails (0001) still get what those texts say. It may answer `429` with a `Retry-After` of at most 60 seconds, as for anybody.
- A site that holds MUST NOT take the action out of `tools/list` in place of a notice.

### 5.3 A whole provider

- **Never a list of the providers that are accepted.** The button takes any provider that follows the specification (v0.1, A.4).
- A site MAY stop taking **new** connections from one provider, for facts about that provider, with a notice whose `scope` is `new_connections`, without `sub`, delivered as below. It has a rule, facts, a `case_id`, an `until` of at most 14 days and an appeal, like any other. It is never longer than the `max_hold_hours` of its rule. The site SHOULD publish that it exists. "It competes with us" is not a rule.
- **How it is delivered.** The provider publishes `agent_contact` in its metadata (v0.1, 4.2): a list of 1 to 3 addresses, each a `mailto:` or an `https` page, that a person of the provider reads. The site sends the compact JWS to one of them. If the provider publishes none, the site publishes the notice on a page of its own origin and gives that address to whoever is turned away. A provider MUST NOT fetch an address because of what such a message says.
- A person who presses the button during that time is told by the site which provider it does not take, until when and where to object, and that another provider works.
- **Connections that exist go on.** People do not pay for their provider.
- One exception: a provider's signing key that was compromised. The site MAY refuse at once everything signed with that key (v0.1, 8.3). That is not a sanction, and it ends when the keys are right again.

### 5.4 Somebody else signs for the site

A site may have its holds decided and signed by another company, under that company's own key. Then two parties stand behind the notice, and the text says who is who. It is **not** the notice of 5.1 with one member more: a provider that does not know a member ignores it (v0.1, 2.1), and would never see the limit.

- It has a `typ` of its own, `agent-hold-delegated+jwt`. A provider that does not know it treats it as a notice that does not verify.
- It has every member of 5.1. `iss` is still the site, **which answers for it**, and `signer`, REQUIRED, is the `id` of whoever signed.
- The rules file lists that party in `signers`: `id`, an `https` address without a path; `name`; `jwks`, its public keys; `may`, the ids of the rules it may apply; and `until`, a time (RFC 3339). At most 5. The provider verifies the signature with those keys only, and a rule that is not in `may`, or an `iat` at or after `until`, is a hold that does not follow the field's own rules.
- Those keys MUST NOT be in the site's own JWK Set. With a key there, the company could sign everything else as the site: assertions, receipts and messages.
- Every other rule of this proposal holds, and the appeal is the site's.

## 6. What the provider does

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
- A site can send many bad notices. The provider keeps few, and does not tell the owner about each one. It never drops a case that stopped something to make room for one that did not.
- What waits for an approval that a hold prevents does not take the place of something else: asking to cancel always has one.
- It shows the addresses of the rules file, not those that a notice brings. It gives the reading of one site's rules a bounded time, so that a slow site does not hold up the work for others.

**What the provider stops by itself.** A provider MAY stop a call that would break a published rule before it leaves, and tell the owner. It MUST NOT tell the site: not that something was stopped, nor why, nor that the owner refused, ignored or turned something off (v0.1, 7.2 and 8.2). The site learns only what it can work out alone: that a request was not well formed (`-32602`) or came too often (`429`). Those two answers MUST NOT depend on what the owner chose.

This is the other half of rule 6. A provider that answered "your proposal was stopped because the person does not take offers" would tell every site what each person has turned on.

## 7. Objecting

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
- If the answer is no and the rules file names an arbiter, the answer says how to go there. The arbiter MUST NOT be a provider or a site that competes with a party, and a provider MUST NOT decide a case of another provider. Any interest of the arbiter in the outcome is published beside its name.
- Objecting MUST NOT cost anything, and MUST NOT make the hold longer or start another.
- None of this takes away a right that the person has under the law, or a way to use it.

### 7.1 The decision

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
  "reason": "The third booking was a change of the second one."
}
```

- **`iss` is who decided.** For the site it is its `client_id`, and the key is one of the site's (v0.1, 5). For the arbiter it is the `id` of the rules file, and the key is one of the `jwks` beside it, in the version of the rules that the notice names. No key of one is taken for the other.
- `aud`, `case_id` and `sub` are those of the notice; without `sub` if it has none (section 5.3).
- `outcome` is `upheld` or `lifted`. `reason` is one line of at most 200 characters, text of whoever decided, shown as such and inert (v0.1, 8.4).
- The site delivers its own in the next list of tools, in `_meta` under `com.xagentconnect/hold-decisions`, for as long as it keeps the case (section 8). Whoever objected without a connection gets it on the page of the appeal, as a file, with their code. An arbiter gives its decision to both parties. The site MUST lift a hold at once when the arbiter's says so.
- **Two decisions can be opposed**, because the arbiter is asked after the site said no. The provider keeps one of each. The arbiter's counts before the site's, whichever came first. Any of the two that says `lifted` ends the hold.
- A decision that does not verify changes nothing: the hold goes on until `until` or until the notice is gone.

## 8. The case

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

**Three classes of evidence**, and what each is good for:

| `class` | Meaning | Good for |
|---|---|---|
| `third_party` | somebody who is no party can check it, from signatures and published keys | the only one that can be used outside this connection |
| `one_party` | one side saw it, and the other can deny it | a hold of this connection |
| `indication` | it points to something | a person may look. **Never a hold** |

What a site did after a revocation, or that it did something other than its receipt says, is at most `one_party`: proposals 0003 and 0004 say that a site that lies there is not found out. Repeating a call with the same `approval_id` is no breach at all: v0.1, 8.5 asks for it when an answer is lost. The same `approval_id` with other arguments is one, and two signed tokens show it.

**Keeping.** A case freezes its own pieces, and only those, while the hold lasts and for **30 days after its end**, which is as long as it can be objected to, also where they would have been deleted sooner (v0.1, 8.3 asks a site for 24 hours). Then they are deleted. Each side keeps the public keys its pieces were signed with for as long. A site that changes its key meanwhile lists the old one as retired (0004, section 6.1), and never among those that sign.

**Who sees it.** The parties. The arbiter gets the case, the pieces that the parties give it for this case, and nothing else. The person decides whether their side gives anything. A case, or how many there are, MUST NOT be published or shared as a mark on a person, and no other site may be told.

**Against a site.** If the owner believes that a site broke a rule of the specification or its own, the provider MAY prepare the same object with the parties the other way round. It is opened only if the owner decides so. The provider's own screen, not the site, is then where the site objects, at an `appeal_url` of the provider under these same rules.

## 9. Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| A site traps a person: it holds what they need to leave | **Yes**, at a site that follows this | `exit_tools`, `exit_url`. A site that lies in its `exit_tools` can be seen to: the names are public |
| A hold without end, by renewing it | **Yes** | It ends by itself, and the same facts are used up |
| Rules written after the fact | **Yes** | Version, hash, `valid_from` and the earlier versions |
| A site invents the facts | **Limited** | The provider compares `rate` and `repeat` with what it sent (5.1). `quantity` and `conduct` it cannot check: `evidence` says of what class they are, and with `own_record` nobody has to believe it |
| A site makes its rules stricter overnight, or uses some that it took away | **Yes**, at a provider that had read it before | Section 4. Not on the first reading of all |
| A site shows other rules to each provider | **No** | Each provider sees one file. Whoever compares the copies of two providers sees it: the hash names them |
| A site shuts out a competitor's provider | **Limited** | No lists, an end and a reason in public. A site can still break the rule |
| Somebody else's notice, or one for another person | **Yes** | Signature, `aud`, `sub` |
| A site learns what a person allows by watching what is stopped | **Yes**, at a provider that follows this | Section 6 |
| `case_id` used to follow a person | **Limited** | New for each hold, and shared with nobody else |
| Appeals used to flood a site | **Limited** | Five appeals for each case. The page may slow down who sends many |
| A site ignores all of this | **No** | The provider can say so to the owner, who can disconnect |

## 10. Compatibility, and what v0.2 would change

**It relaxes no rule of v0.1**, so it may be used on connections made under 0.1 and under 0.2. What it forbids to a site about `exit_tools` is about the field's own rules, never about the authorization that v0.1, 8.3 asks for. A provider that does not know it sees a result with `isError` true, which v0.1 has, and unknown members in `_meta`, which it ignores.

If accepted, v0.2 would add `agent_rules_url` to v0.1, 5, `agent_contact` to 4.2, the members of `_meta` to 8.1 and 8.5, and the duties of sections 5 to 7 to 9. New identifiers: `agent_rules_url`, `agent_contact`, `agent-hold+jwt`, `agent-hold-delegated+jwt`, `agent-hold-decision+jwt`, `com.xagentconnect/holds`, `com.xagentconnect/hold` and `com.xagentconnect/hold-decisions`.

It does not cover payments, prices, or who is right about the goods or the service itself.

## 11. Conformance cases

Both kits are run against each other in `site-kit/test/field.test.mjs`, and from a browser's side in `examples/fair-field`. Not implemented yet: the site's side of a hold of new connections (5.3, case 18), a decision of an arbiter reaching the site (case 25, the provider does check it), the objects of section 8 as a file, and rules with `per` `provider`. **Nor are the pieces of section 8 frozen**: each kit keeps the notice, the decisions and the keys, and the provider the hash of the body of each call, but neither keeps the signed call itself or its arguments for the case. Until then a `call` in the `evidence` can be checked by the two sides and not by a third. The tests against a site that lies are in `site-kit/test/holds-review.test.mjs`. The provider kit reads the list every hour during a hold, and stops nothing by itself under a published rule.

The schemas of the [rules file](../drafts/v0.2/schemas/field-rules.schema.json), the [notice](../drafts/v0.2/schemas/hold-notice.schema.json) and the [decision](../drafts/v0.2/schemas/hold-decision.schema.json), and [vectors](../drafts/v0.2/vectors/README.md) of good and bad ones, are checked in `npm test`.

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
| 18 | A site that stops new connections of a provider | a notice without `sub`; the connections that exist go on |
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

## 12. Open questions

1. Are the limits right (24 hours, 14 days, 72 hours to answer, 30 days of evidence)? They are cautious starting points, not measured results.
2. Should `rate` limits of a field be visible to other sites' tools, or only to providers?
3. Who can be an arbiter at the start, when few are independent? Until there is one, a field without an arbiter is more honest than one with a name that depends on it.
4. Should a provider publish how many holds of each field did not follow the field's own rules, without data about people?
