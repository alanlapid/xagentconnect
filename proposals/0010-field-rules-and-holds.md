# Proposal 0010: field rules, holds and appeals

**Status:** proposal for v0.2, a draft for comments. Optional, and not part of v0.1. Both starter kits implement it behind an option that is off by default, except what section 11 names. It has had no legal review. Changed on 28 December 2026, while open for comments, with what building and reviewing it showed: which facts and rules a hold may rest on (sections 4 and 5), that only a site without the Connect Agent button may hold the new connections of a provider (5.3), what the provider does with a notice that it cannot check (6), appeals after the end of a hold (7), and the decision, the file of a case and the arbiter (7.1 to 8.2). Changed again on the same day, with what somebody who built an arbiter from this text alone could read in two ways: what `count` has (5.1), an arbiter with an interest (4 and 7), how a file is handed in and asked for (8.3), one rule for a notice under a changed key and for a second file, what is enough to uphold, and the time that the person has first (8.2). A review of that changed five things more: only a piece with its signature carries a hold that the provider cannot compare (8.2), when the 72 hours begin and how long the site has to give its file (8.2), which older file gives way (8.2), and what the answer to a file is worked out from (8.3). Changed on 29 December 2026 by a decision of the initiator, open to comment as the rest: a hold goes on against the new connection when a site takes the statement of a change of provider (section 5, and [proposal 0017](0017-changing-provider.md), section 8). Before, section 5 said that no hold follows the person to another connection, and 0017 asked for the opposite. Without a statement nothing changed: such a person still starts with nothing held.

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 11 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number.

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
| **Arbiter** | A person or a body that the field names to decide appeals it does not settle. It has keys of its own, and says what its interest is (section 7). |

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
- **One case, one start.** While a case lasts, its notice may be signed again, with another `jti` or key. Its `case_id`, `iat`, `rule` and `facts` stay the same. Its `until` may come sooner, and then the sooner one counts. It may grow **once**, when `confirmed` goes from false to true, and the longest time still counts from the same `iat`. It MUST NOT grow once the connection has ended: the provider would not learn of it.
- **It ends at `until`, by itself, or sooner if the site lifts it.** Nobody has to do anything. A site lifts it by leaving the notice out: when a list of tools that the provider asked for **after it knew of the hold** (section 5.2) does not have it, the hold is over. The site MUST NOT renew it, or make a new one, for the same facts. A new hold needs new facts: **all** of them, from `facts.from` on, after the start (`iat`) of the last one. If one old fact were enough beside a new one, a person with two open bookings could be held again and again for the same two. A hold that is over does not come back: the provider remembers that a list did not have it. It remembers up to when facts were used for longer than it keeps the case, and no number of other notices makes it forget.
- It MUST NOT cover an action of `exit_tools`, nor close `exit_url`, nor stop the site from answering, exporting or deleting what the law or its own terms give the person.
- It MUST NOT follow the person: not another connection, not another handle, not other people of the same provider. If the person connects again, the hold of the old connection goes on for the new one with the same (`iss`, `sub`) until its `until`, and no longer.
- **One exception: a change of provider that the site took.** A site that takes the old provider's statement about a change of provider ([proposal 0017](0017-changing-provider.md), section 7; a draft for a later version, and not part of 0.2, whose final text leaves this paragraph out) MUST keep the hold against the connection that takes the place of the old one (0017, section 8). It is the same case: the same `case_id`, `iat`, `rule` and `facts`, and an `until` that is never later. The site signs the notice again for that connection, with its `aud`, its `sub` and another `jti`, and what this section says of the connection of a case then goes for that one, so a second person can still confirm it once. The old connection keeps its hold. Only a statement that holds does this, and only for the account that had the old connection: no statement moves a hold to another account, another handle or another person, and none takes one away. **A person who connects another agent without a statement still starts with nothing held.** A site that does not take 0017 never carries a hold. For `rate` and `repeat` the new provider did not send the calls that such a notice names, so by section 5.1 it tells the owner that the notice does not follow the field's own rules, and offers the action; the site refuses the call until the hold ends.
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
| `quantity` | `limit`, `count`: how many are open, and one more if a call asked for one more and was refused for it |
| `form` | `problem`: `schema`, `size` or `encoding` |
| `conduct` | nothing more. What a person saw is in the answer to an appeal, not in a notice |

