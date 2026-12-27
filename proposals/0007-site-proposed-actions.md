# Proposal 0007: actions proposed by a site

**Status:** proposal for v0.2, a draft for comments. Optional, and not part of v0.1: under v0.1 a site message never creates a proposal. A first implementation of both sides is in this repository, off by default: the provider starter kit (`experimental.siteProposals`) and the site starter kit (`experimental.siteProposals`).

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). The closing date and the issue are added when it is published.

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 8.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

A shop can tell a person's agent that an order has not shipped and can still be put on hold. It cannot offer the button. The person has to read the message, then type an instruction to their agent, which becomes the very call the shop had in mind (v0.1, 8.2 rule 7).

The rule is there for a reason: whoever writes the request also chooses the words and the values, and a site is a stranger to the provider. This proposal lets a site **ask**, on a connection where the owner allowed it, and changes nothing about who decides.

## 2. Summary

- The owner allows one site to propose actions, with a passkey. It is off by default and one press turns it off.
- The site adds the name of one of its own tools and the exact arguments to an ordinary message. The provider checks them against the site's own tool list.
- The provider shows the call on its own approval screen, says that the site proposed it, and the owner approves or refuses **that exact call**, by the rules of v0.1, with fresh user verification.
- The site gets one fixed answer: the provider read it. It never learns whether the owner allows this, saw it or refused.
- Few of them, short lived, each one once.

**Not covered, ever, by this proposal:** running anything without that approval, by a standing permission ([proposal 0002](0002-standing-permissions.md)) or in any other way; actions that move money (v0.1, 8.2 rule 9); and advertising (section 4).

## 3. Turning it on and off

- The owner's setting, the **site permission**, covers one grant. It is off by default.
- Turning it on takes a fresh passkey assertion bound to that grant, on a screen of the provider that says what the site will be able to do, that nothing runs by itself, and that the site writes every value.
- Turning it off takes one press, no assertion. It takes effect at once and cancels the undecided proposals of that site.
- No site, message, model, API or assistant can turn it on. The owner's own software MAY turn it off.
- It ends with the grant. A new grant, also one that replaces another, starts without it.
- Turning it on MUST NOT create proposals from messages that arrived before.

The site is not told about the setting. A site MAY explain to the person that it exists, and MUST NOT make a service depend on it.

## 4. What a site may propose

A site MUST propose an action only about **something the person already has with it**: an order, a booking, an account, a request of theirs. It MUST NOT use this for advertising, offers, renewals the person did not ask about, surveys, or to bring the person back. It MUST NOT propose an action that moves money.

Code cannot tell advertising from service. What limits it is that the owner sees who asks, can turn it off with one press, and that refusals turn it off by themselves (section 8). A provider MAY withdraw the option from a site that breaks this rule, without telling the site.

## 5. On the wire

All members are new and optional. Nothing else changes: no new endpoint, no new operation.

| Where | Member | Meaning |
|---|---|---|
| Provider metadata | `agent_site_proposals_supported` | `true` if this provider reads proposed actions. Absent means no |
| `SendMessage`, `params.message.metadata` | `agent_proposed_action` | the action, below |
| Task, `metadata` | `agent_site_proposal` | `"received"`: the provider read the action of this message |

```json
{ "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": {
    "message": {
      "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
      "role": "ROLE_USER",
      "parts": [ { "text": "Your order A-100 has not shipped yet. You can still put it on hold." } ],
      "metadata": {
        "agent_proposed_action": {
          "tool": "hold_order",
          "arguments": { "order_id": "A-100" },
          "expires_at": "2027-01-10T18:00:00Z" } } },
    "configuration": { "returnImmediately": true } } }
```

| Member | Rule |
|---|---|
| `tool` | REQUIRED. The name of a tool of the site, `[A-Za-z0-9_.-]{1,64}` |
| `arguments` | REQUIRED. The object that `tools/call` would carry, at most 8 KB and 16 levels. Integers within ±(2^53 - 1) |
| `expires_at` | OPTIONAL. RFC 3339 with a time zone. After it the proposal is of no use |

