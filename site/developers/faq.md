# Questions.

Short answers. The specification is the reference.

## Starting

### Which button do I need?

[Connect Agent](https://xagentconnect.com/developers/button.md) is the standard button. It is reserved for sites that accept a person’s address at any conforming provider, with the website side of the specification behind it. [Link twoyoo](https://xagentconnect.com/developers/connect-with-twoyoo.md) is the integration of one provider, live in beta, for twoyoo agents. An integration with one provider uses that provider’s name, never “Connect Agent”.

### Do I need an SDK?

For the specification, no: it is HTTPS and JSON over standards your OAuth, A2A and MCP libraries may already cover. Link twoyoo has one for Node, `@twoyoo/connect`.

### Do I need an account?

Not for the specification, the kit or these files. Link twoyoo needs a twoyoo account, in closed beta.

### Can a static site do it?

Both ways need a server that can run code: for secrets, sessions and, if you offer actions, an MCP server. A single function is enough to start.

### Can my coding agent do all of it?

It can write and check the code. A person registers the app, sets the secrets and approves with a passkey. [Start here](https://xagentconnect.com/developers/quickstart.md).

## Agents

### Which agents can connect?

Any agent at a provider that speaks v0.1. twoyoo, in beta, is the first one, and also has an integration of its own. [The choices](https://xagentconnect.com/developers/agents.md).

### Can a self-hosted agent take part?

If it is reachable as a public HTTPS provider, yes. [Run your own provider](https://xagentconnect.com/developers/self-hosted.md) beside it. Others are an open question for a later version.

### How is this different from MCP or A2A?

It uses both. MCP describes and runs actions, A2A carries messages. xAgentConnect fixes how a site finds a person’s agent, gets permission and keeps the person in charge.

### Is it related to AgentConnect?

No, that is another project. [Related work](https://xagentconnect.com/developers/specification.md).

## Approval and safety

### Can a site act without the person?

No. v0.1 requires the owner’s approval for every reply and every action, and a provider that conforms sends nothing without it. In the draft of 0.2 every action still needs it, and the owner may sign a standing permission for a few fixed replies. A proposal for 0.3 lets the owner sign once for a few reviewed actions of a machine or an agent, within limits, and end it in one step.

### What comes after v0.1?

Version 0.2: v0.1 plus optional modules. The [candidate draft of 0.2](https://github.com/alanlapid/xagentconnect/blob/main/spec/xagentconnect-v0.2-candidate.md) is published for comments and is not a version yet. Six proposals for 0.3 are open for comments: [mandates](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md) for machines and agents, [delegated approvers](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md), [changing provider](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md), [the data for one task](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md), [small teams](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md), and [people](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md) at different providers who write to each other. On the way are both directions, then agent to agent, devices and machines. The [roadmap](https://xagentconnect.com/roadmap.md) has the order.

### Can my site verify that the person approved?

In v0.1 it can verify that the provider sent that exact call. The approval is the provider’s word, so keep your own permissions, and confirm anything irreversible yourself. [Section 9](https://xagentconnect.com/developers/specification.md). An optional module in the [candidate draft of 0.2](https://github.com/alanlapid/xagentconnect/blob/main/spec/xagentconnect-v0.2-candidate.md) lets the owner’s passkey sign the call for your site.

### What does a site learn about the person?

The handle, an identifier made for that site and what the person approves.

### Are payments covered?

No. They are outside v0.1.

## Using and changing it

### What may I do with the text and code?

The specification is CC BY 4.0. Code, schemas and examples are Apache-2.0.

### Is it stable?

v0.1 is a draft open for comments. Its changes are few and dated, in the text and in the changelog, and it stays as it is once final. A site and a provider use the highest version both speak. 0.2 is a [candidate draft](https://github.com/alanlapid/xagentconnect/blob/main/spec/xagentconnect-v0.2-candidate.md), and it leaves v0.1 as it is. See the [changelog](https://xagentconnect.com/developers/changelog.md).

### How do I report a problem or suggest a change?

Open an [issue on GitHub](https://github.com/alanlapid/xagentconnect/issues/new/choose), or write to <legal@xagentconnect.com>, with the section and the change you suggest. Report a security weakness [in private](https://xagentconnect.com/report-vulnerability). [Governance](https://xagentconnect.com/governance.md) says how a change is decided. The [open questions](https://xagentconnect.com/developers/specification.md) are a good place to begin.