`evidence` is a list of at most 20. Each piece has a `kind`:

| `kind` | `id` | `s256` |
|---|---|---|
| `call` | its `approval_id` | the `body_sha256` of its token (v0.1, 8.3) |
| `message` | its `messageId` | its `content_sha256` ([proposal 0011](0011-signed-site-messages.md)) |
| `receipt` | its `approval_id` | base64url without padding of the SHA-256 of the compact JWS ([proposal 0004](0004-execution-receipts.md)) |
| `own_record` | OPTIONAL, a reference of the site: 1 to 64 letters, digits, `-` or `_` | absent: only the site has it, and nobody has to believe it |

- There is no free text. The words that a person reads are those of the rule, and of the provider's own screen. An `own_record` has a reference that means nothing to anybody else, never a name or a note. The other ids, the `jti` and the `kid` have 1 to 200 letters, digits or `_ . : + / = ~ -`, and so no space and no `@`. Below, that is **the form of a reference**.
- **The form is closed**: an arbiter gets the notice as it was signed, so a member more could be anything about the person. The header has `typ`, `alg` and `kid`. The claims, `rule`, `facts` and each piece have the members of this section and no other, and none twice. `evidence` names each piece once. A notice that breaks this is one that does not verify (section 6), from the first day and not only when somebody asks an arbiter.
- The facts fit the rule: the same `limit` and `window_seconds`, a `count` above the limit, `from` not after `to`, `to` not after `iat`, and for `rate` and `repeat` no more than the window between them. For `quantity`, `from` is when the oldest of those that are open began. **`count` includes the call that was refused**: with a limit of 2 and two open, the third call starts the hold with a `count` of 3, although it opened nothing. Nothing else that is not open is counted. `appeal_url` and `exit_url` are those of the rules file.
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

**The hash of a call does not tell what it said.** The body of a call has little in it that somebody else does not know, so whoever has its hash could try all the dates or all the order numbers until one fits. A provider that follows this proposal MUST put a random value of at least 128 bits in `params._meta`, under `com.xagentconnect/nonce`: a new one for each approval, and the same one when it repeats that call. It is in no token and in no file. A site ignores it, as every member of `_meta` that it does not know (v0.1, 2.1). It MUST NOT refuse a call without it, nor put it in anything that it gives to others.

### 5.3 A whole provider

- **Never a list of the providers that are accepted.** The button takes any provider that follows the specification (v0.1, A.4).
- **A site that shows the Connect Agent button MUST NOT hold the new connections of a provider**, and no rule of its file has `per` `provider` with `then` `hold`. The button means that any conforming provider can complete the connection (v0.1, 12.2 and A.4), and this proposal does not change that. A site that begins to show the button lifts such a hold first. What the button does not touch stays: rules for each connection, and what v0.1 lets a site do about a call or a key.
- A site **without the button** MAY stop taking **new** connections from one provider, for facts about that provider, with a notice whose `scope` is `new_connections`, without `sub`, delivered as below. It has a rule, facts, a `case_id`, an `until` of at most 14 days and an appeal, like any other. It is never longer than the `max_hold_hours` of its rule. The site SHOULD publish that it exists. "It competes with us" is not a rule.
- **How it is delivered.** The provider publishes `agent_contact` in its metadata (v0.1, 4.2): a list of 1 to 3 addresses, each a `mailto:` or an `https` page, that a person of the provider reads. The site sends the compact JWS to one of them. If the provider publishes none, the site publishes the notice on a page of its own origin and gives that address to whoever is turned away. A provider MUST NOT fetch an address because of what such a message says.
- A person who asks that site to connect an agent of that provider during that time is told by the site which provider it does not take, until when and where to object, and that another provider works.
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
- A site can send many bad notices. The provider keeps few, and does not tell the owner about each one. It never drops a case that stopped something while the person can still object to it, whatever comes after. If it has as many of those as it keeps, and it keeps at least 60, a new notice is one that could not be checked, and stops nothing.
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
- If the answer is no and the rules file names an arbiter, the answer says how to go there, that it costs nothing, and that the arbiter does not uphold the hold before the person has given their side or has had 72 hours for it (8.2). The arbiter MUST NOT be a provider or a site that competes with a party, and a provider MUST NOT decide a case of another provider. **An arbiter with an interest is not forbidden, and it is never hidden.** If it belongs to the site or to a company of the same group, works for it, is paid by it, or could gain or lose by the outcome in any other way, `interest` MUST say so. A file without `interest` says that there is none. Whoever names the arbiter to the person, the site in its answer and the provider on its screen, shows `interest`, if there is one, beside the name. A decision by the provider of the case itself counts for nothing.
- Objecting, also at the arbiter, MUST NOT cost the person anything, and MUST NOT make the hold longer or start another.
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

