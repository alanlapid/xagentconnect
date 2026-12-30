# Proposal 0007: the playbook of a site

**Status:** proposal for v0.2, a draft for comments. Optional, and not part of v0.1: under v0.1 a site message never creates a proposal. **It works only on a connection made under version 0.2** (v0.1, 2.1). An optional extension offered alongside v0.1. A first implementation of both sides is in this repository, off by default (`experimental.playbook` in the provider starter kit and in the site starter kit); twoyoo, in beta, reads playbooks. Changed on 28 December 2026, while open for comments: `propose` may offer a single action, answered yes or no, at a provider that says that it takes one (sections 5 and 8).

**In version 0.2:** its normative sections are in the [final text of 0.2](../spec/xagentconnect-v0.2.md), by a written [decision](decision-0.2.md) taken before the comments closed. They stay open until 10 January 2027 and can reopen it. What 0.2 says does not change: another rule needs another version number.

**Comments:** 14 days from publication, under [GOVERNANCE.md](../GOVERNANCE.md). Closing date: 10 January 2027.

**Licence:** text under CC BY 4.0, examples under Apache-2.0, as for the specification.

Section numbers written as "v0.1, 8.2" are those of [v0.1](../spec/xagentconnect-v0.1.md); the others are of this text. Capitalised key words apply only to implementations that adopt this proposal.

## 1. The problem

A restaurant with a table that became free can write to a person's agent. It cannot offer the choice "Thursday or Friday", nor ask when the person will arrive, in a form that the person can answer with one decision. And the person cannot see beforehand what this site will start, nor allow one thing and not another.

v0.1 keeps sites from starting anything (v0.1, 8.2 rule 7) for a reason: whoever writes the request also chooses the words and the values. This proposal lets a site start a few known **moves**, declared in a public **playbook**, on a connection where the owner turned each one on. It changes nothing about who decides.

## 2. The five rules

1. **Everything starts off.** The owner turns each move on, for each site.
2. **Nothing changes without the owner's approval** of that very thing.
3. **The site sends data of a fixed shape.** Its text is never an instruction to the agent.
4. **The limits are enforced by the owner's provider**, whatever the site does or declares.
5. **Leaving is one step**, and what is pending is cancelled.

| Move | What the site does | What the owner does |
|---|---|---|
| `inform` | sends news about something of the owner's | reads it, or not |
| `ask` | asks for one datum: what, what for, until when, what the owner gets | gives it, gives less, or declines |
| `propose` | proposes one, 2 or 3 of its own actions, complete with their values | approves one, or none. With a single one: yes or no |
| `withdraw` | takes back a question or a proposal | nothing |

**Not covered, ever, by this proposal:** charging or anything that moves money (v0.1, 8.2 rule 9), negotiating a price, acting under a rule given beforehand ([proposal 0002](0002-standing-permissions.md)), offers and advertising.

## 3. Turning moves on and off

**Only under 0.2.** The version belongs to the grant (v0.1, 2.1). On a grant made under `0.1`:

- `agent_move` is an unknown member. The provider MUST ignore it, well formed or not, and answer as it answers any other message of that grant: no `agent_move_state`, no `-32602` for its form, and nothing that differs with what the owner chose or whether the provider has this proposal at all.
- No switch can be turned on, and nothing is prepared, asked or lent. The owner sees an ordinary message.
- A site MUST NOT send the member. It learns the version from its own grant, not from the answer.
- A person who connected under `0.1` has to connect that site again. The new grant starts with every switch off. A provider that let switches be turned on for grants of `0.1` MUST stop honouring them and MUST cancel what is pending under them.

- There is one switch for each pair of move and category of the playbook, for one grant. All are off by default. `withdraw` has none: it is always allowed.
- Turning on takes a fresh passkey assertion bound to the grant and to the exact entries of the playbook that the owner chose, on a screen of the provider that shows those entries, as the site's claims, and the limits.
- **A switch holds for the entry as the owner saw it.** If the site changes any member of the entry, the switch counts as off until the owner looks at the new one.
- Turning off, one or all, takes one press and no assertion. It takes effect at once and cancels what is pending under it.
- No site, message, model, API or assistant can turn a switch on. The owner's own software MAY turn one off.
- Switches end with the grant. A new grant, also one that replaces another, starts with none.
- Turning on MUST NOT bring up moves that arrived before.

