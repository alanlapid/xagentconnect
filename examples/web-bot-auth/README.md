# Web Bot Auth and xAgentConnect together

**A demonstration. Not production-safe.** It runs on your machine, with invented orders and no real AI.

A website with accounts gets a call from an agent. It has two different questions:

| Question | Layer | What answers it |
|---|---|---|
| Which software is calling? | Web Bot Auth | An HTTP signature, checked against the keys the software publishes |
| Which person, and with what permission? | xAgentConnect | The connection the person approved, and a signed call token for one approved action |

The shop runs an action only if **both** hold. Web Bot Auth alone gives no account: its draft does not authenticate users or define authorization (section 4.6). xAgentConnect alone does not say which software sent the request, only which provider signed the call.

## Run it

Node 20 or later, no dependencies. From the repository root:

```sh
node examples/web-bot-auth/run.mjs
```

Then follow the steps of [the base demo](../demo/README.md#run-it): create the owner with the printed link, connect the shop, propose `hold order A-101` and approve it. The terminal prints one line for each call:

```json
{"path":"/mcp","software":"https://software.test/.well-known/http-message-signatures-directory","status":200,"person":"alan@provider.test","permission":"agent:act","method":"tools/call","tool":"hold_order","approval":"…"}
```

The shop's page shows the same under "What reached the shop". `alan@provider.test` is the demo's invented owner.

## How a call is checked

```
provider + agent software                 gate (proxy)                      shop
  call token (who, what)     ----->  1. signature of the software  ----->  2. call token (8.3)
  + HTTP signature (which)           fetch keys at Signature-Agent         account, approval_id, run once
                                     is this software on our list?
```

The signature covers `@method`, `@authority`, `@target-uri`, `content-digest`, `authorization` and its `signature-agent` member. So it cannot be moved to another body or another call token.

| Case | Answer |
|---|---|
| Unsigned, or a signature that does not hold | `403` with `Accept-Signature` |
| Key directory out of reach and nothing cached | `503` with `Retry-After` |
| Software not on the shop's list, or not for that provider | `403` |
| Good signature, no valid call token | `401` from the shop |
| Both good | the action runs once |

## Files

| File | What it does |
|---|---|
| `wba.mjs` | Signs and verifies (Ed25519) and reads the key directory |
| `gate.mjs` | Reverse proxy with layer 1, in front of the shop |
| `run.mjs` | Starts the demo. The provider and the shop are the ones of `../demo`, unchanged |
| `test/` | The draft's Ed25519 vector (E.2.1), refusals, and both layers end to end. Part of `npm test` |

## What follows the draft, and what is our choice

Source: [draft-ietf-webbotauth-httpsig-protocol-01](https://www.ietf.org/archive/id/draft-ietf-webbotauth-httpsig-protocol-01.txt), 29 October 2026. It is work in progress and can change. Signatures follow [RFC 9421](https://www.rfc-editor.org/rfc/rfc9421).

**From the draft:** `Signature-Agent` as a dictionary whose member for the label is covered; `created`, `expires`, `keyid` (JWK thumbprint) and `tag="web-bot-auth"`; keys fetched from that exact URL, looked up by URL and key; only status 200, no redirects; the directory media type; a failed fetch evicts nothing; published test keys refused.

**This demo's policy, which the draft leaves to the site:** the list of components above, a nonce used once, at most 5 minutes of life, the list of accepted software and which provider each may call for. Neither specification defines that last link between the layers.

## Limits

- **Plain HTTP on 127.0.0.1.** The gate takes the public URL from configuration, not from `Host`. The draft says verifiers should refuse signatures sent without TLS. Keep the shop reachable only through the gate.
- **Key fetches** only reach the demo's own addresses. A real verifier must refuse private and loopback addresses and bound the fetch (draft 6.7).
- **Partial.** Ed25519 only. No older bare-string `Signature-Agent`, so software that still sends that form is refused. No signature on the directory response (appendix B), no chains of signers, and only the `key` parameter on covered headers.
- **Replay and key caches are in memory.**
- **Tested only against itself and the draft's vector**, not against another implementation or a CDN.
- **The shop still cannot verify that the person approved.** That remains the provider's word (xAgentConnect, section 9). A software signature does not change it.
- **Web Bot Auth identifies a key published at a URL**, not that the software is honest.
- **One person's software with its own URL** would let sites correlate that person (draft 7.1). Use one URL per software, not per person.
