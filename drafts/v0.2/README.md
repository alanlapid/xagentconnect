# Drafts for v0.2: the site's side

Running code for four proposals and one claim of a fifth. They are optional, can still change, and are not part of [v0.1](../../spec/xagentconnect-v0.1.md).

| Proposal | What it adds | Turned on in the starter kit with |
|---|---|---|
| [0001](../../proposals/0001-verifiable-owner-approval.md) | The owner's passkey for this site signs the exact call, and the site checks it | `experimental.approvalProofs` |
| [0003](../../proposals/0003-revocation-acknowledgement.md) | The site is told that a connection ended, and answers what it stopped | `experimental.revocationNotices` |
| [0004](../../proposals/0004-execution-receipts.md) | The site signs what it ran and for whom | `experimental.receipts` |
| [0006](../../proposals/0006-owner-approved-payments.md), section 4 only | The provider states how old its check of the grant is | `experimental.checkTime` |
| [0007](../../proposals/0007-site-playbook.md) | A site publishes a playbook of what it may start: inform, ask for one datum, propose 2 or 3 of its actions, withdraw. The owner turns each one on, and decides on each | `experimental.playbook` |

`site.mjs` is the site's side of the first four, in one file, to read and to test your provider against. **It is not production-safe**: its state is in memory. Its comments mark each step that needs one database transaction. It starts after the checks of a call token (v0.1, 8.3), which it does not repeat.

**0007 is not in `site.mjs`.** Its site side is, in the repository (not in the kit download), in the [site starter kit](../../site-kit/README.md#a-playbook-proposal-0007-a-draft). On the wire, all optional:

| Where | Member | Schema |
|---|---|---|
| Client metadata | `agent_playbook_url`, the address of the playbook on the site's origin | [playbook](schemas/playbook.schema.json) |
| Provider metadata | `agent_playbook_versions_supported: ["1"]` | |
| `params.message.metadata` of `SendMessage` | `agent_move` | [site-move](schemas/site-move.schema.json) |
| `metadata` of the Task | `agent_move_state: "received"`, the same whatever the owner allows or decides | |
| `metadata` of an Artifact | `agent_lent_datum`, only if the owner lent something | [lent-datum](schemas/lent-datum.schema.json) |

A ready playbook for reservations: [`site-kit/playbooks/reservations.json`](../../site-kit/playbooks/reservations.json).

The checker reads a published playbook (checks `0007/…`): the document only, not the moves.

`schemas/` holds the shape of each new object.

**Say it accurately.** "Signed with the passkey registered for this connection" is right. The signature does not prove that the owner saw or read the text, and a receipt or an acknowledgement is the site's own statement.

## Test it

```sh
node --test provider-kit/test/drafts.test.mjs
node --test site-kit/test/playbook.test.mjs   # 0007
PLAYWRIGHT=$(npm root -g)/playwright/index.mjs node provider-kit/test/drafts-browser.mjs   # optional, real Chrome
```