The site is not told about any of this. It MAY explain to the person that the switches exist, and MUST NOT make a service depend on them.

## 4. The playbook

A site that uses this publishes one JSON document of at most 16 KB and 16 levels, served as `application/json` on its own origin without authentication, and names its address in its client metadata document (v0.1, 5):

`"agent_playbook_url": "https://restaurant.example/.well-known/agent-client/playbook.json"`

It is an https address with the origin of `client_id`, without query or fragment. Like actions, it needs `private_key_jwt`. A value that breaks this counts as absent.

```json
{
  "playbook_version": "1",
  "client_id": "https://restaurant.example/.well-known/agent-client/client.json",
  "sector": "reservations",
  "objective": "Keep bookings accurate and fill tables that become free.",
  "moves": [
    { "move": "inform", "category": "booking_status", "title": "News about a booking you have" },
    { "move": "ask", "category": "arrival_time", "title": "Ask when you will arrive for a booking you have",
      "purpose": "To hold your table", "benefit": "We do not give your table away if you come late",
      "datum": { "name": "arrival_time", "label": "The time you will arrive", "type": "time",
        "less": { "label": "Only whether you will be on time", "type": "choice", "choices": ["On time", "Later"] } },
      "max_keep_days": 2, "limits": { "per_day": 1 } },
    { "move": "propose", "category": "slot_released", "title": "Propose other times when a place becomes free",
      "reason": "You have a booking and a time near it became free",
      "tools": ["move_booking"], "limits": { "pending": 1, "per_day": 2, "max_days": 7 } } ] }
```

| Member | Rule |
|---|---|
| `playbook_version` | REQUIRED, `"1"` |
| `client_id` | REQUIRED, that of the site. A copy at another site is refused |
| `sector` | REQUIRED, `[a-z0-9_]{1,40}`. A hint, with no effect |
| `objective` | REQUIRED, one line, at most 280 characters. **A declaration only.** It gives the site nothing, and nobody checks it |
| `moves` | REQUIRED, 1 to 20 entries, each pair of `move` and `category` once |
| `move`, `category`, `title` | REQUIRED in each entry. `category` as `sector`; `title` one line, at most 80 characters |
| `limits` | OPTIONAL: `pending`, `per_day`, `max_days`, whole numbers from 1 to 1000. The provider applies the stricter of its own limit and this one (section 9) |
| `ask`: `purpose`, `benefit` | REQUIRED, one line each, at most 200 characters: what for, and what the owner gets |
| `ask`: `datum` | REQUIRED: `name` (`[a-z0-9_-]{1,40}`), `label` (80 characters), `type`, and OPTIONAL `less`, a coarser form of the same with its own `label` and `type` |
| `ask`: `max_keep_days` | REQUIRED, 1 to 30 |
| `propose`: `reason` | REQUIRED, one line, at most 200 characters: why the owner gets it |
| `propose`: `tools` | REQUIRED, 1 to 10 names of tools of the site. An option may use no other |

A line has no control characters or line separators. The types of a datum, with the JSON value each one has: `text` (one line, `max_length` 1 to 200, 200 if absent), `integer` (a number; `minimum`, `maximum`), `boolean` (`true` or `false`), `date` (`2027-01-31`), `time` (`20:30`), `email` (one address, at most 254 characters), `tel` (`+` and 7 to 15 digits with the country, without spaces: `+34600000000`) and `choice` (one of `choices`, 2 to 12 texts of at most 60 characters).

- A `name` may have `-`, so that the names of the HTML `autocomplete` attribute can be used where one fits, such as `given-name` or `street-address`. A name gives a datum no meaning that a provider can rely on, and a question under the names of that attribute for passwords, codes or payment data falls under section 7: a provider SHOULD NOT let the owner turn it on. The provider starter kit refuses to turn such a question on, by name; no list of names catches every one.
- `email` and `tel` say how a value is written. They do not say that it is the owner's, or that anybody checked it.
- The fixed words (purpose, benefit, reason) are here and not in each message, so that the owner reads them **before** turning the move on, and the site cannot improve them for the occasion.
- A provider MUST ignore an entry whose `move` it does not know, and MUST NOT show it. It MUST refuse a document that breaks a rule of this section, or that has a duplicate object key.
- The provider reads the playbook on a schedule that does not depend on the owner: about daily for every connection with actions. It MUST NOT read it because of a move, a decision or a page the owner opened. If it cannot be read, the last good copy serves for at most 48 hours; after that nothing new is prepared. `404` or `410`, or a metadata document without the member, mean that there is none, and every switch counts as off.

