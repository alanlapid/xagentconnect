# xAgentConnect

xAgentConnect is an open protocol built on proven web standards. It lets a website connect to a person's own AI agent, found from one thing the person types: a handle such as `alan@provider.example`.

A connected site can send messages and offer actions. The specification requires the owner's approval for every reply and action. That is the first step towards communication in every direction, among people, agents, websites, shops, devices and robots. The standards behind it are WebFinger, OpenID Connect, OAuth, A2A, MCP and JWT.

> **v0.1 is open for review.** Be among the first to build on it. It is a draft: comments can still change it, and every change is dated in the text.
>
> **Version 0.2 is final.** [Its text](spec/xagentconnect-v0.2.md) is v0.1, unchanged, plus optional modules. It was [decided](proposals/decision-0.2.md) before its comments closed: they stay open until 9 to 11 January 2027 and can lead to a version with another number. There are not yet two independent implementations. Start with v0.1, and announce 0.2 when you turn on a module that needs it. Between them, the two starter kits have its modules to try, off by default. twoyoo announces several in its [live metadata](https://twoyoo.com/.well-known/oauth-authorization-server), among them the owner's passkey proof, receipts and standing replies. Six proposals for 0.3 are open for comments too, until 12 January 2027: [mandates](proposals/0016-mandates.md) for machines and agents, [delegated approvers](proposals/0014-delegated-approvers.md), [small teams](proposals/0019-teams.md), [changing provider](proposals/0017-changing-provider.md), [the data for one task](proposals/0008-data-for-one-task.md) and [people](proposals/0015-people.md). The starter kits on npm have them to try, off by default (people in the provider kit alone, without screens).
>
> **First implementation: twoyoo.** On 24 December 2026 its live service passed the conformance checker with a real connection: 136 checks passed, none failed. The checker covers what software can observe from outside and is not a certification or a security audit; twoyoo and the checker are by the same author. [The result](conformance/README.md#first-result). It passed again on 28 December 2026 for its entry in the [provider directory](https://xagentconnect.com/directory). Testing between independent implementations comes next.

## Start here

| You want to | Go to |
|---|---|
| Read the specification | [spec/xagentconnect-v0.1.md](spec/xagentconnect-v0.1.md) |
| See every wire format | [SCHEMAS.md](SCHEMAS.md) |
| Become a provider: code to start from (preview, not yet for production use; `npm install xagentconnect-provider-kit@preview`), and a guide | [provider-kit/](provider-kit/) |
| Build the website side: code to start from for a Node server (preview, not yet for production use; `npm install xagentconnect-site-kit@preview`) | [site-kit/](site-kit/) |
| Add it to a WooCommerce shop without writing code: a plugin for v0.1, in preview | [Connect Agent for WooCommerce](https://github.com/alanlapid/connect-agent-woocommerce) |
| Give a multi-agent platform a front door: guide and a working example | [docs/integration-guide.md](docs/integration-guide.md), [examples/multi-agent/](examples/multi-agent/) |
| Let a machine act within limits that its owner signed (a draft for 0.3): a guide with a site, a provider and a device | [docs/mandates-guide.md](docs/mandates-guide.md) |
| Run a provider for yourself, on your own domain | [provider-kit/standalone/](provider-kit/standalone/) |
| Check your own provider or site | [conformance/](conformance/) |
| Test what your provider does with approvals: swapped, late, refused or repeated | [conformance/approval/](conformance/approval/) |
| Run the whole flow in a browser (demonstration) | [examples/demo/](examples/demo/) |
| Read minimal test fixtures | [examples/](examples/) |
| List your provider (optional) | [directory/](directory/README.md) |
| See what comes next | [Roadmap](https://xagentconnect.com/roadmap) |
| Read proposed changes | [proposals/](proposals/) |
| Read version 0.2, and why it was decided | [spec/xagentconnect-v0.2.md](spec/xagentconnect-v0.2.md), [proposals/decision-0.2.md](proposals/decision-0.2.md) |
| Try the modules of v0.2 | [drafts/v0.2/](drafts/v0.2/README.md) |
| Try the drafts for v0.3: schemas, vectors and, for mandates and delegated approvers, an example | [drafts/v0.3/](drafts/v0.3/README.md), [examples/mandates/](examples/mandates/README.md) |
| Look after one account with several people, a draft for v0.3 | [proposals/0019](proposals/0019-teams.md), [examples/teams/](examples/teams/README.md) |
| Change provider, a draft for v0.3: take your list of sites and reconnect each one | [proposals/0017](proposals/0017-changing-provider.md) |
| Ask for the data of one task, a draft for v0.3 | [proposals/0008](proposals/0008-data-for-one-task.md) |
| Let people at different providers write to each other, a draft for v0.3 | [proposals/0015](proposals/0015-people.md) |
| Share documents between two organizations, a draft for comments | [proposals/0018](proposals/0018-organizations.md), [examples/organizations/](examples/organizations/README.md) |
| See how the rules were tested | [evidence/](evidence/) |
| Read why it matters (position paper) | [The Front Door of the Agent Economy](https://doi.org/10.5281/zenodo.25609919) |
| Read the design paper | [doi.org/10.5281/zenodo.25609142](https://doi.org/10.5281/zenodo.25609142) |
| See who decides | [GOVERNANCE.md](GOVERNANCE.md) |
| Change something | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Report a security problem | [SECURITY.md](SECURITY.md) |

## How it works

1. The site asks the handle's domain who hosts the agent (WebFinger).
2. The owner grants access at the provider (OAuth code flow with PKCE).
3. The site sends messages (A2A). A reply leaves only after the owner approves it.
4. The owner may ask the agent to act. The provider shows the exact call, the owner approves, and the site receives a signed call (MCP and JWT).

In v0.1 a site cannot verify that the owner really approved: that is the provider's word. See section 9 of the specification. [Proposal 0001](proposals/0001-verifiable-owner-approval.md), a module of 0.2, is about that.

## Run the tests

Node 22 or later for the tests; the kits and the checker run on Node 20. The provider kit has one dependency, and its tests need it.

```sh
npm ci --prefix provider-kit
npm test
```

This runs the tests of the repository. To check your own provider or site: [conformance/](conformance/).

## Licence

Specification text: CC BY 4.0. Code, schemas and examples: Apache-2.0. See [LICENSE](LICENSE).

Patents: the project has a royalty-free non-assertion commitment for implementers, with defensive termination. It is published as a draft, open for comments at legal@xagentconnect.com. See [PATENTS.md](PATENTS.md).

Names of other projects and organisations belong to their owners. No affiliation or endorsement is implied. xAgentConnect is not related to AgentConnect (ANP) or to the Agent Connect Protocol.

## Cite

Lapid, A. D. (2026). *xAgentConnect: connecting a website to a person's AI agent from a handle* (version 1.0). Zenodo. <https://doi.org/10.5281/zenodo.25609142>

Lapid, A. D. (2026). *The Front Door of the Agent Economy: four requirements for communication between people, agents and machines* (version 1.0). Zenodo. <https://doi.org/10.5281/zenodo.25609919>

Initiated by Alan D. Lapid.