- One action for each message. The message MUST have a `text` part that makes sense without the action, because the owner may see only that.
- The site MUST NOT send the member to a provider whose metadata does not say `true`. One that does not know it ignores it (v0.1, 2.1) and shows an ordinary message.
- A provider that supports this MUST refuse with `-32602`, as v0.1, 7.4, a member that breaks these rules, a request with duplicate object keys, and one on a connection without `agent:act`. These checks look only at the request and at what the site knows about its grant.
- In **every other case** the Task MUST carry `"agent_site_proposal": "received"`, in the answer to `SendMessage` and to every `GetTask`: also when the owner has not allowed proposals, the action does not fit, it is a repeat or a limit was reached. Any of these would tell the site something about the owner. The answer MUST NOT wait for that decision, so that its timing does not tell either.
- A repeated `messageId` is the same message (v0.1, 7.1), and creates no second proposal, whatever it carries.

If the owner approves, the site receives an ordinary `tools/call` (v0.1, 8.3), with nothing that ties it to the message. If not, it receives nothing.

## 6. What the provider does with it

After storing the message, in this order. **The first step that does not pass ends it**: the message stays in the inbox like any other, and the owner can see there that an action was proposed and why none was prepared.

1. The site permission is on, and was when the message arrived.
2. It is not past `expires_at`.
3. The tool is in the copy of `tools/list` last fetched for this `sub`, it is one the provider admits, and the arguments pass v0.1, 8.2 rule 6. The provider MUST NOT contact the site because of the proposal (v0.1, 8.1). The list is read again, and compared, right before an approved call, as for every other.
4. The limits of section 8.
5. The provider creates the proposal, with a mark, set by code, that the site started it.

**A model takes no part.** The text, the name of the tool and the arguments are site data (v0.1, 7.3): they MUST NOT be given to a model that has tools, private data or memory, and no model is needed to fill in or judge anything. The owner's agent MAY get the identifier, a closed state and the fact that a site started it. The provider MUST NOT complete or correct an argument.

A message that carries an action MUST NOT get a standing reply (0002): treat it as a risk signal.

## 7. Approval

Everything in v0.1, 8.2 applies, except the sentence of rule 7 about the origin of a proposal. In addition:

- **Every** proposal of a site needs fresh user verification, as if it were sensitive (v0.1, 8.2.1), whatever its classification.
- The screen MUST say, above the control that approves, that this site proposed the action and that the owner did not ask for it, with the site's host rendered as in v0.1, 7.2.
- There are no words of the owner to compare with, so every argument value is highlighted as written by the site.
- The site's message is not shown on that screen, which MAY link to it. The party that wants the approval SHOULD NOT argue for it beside the button.
- Lists and notices MUST mark these proposals as the site's. A notice cannot approve one, and carries no text of the site.
- An undecided one expires after 24 hours, or at `expires_at` if that is earlier.
- If the site permission is off, the grant has ended or the tool has changed when the owner approves, the proposal is cancelled and nothing is sent.

With [proposal 0001](0001-verifiable-owner-approval.md), the owner signs the same statement as for any other call. It does not say who proposed it.

## 8. Limits

These are maximums. A provider MAY set lower ones.

| Limit | Value |
|---|---|
| Undecided proposals of the site, per grant | 3, counted within the cap of v0.1, 8.2 rule 8, also when several arrive at once |
| Per connection; per registrable domain and owner; per owner | 5; 10; 20 in 24 hours |
| The same tool and arguments again | not for 24 hours, however the first one ended |
| In a row refused or expired | after 3, the site permission turns off until the owner turns it on again |

The limits of v0.1, 7.1 on messages apply as well. A proposal of a site MUST NOT stop the owner from starting one: if the cap of rule 8 is full, the oldest one of the site gives way.

## 9. Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| A site makes the agent run something | **Yes**, at a provider that follows this | Nothing runs without the owner's approval of that call |
| Injected text in the message or the arguments | **Yes**, for the agent | No model reads them. They are inert text on the screen |
| A site asks for something the owner would not want | **No** | This is the main new risk. The screen says who asks, and shows every value. **A person can still approve without reading** |
| Approval fatigue | **Limited** | Few, short lived, no bulk approval, and off after three refusals |
| Misleading description of a tool | **Partly** | It is labelled as the site's claim, as in v0.1. What the server does with the call cannot be seen from outside |
| Persuasion in the arguments | **Partly** | Free text in an argument is shown, escaped and highlighted. A provider MAY refuse tools with free text |
| Persuasion in the message or on the site's own page | **No** | The site can always write to the person. It is not beside the button |
| Site learning whether the owner allows this, is there or refused | **Limited** | Same answer in every case. An approved call tells the site what it tells today, and here it can also guess that the owner reads its messages |
| Many identities or grants of one site | **Limited** | Limits also by registrable domain and by owner |
| Another party writes in the site's name | As in v0.1 | It needs the access token of the connection. It can propose only tools of that site, and the owner still decides |
| Stolen owner session | As in v0.1 | It can turn this off and refuse, and cannot turn it on or approve |