## 5. On the wire

All members are new and optional. There is no new endpoint at the provider and no new operation.

| Where | Member | Meaning |
|---|---|---|
| Client metadata | `agent_playbook_url` | where the playbook is |
| Provider metadata | `agent_playbook_versions_supported` | the versions it reads, `["1"]`. Absent means none |
| Provider metadata | `agent_playbook_single_option_supported` | `true`: it takes a proposal with one option. Absent, or anything else, means that it takes only 2 or 3 |
| `SendMessage`, `params.message.metadata` | `agent_move` | the move, below |
| Task, `metadata` | `agent_move_state` | `"received"`: the provider read the move of this message |
| Artifact, `metadata` | `agent_lent_datum` | a datum the owner lent (section 7) |

```json
{ "jsonrpc": "2.0", "id": 1, "method": "SendMessage",
  "params": {
    "message": {
      "messageId": "0f8c2a5e-6d1b-4a53-9d0e-3c2f7a1b9e44",
      "role": "ROLE_USER",
      "parts": [ { "text": "Two other tables became free for your booking R-20." } ],
      "metadata": {
        "agent_move": {
          "move": "propose",
          "category": "slot_released",
          "operation_id": "r20-free-1",
          "revision": 1,
          "subject": "R-20",
          "summary": "Two other tables became free for your booking R-20.",
          "expires_at": "2027-01-10T18:00:00Z",
          "if_ignored": "nothing_changes",
          "options": [
            { "option_id": "thu", "tool": "move_booking", "arguments": { "booking_id": "R-20", "slot": "2027-01-14T20:30" } },
            { "option_id": "fri", "tool": "move_booking", "arguments": { "booking_id": "R-20", "slot": "2027-01-15T20:30" } } ] } } },
    "configuration": { "returnImmediately": true } } }
```

| Member | `inform` | `ask` | `propose` | `withdraw` | Rule |
|---|---|---|---|---|---|
| `move` | yes | yes | yes | yes | one of the four. **Any other value is refused** |
| `category` | yes | yes | yes | | as in the playbook |
| `subject` | yes | yes | yes | | what it is about, `[A-Za-z0-9_.:-]{1,64}`, for example the number of the booking |
| `operation_id` | | yes | yes | yes | `[A-Za-z0-9_.-]{1,64}`, chosen by the site, unique within the connection |
| `revision` | | yes | yes | | whole number from 1 to 1,000,000 |
| `summary` | | yes | yes | | one line, at most 200 characters |
| `expires_at` | | yes | yes | | RFC 3339 with a time zone. The provider shortens it to its limit |
| `keep_until` | | yes | | | RFC 3339: until when the site wants to keep the datum. The provider shortens it to `max_keep_days` |
| `if_ignored` | | | yes | | what happens if the owner does nothing: `nothing_changes`, or `site_decides` if the site will then decide by itself |
| `options` | | | yes | | 2 or 3, different from each other. **One** only at a provider that lists `agent_playbook_single_option_supported` |
| `options[].option_id` | | | yes | | `[A-Za-z0-9_-]{1,32}`, unique in the message |
| `options[].tool`, `.arguments` | | | yes | | what `tools/call` would carry: a tool name `[A-Za-z0-9_.-]{1,64}` and an object of at most 8 KB and 16 levels, integers within ±(2^53 - 1) |

- One move for each message. The message MUST have a `text` part that makes sense without the move.
- A site MUST NOT send the member on a grant made under `0.1`, nor to a provider whose metadata does not list the version of the playbook. One that does not know it ignores it (v0.1, 2.1) and shows an ordinary message.
- **One option.** A provider that takes a proposal with a single option says so with `agent_playbook_single_option_supported`. One that does not say so MUST refuse it with `-32602`, like any other wrong number. So a site learns it from the metadata, before it sends anything and without learning anything about the owner. It MUST NOT send one option to a provider that does not list the member. There it can offer 2 or 3 real options, or write an ordinary message. It MUST NOT add an option that it does not mean, only to reach two. Nothing else changes: the version of the playbook stays `"1"`, no entry changes, and no switch has to be turned on again.
- On a grant made under `0.2`, a provider that supports this MUST refuse with `-32602`, as v0.1, 7.4, a member that breaks the rules of the table, a request with duplicate object keys, and one on a connection without `agent:act`. These checks look only at the request and at what the site knows about its grant. Unknown members are ignored.
- In **every other case** the Task MUST carry `"agent_move_state": "received"`, in the answer to `SendMessage` and to every `GetTask`: also when the switch is off, the category is not in the playbook, an option does not fit, the revision is old, a limit was reached, or the owner declined. The answer MUST NOT wait for that decision.
- A repeated `messageId` is the same message (v0.1, 7.1) and the same move.

