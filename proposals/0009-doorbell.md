# Proposal 0009: the doorbell and one address for events

**Status:** proposal for v0.2, open for comments. Optional, and not part of v0.1. **The bell works only on a connection made under version 0.2** (v0.1, 2.1): under 0.1 it is silent. Nothing here changes v0.1. It is implemented in both starter kits, off by default.

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 11 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 11 January 2027. Comments: [issue 12](https://github.com/alanlapid/xagentconnect/issues/12).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 7.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. Problem

In v0.1 a site learns of a reply by polling `GetTask`, no sooner than every 30 seconds and, while nothing changes, ever less often, up to one hour (v0.1, 7.2). A person who answers after a while is heard late. An approved action already arrives at once, because the provider calls the site. A reply, and a datum that the owner lends (proposal 0007), do not.

There is a second problem. Three proposals tell a site something: [0002](0002-standing-permissions.md) that a standing permission ended, [0003](0003-revocation-acknowledgement.md) that a connection ended, and this one that a Task has news. Drafts of them gave the site three addresses, with two ways to sign. A site should build one.

## 2. What it adds

The provider rings the site when a Task has something new to read. The site then asks with `GetTask`, as before. The ring carries no content, so nothing new is trusted and nothing new is disclosed.

And one address, for these three events and for later ones.

| Where | Member | Meaning |
|---|---|---|
| Client metadata | `agent_events_url` | where the provider delivers events: an `https` address with the origin of `client_id`, without query, fragment or credentials, written in its normal form: what a URL parser gives back for it is the same text |
| Client metadata | `agent_events_accepted` | a list of the identifiers of the events the site takes there, each once |
| Provider metadata | `agent_bell_supported` | `true`: this provider rings. Absent means that it does not |

## 3. One address for events

| Event | Proposal | Connections | Answer of success |
|---|---|---|---|
| `urn:agent-handle:event:standing-permission-terminated` | 0002 | 0.2 | `202`, empty |
| `urn:agent-handle:event:connection-revoked` | 0003 | 0.1 and 0.2 | `200` with the site's signed acknowledgement |
| `urn:agent-handle:event:task-updated` | this one | 0.2 | `202`, empty |

**Decision.** The address is `agent_events_url`, which 0002 had named already. Every event is a Security Event Token ([RFC 8417]) in the body of a `POST` with `Content-Type: application/secevent+jwt` ([RFC 8935]). The reasons: the name says nothing about one kind of event; the token says which kind it is, so one address can tell them apart; and a site verifies one format, with one record of used `jti`.

- **The provider sends an event only if the site lists it.** A site that built the address for one kind never gets another by surprise.
- Without `agent_events_accepted`, the address takes only `standing-permission-terminated`, which is what 0002 published. A value that is not a list of texts, or that has one twice, takes nothing.
- **`agent_revocation_url` of 0003 stays valid**, for `connection-revoked` only, so no site has to change. If the site lists that event at `agent_events_url`, the provider uses `agent_events_url`; otherwise it uses `agent_revocation_url` if there is one. It never sends the same notice to both.
- A provider MUST treat a value that breaks the rules of section 2 as absent. It is not a reason to refuse the site.
- An event has one identifier in `events`. The site MUST refuse a token with none, with more than one, or with one that it does not list.
- The answer to `connection-revoked` keeps the form of 0003, section 6: a `202` would be read as "stopped" when it only means "arrived".

An earlier draft of this proposal had an address of its own, `agent_bell_url`, and a token in the `Authorization` header with `typ` `agent-bell+jwt`. Neither was published in a version. They are gone, and a provider MUST NOT send that token.

## 4. The ring

A token signed with ES256 by a key of the provider (v0.1, 8.3), with `typ` `secevent+jwt`:

```json
{
  "iss": "https://provider.example",
  "aud": "https://shop.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject",
  "iat": 1798200000,
  "jti": "unique per request",
  "events": {
    "urn:agent-handle:event:task-updated": { "task": "the id of the Task" }
  }
}
```

There is no `exp`, as RFC 8417 recommends. The site refuses an `iat` more than 90 seconds old or more than 30 seconds ahead, and a `jti` it has seen. Every attempt is a new token with a new `jti` and `iat`.

The site verifies, in this order and before it does anything: `typ`, `alg` and no `crit`; `aud`; `iat`; that there is one event and that it takes it; that (`iss`, `sub`) is a connection of its own, live and made under 0.2; the signature, with the keys pinned for that connection; and an unused `jti`.

It answers `202` with no body. For anything it does not accept it answers `400` with `{"err":"invalid_request"}`, the same for every reason. RFC 8935 has more codes: a site that uses them here would tell a stranger which connections exist.

**If the site cannot tell now**, because its database or the provider's keys are out of reach, it answers `503` with `Retry-After` (v0.1, 2.3). A `400` would say that the ring was wrong, and the provider would not come back.

## 5. Rules

- A provider MUST ring only when the Task has a new Artifact that the site may read: a reply the owner sent (v0.1, 7.2) or a lent datum. It does not ring for a standing reply (proposal 0002), so that the owner keeps the time to withdraw one that the site has not read. It MUST NOT ring because the owner read, ignored, refused or declined something, or because something expired.
- A provider MUST NOT ring for a connection that ended, nor for one made under 0.1. It rings at most a few times for one Artifact and then stops: the site still polls.
- A provider MUST treat `agent_events_url` as an address chosen by a stranger (v0.1, 10.1): no redirects, public addresses only, a short time limit, a small limit on the size of the answer. Of the answer to a ring, nothing but its status and `Retry-After` is used. A provider that rings again waits at least as long as `Retry-After` says, up to one hour, and sends a new token.
- After a ring it accepts, a site MAY call `GetTask` for that Task once, without waiting for the interval of v0.1, 7.2, and no more than once every 2 seconds. This is the only change to the timing, and the reason why the bell needs 0.2. A provider that rings MUST accept that request within its limits.
- A site MAY limit how many rings it takes for one connection. Past the limit it answers `503` or `429` with `Retry-After`, and only after it verified the signature, so that nobody else learns that the connection exists. The limit MUST leave room for normal use: 60 a minute is ample.
- A site SHOULD start work of its own, such as a mail to its staff, only if what `GetTask` returned is new. A ring alone is not news.
- A site MUST go on polling as v0.1 says. A ring may be lost.
- A site MUST NOT take anything from a ring as an answer of the owner. What the owner said is what `GetTask` returns.

## 6. What a site learns

A ring tells the site sooner, by up to the interval between two polls, what it would have read anyway. So it shows when the owner acted, more exactly than polling does. The owner authorized that reply or that datum for this site.

## 7. Conformance cases

| # | Case | Expected |
|---|---|---|
| 1 | The owner sends a reply; lends a datum | one ring that names the Task and nothing else; the site then reads it with `GetTask` |
| 2 | The owner reads, ignores, refuses or declines; something expires | no ring |
| 3 | The same on a connection made under 0.1, with the bell on at both sides | no ring; the reply arrives by polling |
| 4 | A ring to a site for a connection of 0.1 | `400`, and the site asks nothing |
| 5 | A ring repeated; signed by nobody or by another key; with another `typ`, `aud` or `sub`; 91 seconds old; with no event, two, or one not listed; another content type | `400`, the same answer for all; the site asks nothing |
| 6 | The site lists only `task-updated`, and its connection ends | no revocation notice at `agent_events_url` |
| 7 | `agent_events_url` without a list | no ring and no revocation notice |
| 8 | Both `agent_events_url`, listing `connection-revoked`, and `agent_revocation_url` | one notice, at the first |
| 9 | Only `agent_revocation_url` | the notice arrives there, as before |
| 10 | An address on another origin, with a query, a fragment or credentials, not `https`, or not in its normal form, such as `https://shop.example\@other.example/e` | treated as absent |
| 11 | The site's database is out of reach | `503` with `Retry-After`; the same ring counts once the database is back |
| 12 | 70 good rings in a minute | the last ones get `503` or `429` with `Retry-After` |
| 13 | A good ring for a Task without anything new | `202`, and nobody at the site is told |
| 14 | `503` with `Retry-After: 600` | no ring to that address for that Artifact for 10 minutes |

These cases run in `npm test`, between the two starter kits, both by the same author. The website kit takes the ring only. The provider kit sends the ring and the notice of 0003, and does not push the event of 0002, which that proposal leaves optional.

[RFC 8417]: https://www.rfc-editor.org/rfc/rfc8417
[RFC 8935]: https://www.rfc-editor.org/rfc/rfc8935
