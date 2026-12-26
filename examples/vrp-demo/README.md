# Demo: a guest's agent checks a host's signed stay offer

**A demonstration. Not production-safe.** Invented host and property, nothing booked, nothing paid. It is an experiment by xAgentConnect with a public draft. The author of that draft has not reviewed or endorsed it, and there is no partnership.

It puts two open specifications side by side. **xAgentConnect** connects the guest's agent to the host's site and carries the guest's approval. The **Vacation Rental Protocol (VRP)** v0.1, [draft-abbas-vrp-offer-verification-00](https://datatracker.ietf.org/doc/draft-abbas-vrp-offer-verification/), defines the signed offer the agent checks.

## Run it

Node 20 or later, no dependencies. From the repository root:

```sh
node examples/vrp-demo/flow.mjs             # the flow, in the terminal
node examples/vrp-demo/vectors.mjs          # the verifier against the vectors, one line each
node --test examples/vrp-demo/test/*.mjs    # both, and the failure cases
```

## The flow

1. The guest types their handle at the host's site and allows the connection with a passkey (xAgentConnect).
2. The host's site writes to the guest's agent. The text is untrusted: no price or link is taken from it.
3. The agent fetches the discovery document, the keys and a signed offer from **the domain of the connected site**, for the stay the guest asked for, and checks them (VRP).
4. The guest reads the terms and approves that exact text with a passkey. It includes the hash of the signed offer.
5. **The offer is checked again after the approval.** An offer lives 15 minutes at most. If it expired while the guest was reading, nothing is sent, and a new offer needs a new approval, even at the same price.
6. The guest goes to the signed booking URL on the host's own domain. **Payment is on the host's side and is not implemented here.**

The approval is sent to the host as a reply. It is not a booking, and the host has only the provider's word that the guest approved it (specification, section 9).

## The verifier

`verify.mjs` is written from the draft and shares no code with any VRP implementation. It passes these vectors:

| Vectors | Passed |
|---|---|
| `offer/`: signature and freshness | 5 of 5 |
| Signed offer and its JWKS | 1 of 1 |
| `host-domain/`: host-owned domain, offer binding, URLs, redirects | 53 of 53 |
| `offer-rules/`: lifetime, clock, dates, language, stay asked for | 44 of 44 |
| Three-state behaviour | 5 of 5 |

Not covered, because this flow does not use them: the receipt, transparency log, attestation, StayIntent, node page and browser-readable vectors. The refund schedule is not evaluated either.

[RESULTS.md](RESULTS.md) has the result of each vector, with commit and date, and one check against a live node.

## What is simplified

- **Domain lists.** The flow uses the few Public Suffix List and top-level domain entries that come with the vectors. A real verifier needs both full lists. Without lists the verifier answers "unknown".
- **Redirects.** The draft allows a redirect within the host's domain. The flow refuses all of them.
- **The guest's agent** is a script with a software passkey, and the check runs in that script, not in the provider. There is no AI.
- **The offer request** is a GET with query parameters. The v0.1 draft names the parameters and not the method; the reference node answers GET.
- Everything the [main demo](../demo/README.md) simplifies: plain HTTP on this machine, state in memory.

## Where the vectors come from

`vectors/` holds unmodified copies from [vacationrentalprotocol/vrp-spec](https://github.com/vacationrentalprotocol/vrp-spec), folder `examples/conformance/`, commit `00768e03c7d3e098a5b2caf9c568305aa8fcfaa9` (17 December 2026). That repository puts its specification text under CC0 1.0 and its **conformance vectors under Apache-2.0** ([full text](../../LICENSE-APACHE-2.0)). The keys in them are public test keys.