## 6. Operations, revisions and withdrawal

A question or a proposal is one **revision** of an **operation**, within one grant.

- A higher revision replaces the pending one. A revision that is not higher than the last one seen is not prepared.
- **An approval is for one revision and one option.** It never carries over: a confirmation begun on an older revision is void.
- A newer question, or a newer proposal, about the same `subject` replaces the older one of the same move, whatever its `operation_id`.
- Once the owner decided or it expired, the operation is over. No later revision is prepared. The provider remembers that for at least 30 days, and nothing else that the site sends, such as many withdrawals, makes it forget sooner.
- `withdraw` ends the operation with all its revisions, also one that arrives later. It works whether or not anything is on, and cannot undo what the owner already approved.
- What was replaced or withdrawn is cancelled, says so to the owner, and does not count as refused.

## 7. A question, and the lent datum

A site MUST ask only for what it needs for something the person already has with it. It MUST NOT ask for passwords, codes, payment data, identity documents or health data and the like. Code cannot recognise all of these: the owner sees the words before turning it on and again when asked.

The screen shows what is asked, what for, what the owner gets, until when, and to whom. The owner can:

- **give it**, with the full form; or **give less**, with the form `less` if there is one, or for a shorter time;
- **decline**, or do nothing. After a "no" the provider does not show a question for the same datum (`datum.name`) of the same registrable domain for 90 days, also over a new grant.

Giving takes fresh user verification bound to the grant, the question, the form, the exact value and the end. The site then finds one more Artifact in the Task (v0.1, 7.2):

```json
{ "artifactId": "lent-1",
  "parts": [ { "text": "20:30" } ],
  "metadata": {
    "agent_lent_datum": { "operation_id": "r20-arrival", "revision": 1, "datum": "arrival_time",
      "form": "full", "value": "20:30", "keep_until": "2027-01-15T23:00:00Z" } } }
```

- `form` is `full` or `less`. `value` has the type that the playbook gives to that form.
- The provider MUST NOT hand it out after `keep_until`, or under a later grant.
- **The site MUST delete the datum, with every copy, at `keep_until` and when the connection ends**, whichever comes first. If the owner ends it at the provider, the site learns of it at its next request: while it holds a lent datum it MUST make one at least daily.
- The site MUST check that it answers its own question, keep it only for the declared purpose, and never keep it longer than it asked.

**No protocol can prove a deletion.** The provider MUST NOT tell the owner that the datum was deleted; it can say that the site has to delete it.

## 8. What the provider does with a move

After storing the message, in this order. **The first step that does not pass ends it**: the message stays in the inbox, and the owner can see there what the site did and why nothing was prepared.

1. `withdraw`: section 6. Nothing else below applies to it.
2. The switch of this move and category is on, and was when the message arrived.
3. `inform`: a notice, within the limits. With the switch off the message is in the inbox **without a notice**. Messages without a move stay as in v0.1.
4. `ask`, `propose`: it is not past `expires_at` or `keep_until`.
5. `propose`: every option uses a tool of the entry that is in the copy of `tools/list` last fetched for this `sub`, that the provider admits, and whose arguments pass v0.1, 8.2 rule 6. One option that does not fit ends the whole proposal. The provider MUST NOT contact the site because of a move (v0.1, 8.1).
6. Revision, subject and limits (sections 6 and 9), decided in one atomic step.
7. The provider creates the question or the proposal, with a mark, set by code, that the site started it.

**A model takes no part.** The text, the summary, the playbook, the names and the arguments are site data (v0.1, 7.3): they MUST NOT be given to a model that has tools, private data or memory. The owner's agent MAY get the identifier, a closed state and the fact that a site started it. The provider MUST NOT complete or correct a value. A message with a move MUST NOT get a standing reply (0002).

