# Proposal 0006: payments that the owner approves

**Status:** in design, open for comments. Payments are text only: not implemented, and not part of v0.1. The optional check time of section 4 runs in the starter kit, off by default (`experimental.checkTime`). Under v0.1, actions that move money are out of scope and a provider should refuse them (v0.1, 8.2 rule 9). That stays so unless this is accepted.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 9 January 2027. Discussion and decision: [issue 9](https://github.com/alanlapid/xagentconnect/issues/9).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 8.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

An agent can find a table, a ticket or a pair of shoes, and then it stops: v0.1 has no safe way to pay. The shortcuts are bad ones, such as giving the agent a card number or letting it click "pay" on a page.

Others already work on how money moves between agents, shops and payment companies. What xAgentConnect can add is smaller: the moment when **the owner sees one exact payment and says yes or no**.

## 2. Summary

- The site makes a signed **offer**: what, how much, to whom, until when.
- The provider shows it, and the owner approves **that payment only**, with fresh user verification.
- The money moves **outside** xAgentConnect: at the site's own checkout, or through a payment protocol that the site and the owner's payment provider both use.
- xAgentConnect carries the offer, the approval and the outcome. It **never holds money, card data or anything that can be used to pay**.

**Not covered:** payments without the owner present, subscriptions, spending limits approved in advance, and transfers between people. No standing permission covers a payment.

## 3. The offer

A JWT signed with one of the site's signing keys (v0.1, 5). Names are provisional.

```json
{
  "iss": "https://shop.example/.well-known/agent-client/client.json",
  "aud": "https://provider.example",
  "sub": "pairwise-id-of-the-owner",
  "offer_id": "of_81c2",
  "items": [{ "name": "Running shoes, 42", "quantity": 1, "amount": "89.00" }],
  "total": "94.90",
  "currency": "EUR",
  "payee": "Shop Example S.L.",
  "terms_url": "https://shop.example/returns",
  "ways": [{ "type": "checkout", "url": "https://shop.example/pay/of_81c2" }],
  "exp": 1798300000
}
```

- `total` is everything the owner pays: taxes, delivery and fees included.
- An offer answers something the owner asked for (v0.1, 8.2 rule 7). A site cannot push one.
- `checkout` addresses are `https`, on the host of the `client_id`.
- The provider MUST refuse an offer that has expired, was used, does not add up or has a member it does not know.

## 4. The approval

A payment is always sensitive (v0.1, 8.2.1), and all of v0.1, 8.2 applies. In addition:

- The screen shows, first and in full: total and currency, payee, the site's host, and each item. The payee's name is the site's claim and is labelled so.
- The approval is bound to the hash of the signed offer. It is for **one** payment, and ends with the offer or after 15 minutes, whichever comes first.
- **Any change needs a new offer and a new approval**, even a lower total.
- A model may find and compare. It MUST NOT approve, sign or choose how to pay.
- **Checked again at the last moment** (added 26 December 2026). Immediately before it acts on an approval, by opening the checkout or starting the payment protocol, the provider MUST check at its own source, not in a cached copy, that the approval has not been withdrawn and the connection to the site has not been revoked. If it cannot check, it MUST NOT act. It records when it checked and when it acted.
- **The time of the check, sent with a call** (added 26 December 2026, optional; after a question by Miroslav Milenkovic). A provider MAY add the claim `authority_checked_at`, a time in whole seconds since 1970, to the call token of a `tools/call` (v0.1, 8.3). It is no later than `iat`, and the provider MUST check at its own source that the grant still stands at or after that time and before the request leaves; if the check fails, it sends nothing. A party with its own bound compares the age with it. The claim is the provider's word, as the approval is (v0.1, 9): it says how old the provider states the check to be, not that it happened. A v0.1 site ignores it. It covers actions only: no message of xAgentConnect carries it yet for a payment by way A or B of section 5.
- With [proposal 0001](0001-verifiable-owner-approval.md), the site can check a statement signed with the owner's passkey. Without it, the approval is the provider's word (v0.1, 9), and the site MUST treat it so.

## 5. The payment

**A. Checkout at the site.** The basic way. After the approval the provider opens the site's page, and the owner pays there with the method they choose. The bank's own check, if there is one, happens there too. The approval does not replace it.

**B. Through a payment protocol.** Optional, when the site and the owner's payment provider both support one (section 6). The two of them exchange what is needed to pay. It does not pass through xAgentConnect messages.

In both, a site MUST NOT ask for card data, bank details, one-time codes or payment tokens in a message or an action, and a provider MUST refuse to send them. The amount taken MUST NOT be higher than the approved total.

**The outcome** is `paid`, `not_paid` or `unknown`, stated by the site, with an execution receipt ([proposal 0004](0004-execution-receipts.md)) where both support it. After `unknown` nothing is tried again until the site says what happened. Refunds and disputes stay between the owner, the site and the payment provider.

## 6. Working with AP2, UCP and ACP

These are the work of others. This proposal uses them as they are and competes with none. The mapping is our reading of the versions linked here, not reviewed or endorsed by their authors.

| Protocol | What it brings | How the two would meet |
|---|---|---|
| [**AP2**](https://ap2-protocol.org/ap2/specification/) v0.2, Agent Payments Protocol | Signed mandates that prove what a person authorised, for the checkout and for the payment | The approval screen could act as AP2's Trusted Surface, which cannot be an agent. The offer would carry the shop's signed checkout, and the owner's yes would lead to the two closed mandates for exactly that checkout. AP2's open mandates, for buying without the person there, are not used. How the shop comes to trust the signer is open: see AP2 on [authorization](https://ap2-protocol.org/ap2/agent_authorization/) |
| [**UCP**](https://ucp.dev/latest/specification/overview/) 2026-08-25, Universal Commerce Protocol | Finding what a shop supports, cart, checkout and payment handlers | The provider would act as UCP's platform. A UCP checkout becomes the offer, and its `continue_url` is way A. With UCP's [AP2 extension](https://ucp.dev/latest/specification/payment/extensions/ap2-mandates/), way B |
| [**ACP**](https://agenticcommerce.dev) 2026-04-17, Agentic Commerce Protocol ([specification](https://github.com/agentic-commerce-protocol/agentic-commerce-protocol)) | Checkout sessions, and a payment token limited to one shop, a maximum and an expiry | An ACP checkout session becomes the offer. The owner's payment provider, not the xAgentConnect provider, would issue the token, with the approved total as its maximum and the offer's expiry |

A site that speaks none of them can still use way A.

## 7. Security and privacy

| Threat | Stopped? | Notes |
|---|---|---|
| Injected text makes the agent pay | **Yes**, at a provider that follows this | Nothing is paid without the owner's approval of that offer |
| Price or payee changed after the approval | **Yes** in way B with a check of the signed offer; **limited** in way A | In A the owner sees the final page and has to look |
| Paying twice | **Limited** | One use per offer, and no repeat after `unknown`. The site still has to honour it |
| A dishonest shop | **No** | The approval shows what the shop says. It does not make the shop honest |
| A dishonest or broken provider | **Limited** | Proposal 0001 helps. The bank's check remains |
| Approval without reading | **Limited** | One payment at a time, fresh verification. No rule can make a person read |
| Theft of payment data from the provider | **Yes** | It never has any |

Purchases say a lot about a person. The provider keeps the offer, the decision and the outcome for a period it publishes, and gives them to no one else.

## 8. Open questions

1. Is way A enough for a first version, with B later?
2. What law and card rules ask of a provider that shows and records approvals but never touches the money needs legal review, first of all in the EU.
3. How does a shop learn to trust a provider's key for AP2 mandates without a central list?
4. Can one signed offer serve AP2, UCP and ACP, or should each keep its own format and be shown the same way?
5. How are totals handled that are not known in advance, such as deposits, tips and weighed goods?
6. Which conformance cases can a checker observe without moving real money?
7. How old may an authority check be for a party that verifies it on its own, away from the provider? The check in section 4 does not cover that: its optional claim tells such a party the age the provider states, for actions, and gives no evidence of it. Miroslav Milenkovic asks this in [ITU FG-TIDA use case 71](https://github.com/fg-tida-wg0/use-cases/issues/71).

## 9. Credits

AP2 was started by Google and is now developed at the FIDO Alliance. UCP is developed by Google, Shopify and others. ACP is maintained by OpenAI and Stripe. Names belong to their owners. No affiliation or endorsement is implied.
