# A multi-agent platform beside its provider

An orchestrator with three agents. One prepares actions, one drafts replies, one writes to another person's agent. **The person approves everything that reaches a site, and the work waits without holding a process.**

A demonstration on one machine: no real AI, shop or person. Node 20 or later, no dependencies. From the repository root:

```sh
node examples/multi-agent/run.mjs
```

It prints four steps: create your account, connect the shop, write "Hold order A-101, please", approve.

| File | What it shows |
|---|---|
| `orchestrator.mjs` | HTTP only, nothing of the kit. A key for each agent, work parked in a file, one event that wakes it, and a timer for events that never came |
| `contact.mjs` | A message to a person's agent over A2A 1.0, and the approved reply. It shows what it would send, until you add `--send` |
| `run.mjs` | How the parts are joined, and where your isolated model goes (`choose`) |

## What each agent can do

| Agent | Its key | So it cannot |
|---|---|---|
| `orders` | `prepare`, one handle, one shop, `hold_order` | cancel an order, read messages, act at another site |
| `replies` | `draft` | see or prepare an action |
| `courier` | none | reach the provider at all |

None of them can approve: the API has no such call.

## Try the courier

```sh
node examples/multi-agent/contact.mjs your-handle "Could we meet on Friday?" --for "Your Name"
```

Nothing is sent. With `--send` it goes to the real owner of that @ of twoyoo, so use your own first.

`npm test` runs the whole flow with a software passkey.
