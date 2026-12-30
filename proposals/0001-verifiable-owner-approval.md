# Proposal 0001: verifiable owner approval

**Status:** proposal for v0.2, open for comments. Optional, and not part of v0.1. A first implementation of both sides is in this repository, off by default: the provider starter kit (`experimental.approvalProofs`) and [drafts/v0.2](../drafts/v0.2/README.md).

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 9 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number.

**Comments:** 14 days, under [GOVERNANCE.md](../GOVERNANCE.md), counted from 26 December 2026, when this date was added. Closing date: 9 January 2027. Changed on 28 December 2026, while open for comments, with what was not said: connecting without proofs (section 4), the form of the signature (6.2) and the answer to a bad proof (7). Discussion and decision: [issue 4](https://github.com/alanlapid/xagentconnect/issues/4).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers are those of [v0.1](../spec/xagentconnect-v0.1.md). Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

In v0.1 a site cannot verify that the owner approved an action (section 9). The call token shows that the provider made the request. A provider that is faulty, compromised or dishonest can send calls its owner never saw.

## 2. Summary

The owner's **passkey at the provider** signs, at approval time, a statement naming the site, the connection, the tool and the exact arguments. The provider sends that statement and signature with the call. The site checks them against a public key it recorded when the owner connected.

**What this buys is limited.** It protects a connection made while the provider was honest against a later compromise of the provider's call-signing side. It does **not** protect against a provider that is dishonest when the owner connects, or one that controls the approval page when the owner approves. A site's own confirmation (section 9) stays REQUIRED where v0.1 requires it.

## 3. What it proves, and what it does not

If every check in section 7 passes, the site knows:

- the private key matching the public key it recorded signed exactly this statement;
- the authenticator reported user presence and user verification;
- the signature was requested by a page at the recorded origin, as far as the browser and authenticator are trusted;
- the statement is for this site, this connection and these arguments, and has not expired.

It does **not** know:

- **that the owner saw the statement.** A passkey prompt does not display these fields. The page that asks for the signature chooses the challenge, and the provider serves that page. It can show one thing and have another signed;
- **that the key is the owner's.** The key reaches the site through the provider (section 5). A provider can hand over a key of its own;
- **that the authenticator is genuine or hardware backed.** Without attestation, user verification is a flag set by whatever holds the key;
- **who the person is** in any legal sense, or that the site may rely on it as a signature under any law;
- **that the arguments are right**, safe or what the owner meant.

So a site MUST NOT describe such a call as verified or signed "by the user" without these limits. "Signed with the passkey registered for this connection" is accurate. This narrows, and does not remove, the v0.1 rule against calling a call user-signed.

## 4. Negotiation

All members are new and optional.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_approval_proofs_supported` | array of proof types; this proposal defines `"webauthn-1"` |
| Client metadata | `agent_approval_proof` | `"requested"` or `"required"`; absent means none |
| ID token | `agent_approval_key` | the key the site is to record, below |

```json
"agent_approval_key": {
  "type": "webauthn-1",
  "rp_id": "provider.example",
  "origin": "https://provider.example",
  "credential_id": "base64url",
  "jwk": { "kty": "EC", "crv": "P-256", "alg": "ES256", "x": "...", "y": "..." }
}
```

A provider that supports this MUST include the member when the client asked for it and `agent:act` is granted. `rp_id` MUST be the host of `origin` or a parent domain of it, and `origin` MUST be `https`.

A site that sets `required` MUST check provider support before authorization, and MUST NOT treat the connection as able to act if the member is missing.

**A provider without proofs can still connect, for messages only.** The site then asks for `agent:inbox` without `agent:act`. If `agent:act` was granted and the ID token has no usable key, the site keeps the connection and offers no action on it. It SHOULD NOT refuse the connection for this, and tells the account holder that actions need another provider.

## 5. Keys

- The provider MUST use a **different credential for each site** (per registrable domain). One shared key would let sites link the owner, which pairwise `sub` is meant to avoid. The same applies to `credential_id`.
- The private key is created by the owner's authenticator with user verification required. Creating it is part of granting access, which already requires fresh user verification with an existing approval credential (6.3, 8.2 rule 5).
- A proof credential MUST NOT be accepted by the provider for sign-in, grants or recovery.
- The site records the key with the connection (`iss`, `sub`). It MUST NOT take a key from a call, from provider metadata or from a refresh response.
- **A key changes only through a new authorization** started in the owner's authenticated session at the site. There is deliberately no endorsement chain: one signed by the provider would let the provider replace the owner's key, which is the thing being defended against.
- A site SHOULD treat a changed key on reconnection as a risk event: tell the account holder by a channel the provider does not control, and hold high-risk actions for a while.

- **Connecting again.** The provider MAY give the same key to a new connection of the same owner and site, or make another: both are a new authorization. Credentials for several sites under one `rp_id` need a different user handle each, or the authenticator replaces one with the next.
- **A site that begins to ask later.** A connection without a recorded key gets none until the person connects again. If the site's metadata now says `required`, the provider SHOULD NOT send a call that the site has to refuse: it tells the owner that this site has to be connected again.

This is **trust on first use**. A lost passkey means reconnecting, and trusting the provider again.

## 6. Wire format

### 6.1 The statement

UTF-8 JSON, at most 32 KB, with no duplicate object keys:

```json
{
  "type": "urn:agent-handle:approval:1",
  "iss": "https://provider.example",
  "aud": "https://shop.example/.well-known/agent-client/client.json",
  "sub": "pairwise-subject",
  "approval_id": "b7c2...",
  "tool": {
    "name": "cancel_order",
    "description": "Cancels an order that has not shipped. This cannot be undone.",
    "inputSchema": { "type": "object", "properties": { "order_id": { "type": "string" } },
      "required": ["order_id"], "additionalProperties": false }
  },
  "arguments": { "order_id": "A-100" },
  "iat": 1798000000,
  "exp": 1798000900,
  "nonce": "at least 128 random bits, base64url"
}
```

`tool` is the **whole tool definition** the provider showed, so the signature covers what the tool claimed to do. `exp` is at most 900 s after `iat` (8.2 rule 4).

**The call ends with its statement.** `iat` is set before the owner signs, so `exp` comes a little before the 15 minutes after the approval in which 8.5 lets a provider repeat. A provider MUST NOT send or repeat the call after `exp`: the site would refuse the expired proof, and the owner would read an unknown outcome as a refusal. It stops there, as 8.5 says for its own limit. It SHOULD set `exp` 900 s after `iat`, and make a new statement if the owner leaves the screen open for long.

### 6.2 The signature

```
challenge = SHA-256( "xac-approval-v1" || 0x00 || statement_bytes )
```

The provider asks for a WebAuthn assertion with that challenge, the recorded `rp_id` and `credential_id`, and user verification `required`.

The signature is the one that the authenticator returned, byte for byte: for ES256 that is an ASN.1 DER sequence of two integers ([WebAuthn](https://www.w3.org/TR/webauthn-3/), section 6.5.5). It is **not** the 64 bytes of a JWS, which the call token, receipts and all other signatures of this profile have.

The signature covers the **bytes as sent**, so no JSON canonicalization is needed. This is the same approach as `body_sha256` in 8.3. The statement contains a fresh nonce and the content, so this one assertion also serves as the single-use, content-bound verification that 8.2 rule 5 requires for a sensitive action. A routine approval of a site that asks for proofs needs the passkey too.

### 6.3 Carrying it

In `params._meta` of `tools/call`, so that `body_sha256` covers it:

```json
"_meta": {
  "com.xagentconnect/approval-proof": {
    "type": "webauthn-1",
    "statement": "base64url(statement_bytes)",
    "authenticatorData": "base64url",
    "clientDataJSON": "base64url",
    "signature": "base64url(DER)"
  }
}
```

The key follows the [rules of MCP 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic#_meta) for `_meta`: a prefix in reverse DNS notation, a slash and a name. A URN is not a valid key there, because colons are not allowed.

A site that adopts this needs an MCP library that hands unknown `_meta` keys to the application.

A retry (8.3) carries the same proof under a new call token.

## 7. Site verification

After the call token passes every check of 8.3, and before executing, the site MUST check all of:

1. a key is recorded for this connection, and `type` matches it;
2. the statement parses, within size, with no duplicate keys, and has the `type` of 6.1;
3. `iss`, `aud` and `sub` match the connection; `approval_id` equals the call token's;
4. `tool.name` equals `params.name`, and `tool` equals the definition the site serves now, compared as parsed JSON;
5. `arguments` equals `params.arguments`, compared as parsed JSON;
6. `iat` and `exp` are integers, `exp - iat` is at most 900, and now is between them (30 s skew);
7. `clientDataJSON`, parsed as JSON and not matched as a string, has `type` `webauthn.get`, `challenge` equal to the value of 6.2 recomputed by the site, `origin` equal to the recorded origin, and no `crossOrigin: true`;
8. `authenticatorData` starts with SHA-256 of the recorded `rp_id`, and has the UP and UV flags;
9. `signature` verifies with the recorded key over `authenticatorData || SHA-256(clientDataJSON)`.

The signature counter is not relied on. Replay is stopped by the one-execution record of 8.3 and by `exp`; the record MUST therefore outlive `exp`, which the 24 hour minimum does.

Numbers outside the range that JSON parsers keep exactly could compare equal when they differ. A provider MUST NOT sign, and a site MUST reject, an integer beyond 2^53 - 1.

On a connection with a recorded key and `required`, a `tools/call` with a missing or bad proof MUST be refused, with `403` (8.5): it is final, nothing ran, and the site answers the same for every check that fails. The body MAY be a JSON-RPC error whose `data.reason` is `approval_proof`. There is no fallback to a call token alone. `tools/list` needs no proof.

Whoever tests such a site from outside needs a key that can sign. The [checker](../conformance/README.md) takes one for its test connection, as `approvalKey`, and signs the proofs itself, so a site with `required` can pass.

## 8. Threat analysis

| Attacker or failure | Stopped? | Notes |
|---|---|---|
| Stolen call-signing key, or a backend that sends calls on its own | **Yes**, for connections that already have a key | The main gain |
| Provider bug that sends unapproved calls, or other arguments | **Yes**, if the bug cannot obtain a passkey signature | |
| Change of arguments or tool between approval and call | **Yes** | |
| Issuer domain takeover | **Partly** | Existing keys cannot be replaced without reconnection. A new owner of the domain can serve pages under `rp_id` and ask an owner to sign |
| Provider serves a dishonest approval page | **No** | What you see is not what you sign |
| Provider dishonest at connection time | **No** | It supplies the key |
| Provider or attacker makes the owner reconnect, to plant a new key | **Partly** | Needs the owner to act at the site; see the SHOULD in section 5 |
| Script injection on the provider's approval page | **No** | As a dishonest page |
| Stolen provider session without the authenticator | **Yes** | v0.1 lets the session alone approve routine actions |
| Compromised owner device, or a coerced owner | **No** | |
| Approval fatigue: the owner confirms without reading | **No**, and may be worse with more prompts | |
| Compromised site | **No** | The site is the verifier |
| Downgrade: the proof is left out | **Yes**, with `required` | With `requested`, only if the site refuses unproved calls itself |
| Replay of a valid proof | **Yes** | 8.3 record and `exp` |
| Linking an owner across sites through the key | **Yes**, with per-site keys | Handles still correlate (11) |

**Privacy.** A proof is evidence about a person's decision. It adds no new content beyond the arguments, but a site that keeps it keeps durable evidence: set a retention period. Attestation is not requested, so as not to identify devices.

**Cost.** One passkey per site in the owner's password manager, and a prompt for every action at sites that ask. Each credential needs its own WebAuthn user handle: an authenticator keeps one discoverable credential for each pair of RP ID and user handle, and a new one replaces it ([WebAuthn](https://www.w3.org/TR/webauthn-3/), section 6.3.2).

## 9. Compatibility with v0.1

- Nothing in v0.1 changes. A provider or site that does not implement this behaves as before.
- New metadata members and the ID token claim are expected to be ignored by those that do not know them.
- A v0.1 site receiving the `_meta` member ignores it (subject to the check in 6.3).
- A v0.1 provider offers no `agent_approval_proofs_supported`, so a site with `required` does not enable actions with it, and one with `requested` falls back to v0.1 and MUST treat those calls as section 9 says.
- `agent_profile_versions_supported` need not change; support is signalled by its own member.
- Replies (7.2) are not covered. A site has nothing to execute on a reply.

## 10. Related standards

Corrections are welcome, with the section of the standard they refer to.

| Standard | What it offers here | Why it is not enough by itself |
|---|---|---|
| [WebAuthn Level 3](https://www.w3.org/TR/webauthn-3/) | The assertion this proposal uses: proof of presence and consent of the user who registered the credential. W3C Recommendation, 25 August 2026 | Built for a relying party to authenticate its own users; here a second party verifies |
| [RFC 9396, Rich Authorization Requests](https://www.rfc-editor.org/rfc/rfc9396.html) | A structured `authorization_details` that the user consents to and the resource server receives | The resource server gets the authorization server's record of consent, not a signature by the user. Same trust as v0.1 |
| [OpenID CIBA Core 1.0](https://openid.net/specs/openid-client-initiated-backchannel-authentication-core-1_0.html) | Approval on the user's authentication device, with a `binding_message` to match what is seen. Final, 2021 | No user-signed evidence for a resource server; the message is a visual cue |
| [Secure Payment Confirmation](https://www.w3.org/TR/secure-payment-confirmation/) | Closest to the missing piece: the browser shows transaction details and they are included in what is signed | For payments only. A W3C Candidate Recommendation Draft as of 30 November 2026 |
| [OpenID for Verifiable Presentations](https://openid.net/specs/openid-4-verifiable-presentations-1_0.html), `transaction_data` | A wallet the provider does not control signs a representation of the transaction data, or a reference to it, so display can be independent of the provider | Needs a wallet and an issued credential |
| Agent payment protocols with user-signed mandates, for example [AP2](https://ap2-protocol.org/ap2/specification/) | Same goal for purchases | Payments are out of scope in v0.1 |
| [RFC 9421, HTTP Message Signatures](https://www.rfc-editor.org/rfc/rfc9421) | A way to sign the request | Signs as the sender, here the provider |
| [RFC 8785, JSON Canonicalization Scheme](https://www.rfc-editor.org/rfc/rfc8785) | Signing a canonical form of the arguments | Not needed, because the bytes sent are signed |
| [RFC 9449, DPoP](https://www.rfc-editor.org/rfc/rfc9449) | Binds a token to a client key | Proves which client, not which user decision |

## 11. Alternatives considered

1. **The site's own passkey, used on the site's own page.** The site registers it in its own session and verifies it itself. This is independent of the provider, shows the site's own rendering and needs nothing new. **It is stronger than this proposal**, and is what a site with high-risk actions should do. Its cost is a second step at the site.
2. **The site's passkey, used on the provider's page** (WebAuthn related origins, section 5.11). The key would not pass through the provider, but the site would be letting the provider request signatures under the site's own RP ID, possibly including ones that log in. Rejected.
3. **A signer outside the provider** (wallet, native app or extension) that displays the statement itself. It could close both "No" rows that matter. The statement of 6.1 could be signed by it under a second proof type. Deferred: it needs a client that does not exist, and its own answer to key enrolment.
4. **The provider signs a statement that the owner approved.** Adds nothing over the call token.

## 12. Open questions

1. Is the gain worth a second kind of trust that is easy to overstate? Alternative 1 may be all that sites need.
2. Can a site learn the key through a path the provider cannot alter?
3. Should attestation be an optional requirement of a site, at the cost of privacy and possibly of synced passkeys?
4. An owner with several devices: a list of keys per connection, or synced passkeys only?
5. Standing rules (14) would need a signed rule and a proof that a call fits it. Not addressed.
6. The starter kit makes one key per connection, keeps it when a person connects again over a live connection, and makes a new one after an end. Should the text ask for the first two?
7. Test vectors and a second implementation, by another author, are needed before this enters a version of the specification.
