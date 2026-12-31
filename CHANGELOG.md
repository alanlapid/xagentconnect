# Changelog

## 0.2: final

[The text](https://xagentconnect.com/spec/0.2/) is v0.1, unchanged, plus eleven proposals: ten optional modules and two rules for whoever announces 0.2. The [decision](https://github.com/alanlapid/xagentconnect/blob/main/proposals/decision-0.2.md) has the reasons, for and against.

- **It was decided before its comments closed.** They stay open until 9, 10 or 11 January 2027 and can reopen the decision. A change comes out as a version with another number, because a final one stays as it is.
- **There are not yet two independent implementations.** Both starter kits, the site reference and twoyoo are by the author of the text.
- **Its own schemas and vectors**, with addresses that stay: [schemas](https://xagentconnect.com/schemas/0.2/index.json) and [vectors](https://xagentconnect.com/conformance/vectors/0.2/index.json). The addresses of the draft go on working.
- **Against the last draft, no requirement of 0.2, schema rule or identifier of a module changed.** What was only about 0.3 is not in the final text and stays in the proposals: a paragraph and half a paragraph of 0003, one paragraph of 0013, and the exception of 0010, section 5, for a change of provider (0017). So in 0.2 no hold follows the person to a connection with another provider or another (`iss`, `sub`); after connecting again with the same pair it goes on (0010.5). Part 3 has one more clarification, C.24: a change of tariff moves money, so it stays out of scope, also when the site asks for its own confirmation. It was added when the version was closed, and comments on it go to [issue 16](https://github.com/alanlapid/xagentconnect/issues/16) until 11 January 2027.
- **Open for a later version:** types for amounts of money and for times with a zone, and a way to say in the file of a case that the outcome of a call is unknown.

## 0.1: open for review

The first edition, a draft open for comments. Its changes are dated below and in the specification (2.2). Once it is final, its text and schemas stay as they are (2.1).

### Checker 0.16.0, in provider kit 0.1.0-preview.18: every draft for 0.3, and inbox-only sites say so

In the repository and the kit download. **Provider kit 0.1.0-preview.18 is not on npm yet.** Until it is, `npm install xagentconnect-provider-kit@preview` brings 0.1.0-preview.17 with checker 0.15.1, which has nothing of this section and does not know the new options. To use them now, run the checker of the [download](https://xagentconnect.com/developers/kit) or of the repository.

- **Changed: a site without actions gets `pass` only with `--inbox-only`.** The checker cannot tell a site that has no actions from one that hides them from it, and until now both got `pass` on their client metadata alone. Without the option the result is now `incomplete`, with `actions` in `missing`. If your site takes messages only, add the option to the command that you run. The short form, `site <client_id URL>`, still exits with 0 whenever nothing failed, also when the result is incomplete: in a script, use `--site`. `--inbox-only` on a site that does publish actions is a warning and changes nothing else.
- **New: the drafts for 0.3 that were not looked at.** The data for one task ([0008](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md)) with `--data`, changing provider ([0017](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md)) with `--provider-change`, people ([0015](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md)) with `--people`, and small teams ([0019](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md)) at a site that takes delegated approvers. [What each covers](https://xagentconnect.com/developers/conformance#the-drafts-of-03). A provider that names one of the first three in its metadata gets some new checks also without the options.
- **For people, the checker is a second provider.** It publishes its own documents and keys, and your provider reads them. Requests that must be refused go to addresses that nobody has; with `--people`, you accept a contact, answer one message and end it. If the run stops half way, the checker ends the contact. An inbox that answers `503` is asked again, and one that goes on so leaves the result incomplete, with no fault.
- **For small teams, the checker ends what it made and says if it could not.** It tries at most four other actions of the site, and sees whether the end of one delegation ends others, also at a site with a single action.
- **`module-vectors.mjs` also runs 0008, 0014, 0016, 0017 and 0019**, against code in any language. The npm package has their vectors from 0.1.0-preview.18.
- `npm test` skips no attack test any more. The one that it left out was that of the inbox-only site.
- `createStandalone` and `startDev` of the provider kit take `people`, the settings of 0015. Nothing changes if you do not pass it.
- Nothing in v0.1, 0.2 or the drafts changes, nor the identifiers that the checks had.

### Checker 0.15.1, in provider kit 0.1.0-preview.17: every faulty client assertion on a code of its own

Provider kit 0.1.0-preview.17 is on npm, published on 31 December 2026. It carries this checker, which is also in the repository and the kit download, and the fix below for the button after a change of provider.

- **Fixed: a faulty provider could get `pass`.** A provider may spend a code at the first request it refuses. With `--connect`, the checker then tried one of eight faulty client assertions on a good code and left the other seven as `SKIP`, with nothing in `missing`. So a provider that verified only the signature of an assertion at a code exchange passed. Now each of the eight gets a code of its own, and that provider fails.
- **For a provider that spends codes this way, the person allows nine more connections** instead of two. They can be skipped: `missing` then holds `connection.codes` and the result is `incomplete`. A provider that keeps the code when it refuses a client assertion, as the starter kit does, is asked for no more connections than before.
- If your provider spends codes this way and passed with an earlier version, run the check again.
- Nothing in v0.1 changes, nor the identifiers of the checks or the form of the report. `npm test` runs the attack test that held this case.

### Provider kit: after a change of provider, the button of a site opens the site

For proposal [0017](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md), section 6. Only with `experimental.providerChange`. In the repository, and on npm from provider kit 0.1.0-preview.17.

- **Fixed: in Chrome and other Chromium browsers, "Open it to connect again" did nothing.** The page allows its forms to go to the provider only (`form-action 'self'`), and those browsers apply that also to where the answer to a form leads, so the redirect to the site was stopped. The button now answers with a page of the provider that names the site and goes on to it by itself, with a link to the same address. The policy is as it was, and no site of a list is ever in it. The address is still the one that the provider reads from the site: its door, or its front page, with nothing about the person. Found in a rehearsal, and now tried in a real browser: `provider-kit/test/change-browser.mjs`.
- With `local.origins`, the button opens the site at its address on your machine, as the consent already did.

### On npm: provider kit 0.1.0-preview.16 and website kit 0.1.0-preview.8

- Both were published on 30 December 2026, as `latest` and `preview`. They bring to npm what the sections below say of them, with checker 0.15.0 in the provider kit. Provider kit 0.1.0-preview.14 and 0.1.0-preview.15 and website kit 0.1.0-preview.6 and 0.1.0-preview.7 were not published on npm: these two have their changes. Still previews, not yet for production use.
- The schemas and test vectors of the proposals for 0.3 are on the website and in its download as files: [drafts/v0.3](https://xagentconnect.com/drafts/v0.3/index.json), and those of changing provider in [drafts/later](https://xagentconnect.com/drafts/later/index.json). They are drafts and can change; v0.1 and the candidate of 0.2 are the same.

### Website kit 0.1.0-preview.8: a hold goes along with a change of provider

For proposal [0017](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md), section 8. Only with `experimental.providerChange` and `experimental.field` together. With either one off, nothing changes.

- When your site takes the old provider's statement, what it held and counted against the old connection goes on against the new one: the same cases, with the same end and nothing longer. `field.of(account)` shows them, and a second person of your team can still confirm a longer hold.
- The new provider gets the notice of each hold in force, signed for its own connection. Calls of the old connection count for the limit of a rule and never start a new hold.
- The old connection keeps all of it. No statement moves a hold to another account or takes one away, and the tests try it.
- **Proposal 0010, section 5, has one exception since 29 December 2026**, by a decision of the initiator and open to comment: a hold goes on against the new connection when a site takes the statement of a change of provider. Before, it said that no hold follows the person to another connection, and 0017 asked for the opposite. The final text of 0.2 leaves the exception out, because it rests on a draft. No schema changes.
- **Fixed: enough cases that were over could take a hold away.** A ledger names 60 cases, and the oldest went first, also one still in force. Now a hold in force is never left out for one that is over, with or without a change of provider.
- **Without a statement nothing follows.** A person who connects another agent with no statement, or whose new provider does not hand it on, starts with nothing held (0017, open question 1).
- The provider kit shows a hold for too many calls that came along as against the site's rules, because it did not send those calls; the site refuses the action all the same (0010, open question 5). Taking a hold that came along to an arbiter from the new provider has not been tried. Nobody outside has reviewed it.

### Provider kit: people, a draft for version 0.3

Proposal [0015](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0015-people.md), open for comments until 12 January 2027. It is in the repository, and on npm in the provider kit from 0.1.0-preview.16. Off unless you turn on `experimental.people`, and without it nothing changes. Nobody outside has reviewed it.

- **Two people at different providers can write to each other.** Provider to provider on A2A 1.0 transport, with nobody in between. The first contact is a knock without words, nobody writes before the other accepts, and silence is never a yes. A person can end, block and report, and change provider without losing contacts. With schemas and 336 vectors.
- **The provider kit has it to try**, without screens: finding a provider, the signed requests, the inbox, contacts, moves, blocks, reports and repeats. It agrees with every vector, and two kits with their own domains and stores were run against each other.
- **It was tried on one machine against a second implementation of the same project**, and the text now says more exactly what that test left open.

### Both kits: the data for one task, a draft for version 0.3

[Proposal 0008](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md), now a draft for 0.3 with schemas, vectors and code, open for comments until 12 January 2027 instead of 10 January. It is in the repository, and on npm from provider kit 0.1.0-preview.16 and website kit 0.1.0-preview.8. Off unless you turn on `experimental.data`, and without it nothing changes. Nobody outside has reviewed it.

- **A site asks for the few things that a task needs.** The person sees each one with its purpose and its exact value, leaves out what they want, and approves once with their passkey. The values go from server to server.
- **The site keeps its own form.** The website kit does not start without its path, and sends the person there when something is missing.
- **Schemas and 105 vectors** in `drafts/v0.3`, and [what was considered](https://github.com/alanlapid/xagentconnect/blob/main/provider-kit/DATA-THREATS.md), row by row, with its tests.

### Provider kit: taking everything along, and deleting everything

On npm from 0.1.0-preview.16.

- **`eraseOwner` also deletes what the two drafts above wrote before you turned them off**, and the export has it.
- The export has the list of sites that a person brought from another provider (0017).

### Provider kit: the screens of 0.3 on a phone, and several processes

On npm from 0.1.0-preview.16.

- **The screens of mandates and delegations** were walked through in a real browser. Fewer presses, larger codes and controls, and a form that does not fit keeps what was typed. The first page says what waits for the person.
- **Fixed, with several processes on one store.** The same use sent twice at once could be answered `busy` although it had been taken, so a device could do it again. A process that stopped right after a mandate or a delegation was signed could leave one that no site was told of. When the copy of a site was old, some requests failed with "keys could not be read".
- **The export and the erasure** cover mandates, delegations and what a small team wrote, also after you turned the module off. Before, `eraseOwner` left those records until their end date, and the export did not have them. The record of a delegation now says which actions need a second person.
- **No permission stays on at a site because somebody left or a module is off.** The kit tells the sites of each end also when `mandates` or `delegates` are off. When a person is erased, a site that does not answer is asked until the last end date, and no longer for a day only; what is kept for that names nobody. **If you turn a module off, what it made ends after a day**, and the sites are told. Turn it on again within the day and nothing ends. Proposals 0003, 0014 and 0016 say so.
- **A second person's yes counts only for the delegation under which its page was opened** (0019). One signed before that ended, and sent after a new one was signed, is refused.
- **What an erased person typed goes with them**, and so do the calls that they never approved. The holder keeps the record of those that were approved. The export of somebody who approves for others now has their own calls.

### Both kits: changing provider, a draft for version 0.3

Proposal [0017](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0017-changing-provider.md), open for comments until 12 January 2027. In the repository, and on npm from provider kit 0.1.0-preview.16 and website kit 0.1.0-preview.8. Off unless you turn it on (`experimental.providerChange`).

- A person who leaves a provider gets a list of their connected sites, and reconnects each one from the new provider. The account at each site stays. Each permission is given again.
- A site that takes it checks the old provider's signed statement that the person moved their agent.
- The first version of this did not carry holds over to the new connection; website kit 0.1.0-preview.8 does, see the entry at the top. Nobody outside has reviewed it.

### Organizations, a draft

- [Proposal 0018](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0018-organizations.md): two organizations, each with its own operator, share documents under one matter, as an extension of A2A 1.0. The reference takes passkey approvals, can keep its state across restarts and asks for a second person before another organization's file goes onward. A draft for comments with a [local example](https://github.com/alanlapid/xagentconnect/tree/main/examples/organizations). Not production-safe. Nobody outside has reviewed it. v0.1 does not change.

### Checker 0.15.0: mandates and delegated approvers, and a guide

- **The checker looks at [0016](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md) and [0014](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md)**, at a side that says it has them. For a site it signs mandates and delegations itself, with one fault each and without. For a provider, `--connect --profile-version 0.3 --mandates` goes through a whole mandate, with you as the owner. Of delegated approvers at a provider it reads only the metadata: the rest needs a second person. [What it covers](https://xagentconnect.com/developers/conformance#mandates-and-delegated-approvers-03).
- **[A guide to turn on mandates](https://xagentconnect.com/developers/mandates)**: a site, a provider and a device in three short files, which work with the kits that are on npm.
- The local demo provider makes connections of 0.2 or 0.3 with `--profile-version`, to test a site. The development server of the provider kit takes mandates with `MANDATES=on`, and its self-hosted program passes on `mandates` and `delegates` when it is used as code.
- The new checker is in the repository and the kit download now, and on npm in the provider kit from 0.1.0-preview.16.

### Both kits: small teams, a draft on top of delegated approvers

[Proposal 0019](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0019-teams.md): one account that several people look after. A draft, open for comments until 12 January 2027. Both kits have it, off by default, on npm from provider kit 0.1.0-preview.16 and website kit 0.1.0-preview.8. Nobody outside has reviewed it.

- **A team is a set of delegations of 0014**, with one new name on the wire: a site says in `agent_delegates_max` how many it takes, from 4 to 20. Without it, three. In the website kit it is `maxDelegates`.
- **With `delegates.team: true` the provider kit** asks a second person for the actions that the owner marked, takes a person out of everything in one step, also what was half signed, and lists who did what. The second person is a rule of the provider: the site cannot check it, and the screens say so. Their yes ends with the delegation under which it was given, also if the same person gets another one, and also if that happens while the first person is signing.
- **When the holder of the account leaves**, what they signed ends. The next one connects and signs anew.
- **[examples/teams](https://github.com/alanlapid/xagentconnect/tree/main/examples/teams)** plays both kits: two people with different permissions over the same thing, which the site enforces by itself. 19 vectors in `drafts/v0.3`.

### A plugin for WooCommerce

- [Connect Agent for WooCommerce](https://github.com/alanlapid/connect-agent-woocommerce) is the website side of v0.1 for a WooCommerce shop, without writing code. A preview, in a repository of its own.

### Website kit 0.1.0-preview.6

On npm from 0.1.0-preview.8.

- **It serves Connect Agent button v0.2.0**, the one published on xagentconnect.com. It still served v0.1.0. A test now compares it with the newest released button.
- The link for people without JavaScript, in the guide and the example shop, has `translate="no"`, as the button itself has: a browser that translates the page leaves **Connect Agent** as it is. If you copied that link, add it to yours.
- The panel that lists providers has new wording and styling. If your site pinned an `integrity` hash of the old file on `/agent/connect-agent.js`, update it.

### Both kits: mandates and delegated approvers, drafts for version 0.3

Proposals [0016](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0016-mandates.md) and [0014](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0014-delegated-approvers.md), open for comments until 12 January 2027. On npm since provider kit 0.1.0-preview.13 and website kit 0.1.0-preview.5. Both are off unless you turn them on, and without them nothing changes. Nobody outside has reviewed them.

- **Mandates (0016).** An owner signs once which reviewed actions a machine or an agent may do at one site, within limits. The kit has the screens, the three addresses for holders, the checks of each use, the pauses, the ends and the record.
- **Delegated approvers (0014).** Another person approves the listed actions of a connection with their own passkey.
- **A client for the holder**, `xagentconnect-provider-kit/holder`, and the command `xac-holder`.
- **The website kit's side of both.** It checks both signatures of each call by itself, counts by itself, and gives the account page a list with one control to end each one, or to refuse all: `experimental.mandates` and `experimental.delegates`.
- **[examples/mandates](https://github.com/alanlapid/xagentconnect/tree/main/examples/mandates)** plays both kits against each other, with nothing imitated between them: a car that reserves its charger, everything that is refused, the ends at each side, and a family with one account. `node examples/mandates/run.mjs` tells it. It runs in `npm test`.
- **A call whose connection ends while it is being checked gets `ended`** with a receipt. Before, the website kit answered it as an ordinary call, without the member that a provider reads.
- **An end is never forgotten.** A site keeps the ends of up to 100 mandates that it never knew. The next one was dropped, so its late `mandate-created` could have been taken once there was room again. Now the site takes no new one until the last of them would have lapsed. The same for delegations.
- **A site that never confirms an end no longer blocks the owner until the old date.** The next mandate waits one hour after that end at most, and the screen says so before signing.
- **Every module of 0.2 works on a connection of 0.3**, as 0016, section 4 says. Its vectors are in `drafts/v0.3`. Four vectors of 0013, on a version that the reader does not know, named 0.3 and name 0.4 now. What they expect is the same.
- **A stranger cannot keep devices from being registered.** Wrong codes count against their own network. Before, a hundred of them, from anywhere, closed the registration to everybody.
- **An end is told until the site answers**, or until the old end date. Before, the provider stopped after 24 hours, and a site that was out of reach for longer went on showing and counting what had ended. The same for delegations.
- **It is told also if the owner disconnects the site meanwhile.** The notice of 0003 stopped after a day, and a site that was out of reach for longer went on showing the connection and its mandates as on. If it had one, it is now asked until the last end date. After the first day the notice does not ask about single actions.
- **A site that is told of an end days later does not say that nothing had run.** The website kit deleted the record of a finished action after about two days, and took its absence for a call that never came. It answers now from what it keeps of each call until 30 days after the end date, and says `received`, not `stopped`, of what it cannot tell any more. The same for delegations and for the notice of 0003, whose section 6 says so now, with one vector more.
- **A stranger cannot keep a device from its mandate.** The kit checks the signature first. What does not hold counts against its network, and never against a device there. Before, 120 bad requests a minute from the device's own network, or 600 from anywhere, closed the addresses to it. The option `mandates.perMinute` now says when your `onError` hears of such a flood.
- **Many unconfirmed ends are not all sent again with each new mandate**: those of the last hour, and five more.
- **The limits hold also against a holder that chooses its dates.** The provider counts by its own clock too. Before, dates at both ends of what is allowed put two windows into one, once. The site still counts by the dates, and 0016, 6.5 says what that leaves.
- **What an owner tries while a site takes no new mandate does not make the wait longer**, and a mandate that the site refused takes no place among the unknown ends.
- **What both kits already did, now in the text of 0016 and 0014:** the answer to a use while the mandate is `pending`, to another `aud` or size of signature and to a `use_id` with other bytes; a risk signal found at the last check; from when a month without use counts; which calls that arrive after an end get a receipt; an action that turns out to need the person at the site; a call without the nonce; and which characters count as invisible.

### Website kit 0.1.0-preview.4 and provider kit 0.1.0-preview.12

- **Your own Disconnect button calls `onEnded` too**, and so does `agents.disconnect(account)`, with `by: "site"`. The provider sends no notice of an end that began at your site, so before this your code was not told. If your function fails or answers `false`, the person is disconnected all the same, and the kit calls it again for about two days. Only with `experimental.revocationNotices`, as before. If your code already cleans up around `agents.disconnect()`, remove the duplicate.
- The provider kit carries checker 0.14.1.

### Checker 0.14.1: a deleted address that nobody looked at

- Without `--retired-handle` the report of a provider now says that deleted addresses were not checked: the check of [0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md), section 6, is `SKIP`, and "NOT CHECKED" names it. Before, the report did not mention them. The verdict is decided as before. In the repository and the kit download now, and in the provider kit on npm from 0.1.0-preview.12.

### Guides: five gaps that a builder found

- The [provider kit's guide](https://xagentconnect.com/developers/provider-kit) says how to run your own provider against the checker or a site on your machine (`local`), where a `connectionId` comes from, and how to serve your own pages beside the kit with `node:http`.
- The skill, the demo's guide and [Website side](https://xagentconnect.com/developers/website) give the one address of the local provider that the website kit takes.
- [Website side](https://xagentconnect.com/developers/website) shows the server code itself, the two files of the guide.

### Provider kit 0.1.0-preview.11 and website kit 0.1.0-preview.3

- Both bring the changes of the section below: one option answered yes or no, the common schema set, and the time of a message in a case. The provider kit also refuses arguments that a schema with `not` or `oneOf` forbids.

### The candidate of 0.2: one option, yes or no, and the schemas that every provider takes

All of it is a draft. v0.1 is unchanged, and nothing that conforms to it stops conforming. On npm since provider kit 0.1.0-preview.11 and website kit 0.1.0-preview.3.

- **A site may propose a single action, answered yes or no (0007).** Two or three are still possible. Nobody chooses for the person: an agent that does not know what they prefer asks them. The question and both answers are in the provider's own words, “no” is one press and as easy as “yes”, neither is chosen beforehand, and the site is told nothing about a “no”. The limits on what a site may send stay as they were. A provider says that it takes one option with `agent_playbook_single_option_supported`. Without that member it takes two or three, as before, and the site knows before it sends anything.
- **The date of a message in a case (0010).** A site signs the proof of its own message, so that proof says when only if the provider's file brings it. Before, a site could sign an old message again with a new date and meet the minimum to uphold a hold. The test arbiter gives every file its place after it answered. Three more vectors.
- **Which schemas every provider of 0.2 takes (0013, section 9).** A provider written from the text alone offered none of the example shop's actions, because they use `pattern` and no text said which keywords count. Now there is a common set: JSON Schema 2020-12, a list of keywords, a part of `pattern` that always runs in linear time, and sizes. A provider of 0.2 takes every action inside it and may leave out one outside it.
- **The common set has no way around its limits.** What a pattern repeats `{0}` times counts as if it were there once: before, a pattern of 40 characters counted 0 and could take a matcher hours. An `inputSchema` has at most 1,000 schemas with each `$ref` written out, counted without writing them out. `multipleOf` has one meaning for decimals, large numbers and quotients that are not finite. A provider checks arguments up to 10,000 steps, which the text defines, and may refuse past that. A bad action never costs a good one its place in the list. Eleven more vectors; the provider kit, the reader of both kits and the checker follow them.
- **`not` and `oneOf` cannot be got around with a member that nobody declared (0013, section 9).** The rule that every member is declared only refuses. Inside `not` a schema is read as JSON Schema alone, and a `oneOf` fits if exactly one part fits by JSON Schema alone and that part also declares every member. Before, the provider kit took a part that failed only by that rule for one that does not fit, and so accepted some arguments that the schema forbids. The second look at each part of a `oneOf` counts in the 10,000 steps. Nine more vectors.
- **Clarifications to v0.1**, without new obligations: testing on your own machine, what a registrable domain is, the codes of a connection, a missing `A2A-Version`, and members for clients that are not agents. In the modules: until when a call may be repeated (0001), what is done when a provider cannot be read at the end of a connection (0003), and which messages are signed (0011).
- **Website kit.** At the start it reports through `onError` each action that is outside the common set, and offers it all the same. `xagentconnect-site-kit/common-schema` checks one schema. `propose` takes one option, and answers `not_supported` where the provider does not.
- **Provider kit.** The screen for one option. A value nested in a property that the schema leaves open (`true`) is now refused as undeclared, like any other value that nobody declared.
- **Checker 0.14.0** warns about actions outside the common set, checks what a provider does with one option, and offers a provider of 0.2 an action with `pattern`, `$ref` and `$defs`.
- **The draft is on this site too:** its text, schemas and test vectors, with those for handles, are in the [downloads](https://xagentconnect.com/developers/downloads) and in the documents zip.

### The candidate of 0.2: fourteen places that could be read in two ways

Somebody built a site and an arbiter from the text alone and wrote down where it left a choice. Each now has one answer, in the proposals, the vectors, both kits, the test arbiter and the checker. All of it is optional and a draft; v0.1 is unchanged. On npm since provider kit 0.1.0-preview.11 and website kit 0.1.0-preview.3.

- **Holds and appeals (0010).** A site that puts another key under the same name does not take out the person's file: one rule for every reader. Each side has one place at the arbiter, and an old copy of a file does not push out a newer one. An arbiter can publish an address for files (`files_url`) and can ask the site for its file (`agent-case-request+jwt`); the answers never say whether there is a case. That answer does not change either when the site changes its key and sends its notice again. It upholds nothing before the person gave their file, or had 72 hours after a site showed that they objected and were told no; nothing gets longer meanwhile, and waiting for the site uses at most a quarter of what is left of a hold. The word of one side is not enough to uphold: it takes calls for the whole count, or one signed piece where nothing is counted. Where the provider cannot compare the times (`quantity`, `form`, `conduct`), each needs its signature, which says when. An arbiter that depends on the site has to say so. `count` includes the call that was refused. One changed byte of a rules file needs a new version.
- **The owner's proof (0001).** A bad or missing proof gets `403`. The signature is the DER one of WebAuthn, not that of a JWS. With `required`, a provider without proofs can still connect, for messages only.
- **Signed messages (0011).** A number is an integer by its value and not by how it is written: `1e21` is refused, `1e3` is 1000.
- **Vectors.** 13 more for cases and 5 for messages. Two changed, 24 and 25: a notice that the provider signs that it had checked is read, and the hold can only be lifted.
- **Checker 0.13.0** looks at the address for files, and warns about an arbiter on the domain of the site without a word of its interest.
- **Website kit.** `onFileRequest` tells you that the arbiter asks for your file. `rulesFile` asks for `interest` if the arbiter is on your own domain.

### Website kit 0.1.0-preview.2: fixes for the end of a connection

- **The site can know at once that the owner ended the connection** (proposal 0003, optional, draft). With `experimental: { revocationNotices: true }` and `onEnded`, the kit announces that it takes the provider's signed notice, checks it, ends that connection and no other, deletes what was lent and answers with a signed statement of what became of each action. `stillConnected()` in `run` and `agents.confirm()` keep an action from taking effect after the end. Off by default: without it nothing changes. The specification is unchanged.
- **An end that the provider did not confirm is not forgotten.** When a person disconnects at the site and the provider does not answer, the kit still stops using the connection at once, and now goes on asking the provider until it confirms or the token is too old to count. The person sees a page that says so. Before, it tried twice, told only the log, and the grant stayed at the provider.
- **A signed-out person who opens the link of the door has a way on.** With the new option `signIn`, the kit sends them to the site's sign-in, which brings them back to connect. It is a fixed address that no link can change. Without it, the page says what to do, with links. Before, it ended at “Sign in first”.

### Provider kit 0.1.0-preview.10

- Carries checker 0.12.0, and its screens no longer let a translation change names, handles, action names or the values being approved.

### Checker 0.12.0: a site that requires the owner's proof can pass

- **The checker signs an approval proof of proposal 0001** if the connection file has `approvalKey`, the test key that the site recorded for that connection. A right proof has to run the action; nineteen proofs with one fault each, a call without a proof and one with a false proof have to be refused. Without such a key the call is skipped with the reason and the result is `incomplete`, never `pass`, also at a site that only requests proofs and answers `403`.
- The local demo provider makes such a test key with `--save`, for a site that asks for proofs, and signs approved calls with it. It is not an owner's passkey.

### The fair-field example

- After the owner ends the connection at their provider, the restaurant no longer says “Connected”: it says that the connection ended and shows Connect Agent again.

### The website guide runs as it is written

- Step 2 of the [website kit's guide](https://github.com/alanlapid/xagentconnect/blob/main/site-kit/README.md) is now two whole files with a session, a page, orders and a provider on your machine. A test takes them out of the packed npm package, installs it in an empty folder and connects, approves and runs an action with them.
- It says what a store that lasts has to do, with the one for Postgres; the playbook example has its `move_booking` action; and the parts that need the whole repository say so.
- The page [Website side](https://xagentconnect.com/developers/website) says how to install the kit in your site, and that you can offer providers to visitors without an agent.

### Names that stay as they are in a translated page

- A browser's translation can turn “handle” into a tool part and a brand into other words. These pages now mark names, terms, @addresses and code `translate="no"`. The screens of both starter kits do the same for names, handles, action names and the exact values being approved: on npm since provider kit 0.1.0-preview.10 and website kit 0.1.0-preview.2.

### Website kit 0.1.0-preview.1: on npm

- The website starter kit is on npm: `npm install xagentconnect-site-kit@preview`. A preview, not yet for production use. The provider kit 0.1.0-preview.9 is on npm too.

### Connect Agent button v0.2.0

- “No agent yet?” is now an invitation: a tinted box with one filled button for each provider a site lists, all alike. Nothing else in the button changes. v0.1.0 stays at its address.

### Provider kit 0.1.0-preview.9: accounts created while connecting

- **Somebody without an agent can create one when they press Connect Agent** (6.6 of v0.1, optional): `signUp`, off by default. On, the metadata lists `create`. The kit asks for the name, shows the handle, the site and what it may do, checks the first passkey and gives that one grant. Your code makes the account. Whoever has one signs in and gets the consent of 6.3.
- With `signUp`, an address that had a holder is never given or served to somebody else, under 0.1 too. Before you turn it on, call `provider.addresses.reserve([...])` with the addresses that you deleted.
- Asking for names is limited by network, and a name that somebody has, had, or may not have gets one answer.
- [What was considered](https://github.com/alanlapid/xagentconnect/blob/main/provider-kit/SIGN-UP-THREATS.md), row by row, with its tests. Without the option nothing changes. The specification is unchanged.

### Sites can start something (optional, draft)

- Proposal 0007, the playbook of a site: inform, ask for one datum, propose 2 or 3 actions, withdraw. Optional, off until the owner turns each part on. With a template for reservations. v0.1 is unchanged.
- Provider and website starter kits implement it. The provider kit refuses to turn on a question whose datum has one of the HTML autocomplete names for cards, passwords or one-time codes. Provider kit 0.1.0-preview.5.
- Checker 0.6.0 reads a published playbook.

### Version 0.2, a draft beside v0.1

- [Proposal 0013](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0013-version-0.2.md) says what 0.2 is: v0.1 plus optional modules. Both starter kits speak `0.1`, and announce `0.2` too only when a module that needs it is on. They take the highest version in common, fix it with the connection, and the provider confirms it in the ID token (`agent_profile_version`): a website refuses a connection where the two differ. Without one in common no connection starts. v0.1, its text and its schemas are unchanged.
- **What relaxes a rule of v0.1 works only on a connection made under 0.2**: proposals 0002, 0005, 0007 and 0009. Under 0.1 a site's move is an ordinary message with the ordinary answer, no switch can be turned on, no standing reply is sent and the bell is silent. Before this, the kits applied 0007 on connections of 0.1, against rule 7 of 8.2. **A person who connected before has to connect that site again to use them**; switches of 0007 that were on stop working, and what was pending is cancelled. 0001, 0003 and 0004 relax no rule and work under both.
- One address for events: `agent_events_url`, with `agent_events_accepted` for the kinds a site takes, for proposals 0002, 0003 and 0009 (0009, section 3). `agent_revocation_url` stays valid for 0003.
- Provider kit: `standing.version` takes only `"0.2"`.
- Checker 0.7.0: a provider run fails if a connection of 0.1 applies 0007, or if a version is not written `major.minor`; one listed twice is a warning. On a connection of 0.2 it asks for the version in the ID token. `--profile-version 0.2` connects with the draft. For a site it reads `agent_events_url` and `agent_events_accepted`. A provider run now sends four messages.

### A candidate of 0.2 (draft, not a version)

- [One text](https://github.com/alanlapid/xagentconnect/blob/main/spec/xagentconnect-v0.2-candidate.md) with v0.1, byte for byte, and the modules of the closed list: 0001 to 0005, 0007 and 0009 to 0013. It is made from the proposals by a program and adds no rule (its third part has recommendations). The proposals are open for comments and prevail over it. What is still open is a section of its own. v0.1, its text and its schemas are unchanged.
- [A table of cases](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/COVERAGE.md): for each case of each module, its vectors, the tests that try it, and what nothing tries.
- Vectors, good and bad, for 0002, 0003, 0007, 0009 and 0013: 394 cases. `conformance/module-vectors.mjs` runs them against a program in any language. The two kits agree with those that they can run, and nothing in them had to change.
- Schemas for what each module adds to the metadata, the ID token, a Task and a call, and for the statement and the notice of 0002. The schemas of 0007 now have two limits that the text already had: `revision` up to 1,000,000 and `max_length` up to 200.
- Provider kit 0.1.0-preview.8 was published on npm, as `latest` and `preview`. It is the first release there with what 0.1.0-preview.7 brought, which was not published on npm. It also fixes a fault: it refused a message with more than 20,000 characters, counting its `data` parts with indentation, although 7.1 of v0.1 asks for bodies of 64 KB. **A body of up to 65,536 bytes is no longer refused for its size or its number of parts.** Long data is kept and shown on one line, so it takes about the room that it came with. Larger bodies have the limits of before. If a model of yours reads messages (`draft`, `messages.untrustedText`), a text can now have some 64,000 characters.
- Every case of the modules has a test of a program that acts ([table](https://github.com/alanlapid/xagentconnect/blob/main/drafts/v0.2/COVERAGE.md)). `conformance/find-door.mjs` looks for the door of a site (0012). The site reference in `drafts/v0.2/site.mjs` takes the notice of 0002 and has the site's side of a hold of new connections (0010, 5.3).
- Checker 0.11.0 reads more of the modules, and only at a side that publishes them: the door of a site (0012), the holds in its answers (0010), events with one fault each (0003, 0009), a site that requires the owner's proof (0001), and the rings, the notices and the `agent_connection` of a provider (0009, 0003). It checks that a site takes neither an event nor a request of an agent as a call token. **A site that requires the owner's proof and refused the call of the checker got a `FAIL` before, and was right**: now the run is `incomplete`.
- Checker 0.10.0 waits when an inbox answers `429`, as 7.1 lets it, and repeats the same message. A limit that stays makes the result `incomplete`, not a `FAIL`. After a revocation it tries every access token of the connection, not only the last one: before, a provider that answered a refresh without `resource` with a token that never worked could hide that the earlier one still did.
- The programs that run vectors take less for agreement: a program that ends with an error, answers with a list, or never ends does not agree, and a file without cases is exit code 2.
- Checker 0.10.0, for providers: one message more, with a body of almost 64 KB (7.1), and one refresh without `resource`, where the report says what the provider did and both answers of today pass (6.1). **A provider that passed before and refuses such a body now fails.**
- The candidate has a third part: clarifications to v0.1, from two implementations written from its text alone. They restate v0.1 or recommend, and nothing that conforms to v0.1 stops conforming.
- Proposal 0010, section 5.3: **a site that shows the Connect Agent button never holds the new connections of a provider.** Before, the text allowed it, against 12.2 and A.4 of v0.1. The form of a notice does not change, and neither kit makes such a hold.
- Proposals 0011 and 0013 and the candidate say that on a connection of 0.2 another content under a used `messageId` is refused, with a proof or without one. The provider kit already did so.
- The clarifications name the errors of OAuth 2.0 for a wrong `scope` or `response_type`, and what `server/discover` answers in full.
- Proposal 0007, section 10: a wrong reference, 0013 section 6, is now section 7. No rule changes.
- Checker 0.9.0: it reads the form of the draft members in the metadata of both sides, and sends one event signed by nobody known to the address of a site that takes events, which has to refuse it. A connection of 0.1 whose ID token names another version fails.

### The website kit as a package

- Website kit 0.1.0-preview.1: `node site-kit/pack.mjs` makes one file that installs by itself, with its two programs, the example shop and the guide. A test installs it in an empty folder, follows the guide and completes a connection with the provider kit. Still a preview, not yet for production use.
- `xac-site-rules` makes the folder if it is not there, and the guide shows a first draft of rules.

### A complete operator (optional, draft)

- Provider kit 0.1.0-preview.7 (on npm from 0.1.0-preview.8) and checker 0.8.0. They have what this section says, and proposals 0010 and 0011 with what the reviews below found.
- **An address is given out once** (proposal 0013, section 6): a rule for every provider that announces 0.2. The provider kit applies it by itself from then on. Use `provider.addresses.reserve([...])` for the addresses that you deleted before, and `claim` or `free` in your sign-up. **If you gave a deleted address to somebody else, the kit serves it for whoever has it when you turn 0.2 on**, and for nobody after.
- Proposal 0005 in the provider kit, option `starts`: an agent of the owner asks for an action of a catalogue that you write, with closed values, and gets a link and a state. The link approves nothing. `unknown` is never told as a "no", and the same is not asked for twice after it. Helpers have less than their agent, one level, and end with it. The proposal has a new state, `not_run`.
- Provider kit: the end of an operator (`provider.closing`), with 30 days of notice, no new connections meanwhile, and a notice to each site. `provider.exportOwner(ownerId)`, and a page to download it with the passkey. `recordDays` keeps approved actions and their receipts for longer than 30 days, and `provider.actions.receipts(ownerId)` lists what each site signed.
- Provider kit: a piece of work that two ticks found at the same moment could run twice, so an event could arrive twice. It runs once.
- The holds of 0010 and the requests of 0005 work together: an action that a site holds is refused to an agent and its helpers with `held`, and a request that ran out of time during a hold does not pause the agent. The export has the holds, with what was signed and the keys, so a person can object at the site after the provider closed.
- Website kit: when an account connects an address that it knew with another agent behind, the person is told on a page, and `addressChanged: true` comes in `onConnected` and `connection(account)`. Other accounts are not told.
- Checker: `--retired-handle` looks at an address that you deleted.
- Provider kit, option `timestamp`: an independent time-stamp (RFC 3161) on the record of an action. `xac-claim --tsa-roots` checks it and says when the signature and the receipt existed at the latest.

### New proposals (drafts for v0.2, open for comments)

- [0010](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0010-field-rules-and-holds.md): a site publishes its rules, holds a part of a connection with a signed reason and an end, never what lets a person leave, and can be answered back. Both starter kits have it behind `experimental.field`, off by default: rules by version and hash, signed holds that end by themselves, actions that no rule stops, a page of appeals that needs no connection, and answers given only by a signed-in person. The provider kit stops offering an action only for a notice that follows the published rules, and tells the site nothing. With a demo, `examples/fair-field`. Building it changed the text: all the facts of a new hold are new, a case keeps its start, a notice that breaks the rules blocks nothing, and an appeal has a code.
- [0011](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0011-signed-site-messages.md): a site signs the messages it sends, so that what it proposed can be shown later. Required for a move only where both sides list it, on 0.2. Both starter kits have it behind `experimental.messageProofs`, off by default.
- [0012](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0012-door-without-button.md): a public file by which a person's agent finds the page with the button. The website kit publishes it at `/.well-known/agent-client/door.json`, off by default.
- 0004, section 6.1: a key that no longer signs is never left among those that do. A site can publish it apart (`agent_retired_keys_url`), for whoever checks an old receipt. The website kit has the option `retiredKeys`, and `xac-claim` reads it.
- The checker reads a published rules file, asks whether its page of appeals answers without a connection, and with `--profile-version 0.2` sends four wrong message proofs to a provider that lists them.
- 0005 and 0010 say who signs and who answers, and keep types of their own for what somebody signs for another.

### Found by a fourth review of the arbiter

- A side can give the very file that is there again, also after the decision. The test arbiter refused it if the site's notice ended later than that of the person.
- Proposal 0010, sections 8.2 and 9, promised too much: after the site changes its key, the hold can never be upheld **on the notice that the person has**. Another one that the site signs with the new key is judged by itself. Whoever decides now reads what the provider found about the notice that is set aside.
- The example says that the number of cases of the test arbiter has no limit.

### Found by a third review of the arbiter

- **A side could change a case at the arbiter by publishing something else afterwards**: with another key under the same `kid`, a site took out the file of the person and got its hold upheld (0010, section 8.2, and the test arbiter). What is checked when a file comes in now stays as it was found, with the keys and the rules of that moment. **An arbiter written from the text before this has to change.** `readCase` takes that with each file.
- Another key under the same `kid`, or an end of the rules that the site writes afterwards, no longer keeps the person out. The hold can then only be lifted, and whoever decides reads why. For the first the provider has to sign that it had checked the notice.
- A site can no longer keep a case for longer, or make it grow, with one notice after another. A decision is not kept after its own `until`, and nobody gets an opposite one because of that.
- Whoever decides on a notice that nobody can check is told to ask the site first. The limits that stay are in section 9: a false notice with a real `case_id`, and a site whose addresses answer `403` or `500`.
- A test of the export waited for a fixed time, and failed at times on Postgres. It waits for the result now.

### Found by a second review of the case and the arbiter

- **A site could shut the person out of the arbiter by coming first** with another notice of the same case (0010, section 8.2, and the test arbiter). The text now has one rule: each side speaks for itself. No file takes out one of the other side, keeps it out or makes it go sooner. Two notices that the site signed are both kept, and count against it. A case with a decision is not replaced. **An arbiter written from the text before this has to change.**
- A site that takes away its key and also the rules that the notice names no longer keeps the person out, as long as its newest rules file names the arbiter. The hold can then only be lifted.
- `jti`, `kid` and what is signed inside a file have a closed form, so no words fit in them. The website kit refuses to start with `field` and a `kid` that does not fit.
- A call without its token counts for the time of a rule only if the provider found that the notice holds.
- An arbiter with a key of the site is found also if base64url writes that key in another way, and at the provider also if it is one that the site lists as retired.
- 8 more vectors, 60 in all, and the limits that stay are in section 9.

### Found by three reviews of the case and the arbiter

- **The hash of a call could be used to guess its arguments.** With `experimental.field`, the provider kit puts a random value for each approval in `_meta` (`com.xagentconnect/nonce`). It is optional, and v0.1 already lets a site ignore it. Vectors and proposal 0010, section 5.2.
- A case file is read as the arbiter will read it before anybody gets it, and is refused with the reason if it would not be read. Notices, decisions and case files have closed forms, so no text can be hidden in them, and the references to records of a site are opaque.
- What an arbiter may uphold is stricter: each counted call has to be named, signed by the provider and inside the time that the rule counts. An arbiter that shares a key with a side does not count.
- Decisions: one that is signed again with the same outcome is accepted and changes nothing, and none lengthens a hold. Pieces and cases are deleted on time, also when nobody asks, and the website kit has `field.erase(account)`.
- Checker: the lists of retired keys, the address for decisions, an arbiter with a key of the site, and `conformance/case-vectors.mjs`, which runs the 52 cases against a reader in any language.

### Found by three more reviews, of the holds and of the agents that ask

- **0010, provider kit.** A notice that counts calls (`rate`, `repeat`) has to name calls that this provider sent, and no more than it sent. A new version of the rules counts 7 days after the provider first saw it, and one that was replaced stops counting. Bad notices do not make the kit forget what was used. The arbiter's decision counts before the site's. A list of tools asked for before a hold no longer ends it. The person sees the addresses of the rules file. What a hold stops takes no place from asking to cancel. A slow site gets 15 seconds for its rules.
- **0010, website kit.** A hold that ended can be objected to for 30 days, five people can object to a case, and who confirmed a hold cannot answer. Old versions of the rules no longer stop the kit from starting after 90 days. An action keeps its turn for up to 15 minutes. The record of a connection holds only what a rule counts.
- **0005, provider kit.** An outcome that is `unknown` is found again however many actions came after, and only one that was done later ends it. What the person did meanwhile is looked at when a request is opened and approved. Helpers end with the permission and do not come back. A site that changes its action does not pause an agent.
- A provider no longer refuses a rules file for a sentence such as "Node.js courses". The website kit does not start with such a sentence, and says which rule to write in other words. The checker warns.
- 0011: the page of an unsigned message says so if that site promised to sign.
- The export has signed messages, moves, standing permissions and instructions, and one site cannot push out the messages of another.
- The kit download has the website kit, and its own tests pass where it is unpacked. CI checks that, and runs both kits on Postgres.

### A case that somebody else can read (proposal 0010, a draft)

- **0010, sections 7.2, 8.1 and 8.2.** Each side can give the arbiter one signed file, `agent-case-file+jwt`, with the notice, the decisions and the hashes of what the notice counts. The reader works out what each piece shows: something signed by the other side, one side's word, or an indication. Only the first is of use outside the connection. An arbiter cannot uphold a count of calls that the provider did not sign. With a schema and 28 cases as vectors.
- A decision can have `until`, its end, and `decided_by`. With any value but `person` it counts for nothing. One without either, from the draft before, is still read. Decisions that are opposed are kept and shown to whoever has the case, the one that lifts ends the hold, and no list of them is public.
- An arbiter brings its decision to the `appeal_url` of the site and to `agent_decisions_url` of the provider (new, and only with `experimental.field`). A site can say what its arbiter could gain, in `interest`.
- Provider kit: a page where the owner makes the file with the passkey, and `agent_retired_keys_url`, with the keys retired by `retire`. New kind of record, `case`.
- Website kit: `agents.field.file`, `onDecision`, and `opposed`. It keeps the signed token of each call that a rule counts, for as long as it counts. New kind of record, `piece`.
- `examples/fair-field/case.mjs`: a hold that goes to an arbiter for tests, from the notice to the decision.

### Found by a second review of the holds

- **Provider kit.** A site that never answers has at most five places among the pieces of work of a server, however many connections it has, so it holds up nobody else. Calls that a site says it counted before there was a connection are taken for what they are, and calls from a time that is not on record hold nothing: the notice is shown as one that could not be checked. That is also what happens right after an update, in place of calling an honest site a liar. The two minutes for the difference between clocks no longer widen the window of a rule.
- Provider kit: `provider.connections.keepMarks(ownerId)`, which you call for each person when you update, also notes which messages each connection has. Without it, another site can push messages from before the update out of an export, for 44 days.

### Found by three reviews, and corrected in both kits

- **Provider kit: an agent id that passes to another person** no longer keeps the identifier, messages or switches of the one before at a site (v0.1, 6.4). Connections made before this change get their protection when the site renews them or when they end, or all at once with `provider.connections.keepMarks(ownerId)`: call it for each owner when you update. Those that ended more than 30 days before cannot be covered (README of the kit, "Updating from a kit without marks").
- Provider kit: an answer of a site with content of a wrong type is final, and the action is not sent again. An operation that the owner decided is not forgotten because the site takes many others back. A malformed site description is a `400`, not a `500`. When an agent is not the visitor's, a page of the provider comes before the site is told. `eraseOwner` also deletes rings that wait. The bell respects `Retry-After`. `agent_events_accepted` must be a list of texts, each once, and the addresses of a site must be in their normal form.
- Website kit: replies were lost with a store whose versions are not numbers that grow by one. An answer that passes 256 KB because of its receipt keeps the receipt and loses its text. `providers()` asks nobody when a page opens. `onUpdate` runs only for news, one connection cannot ring without limit and a ring that somebody repeats does not count, and what cannot be checked now is a `503`. A `connectPage` that leads to itself is refused.
- `xac-claim` shows the dates of a receipt, and warns about those that cannot be right.
- Tests take free ports. A fixed one, already taken, was why one of them failed now and then.

### A site hears at once (optional, draft)

- Proposal 0009, the doorbell: when a reply or a lent datum is ready, the provider rings the site (at once on a server that keeps running), without content, and the site asks with `GetTask`. Nothing rings for a refusal. Off by default, and polling goes on. v0.1 is unchanged. Both starter kits implement it (provider kit 0.1.0-preview.6).

### Changes of 27 December 2026

- [Proposal 0008](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0008-data-for-one-task.md): a draft for v0.2, open for comments until 10 January 2027. A site asks for exactly the data one task needs, and the person approves it once. Optional, text only, not implemented. Nothing in v0.1 changes.
- Checker `0.3.0`, after a first round of attacks on it: implementations that broke a MUST and still passed. Nothing in v0.1 changes, and the examples and both starter kits pass as before. What it now fails:
  - Provider, WebFinger (4.1): a second agent-card or issuer link, whatever its `href`. The schema counted only links with an `https` address.
  - Provider, endorsements (8.3): a link whose signing key has left `jwks_uri` is verified with the key that another listed endorsement carries. It was skipped.
  - Provider, with `--connect` (6.4): a code exchange without a client assertion, for a site that lists `private_key_jwt`. Only refresh requests were tried.
  - Provider, with `--connect` (7.2): a reply that is not the text of the page stays a warning, because the person may have typed it, and the result is now `incomplete` (`connection.reply`) and no longer `pass`.
  - Site (8.3): a call token without one of its required claims, one that ended 2 minutes ago or starts in 2 minutes (it was 4 and 5 minutes), and one that lives 61 seconds (it was 10 minutes).
  - Site (8.1): a request without `Mcp-Method` or `MCP-Protocol-Version`; with `--call`, a `tools/call` whose `Mcp-Name` is wrong or missing; a tool schema with a cycle of `$dynamicRef`, or of `$ref` through an anchor.
  - A site without `agent_actions_mcp_url` can still get `pass`, on its client metadata alone. The statement no longer says "with a real connection": it says that none was made, and so does the list of what was not checked.
  - The values the checker invents are new in every run, so that its probes are not known by their words.
- Checker `0.4.0`, after a second round of attacks. Nothing in v0.1 changes, and the examples and both starter kits pass as before.
  - Fixed, a check that `0.3.0` had weakened: with `--connect`, the request without a client assertion used the same code as the PKCE check, and came first. A provider that spends a code at a refused request then answered the wrong verifier with `invalid_grant` without comparing anything. The wrong verifier is again the first use of its code.
  - Provider, with `--connect` (6.1, 6.4): a second code is tried without an assertion and with eight faulty ones, and then redeemed, which shows that the code was good at each refusal. For a provider that spends a code at a refused request, the person is asked for two more connections; seven of the faulty assertions are then tried on refresh requests only, and the report says so.
  - Provider, with `--connect` (7.2): agent text in `status.message` or `history`, and a text part that also carries `url`, `raw`, `data` or `file`, fail.
  - Provider (4.3): `authorization_servers` that is a text and not a list fails.
  - Site (8.3): a call token without `typ`, without `alg`, or with another `alg` over a good signature. Two tokens 70 seconds apart, of which no clock within 30 seconds accepts both: a site that allowed 100 seconds of difference passed before.
  - Site (7.4, 8.5): a `401` for a token that was sent, without `WWW-Authenticate: Bearer` and `error="invalid_token"`.
  - Site (8.1): a cycle of `$dynamicRef` or `$ref` written with the schema's own `$id`, with an empty reference, or with a percent-encoded anchor name.
  - Site: `approval_in_progress` to every repeat of a finished call stays a warning, and the result is now `incomplete` (`actions.repeat`). A run with `--connection` or `--call` whose document has no `agent_actions_mcp_url` is `incomplete` (`actions`), not `pass`.
  - No longer failed, because v0.1 allows it: a tool schema whose `const`, `default`, `enum` or `examples` hold data that looks like a reference; the same anchor name in two embedded resources; a JSON Pointer inside an embedded resource; a reference to an embedded resource by its `$id`; a reference with a broken percent escape. And a `429` to the many requests of a run: it is waited out and repeated, and if it goes on the result is `incomplete` (`rate-limited`).
- Checker `0.5.0`, after a third round of attacks. Nothing in v0.1 changes, and the examples and both starter kits pass as before.
  - Provider, with `--connect` (6.1): a code exchange without any `code_verifier` must be refused. Only a wrong verifier was tried, so a provider that compares the verifier only when one is sent passed. A provider that spends a code at a refused request is asked for one more connection.
  - No longer failed, because v0.1 allows it. Site (8.5): a `429` without `Retry-After` that goes on, also at the repeat of a finished call; the result is `incomplete` (`rate-limited`). A `429` that only the repeated `approval_id` gets, while another `tools/call` is answered, still fails. Provider (7.2): a text in `status.message` that is there before the owner replies and does not change is a warning, and the result is `incomplete` (`connection.notice`); one that carries the reply, or that comes or changes with it, still fails.
  - Open: a provider that spends a code at a refused request and verifies only the signature of an assertion at a code exchange still passes. Seven of the eight faulty assertions are not tried on a good code there, and the report names nothing as missing. `conformance/test/attack3-connect.test.mjs` holds the case, and `npm test` runs the other two tests of that file. Fixed in `0.15.1`.
- Checker, WebFinger (4.1): agent-card and issuer links are counted by `rel`. The schemas of v0.1 did not change.
- New, in the repository: [site starter kit](https://github.com/alanlapid/xagentconnect/tree/main/site-kit), the website side of v0.1 for a Node server. A preview, not yet for production use: tried only against the local providers of this repository, with no independent review. Not on npm.


### Changes of 26 December 2026

- Specification 2.2: the challenge of a fresh user verification expires no later than 5 minutes after it is issued. The starter kit already did this.
- Provider starter kit `0.1.0-preview.3` on npm (`npm install xagentconnect-provider-kit@preview`). It has what is listed for the kit on 25 and 26 December. Still a preview, not yet for production use.
- Provider starter kit `0.1.0-preview.4`: fixes to standing permissions (proposal 0002, off by default). If you turn `standing` on, use this version or a later one.
- Drafts for v0.2, open for comments, optional and off by default. Nothing in v0.1 changes.
  - [Proposal 0003](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0003-revocation-acknowledgement.md): the site is told that a connection ended, and answers `received`, `stopped` or `already_executed`.
  - [Proposal 0004](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0004-execution-receipts.md): the site signs what it was asked, what evidence it checked, what it ran and for whom.
  - [Proposal 0005](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0005-agent-started-proposals.md): an agent the owner allows may start a proposal from closed values; the owner still approves each call. Text only on that day; the provider kit implements it since 0.1.0-preview.7.
  - [Proposal 0006](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0006-owner-approved-payments.md): payments, in design. The owner approves each one, and xAgentConnect never holds money or card data. Payments are text only, not implemented, and stay outside v0.1.
  - Provider starter kit: `experimental` turns on proposals 0001, 0003 and 0004, and the check time of 0006 (below). The site's side is in [drafts/v0.2](https://github.com/alanlapid/xagentconnect/tree/main/drafts/v0.2).
- [Proposal 0006](https://github.com/alanlapid/xagentconnect/blob/main/proposals/0006-owner-approved-payments.md): an optional claim, `authority_checked_at`, by which a provider states how old its check of the grant is. In the starter kit's code in the repository with `experimental.checkTime`, off by default; in the npm package from 0.1.0-preview.5. Nothing in v0.1 changes.
- Provider starter kit, the self-hosted program. **A new install in a container now needs `XAC_PRIVATE_PORT=1`** beside `XAC_LISTEN=0.0.0.0`, and only your proxy may reach the port. A new install also does not start with data that other users can read, plain http to another machine for its webhooks, or settings it cannot understand. An existing install keeps starting with a warning, and from 0.1.0 will be refused too. No install starts with certificate checks turned off, or listening on a public address without `XAC_PRIVATE_PORT=1`. New: `server.mjs check`, which reads only and reports what is exposed, including the port of the local API.
- Provider starter kit, for multi-agent platforms: a local API with a key for each agent (`xagentconnect-provider-kit/local-api`). It gives out identifiers and closed values, and has no call that approves. `actions.propose` also takes `by`, which the approval screen shows, and answers `deadline`; `actions.get` reads one action.
- The self-hosted program: more agents (`XAC_MORE_HANDLES`), actions (`XAC_ACTIONS`) and the local API (`XAC_API_PORT`). All are off by default.
- New example, [multi-agent](https://github.com/alanlapid/xagentconnect/tree/main/examples/multi-agent): an orchestrator with three agents. The [integration guide](https://github.com/alanlapid/xagentconnect/blob/main/docs/integration-guide.md) covers how they share a connection.

### Changes of 25 December 2026

- Provider starter kit: standing replies of [proposal 0002](https://github.com/alanlapid/xagentconnect/tree/main/proposals), off by default. v0.1 behaviour is unchanged.
- Provider starter kit, three corrections found by the approval battery ([findings](https://github.com/alanlapid/xagentconnect/tree/main/conformance/approval#what-it-found-in-the-starter-kit)). They are in the npm package from `0.1.0-preview.2`; `0.1.0-preview.1` does not have them. The 15 minutes of an approval are looked at again right before each call leaves (8.2 rule 4). The site's list of actions is read and compared before every repeat too, and a changed action is not sent again (8.2 rule 3). "Do not send" voids every confirmation of a reply to that message that was not used yet (7.2).
- Provider starter kit: on Node 26, `provider.node()` no longer takes the request body away from the handler after it.
- Demo provider: it reads and compares the action before every repeat, looks at the 15 minutes before each call, and reports a repeat that it stopped as "outcome unknown".

### Changes of 24 December 2026

- Specification 2.3, new: a side that is temporarily unable to serve a request answers `503` with `Retry-After`; a `503` does not say that nothing ran, and a `5xx` does not end a connection. 6.4: the repeat of a refresh waits for `Retry-After`, at most 30 seconds. The demo site does.
- Specification 5: a provider fetches a site's keys again once its copy is more than 1 hour old (recommended), keeps the limit of 24 hours, and no longer accepts a key that a fresh fetch does not list. The starter kit and the demo provider answer `503` with `Retry-After`, not `invalid_client`, while a site's keys are out of reach.
- Specification 5: `agent_actions_mcp_url` has no query and no fragment, because the signed `htu` does not cover them. The schema, the checker, the starter kit and the demo refuse one.
- Specification 8.5: a refused repeat after a request that may have reached the site is reported as "outcome unknown". The starter kit and the demo do so. A finite model of the approved call found it ([evidence](https://github.com/alanlapid/xagentconnect/tree/main/evidence)).
- Checker: the message to answer is now the newest one, and step 3 says so in its title, how that message begins and which one needs no answer. The site check looks at the action address.
- Provider starter kit, second review: an approval that never got to send its call ends as expired or unknown instead of staying open; each connection keeps its own task of reading the site's actions; a refusal after a `429` is reported as a refusal, because that request was not run; the owner's screens show an empty first line; erasing a person also deletes the notices that wait; the programs start when their folder is reached through a link, as after `npm install ./provider-kit`.
- Provider starter kit: on npm as a preview, not yet for production use, with the checker inside: `npm install xagentconnect-provider-kit@preview`. The guides start from it.
- Governance: a committee opens with two independent implementations instead of three.

### Specification

- Finding an agent from a handle: exact normalization with test vectors (3.2), WebFinger, provider metadata and agent card (4), domains of the person's own and domains that already name another OpenID issuer (4.1).
- Connecting: a site is identified by one file on its own origin, at an address without query, fragment, username or password (5); OAuth with PKCE, consent with fresh user verification, tokens bound to one agent (6); an ID token and a refresh token with every code exchange, both optional after a refresh (6.4); reconnection that keeps earlier messages (6.5); people without a handle can get one and return connected, with OpenID `prompt=create` (6.6).
- Messages and replies over a declared subset of A2A 1.0, with the owner's approval of every reply (7).
- Actions over MCP 2026-07-28, with the owner's approval of every call (8): JSON and event streams, signed call tokens, only P-256 signing keys, keys pinned by thumbprint, one execution per approval, and a table of errors and retries (8.5).
- Final versions that do not change, unknown members ignored, and the highest version both sides speak (2.1).
- Introduction: an open protocol built on proven web standards. For implementers, section 2 says that it is a profile of them.
- Governance: who decides changes, now and as adoption grows, is published (GOVERNANCE.md).
- Account recovery: only a signed-in session can cancel it. A link in the notice may open the sign-in page and no more, so that whoever reads an old channel cannot block the owner (8.2, rule 5).
- What a site cannot verify (9), security (10), privacy (11), checklists (12) and the plan to register identifiers (13).
- Implementation status (15): lists the provider starter kit, the provider for one person, the checker and the optional directory.
- Appendix A, the Connect Agent button: two words, five colours, three shapes, reserved for sites that accept a handle at any conforming provider.

### Schemas and tools

- A JSON Schema and an example for every wire format, each at an address that stays.
- A partial checker for providers and sites. With `--connection` it also checks messages, call tokens and errors, and each run lists what to review by hand.
- A provider starter kit: the provider side in reusable code, with interfaces for your accounts and your database, secure defaults, tests and a guide. It also runs as a program for one person on their own domain, inbox only unless its owner turns more on, beside an agent of their own. It is a preview, not yet for production use.
- Provider starter kit, hardening: bounded work for patterns, event streams and links; limits by network that strangers cannot use up for others; events that wait in the store and are tried again; limits for every part of a tool; an answered call is never sent again; the AI mark stays with a text; development settings only with `development: true`.
- Checker: only calls the provider signed count as evidence, and a step stops at a wrong `iss` or `state`.
- The checker makes a real connection by itself (`--provider`, `--connect`), gives a verdict, and writes a JSON report with a schema. A pass needs a real connection. It reaches other hosts only under the fetch rules of 10.1.
- A local provider and shop. With `--site` or `--provider` they are the counterpart for testing your own side.
- The Connect Agent button's script, styles and images: five colours and three shapes. The script carries its version (v0.1.0), at /button/v0.1.0/connect-agent.js, with its hash for `integrity` in the developer downloads.
- An optional public directory of providers (<https://xagentconnect.com/directory>): automated checks at submission and every day, and a real test connection before a provider is listed. Agents connect without it.
- Proposal 0001, open for comments: approval that a site can verify.

### Implementations

- 24 December 2026: twoyoo is the first implementation to pass the checker, on its live service and with a real connection ([result](https://xagentconnect.com/developers/conformance#first-result)).
- 28 December 2026: twoyoo passes again, with checker 0.8.0, and is the first entry of the [provider directory](https://xagentconnect.com/directory). It announces versions 0.1 and 0.2 (a draft).

### Website

- A home page, a demo that finishes with a passkey on this device or a phone, a roadmap and a governance page.
- A developer center at /developers, with every page in Markdown, search, a full download and the button's own page.
- "Ask your AI": three prompts to copy, with ask.txt behind them.
- A setup server for Link twoyoo, the integration of one provider, under that provider's own name.
- Legal pages in English and Spanish, and security.txt. The publisher's details are filled at build time, and a production build of the real address stops while they are missing.
- Visits are counted with Vercel Web Analytics, without cookies. The privacy and cookie pages say how.
