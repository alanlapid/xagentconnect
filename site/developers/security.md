# Security.

Each attack beside the normal flow, and the defence v0.1 requires of providers and sites.

## A handle that looks alike

### Normal

**Diagram: Normal: the real handle.** Alan types alan@provider.example. The site shows it in full, consent happens at that provider, and the site checks that the returned handle matches.

### Attack

**Diagram: Attack: a lookalike.** A stranger connects as alan@provlder.example. The site shows the full handle and never matches accounts by resemblance, so nothing of Alan's is reached.

[Section 3](https://xagentconnect.com/developers/specification.md) and [6.4](https://xagentconnect.com/developers/specification.md).

## Text that tries to give orders

### Normal

**Diagram: Normal: a message.** A site sends a message. It stays on the far side of a trust boundary, with no tools, private data or memory. You read it and approve any reply.

### Attack

**Diagram: Attack: injected orders.** A site sends text telling the agent to hand over contacts. It is read where there are no tools or private data, is never an instruction, and nothing leaves.

Links in site text are inert, apart from the site’s own origin in a tool result, shown in full. A reply screen shows who receives it. [Section 7](https://xagentconnect.com/developers/specification.md).

## An action you did not approve

### Normal

**Diagram: Normal: your request.** You ask your agent to cancel an order. The provider shows the exact call. You approve and the site receives that signed call once.

### Attack

**Diagram: Attack: a changed tool.** After you approve, the site changes the tool. The provider reads the tool list again before sending, sees the difference and cancels the proposal.

[Section 8](https://xagentconnect.com/developers/specification.md).

## What each proof shows

| Proof                       | What it shows                               | Who checks   |
|-----------------------------|---------------------------------------------|--------------|
| Signed call token           | The provider sent this exact request        | The site     |
| The owner’s approval        | The provider’s word that the owner approved | The provider |
| The site’s own confirmation | The person confirmed on the site            | The site     |

So a site keeps its own authorization, and asks for its own confirmation before anything irreversible or financial. [Section 9](https://xagentconnect.com/developers/specification.md).

## Your part

- Read the whole handle.
- Read every argument before you approve.
- Revoke what you no longer use.

## Report a problem

Write privately to <legal@xagentconnect.com> with the section, who the attacker is, what they can do and the change you suggest. [What to include and what you can expect](https://xagentconnect.com/report-vulnerability). The full threat table is in [section 10](https://xagentconnect.com/developers/specification.md).