**Approving an option.** Everything in v0.1, 8.2 applies, except the sentence of rule 7 about the origin of a proposal. In addition:

- Every approval needs fresh user verification (v0.1, 8.2.1), with a challenge bound to that option. The approved option is an ordinary `tools/call` (v0.1, 8.3); the others are never sent. The site is told nothing if the owner chooses none.
- The screen MUST show every option with all its values, highlighted as written by the site; say that this site proposed them and that the owner did not ask; and show `if_ignored` in the provider's own words and the time left. No option is chosen beforehand.
- **Nobody chooses for the owner.** Neither the provider nor the owner's agent picks an option. If the agent does not know what the owner prefers, it asks the owner. If the owner has said what they prefer, the provider MAY show it beside an option, in its own words, as what the owner said. That approves nothing, marks nothing as chosen and hides no other option.
- **With one option the owner answers yes or no**, and a question of that kind is easier to push through than a choice. So, in addition:
  - "Yes" is the approval above, with its fresh user verification. "No" is one press, on the same screen, without a second question or a reason. It is as easy to see and to reach as "yes": the same size and weight, and no "later" in its place. Neither one is chosen, focused or run beforehand, or by a key or a time that runs out.
  - The question and both answers are in the provider's own words, and ask about the action: whether this action, with these values, is to be sent. No text of the site is in the question or on a button. A site could word it so that "no" sounds like a loss, or means "yes".
  - Doing nothing is a "no", never a "yes".
  - The limits of section 9 are the same, and a "no" counts in them like any other refusal. A site SHOULD put the options of one matter in one proposal, and not offer them one after the other.
- The `text` and the `summary` are not shown on that screen, which MAY link to the message. The `reason` is, as the site's claim, in the words the owner saw when turning the move on.
- Lists and notices MUST mark these as the site's. A notice cannot approve one, and carries no text of the site.
- If the switch is off, the grant has ended, or any option's tool has changed when the owner approves, it is cancelled and nothing is sent.

With [proposal 0001](0001-verifiable-owner-approval.md), the owner signs the same statement as for any other call, for the chosen option. It does not say who proposed it.

## 9. Limits

These are maximums of the provider, which MAY set lower ones. The playbook can only lower them.

| Limit | Value |
|---|---|
| Pending per grant | 1 question and 3 proposals. Proposals also count within the cap of v0.1, 8.2 rule 8 |
| Life of a question or a proposal | 14 days |
| Questions and proposals together, each day | 5 per connection; 10 per registrable domain and owner; 20 per owner |
| Notices of `inform`, each day | 10 per connection |
| The same options again | not for 24 hours, however the first one ended. An option the owner approved or refused does not come back within 24 hours in any other proposal |
| After a "no" to a question | 90 days |
| In a row refused, declined or expired | after 3, all questions and proposals of that site turn off until the owner turns them on again |

The limits of v0.1, 7.1 on messages apply as well. A proposal of a site MUST NOT stop the owner from starting one: if the cap of rule 8 is full, the oldest one of the site gives way.

## 10. Security considerations

| Threat | Stopped? | Notes |
|---|---|---|
| A site makes the agent run something, or give something | **Yes**, at a provider that follows this | Nothing leaves without the owner's approval of it |
| Injected text in any member | **Yes**, for the agent | No model reads it. It is inert text on a screen |
| A site changes the terms after they were seen | **Yes** | Switches are bound to the entry, approvals to the revision, the option and the tool's definition |
| A site asks or proposes what the owner would not want | **No** | This is the main new risk. The screen says who asks and shows every value. **A person can still approve without reading** |
| One option, or three, that are all bad for the owner | **No** | "No", or "none", is always there and has no cost at the provider. `site_decides` is the site's own word |
| A yes or no that pushes towards yes | **Limited** | The provider words the question, shows both answers alike and starts from neither (section 8). The `reason`, read when the move was turned on, is still the site's |
| Approval fatigue | **Limited** | Few, with an end, no bulk approval, off after three refusals |
| Site learning what the owner allows, saw or refused | **Limited** | Same answer in every case. An approved call or a lent datum tells what it tells. A site that takes an option off its list after it proposed it can work out that the owner approved, from the look at the list that v0.1, 8.1 asks for just before the call ([proposal 0013](0013-version-0.2.md), section 7) |
| A site keeps or passes on what was lent | **No** | It is a duty, and a copy cannot be detected. The owner can give less, or nothing |
| A site asks for a secret under a harmless label | **Partly** | The screen warns. A provider SHOULD refuse sites that do it |
| A false objective, purpose or reason | **No** | Shown as the site's claim |
| Many identities or grants of one site | **Limited** | Limits, and the 90 days, also by registrable domain |
| Another party writes in the site's name | As in v0.1 | It needs the access token. It can propose only tools of that site; whoever controls the site's origin controls its playbook |
| Stolen owner session | As in v0.1 | It can turn off, refuse and decline. It cannot turn on, approve or give |