### 7.2 How the arbiter's decision arrives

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

### 8.1 The file for the arbiter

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

### 8.2 Reading a file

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

[Vectors](../drafts/v0.2/vectors/README.md) have a case for each row, and `node conformance/case-vectors.mjs` runs them against a reader in any language.

### 8.3 Handing a file in, and asking the site for its own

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

## 9. Security considerations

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

## 10. Compatibility, and what v0.2 would change

**It relaxes no rule of v0.1**, so it may be used on connections made under 0.1 and under 0.2. That any conforming provider can complete a connection from the button (v0.1, A.4) stays without exception (5.3). What it forbids to a site about `exit_tools` is about the field's own rules, never about the authorization that v0.1, 8.3 asks for. A provider that does not know it sees a result with `isError` true, which v0.1 has, and unknown members in `_meta`, which it ignores.

If accepted, v0.2 would add `agent_rules_url` to v0.1, 5, `agent_contact`, `agent_decisions_url` and `agent_retired_keys_url` to 4.2, the members of `_meta` to 8.1 and 8.5, and the duties of sections 5 to 7 to 9. New identifiers: `agent_rules_url`, `agent_contact`, `agent-hold+jwt`, `agent-hold-delegated+jwt`, `agent-hold-decision+jwt`, `com.xagentconnect/holds`, `com.xagentconnect/hold`, `com.xagentconnect/hold-decisions`, `com.xagentconnect/nonce`, `agent-case-file+jwt`, `agent-case-request+jwt`, `agent_decisions_url`, and `agent_retired_keys_url` in the metadata of a provider.

It does not cover payments, prices, or who is right about the goods or the service itself.

## 11. Conformance cases

Both kits are run against each other in `site-kit/test/field.test.mjs`, and from a browser's side in `examples/fair-field`. Sections 7.1 to 8.3 are in `site-kit/test/case.test.mjs`, and with an arbiter for tests in `examples/fair-field/case.mjs`. Cases with more than one person or more than one site are in `site-kit/test/module-cases.test.mjs`. Not in the kits yet: the site's side of a hold of new connections (5.3, case 18) and rules with `per` `provider`, which only the site reference `drafts/v0.2/site.mjs` has, and a case against a site (section 8). What two reviews found in the case and its file is in `site-kit/test/case-review.test.mjs` and `case-second.test.mjs`, and what a third one found in the arbiter, in `case-third.test.mjs`. Handing a file in, asking for one, and what an arbiter waits for are in `case-hand-in.test.mjs`. The tests against a site that lies are in `site-kit/test/holds-review.test.mjs`. The provider kit reads the list every hour during a hold, and stops nothing by itself under a published rule.

The schemas of the [rules file](../drafts/v0.2/schemas/field-rules.schema.json), the [notice](../drafts/v0.2/schemas/hold-notice.schema.json), the [decision](../drafts/v0.2/schemas/hold-decision.schema.json) the [file for the arbiter](../drafts/v0.2/schemas/case-file.schema.json) and the [request for one](../drafts/v0.2/schemas/case-request.schema.json), and [vectors](../drafts/v0.2/vectors/README.md) of good and bad ones, are checked in `npm test`.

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

## 12. Open questions

1. Are the limits right (24 hours, 14 days, 72 hours to answer, 30 days of evidence)? They are cautious starting points, not measured results.
2. Should `rate` limits of a field be visible to other sites' tools, or only to providers?
3. Who can be an arbiter at the start, when few are independent? Until there is one, a field without an arbiter is more honest than one with a name that depends on it.
4. Should a provider publish how many holds of each field did not follow the field's own rules, without data about people?
5. A hold that came along with a change of provider (section 5): for `rate` and `repeat` the new provider reads it as one that does not follow the rules, because it did not send the calls. Should a notice say that it came along, so that the new provider can show it as what the site says? That changes the closed form of the notice.