**Privacy.** The provider learns from the site a little more than a message says: an action and its values. It keeps them as long as the message. The site SHOULD put in the arguments no personal data that the owner would not expect to see there.

## 10. Compatibility, and what v0.2 would change

Nothing in v0.1 changes, nor in its schemas. A provider without this ignores the member; a site without it never sends one. If accepted, v0.2 would:

- v0.1, 4.2 and 7.1, 7.2: add the members of section 5;
- v0.1, 8.2 rule 7: add the one exception, "or an action that the site proposed under a site permission", and keep "never from a tool result" (v0.1, 8.4);
- v0.1, 8.2: add the site permission, the screen and the limits;
- v0.1, 8.2.1: class every proposal of a site as sensitive;
- v0.1, 10 and 12: add the threats and cases of this text.

New identifiers: `agent_site_proposals_supported`, `agent_proposed_action` and `agent_site_proposal`.

It is separate from [proposal 0005](0005-agent-started-proposals.md), where an agent the owner chose starts the proposal. Neither gives anything to the other: a starting agent MUST NOT be told what a site proposed beyond section 6.

## 11. Conformance cases

All of these run in `npm test`, between the two starter kits, both by the same author (`site-kit/test/proposals.test.mjs`). An independent second implementation is still needed. The checker of this repository does not look at any of it.

| # | Case | Expected |
|---|---|---|
| 1 | Proposal, then approval | one call, with exactly those arguments; the screen says who proposed it |
| 2 | Permission off; turned on without a passkey, from another site, session or person | no proposal; not turned on |
| 3 | Turned off, connection ended or made again with one waiting; turned on with an earlier message | cancelled, and an earlier confirmation is void; none |
| 4 | Allowed, not allowed, repeated, over a limit, refused | the same answers to the site, and no request to it |
| 5 | Provider without this | v0.1 behaviour, byte for byte but for identifiers and times; the site knows from the metadata |
| 6 | Wrong form, duplicate key, inexact number, no text | `-32602`, the same whether or not the owner allows it |
| 7 | Unknown tool, arguments that do not fit; tool changed before the approval | none prepared; cancelled |
| 8 | Markup, instructions and invisible characters in the text and the values | inert on the screen; absent from events and from what agents can read |
| 9 | Approval without user verification, for another proposal or by another person | refused |
| 10 | `expires_at` past, near and too far | none; that time; 24 hours |
| 11 | Same `messageId` at the same moment; same action again; a store that fails half way | one proposal |
| 12 | Ten at once; six in a day | three wait; five prepared |
| 13 | Three in a row refused or left alone | turned off |
| 14 | Cap of rule 8 full when the owner asks | the owner's is created |
| 15 | Provider with standing replies turned on | the action waits, and the message gets no automatic reply |

## 12. Alternatives considered

1. **A tool result that proposes the next step.** Shorter, and it would chain one approval to the next. v0.1, 8.4 forbids it and this keeps it so.
2. **A `data` part instead of `metadata`.** A provider that does not know it would show JSON to the owner. Metadata is ignored.
3. **An answer that says `off` or `not_allowed`.** Useful to a site, and an oracle about the owner.
4. **Free text that the provider's model turns into an action.** It would put the site's words in front of a model that chooses. The site knows its own tools: it can name one.

## 13. Open questions

1. A site that adds a tool and proposes it at once finds an old copy of its list at the provider, for up to a day, and is not told. Should there be a way to ask for a new reading that says nothing about the owner?
2. Should an approved call carry the `messageId` it came from? It would help the site, and tell it that its message was read.
3. Should the statement of proposal 0001 say who proposed the call?
4. Should `agent_proposed_action` say what it is about, from a closed list such as an order or a booking, so that the provider can show it in its own words?
5. Are the limits right for a site that people use every day?
6. Is a passkey for each one right, or does it train people to verify without reading?