**Privacy.** The provider learns a little more than a message says, and what the owner lends. The site SHOULD put in a move no personal data that the owner would not expect to see there. `objective`, `purpose` and the time limits do not by themselves make a processing lawful: the law that applies to the site stays as it is. This text has had no legal review.

## 11. Compatibility, and what v0.2 would change

Nothing in v0.1 changes, nor in its schemas. If accepted, v0.2 would add the members of section 5 to v0.1, 4.2, 5 and 7; the exception "or an action that the site proposed under a move the owner turned on" to v0.1, 8.2 rule 7, keeping "never from a tool result" (v0.1, 8.4); and the switches, screens, limits, threats and cases of this text.

It is separate from [proposal 0005](0005-agent-started-proposals.md), where an agent the owner chose starts the proposal. Neither gives anything to the other.

### Mapping to other protocols

The names were chosen so that a translation is short. **This is a note for whoever writes one. It claims no compatibility or conformance, and no translation exists or was tested.**

| Here | A2A extension | An approval of exact terms, as the Operations of the Personal Agent Protocol |
|---|---|---|
| `agent_move` in the message `metadata` | the same object under a key that starts with the extension's URI; the URI is declared in `capabilities.extensions` of the Agent Card and activated with the header `A2A-Extensions` | one operation |
| `agent_playbook_versions_supported` | `capabilities.extensions[].uri` and `params` | the extension and its version |
| `operation_id`, `revision`, `summary`, `expires_at` | as they are | the members of the same name |
| `options` | as they are | no equivalent known to us: one operation for each option, where approving one withdraws the others |
| approval of an option | the site gets a signed `tools/call`, outside A2A | approval of that revision |
| `withdraw` | as it is | cancelling the operation |

