# Proposal 0018: two organizations and one matter

**Status:** draft, not published. Not part of v0.1 or v0.2. A reference of both sides is in [examples/organizations/](../examples/organizations/), by the same author. It has had no independent security, cryptographic or legal review.

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

## 1. The problem

A law firm and its client, an accountant and a company, or an insurer and a broker each run their own agents. To pass a document between them today, one side joins the other side's tool, or a third party sits in the middle. Neither records, on both sides, who approved what left and lets either of them cut it off.

## 2. What it adds, and what it does not

It is an extension of [A2A 1.0](https://a2a-protocol.org/latest/specification/), `urn:agent-handle:a2a:organizations:1`. A2A carries the messages. This adds:

- an organization named by its domain, with the keys its operator signs with;
- a **matter** that both sides open, each by one of its people;
- documents shared by reference, each approved by a person with the right role;
- ending a matter or a document from either side;
- a log per matter on each side, which can be exported and checked.

It does not move money, does not define how an operator knows its staff, and gives no legal privilege by itself.

## 3. Parts

| Part | Rule |
|---|---|
| Identity | The agent card at the organization's domain lists the extension with `organization` and `jwks`. The other side **pins the keys** when the matter opens. |
| Operator | Whoever runs the organization's agents: the organization itself or a vendor. It signs every message with the organization's key (ES256 JWT: `iss`, `aud`, `iat`, `exp` at most 300 s later, `jti`). |
| Person | Signs the exact statement they see (in production, the passkey of [0001](0001-verifiable-owner-approval.md)). The other side learns the **role**, not the name. It trusts the sender's operator for that role: it cannot check it. |
| Matter | Opaque identifier, two organizations, an end date at most 366 days away. Each side keeps its own team and its own roles. |
| Ethical wall | A person walled from an organization can neither approve nor read in any matter with it. Walls and teams never leave the operator. |
| Document | Name, media type, size, SHA-256 and end date. The approval covers all of them and is used once. |
| Fetch | `GET /documents/{matter}/{document}` on the owner's operator, with a fresh signed proof of the reader's key in `Authorization`. No link works on its own. No third party carries the file. |
| Both sides' rules | The sender's roles decide what may leave. The receiver's rules can refuse what arrives. Neither can widen the other. |
| Chain | `approval.via` lists who handed the authority on, at most 4 entries. A person who signs has none. |
| Text | Names and roles carry no control, direction or invisible characters. |
| End | One step, no signature, by anybody on the matter. The owner stops serving even if the other side cannot be told. |
| Log | Each entry holds the hash of the one before. The export is signed at its head. Each share returns a signed receipt. |

## 4. Messages

`SendMessage` with `extensions: [the URI]` and one data part `{ "jws": "..." }`. Claims `type` is `propose`, `accept`, `share`, `end` or, in answers, `receipt`, and `matter` names the matter. The same `jti` with the same bytes gets the same answer; with other bytes it is refused. Refusals are remembered too. An unknown matter, a matter of somebody else and a bad signature get the same error. A sender logs the approval before the message leaves and keeps it until it is acknowledged. A `propose`, `accept` or `share` sent again, with a new `jti` and the same content, gets the same result, so a lost message or a lost answer is repaired by sending it again. The receiver recomputes `approval.statement_sha256`, and the sender records the digest of every receipt. A refusal is final; only a lost or unreadable answer is sent again. A lost `end` is repeated by ending again. A document is fetched at most 50 times.

## 5. What it does not protect

- **Each operator reads what its own organization sends and receives.** There is no end-to-end encryption between people.
- **A copy that was fetched stays fetched.** Ending stops the next read.
- **A dishonest sender's operator can claim any role.** The log shows that it claimed it.
- A share refused by the receiver stops being served.
- File names with invisible characters are refused, including some ordinary emoji.
- Inside one operator, the lists of offered files and the log export of the reference take no member: a real operator must apply team and wall to them.
- A log shows what its own side recorded. Two logs that differ show a disagreement, not who is right.
- The first resolution of a domain is trusted (DNS and TLS). Key rotation inside an open matter is not defined: open a new matter.

## 6. Open

- Rules on a sequence of actions (after reading a client file, sending outside needs approval).
- A warning and suspension when the other side's card changes. Today the pinned keys simply keep being required.
- Quotas across organizations, and freeing the files of ended matters.
- Redelivery is started by a person. A real operator queues it.
- A limit on card fetches caused by unsigned proposals.

- Binding the approval to 0001 (passkey) and standing limits for an agent without a person (0016).
- Key rotation, redelivery when the other side is down, very large files in parts.
- Signed agent cards of A2A, and its security schemes on the endpoint.
