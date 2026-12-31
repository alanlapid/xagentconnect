# Decision: version 0.2 is final

**Decision: accepted.** Proposals 0001, 0002, 0003, 0004, 0005, 0007, 0009, 0010, 0011, 0012 and 0013 are version 0.2 of xAgentConnect, with the text, schemas and vectors listed below.

**Date:** 2026-12-31.

**Who decides:** Alan D. Lapid, who initiated xAgentConnect, under [GOVERNANCE.md](../GOVERNANCE.md).

## Before the fourteen days

GOVERNANCE.md gives anyone 14 days to comment, and says that the initiator may decide a draft before they end, that the comments stay open and that one can reopen the decision. This is such a decision.

| Proposal | Comments open until | Where |
|---|---|---|
| [0001](0001-verifiable-owner-approval.md) | 9 January 2027 | [issue 4](https://github.com/alanlapid/xagentconnect/issues/4) |
| [0002](0002-standing-permissions.md) | 9 January 2027 | [issue 5](https://github.com/alanlapid/xagentconnect/issues/5) |
| [0003](0003-revocation-acknowledgement.md) | 9 January 2027 | [issue 6](https://github.com/alanlapid/xagentconnect/issues/6) |
| [0004](0004-execution-receipts.md) | 9 January 2027 | [issue 7](https://github.com/alanlapid/xagentconnect/issues/7) |
| [0005](0005-agent-started-proposals.md) | 9 January 2027 | [issue 8](https://github.com/alanlapid/xagentconnect/issues/8) |
| [0007](0007-site-playbook.md) | 10 January 2027 | [issue 11](https://github.com/alanlapid/xagentconnect/issues/11) |
| [0009](0009-doorbell.md) | 11 January 2027 | [issue 12](https://github.com/alanlapid/xagentconnect/issues/12) |
| [0010](0010-field-rules-and-holds.md) | 11 January 2027 | [issue 13](https://github.com/alanlapid/xagentconnect/issues/13) |
| [0011](0011-signed-site-messages.md) | 11 January 2027 | [issue 14](https://github.com/alanlapid/xagentconnect/issues/14) |
| [0012](0012-door-without-button.md) | 11 January 2027 | [issue 15](https://github.com/alanlapid/xagentconnect/issues/15) |
| [0013](0013-version-0.2.md) | 11 January 2027 | [issue 16](https://github.com/alanlapid/xagentconnect/issues/16) |

The issues stay open until those dates.

**What reopening means.** A final version does not change (v0.1, 2.1). If a comment shows that a rule of 0.2 is wrong, the decision is reopened here and in the issue, in writing, and the new rule comes out under another version number. If a rule is unsafe, this page says so at once and says which module to turn off. A correction that changes no requirement, schema or identifier is listed as an erratum. Whoever adopts 0.2 before 11 January 2027 should know that a newer version may follow soon.

## Why accept

- **It takes nothing from anybody.** v0.1 is in it unchanged, and goes on as it is at its own address. Every module is optional. What relaxes a rule of v0.1 works only on a connection that both sides made under 0.2 (0013, section 2).
- **The owner still approves each action.** No module lets an agent, a model or a site approve one. Standing permissions (0002) are about replies, never about actions.
- **It answers gaps that v0.1 names itself:** a site cannot verify an approval (0001), is not told that a connection ended (0003), and gives no signed record of what it ran (0004).
- **Its cases are written down and run.** The [table of cases](../drafts/v0.2/COVERAGE.md) says where each one is tested. The vectors can be run by a program in any language.
- **A fixed text is easier to review and to build than one that moves.** The draft changed several times on 28 December 2026 and again on the 29th, because building against it showed places that could be read in two ways.

## What speaks against, and is accepted knowingly

- **There are not yet two independent implementations.** Both starter kits, the site reference, the checker and twoyoo are by the author of the text. An operator and a site written from the text alone, for tests, are by the same author too. They found ambiguities, and they are not the word of somebody else.
- **The draft said that 0.2 could not be final without a provider and a site written by somebody else.** This decision changes that. GOVERNANCE.md does not ask for it, and waiting for others to build on a text that can still change is asking them for more than they need to give. The risk is real: what a second author finds may need a new version.
- **No legal review and no external security audit.** Neither has been made. The text says so.
- **The tests are by the same author too.** Each case has one, and that a test tries a case does not mean that every way to get it wrong is tried.
- **The checker missed a fault until 30 December 2026.** A provider that uses up a code at a refused request, and does not look at the claims of a client assertion at a code exchange, got `pass` from checker 0.15.0 and earlier. The rule is of v0.1 (6.1), and the fault was in the checker, not in the text. Checker 0.15.1 fixes it, and `npm test` runs the test that held the case. One test of ours is still left out by name: it asks for no `pass` when a site hides its actions from the checker. The checker gives one for the metadata alone. The [guide of the checker](../conformance/README.md) says so, and the result says that no connection was made.
- **v0.1 is itself still open for review.** 0.2 fixes its own copy of it, of 26 December 2026. A later correction of v0.1 does not reach that copy.

Nothing here says that an implementation, a provider or a site is certified, and no such certificate exists. To speak 0.2 is to do what the text says. The checker is partial, and passing it is not a proof of conformance.

## Settled just before

These came out of a test with an invented telephone company. Each was compared with the proposals before it was written.

| Finding | Decision | Compared with |
|---|---|---|
| (a) The Disconnect button of the website starter kit did not tell the site's own code | A fault of the kit, not of the text. The kit calls `onEnded` there too since its preview.4, with tests | 0003, section 5: the provider sends no notice when the site itself ended the connection, "the site did that, and knows". So the kit has to say it |
| (b) Whether a change of tariff "moves money" | Yes. Part 3, C.24 says what the words mean and widens nothing: such an action stays out of scope, a provider SHOULD refuse it, and the site's own confirmation does not take it out of that rule | v0.1, 8.2 rule 9, 8.2.1 and 9; 0002, section 5.2; 0006, status; 0007, section 2 |
| (c) A type for amounts of money and for times with a zone | Not in 0.2. Written down as open for 0.3 | 0013, section 9: `format` and `title` are only notes; 0007, section 5: only `expires_at` has a zone; 0006 is not in 0.2 |

## What was tried on a live service, and what was not

On 29 and 30 December 2026 the modules were tried at twoyoo.com, with test accounts, in an automated Chromium that imitates a phone and with a virtual passkey. The provider, the sites and the checker are by the author of the text, and so were the runs. Nobody outside took part. Four points need their limits said:

| Point | What was real | What was not, or is missing |
|---|---|---|
| A connection of 0.1 and one of 0.2, with the checker | The live service, a public test site and a real connection each time. Under 0.1, with checker 0.15.0: `PASS`, 166 checks passed, none failed and two skipped: the endorsements of a changed key, because none is published, and that a deleted address is answered as one that never was, because the run was not given a deleted address. Under 0.2, with checker 0.15.1: `PASS`, 174 passed, none failed and one skipped, the endorsements of a changed key, for the same reason | The first run under 0.2, the same day, was `INCOMPLETE`: twoyoo could not prepare an action whose schema uses `$ref`, which every provider of 0.2 has to take (0013, section 9). twoyoo was corrected and the whole run was made again. The run under 0.1 was before that correction and was not repeated. The checker sees a provider from outside. It lists eleven groups of rules that it does not try, such as what the screens show. For those, parts of the code of twoyoo were read and its own tests were run, by the same author, and nothing found contradicts the result. That is not an audit, and the screens of the live service were not reviewed for it |
| A call whose answer was lost, and its receipt (0004) | On 29 December, at the public demo: the site ran the action and dropped its answer. The provider tried again, and then told the owner that the site gave no final answer and that it may or may not have happened | The file of the case lists the lost call and does not mark it as unknown. That is a limit of the text and not of the provider: the closed form of 0010, section 8.1 has no member for it. It is written down as open, point 10 |
| A hold, an objection and an arbiter (0010) | The live provider: a false objection did not lift the hold, the arbiter signed that it stands, and the opposite ruling was refused | The site was a test copy of the demo, not the public demo. The arbiter is a page that decides by the pieces: no independent person or body ruled. That this hold ended by itself was not watched, and a hold that the pieces do not carry was not tried |
| Two assistants ask, the owner signs (0005) | Two different language models asked, the owner's account signed, and another account could not use the link | Both models are Claude, by one maker. The owner was a test account |

## What changed on 29 December 2026, while the draft was open

The drafts for 0.3 ([0014](0014-delegated-approvers.md) and [0016](0016-mandates.md)) were published that day, and the work on them also touched the draft of 0.2. Each change was looked at by itself: what 0.2 needs without 0.3 is in, and what is only about 0.3 is out.

| Change | In 0.2? | Why |
|---|---|---|
| 0003, sections 3 and 6: a site that may have deleted the record of an action answers `received`, never `stopped`. One vector more, 0003-62 | **Yes.** It is a rule for whoever adopts 0003 | It can happen with 0.2 alone. A site may delete a record after 24 hours (v0.1, 8.3), a notice may name an action of the 24 hours before the end, and it is repeated for 24 hours more. A site that took a missing record for a call that never arrived could sign that nothing ran when it did |
| 0003, section 7: a notice may be repeated for longer than 24 hours, if a later proposal asks for it | No | Only mandates and delegated approvers use it, and 0016, 9.3 has the whole rule. In 0.2 the provider stops after 24 hours |
| 0003, section 9: after an account is erased, the notice may be sent until that later date, and what the provider keeps for it | No | It points to the paragraph above, which is not in 0.2, and its list of what is kept has no `approvals`, which section 5 of 0003 asks for in a notice of 0.2. The words of before stay: up to 24 hours, and then the notice is deleted |
| 0010, section 5: a hold goes on against the new connection when a site takes the statement of a change of provider | No | See below |
| 0013, section 2: the modules of 0.2 work on a connection of 0.3 | No | It is about a version that is a draft. 0016, section 4 says it. In 0.2, a version that the implementation does not know stays one under which no such module works |
| Four vectors of 0013 (28, 36, 40 and 44) use `0.4` in place of `0.3` as the number of a version not known | Yes | The rule and the answer are the same. The kits of this repository know `0.3` now |

**The hold and the change of provider.** The exception of 0010 is a duty that begins with a statement that only [0017](0017-changing-provider.md) defines, and 0017 is a draft whose comments are open until 12 January 2027. A final text cannot rest on it: what a valid statement is, and which connection takes the place of which, could still change. So 0.2 says what 0010 said before that day: no hold follows the person to a connection with another provider or another (`iss`, `sub`); after connecting again with the same pair it goes on (0010.5). Nothing is lost for a side that has 0.2 alone, which takes no statement. The cost is that a site with both 0.2 and 0017 departs from 0.2 when it carries a hold along, so the exception needs a later version. The proposals keep it, and the starter kits have it only with 0017 turned on, which is off by default.

Against the last draft (commit 556ba65; the draft, its schemas and its vectors were the same on 30 December, at f2c7fad) no other requirement, and no schema rule, vector or identifier of a module changed. What did: what the table says is not in, the words that called it a draft, the addresses of its schemas and vectors, C.24 and four points in the list of open matters: the one about amounts of money and times with a zone, for 0.3 (point 8), one on the edges of the common set of schemas, which a second test found on the same day and which nobody has settled (point 9), the one on a hold and a change of provider, which now says that 0.2 leaves it out (point 4), and the one on a lost call in the file of a case (point 10).

**C.24 and point 8 were added on 30 December 2026, while the version was being closed.** No public draft had them, so nobody could comment on them before. The same goes for point 10. Neither C.24 nor those points add an obligation. Comments on them go to [issue 16](https://github.com/alanlapid/xagentconnect/issues/16) until 11 January 2027, and can reopen the decision like any other.

## Not in 0.2

[0006](0006-owner-approved-payments.md) (payments) stays open as a proposal. So do the drafts for 0.3: [0008](0008-data-for-one-task.md), [0014](0014-delegated-approvers.md), [0015](0015-people.md), [0016](0016-mandates.md), [0017](0017-changing-provider.md) and [0019](0019-teams.md). [0018](0018-organizations.md) (organizations) is a draft of its own.

## The files

| What | Where |
|---|---|
| Text | [spec/xagentconnect-v0.2.md](../spec/xagentconnect-v0.2.md) |
| Schemas | [schemas-0.2/](../schemas-0.2): the 24 of v0.1 with their 0.2 address, and 25 of the modules |
| Vectors | [conformance/vectors/0.2/](../conformance/vectors/0.2/README.md), and [those of handles](../conformance/vectors/handles.json) |
| Digest of the three | [spec/versions.json](../spec/versions.json). `npm test` fails if any of them changes |

## Notes after the decision

**31 December 2026.** Nothing of the decision changes with this note. The point above about the checker says that one test is left out by name, and that a site without `agent_actions_mcp_url` gets `pass` for its metadata alone. That was so until checker 0.15.1. From 0.16.0 such a site gets `incomplete`, unless whoever runs the checker says with `--inbox-only` that it offers no actions, and `npm test` leaves out no attack test.