The A2A column follows its [page on extensions](https://a2a-protocol.org/dev/topics/extensions/), read in December 2026. For the other column **we have not checked the names against a published text of the Operations extension**. A direction differs too: here the site starts, inside a connection that the person made.

## 12. Conformance cases

All of these run in `npm test`, between the two starter kits, both by the same author (`site-kit/test/playbook.test.mjs`). An independent second implementation is still needed. The checker of this repository reads the published playbook document for its shape and, from 0.7.0, whether a provider keeps the two versions apart: on a connection of 0.1 a move, good or bad, gets the answer of any other message.

| # | Case | Expected |
|---|---|---|
| 1 | Proposal, then approval | one call, with exactly those arguments; the screen says who proposed it |
| 2 | Off; turned on without a passkey, for other moves, from another site, session or person | nothing prepared; not turned on |
| 3 | Turned off, connection ended or made again with one waiting; turned on with an earlier message | cancelled, and an earlier confirmation is void; none |
| 4 | Allowed, not allowed, repeated, over a limit, refused | the same answers to the site, and no request to it |
| 5 | Provider without this | v0.1 behaviour; the site knows from the metadata |
| 6 | Wrong form, unknown move, no option or four, duplicate key, inexact number, no text | `-32602`, the same whether or not the owner allows it |
| 7 | Unknown tool, arguments that do not fit; tool changed before the approval | none prepared; cancelled |
| 8 | Markup, instructions and invisible characters | inert on the screen; absent from events and from what agents can read |
| 9 | Approval without user verification, for another proposal, option or person | refused |
| 10 | `expires_at` past, near and too far | none; that time; 14 days |
| 11 | Same `messageId` at once; same options again; a store that fails half way | one proposal |
| 12 | Ten at once; six in a day | three wait; five prepared |
| 13 | Three in a row refused or left alone | turned off |
| 14 | Cap of rule 8 full when the owner asks | the owner's is created |
| 15 | Provider with standing replies turned on | the proposal waits, and the message gets no automatic reply |
| 16 | One option approved; none | only that one runs; nothing is sent, and a refused option does not return that day |
| 17 | New revision, old revision late, several at once, newer one on the same subject | the newest waits; an older confirmation is void |
| 18 | Withdrawn, also before the proposal arrives or with everything off | cancelled, does not come back; same answer |
| 19 | One switch on; one turned off; `inform` off | only that move; only its items; no notice |
| 20 | A datum given; value, form or end changed after the review; a provider's wrong Artifact | that value until that time; refused; ignored |
| 21 | Less given; declined; a datum of each type, and a value that is not of its type | that form; not asked again for 90 days, also over a new grant; given as that JSON type; refused |
| 22 | Left at the site, at the provider, or connected again | pending cancelled, lent datum deleted |
| 23 | The template | fits the schema and runs from end to end |
| 24 | Playbook changed, wrong, out of reach, gone | switch off; ignored; kept up to 48 hours; all off |
| 25 | Unknown moves and greedy limits in a playbook | not shown; the provider's limits |
| 26 | Any of cases 1 to 25 on a grant made under `0.1`: good, malformed or unknown moves | nothing prepared; the answer is that of an ordinary message, without `agent_move_state` and without `-32602` |
| 27 | Turning on, or approving something prepared earlier, on a grant of `0.1` | refused; what was pending is cancelled and nothing runs |
| 28 | Connecting again, from `0.1` to `0.2` and back | every switch off each time; under `0.1` nothing lent before can be read |
| 29 | One option: yes; no; left alone until its end | it runs once; nothing is sent, and it does not come back that day; the same. The site gets the same answers in the last two |
| 30 | The screen of one option | the question in the provider's words; "no" as visible as "yes"; nothing chosen beforehand; every value shown |
| 31 | One option, and a provider that does not list `agent_playbook_single_option_supported` | the site sends nothing, and can use an ordinary message; if it is sent, `-32602` |

## 13. Alternatives considered

1. **A tool result that proposes the next step.** v0.1, 8.4 forbids it and this keeps it so.
2. **An answer that says `off` or `declined`.** Useful to a site, and an oracle about the owner.
3. **Free text that the provider's model turns into an action.** It would put the site's words in front of a model that chooses.
4. **Only 2 or 3 options.** This text asked for it until 28 December 2026, because with one "yes" can become the only visible answer. But a site often has one thing to propose, such as "your battery is low: charge the car?", and an invented second option would be worse. Section 8 says how "no" stays visible.
5. **A new version of the playbook for one option.** Every site would have to publish two documents, or leave out the providers that read only the first. A member of the provider metadata breaks nothing.
6. **Purpose, benefit and reason in each message.** Section 4 says why not.

## 14. Open questions

1. *Decided on 28 December 2026:* one option is allowed, answered yes or no (sections 5 and 8). Comments on it are open like on the rest.
2. A site that adds a tool or changes its playbook waits up to a day. Should there be a way to ask for a new reading that says nothing about the owner?
3. Should a site that only informs and asks be able to use this without actions?
4. Should the owner be able to take a lent datum back without ending the connection?
5. Should an approved call carry the `operation_id` and `option_id`? It would help the site, and tell it that its message was read.
6. Is a passkey for each decision right, or does it train people to verify without reading?
7. Should categories and data come from a common list for each sector, so that a provider can show them in its own words and language?
8. Several data in one request. Today it is one datum for each question and one question at a time, which is slow where a booking needs a name, a phone and a time. If a request can carry several, the owner has to be able to give some and not others, and the answer must not become a form again.
9. Required or optional. Should a site say which data it cannot do without, and what happens without them? It helps the owner decide, and it is also pressure to give.
10. How far a datum is verified. The owner declares every value here. Should a datum say whether it is declared or verified, and by whom, when and how? A site must not read "verified" in what a provider only passed on.
11. Updates. Should a site be able to ask again when a datum may have changed, or the owner's provider to send the new value while it is lent? Both tell the site more than the first answer did.
12. Longer than 30 days. Some uses need it, such as a delivery address for a subscription. Should it be a longer limit, a renewal that the owner approves each time, or nothing?

**For later, outside this proposal:**

- Telling apart "not asked", "no answer" and "expired". Today the site gets the same answer in every case (section 5), so that it learns nothing about the owner. A site that has to act may need to know which one it was. Any change has to say what it reveals.
- Connecting agents of any protocol, and not only those whose provider follows xAgentConnect.
