# Proposal 0009: the doorbell

**Status:** proposal for v0.2, open for comments. Optional, and not part of v0.1. Nothing here changes v0.1. It is implemented in both starter kits, off by default.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). The closing date and the issue are added when it is published.

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 7.2" are those of [v0.1](../spec/xagentconnect-v0.1.md). Capitalised key words apply only to implementations that adopt this proposal.

## 1. Problem

In v0.1 a site learns of a reply by polling `GetTask`, no sooner than every 30 seconds and, while nothing changes, ever less often, up to one hour (v0.1, 7.2). A person who answers after a while is heard late. An approved action already arrives at once, because the provider calls the site. A reply, and a datum that the owner lends (proposal 0007), do not.

## 2. What it adds

The provider rings the site when a Task has something new to read. The site then asks with `GetTask`, as before. The ring carries no content, so nothing new is trusted and nothing new is disclosed.

| Where | Member | Meaning |
|---|---|---|
| Client metadata | `agent_bell_url` | where to ring: an `https` address with the origin of `client_id`, without query, fragment or credentials |
| Provider metadata | `agent_bell_supported` | `true`. Absent means that the provider does not ring |

## 3. The ring

`POST` to `agent_bell_url`, without a body, with `Authorization: Bearer` and a JWT signed with ES256 by a key of the provider (v0.1, 8.3):

| Header or claim | Value |
|---|---|
| `typ` | `agent-bell+jwt` |
| `iss`, `aud`, `sub` | the provider, the `client_id`, the owner's identifier for this site |
| `htm`, `htu` | `POST` and `agent_bell_url` |
| `task` | the id of the Task |
| `iat`, `exp`, `jti` | at most 60 seconds apart; `jti` is used once |

The site answers `204`, or `401` for any ring it does not accept, without saying why. Of the rules of v0.1, 8.3 for a call token, those on the signature, the keys, `aud`, `htm`, `htu`, the times with their clock skew and the single `jti` apply. There is no body, so no `body_sha256`, and the connection needs no `agent:act`.

## 4. Rules

- A provider MUST ring only when the Task has a new Artifact that the site may read: a reply the owner sent (v0.1, 7.2) or a lent datum. It does not ring for a standing reply (proposal 0002), so that the owner keeps the time to withdraw one that the site has not read. It MUST NOT ring because the owner read, ignored, refused or declined something, or because something expired.
- A provider MUST NOT ring for a connection that ended. It rings at most a few times for one Artifact and then stops: the site still polls.
- A provider MUST treat `agent_bell_url` as an address chosen by a stranger (v0.1, 10.1): no redirects, public addresses only, a short time limit, a small limit on the size of the answer, and nothing in the answer but its status is used.
- A site MUST verify the ring as it verifies a call token (v0.1, 8.3), with the keys pinned for that connection, before it does anything.
- After a ring it accepts, a site MAY call `GetTask` for that Task once, without waiting for the interval of v0.1, 7.2, and no more than once every 2 seconds. This is the only change to the timing, and it applies only between parties that use this proposal. A provider that rings MUST accept that request within its limits.
- A site MUST go on polling as v0.1 says. A ring may be lost.
- A site MUST NOT take anything from a ring as an answer of the owner. What the owner said is what `GetTask` returns.

## 5. What a site learns

A ring tells the site sooner, by up to the interval between two polls, what it would have read anyway. So it shows when the owner acted, more exactly than polling does. The owner authorized that reply or that datum for this site.
