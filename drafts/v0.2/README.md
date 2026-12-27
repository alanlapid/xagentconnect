# Drafts for v0.2: the site's side

Running code for four proposals and one claim of a fifth. They are optional, can still change, and are not part of [v0.1](../../spec/xagentconnect-v0.1.md).

| Proposal | What it adds | Turned on in the starter kit with |
|---|---|---|
| [0001](../../proposals/0001-verifiable-owner-approval.md) | The owner's passkey for this site signs the exact call, and the site checks it | `experimental.approvalProofs` |
| [0003](../../proposals/0003-revocation-acknowledgement.md) | The site is told that a connection ended, and answers what it stopped | `experimental.revocationNotices` |
| [0004](../../proposals/0004-execution-receipts.md) | The site signs what it ran and for whom | `experimental.receipts` |
| [0006](../../proposals/0006-owner-approved-payments.md), section 4 only | The provider states how old its check of the grant is | `experimental.checkTime` |
| [0007](../../proposals/0007-site-proposed-actions.md) | The site proposes one of its actions with a message. The owner, who allowed it for that site, approves or refuses it | `experimental.siteProposals` |

`site.mjs` is the site's side of the first four, in one file, to read and to test your provider against. **It is not production-safe**: its state is in memory. Its comments mark each step that needs one database transaction. It starts after the checks of a call token (v0.1, 8.3), which it does not repeat.

**0007 is not in `site.mjs`.** Its site side is in the [site starter kit](../../site-kit/README.md#propose-an-action-proposal-0007-a-draft), as `agents.propose`, because all it does is send a message. On the wire it is three optional members:

- provider metadata: `"agent_site_proposals_supported": true`
- `params.message.metadata` of `SendMessage`: `"agent_proposed_action": { "tool": "hold_order", "arguments": { "order_id": "A-100" }, "expires_at": "2027-01-10T18:00:00Z" }` ([schema](schemas/proposed-action.schema.json))
- `metadata` of the Task: `"agent_site_proposal": "received"`, the same whatever the owner allows or decides

`schemas/` holds the shape of each new object.

**Say it accurately.** "Signed with the passkey registered for this connection" is right. The signature does not prove that the owner saw or read the text, and a receipt or an acknowledgement is the site's own statement.

## Test it

```sh
node --test provider-kit/test/drafts.test.mjs
node --test site-kit/test/proposals.test.mjs   # 0007
PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node provider-kit/test/drafts-browser.mjs   # optional, real Chrome
```
