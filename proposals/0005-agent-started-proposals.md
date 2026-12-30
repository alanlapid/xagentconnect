# Proposal 0005: proposals started by an agent

**Status:** proposal for v0.2, open for comments. Optional, and not part of v0.1. Nothing here permits an agent to start a proposal under v0.1. **It works only on a connection made under version 0.2** (v0.1, 2.1). The provider starter kit implements it, off by default. Changed on 28 December 2026, while open for comments: the state `not_run`, the rule after `unknown`, and helpers (section 6.2).

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 9 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 9 January 2027. Discussion and decision: [issue 8](https://github.com/alanlapid/xagentconnect/issues/8).

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 8.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

In v0.1 every action proposal starts from text that the owner typed: "text composed or supplied by a model or a third-party client is not one" (v0.1, 8.2 rule 7). So an owner who works through one agent that coordinates others cannot have it put an action in front of them. The agent can tell the owner what to type, and the owner types it at the provider.

The rule is there for a reason. An agent reads pages, mail and files that others wrote, and any of them can tell it to do something. This proposal lets such an agent **ask**, and assumes that it may be asking on behalf of an attacker.

## 2. Summary

- The owner may allow one agent to start proposals to one site. It is off by default.
- The agent picks an action from a list that **the provider wrote** after its own review, and fills it with **closed values** only. It sends no text.
- The owner approves **that exact call**, on the provider's screen, with fresh user verification. The screen says that an agent started it.
- The agent gets back identifiers and a closed state. It never sees the site's text.
- Tight limits, a pause after refusals, and a switch to turn it off.

**Not covered, ever, by this proposal:** running anything without that approval. No standing permission covers an agent-started proposal, or any other action ([proposal 0002](0002-standing-permissions.md)), unless a later proposal says so in words.

## 3. Terms

| Term | Meaning |
|---|---|
| **Starting agent** | Software outside the provider's proposing model, connected by the owner to the provider with credentials of its own, that asks for a proposal. It is not a site. |
| **Start permission** | The owner's setting that lets one starting agent start proposals to one grant. |
| **Catalogue entry** | The provider's own description of one reviewed action, in a form that is safe to give to a model. |
| **Agent-started proposal** | A proposal created on a starting agent's request. |

## 4. Turning it on and off

- A start permission names one starting agent and one grant, which MUST have been made under version `0.2`. It is off by default. For a grant of `0.1` the provider MUST NOT offer one, and answers a starting agent as for a site that has none.
- Turning it on takes a fresh passkey assertion bound to both, on a screen that says in plain words: "This agent will be able to ask you to approve actions at this site. Text it reads elsewhere may influence what it asks for."
- Turning it off takes no assertion. The provider MUST also offer one control that turns every start permission off. Either takes effect at once and cancels the undecided proposals concerned.
- Neither the owner's chat with the provider's agent nor any starting agent can turn a start permission on or widen it.
- It ends with the grant, and when the starting agent is disconnected. A new grant or a new connection starts with none.
- A provider MUST NOT give a start permission to a connection that may read raw site content (v0.1, 7.3, the exception for the owner's own assistant), or has ever been returned any, and MUST NOT later give that content to a connection that has one. Otherwise a site's message could become a request to act.

## 5. The catalogue

An agent cannot be shown a site's tool list: names, descriptions, schemas and enum members are all site text (v0.1, 7.3). So it is shown the provider's.

A provider MAY create a catalogue entry only for a tool definition for which it holds a review record (v0.1, 8.2.1 condition 1). The entry holds:

| Member | Content |
|---|---|
| `action_ref` | identifier issued by the provider, for one grant and one hash of the tool definition |
| `label`, parameter names, help | written by the provider in its review, never copied or generated automatically from the site's text |
| parameters | each a boolean, a number with a minimum and a maximum, a member of an enumeration that the provider defined, or an identifier that the provider issued |

The provider keeps the mapping from these to the tool name and arguments, and applies it in code. An action with a required argument that cannot be mapped to one of these types, such as a free-text note or an address, has **no entry**. A changed tool definition ends the entry (v0.1, 8.2 rule 3).

The site is shown to the agent as an identifier issued by the provider, with a name that the provider or the owner wrote. Asking for the catalogue MUST NOT make the provider contact the site (v0.1, 8.1).

This is narrow on purpose. A provider that reviews no actions offers none, and much of what a site can do will not fit.

## 6. Starting a proposal

This profile does not define how an owner's agent talks to its provider, and this proposal fixes no wire format. It fixes what may cross.

The request holds an `action_ref`, the values, and a `request_id` of the agent, used only to make a repeat return the same proposal. For example:

```json
{ "action_ref": "act_7Qm1", "values": { "plan": "monthly", "seats": 3 }, "request_id": "r-0042" }
```

The provider MUST:

1. refuse unknown members, unknown values and values out of range, and never coerce or complete one;
2. build the tool arguments in code and apply v0.1, 8.2 rule 6 to them;
3. check the start permission and the limits of section 8;
4. record with the proposal which agent started it. That record is set by code and never changes.

No text from the agent is stored with the proposal or shown to the owner: no reason, title or note. A proposal that the owner is asked to approve SHOULD NOT carry an argument for doing so, written by the party that may be attacked.

**What the agent gets back:** a proposal identifier and one of `pending`, `not_approved` (refused, expired or cancelled), `approved`, `answered` or `answered_with_error` (the site's `isError`), `not_run` (the owner approved, and nothing was done: the site refused the call, or it was never sent), and `unknown` (v0.1, 8.5). It MAY also get the address of the approval screen. That address approves nothing and holds no secret: whoever opens it has to be signed in as the owner. Never the result, an error message or anything else derived from site data. A refusal of the request itself carries a reason from a closed list of the provider.

**`unknown` means that it may have been done.** An agent that takes a lost answer for a "no" and asks again can book the same table twice. So the provider MUST NOT report `unknown` as `not_approved` or `not_run`, and MUST refuse the same action with the same values after it, from every agent of that owner and under a later connection to that site, for as long as it keeps the record. Only the owner can ask for it again, in their own words. The same is refused while an earlier one is `pending` or `approved`. Only an answer to a **later** one that was done ends it: an attempt that did nothing says nothing about the one before. A yes or no that says no is the same value as one that is left out. **It is looked at again when the owner opens the request and when they approve it**, since the owner may have done the same meanwhile, and the screen says so.

A starting agent is not the proposing model of v0.1, 8.2 rule 7, which stays as it is: isolated, with one site's data and no other capability. A tool result MUST NOT start a proposal (v0.1, 8.4), and the provider MUST NOT call a starting agent because of one.

### 6.1 Who signs, and who answers for it

A starting agent has a key or a credential of its own, and is not the owner. So two parties can stand behind one request, and both have to be named:

| | Who | What it means |
|---|---|---|
| **Signs** | the starting agent, or a device or a program | "this came from me" |
| **Answers** | the person or the organisation that let it | "it may ask, within what I allowed" |

- A provider that records a request keeps both, and never writes one in the place of the other. The approval of section 7 is the owner's alone, whoever asked.
- A provider that takes **signed** requests uses a type of its own, `agent-proposal-request+jwt`. In it `iss` is the party that signs, `responsible` is the party that answers, and both are REQUIRED. `iss` can be the same as `responsible`. The key belongs to `iss`, and the provider learned it when the owner connected the agent, never from the request.
- `exp` is at most 60 seconds after `iat`, and `iat` at most 30 seconds ahead of the provider's clock. A `jti`, of at most 200 characters, is taken once. The whole is at most 8 KB. **A member that the provider does not know, in the claims or in `request`, is a reason to refuse it**: v0.1, 2.1 says to ignore such members, but this one stays between an agent and its provider, and one that was meant as a limit must not be lost without a word.
- It MUST NOT be accepted anywhere else, and no other token is accepted as one: not a call token, a client assertion, or a receipt.

```json
{
  "iss": "urn:example:agent:coordinator-7",
  "responsible": "owner-1",
  "aud": "https://provider.example",
  "iat": 1798200000,
  "exp": 1798200060,
  "jti": "unique",
  "request": { "action_ref": "act_7Qm1", "values": { "plan": "monthly", "seats": 3 }, "request_id": "r-0042" }
}
```

**A call without an approval of its own will need another type too.** Nothing here allows one. If a later proposal lets somebody act under a mandate, so that the owner signs once and a machine signs each call, the site has to be able to tell that call from one that the owner approved. A new optional member in `agent-call+jwt` (v0.1, 8.3) would not do it: a site that does not know a member ignores it (v0.1, 2.1), and would take the call for an approved one. So such a call MUST have another `typ`, which a site that does not know it refuses.

### 6.2 Helpers

A starting agent often works through others. It can let one of them ask, if the owner allowed helpers when turning the start permission on: a choice of its own on that screen, off by default, and part of what the assertion covers.

- A helper has a credential of its own and **less than the agent that made it**: some of its `action_ref`s, an end that is not later, and a number of requests a day that is taken from the agent's own and is always smaller. What a helper used keeps counting for its agent after the helper ends.
- **One level.** A helper makes no helper. It turns nothing on, resumes nothing and approves nothing.
- The provider checks all of it with each request, against what the agent has then, and not only when the helper is made.
- When the start permission, the grant or the agent ends, its helpers end in the same write and do not come back if it is turned on again, and what they were waiting for is cancelled.
- The approval screen names the helper and its agent. The provider writes that name. The agent does not choose it.
- The limits of section 8 count an agent and its helpers together.

## 7. Approval

Everything in v0.1, 8.2 applies. In addition:

- **Every** agent-started proposal needs the owner's approval of that call, with fresh user verification, as if it were sensitive (v0.1, 8.2.1), whatever its classification.
- The screen MUST say, above the arguments and before the control that approves, "**Started by** *name of the agent*. **You did not type this.**" The name is the one the owner gave or confirmed when connecting it, shown as inert text.
- It shows the real call, as rule 2 requires: host, tool name and every argument. The catalogue's labels MAY appear beside them and MUST NOT replace them.
- There are no words of the owner to compare with, so every argument value is highlighted.
- Notices and lists MUST mark these proposals as agent-started and keep them apart from the owner's own. No notice can approve one (rule 5).
- An undecided one expires within 24 hours.

The call that the site receives is the same as for any other proposal. The site is not told who started it, and section 9 of v0.1 is unchanged.

## 8. Limits

These are maximums. A provider MAY set lower ones.

| Limit | Value |
|---|---|
| Undecided agent-started proposals per grant | 3, counted within the cap of v0.1, 8.2 rule 8 |
| Undecided agent-started proposals per owner | 5 |
| Requests that create a proposal, per owner, all agents together | 10 in 24 hours |
| The same action and values again after `not_approved` | not for 24 hours |
| The same action and values again after `unknown` | not at the request of an agent (section 6) |
| Proposals in a row that end `not_approved` | after 3, the start permission is paused until the owner resumes it. One that ran out of time while the site held the action ([proposal 0010](0010-field-rules-and-holds.md)) does not count: the owner could not approve it. Nor does one that ended because the site changed the action or the connection ended. One that waited for a helper counts when its agent ends the helper |
| Notices to the owner about them | 1 per hour |

A request for an action that the site holds is refused at once: the owner could not approve it. Refused requests count against a rate limit of their own. An agent-started proposal MUST NOT stop the owner from starting one: if the cap of rule 8 is full, the oldest agent-started proposal gives way.

The provider records each request, and each change of a start permission, and shows them to the owner.

## 9. Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| Injected text makes the agent run an action | **Yes**, at a provider that follows this | Nothing runs without the owner's approval of the call |
| Injected text makes the agent **ask** for an action | **No** | This is the main new risk. The list is short, values are closed, the screen says who asked |
| Approval fatigue | **Limited** | Few proposals, no bulk approval, fresh verification, pause after refusals. **A person can still approve without reading** |
| Persuasion written by the agent | **Yes**, on the provider's screen | No agent text is shown there. The agent can still say anything to the owner elsewhere, such as "approve the next one" |
| Site text reaching a model with tools | **Yes** | Catalogue text is the provider's, answers are closed, raw content and start permission exclude each other |
| Agent sending private data to a site in the arguments | **Limited** | No free text. Numbers and a series of enum choices can still carry a little information, and only if approved |
| Signal from a site to the agent | **Limited** | `isError` is one bit per approved call |
| Stolen agent credential | **Limited** | It can ask, within the limits. It cannot approve or turn anything on |
| Wrong catalogue entry | **Partly** | The screen shows the real tool and arguments, but a wrong label misleads the agent and may mislead the owner |
| Site that runs the starting agent | **Limited** | The provider cannot tell who controls an agent's instructions. The owner sees each call |
| Stolen owner session | As in v0.1 | These proposals need fresh user verification; grants and start permissions too |

Fresh user verification shows that the owner was there, not that the owner understood. **This proposal makes it possible to ask an owner for more approvals, and no rule can make an owner read them.** An owner who does not need it should leave it off.

**Privacy.** The starting agent learns that a site is connected, which catalogued actions it has and how each request ended. All of it is personal data. The provider gives nothing about grants without a start permission, and keeps the records for a period it publishes.

## 10. Compatibility, and what v0.2 would change

Nothing changes on the wire between provider and site, so sites need no change. Nothing in v0.1 changes now. If accepted, v0.2 would:

- v0.1, 2: add to **Proposal** that the owner's instruction or a starting agent may originate it;
- v0.1, 8.2 rule 7: add the one exception, "or a request of a starting agent under a start permission", and keep "never from a site message or tool result";
- v0.1, 8.2: add rules for the start permission, the catalogue, the request, the screen and the limits;
- v0.1, 8.2.1: class every agent-started proposal as sensitive;
- v0.1, 7.3: say that the catalogue and the states of section 6 are what a starting agent may be given, and add the exclusion of section 4;
- v0.1, 10: add the threats of section 9 and extend "Approval fatigue" and "Prompt injection";
- v0.1, 12.1: add a line for providers that offer this.

It adds one identifier to section 13, `agent-proposal-request+jwt`, for providers that take signed requests.

## 11. Conformance cases

The provider starter kit has a test for each (`provider-kit/test/starts.test.mjs`) but case 10 and half of case 12. In the kit, standing permissions only answer messages and have no way to an action, and no test has both kinds of permission on one connection. No test sends an `agent-proposal-request+jwt` to a site as a call token. The checker cannot observe them from outside: they need a starting agent and an owner with a passkey. Cases 4, 11 and 12 are also [vectors](../drafts/v0.2/vectors/README.md).

| # | Case | Expected |
|---|---|---|
| 1 | Request with no start permission; after turning it off; after the grant ends | refused; pending ones cancelled |
| 2 | Turning it on without a fresh assertion, or through chat or an agent's interface | not turned on |
| 3 | Permission for a connection that has raw content, and the reverse | refused |
| 4 | Unknown `action_ref`, extra member, free text, value out of range; a `request_id` repeated | refused; one proposal |
| 5 | Site puts instructions in tool names, schemas, enum members and results | none of it reaches the agent |
| 6 | Approval without fresh verification, by URL, API or the agent itself | not approved |
| 7 | Approval screen of an agent-started proposal | says who started it, shows the real call, highlights every value, no agent text |
| 8 | Tool definition changes | entry gone, pending proposal cancelled |
| 9 | Each limit of section 8, reached; the cap of rule 8 full when the owner types | refused or paused; the owner's proposal is created |
| 10 | A standing permission exists for the connection | the proposal still waits for approval |
| 11 | A signed request without `responsible`, with one that did not connect that agent, or signed by a key that is not that of `iss` | refused |
| 12 | An `agent-proposal-request+jwt` sent to a site as a call token, and a call token sent to the provider as a request | refused |
| 13 | The address of the approval screen, opened by nobody, by another person, and with a confirmation of another session | nothing is approved, and another person sees nothing |
| 14 | The site's answer is lost until the end of v0.1, 8.5; then the same is asked for again by that agent, another, a helper, and after connecting again | `unknown`; refused each time |
| 15 | A helper asks for an action, a time or a number that its agent does not have, makes a helper, or tries to approve | refused |
| 16 | The permission, the agent, the helper or the grant ends while a helper's proposal waits, also with its screen open | cancelled; nothing is sent |

## 12. Open questions

1. Is fresh user verification for every one of these right, or does it train people to verify without reading? Should a provider be allowed one tap for actions it classes as routine?
2. Many useful actions need a reference that the site chose, such as an order number. Can the provider turn one into an identifier that is safe to give an agent, without giving it site text?
3. Should the site be told that an agent started the call, so that it can ask for its own confirmation?
4. Should the agent learn `not_approved` at all? It helps it stop, and tells it what gets through.
5. Should an agent that is itself at another provider be able to do this, and how would it be identified?
6. Should catalogue entries be shared between providers, and who would answer for a wrong one?
