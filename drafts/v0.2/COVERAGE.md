# Modules of 0.2: what is tested, and where

Made by `node drafts/v0.2/coverage.mjs` from the proposals, the vectors and `coverage.json`. Change those, not this. `npm test` fails if a test named here is gone, if a case is missing, or if this page is behind.

**What it says, and what it does not.** That a test tries a case, not that every way to get it wrong is tried. The tests run the two starter kits, the site reference and the checker, all by the author of the text: it is no proof that somebody else reads it the same way. The vectors are the part that another implementation can run ([how](vectors/README.md)).

"Tests" is a test of a program that acts. "In part" has a test, and says what of the case has none. "Only vectors" has inputs and expected results, read by a small reader written from the text, and no program that acts on them.

| Module | Cases | Tests | In part | Only vectors | Nothing | Vectors |
|---|---|---|---|---|---|---|
| [0013](#cases-0013) | 11 | 11 | 0 | 0 | 0 | 118 |
| [0001](#cases-0001) | 9 | 9 | 0 | 0 | 0 |  |
| [0002](#cases-0002) | 26 | 26 | 0 | 0 | 0 | 114 |
| [0003](#cases-0003) | 9 | 9 | 0 | 0 | 0 | 62 |
| [0004](#cases-0004) | 11 | 11 | 0 | 0 | 0 | 14 |
| [0005](#cases-0005) | 16 | 16 | 0 | 0 | 0 | 36 |
| [0007](#cases-0007) | 31 | 31 | 0 | 0 | 0 | 115 |
| [0009](#cases-0009) | 14 | 14 | 0 | 0 | 0 | 50 |
| [0010](#cases-0010) | 77 | 77 | 0 | 0 | 0 | 122 |
| [0011](#cases-0011) | 17 | 17 | 0 | 0 | 0 | 31 |
| [0012](#cases-0012) | 16 | 16 | 0 | 0 | 0 | 18 |

<a id="cases-0013"></a>

## 0013: what version 0.2 is

The cases are those of [section 8 of the proposal](../../proposals/0013-version-0.2.md). Vectors: [version-cases](vectors/version-cases.json), with 9 more that belong to a section and not to a case.

| Case | Vectors | Tests |
|---|---|---|
| 1 | 5 | [robust](../../site-kit/test/robust.test.mjs): 0.2 is announced only by what needs it, and without it the ID token is that of v0.1 |
| 2 | 2 | [robust](../../site-kit/test/robust.test.mjs): 0.2 is announced only by what needs it, and without it the ID token is that of v0.1<br>[message-proof](../../site-kit/test/message-proof.test.mjs): under 0.1 a proof decides nothing: a wrong one is an ordinary message without proof |
| 3 | 7 | [playbook](../../site-kit/test/playbook.test.mjs): both kits take the highest version they share, and fix it with the connection |
| 4 | 3 | [robust](../../site-kit/test/robust.test.mjs): an address changed on the way does not leave the two sides with different versions<br>[versions](../../conformance/test/versions.test.mjs): a connection of 0.1 that somebody on the way made one of 0.2 fails (0013, 4)<br>[versions](../../conformance/test/versions.test.mjs): a connection of 0.2 whose ID token does not say so fails (0013, 4) |
| 5 | 26 | [playbook](../../site-kit/test/playbook.test.mjs): under 0.1 a move creates nothing: right, wrong or of any kind, it is an ordinary message with the ordinary answer<br>[playbook](../../site-kit/test/playbook.test.mjs): under 0.1 the bell is silent, whatever both sides turned on, and the reply arrives by asking (0009)<br>[standing](../../provider-kit/test/standing.test.mjs): a permission does not outlive its version: the connection made again under 0.1 has none, and a record moved to 0.1 holds everything<br>[starts](../../provider-kit/test/starts.test.mjs): A12: a connection of 0.1 is answered as one that has no actions |
| 6 | 5 | [addresses](../../provider-kit/test/addresses.test.mjs): E1 and E7: an address that had a holder does not exist for anybody else, and nothing passes over<br>[addresses](../../provider-kit/test/addresses.test.mjs): E2: a deleted address stays deleted, also after everything about the person is erased<br>[addresses](../../provider-kit/test/addresses.test.mjs): E2: also when nobody ever looked at the address, and under 0.1, for the day that 0.2 is turned on<br>[addresses](../../provider-kit/test/addresses.test.mjs): E3: the two forms of a name in your own domain are one address; another name is another |
| 7 | 2 | [addresses](../../provider-kit/test/addresses.test.mjs): a domain of the person's own can change hands with a new proof, and the new holder inherits nothing |
| 8 |  | [together](../../site-kit/test/together.test.mjs): an address that this account knew comes with another sub: the person is told, and nothing passes over<br>[together](../../site-kit/test/together.test.mjs): another account hears nothing: that somebody here had this address before is not for it to know |
| 9 | 54 | [parts](../../provider-kit/test/parts.test.mjs): the common set of 0013, section 9: what is in it, this kit takes, up to every limit<br>[parts](../../provider-kit/test/parts.test.mjs): the common set of 0013: repeats of nothing count, and two readers count the same<br>[parts](../../provider-kit/test/parts.test.mjs): the common set of 0013: schemas are counted with each $ref written out, without writing them out<br>[parts](../../provider-kit/test/parts.test.mjs): multipleOf: one meaning for decimals, large and small numbers<br>[parts](../../provider-kit/test/parts.test.mjs): arguments: what is only undeclared never makes not or oneOf accept more<br>[parts](../../provider-kit/test/parts.test.mjs): arguments: what the 10,000 steps of 0013 allow is checked, and what costs more is refused in time<br>[module-vectors](../../conformance/test/module-vectors.test.mjs): 0013: the code of both kits gives what the vectors say |
| 10 | 5 | [parts](../../provider-kit/test/parts.test.mjs): outside the common set of 0013: said by the reader, applied in full or dropped here, and the others stay<br>[parts](../../provider-kit/test/parts.test.mjs): a list of tools: the bad patterns of some take nothing from the good ones, wherever they are, and the time stays bounded |
| 11 |  | [parts](../../site-kit/test/parts.test.mjs): an action that some providers would leave out is said at the start, and offered all the same (0013, 9)<br>[connected](../../conformance/test/connected.test.mjs): a tool outside the common set of 0013 is a warning that names it, and never a failure |

<a id="cases-0001"></a>

## 0001: verifiable owner approval

It has no table of cases: these are the nine checks of the site, in its [section 7](../../proposals/0001-verifiable-owner-approval.md). It has no vectors.

| Case | Vectors | Tests |
|---|---|---|
| 1 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site |
| 2 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site |
| 3 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site |
| 4 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site |
| 5 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site<br>[drafts](../../provider-kit/test/drafts.test.mjs): 0001: a provider that sends other arguments than those approved runs nothing, and a replayed proof runs nothing new |
| 6 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site |
| 7 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site |
| 8 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site |
| 9 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0001: any change to the call, the tool, the time or the signature is refused by the site |

<a id="cases-0002"></a>

## 0002: standing permissions

The cases are those of [section 12 of the proposal](../../proposals/0002-standing-permissions.md). Vectors: [standing-cases](vectors/standing-cases.json), with 16 more that belong to a section and not to a case.

| Case | Vectors | Tests |
|---|---|---|
| 1 | 10 | [standing](../../provider-kit/test/standing.test.mjs): case 1 and 6: the signed text byte for byte, as approver agent, with a new reference each time<br>[standing](../../provider-kit/test/standing.test.mjs): what is sent comes from the signed statement: altering the stored record never changes or invents a reply |
| 2 |  | [standing](../../provider-kit/test/standing.test.mjs): case 2: a repeated messageId, also at the same time, is one task with one reply |
| 3 | 3 | [standing](../../provider-kit/test/standing.test.mjs): cases 3, 4 and 11: no run, a run past its limit, after exp, or a message from before the run |
| 4 | 1 | [standing](../../provider-kit/test/standing.test.mjs): cases 3, 4 and 11: no run, a run past its limit, after exp, or a message from before the run |
| 5 | 12 | [standing](../../provider-kit/test/standing.test.mjs): cases 5, 13 and 16: each signal that code finds holds the message, whatever the classifier and the external system would say<br>[standing](../../provider-kit/test/standing.test.mjs): three messages held for a risk signal end the run |
| 6 |  | [standing](../../provider-kit/test/standing.test.mjs): case 1 and 6: the signed text byte for byte, as approver agent, with a new reference each time |
| 7 | 1 | [standing](../../provider-kit/test/standing.test.mjs): case 7: after a revocation and after a replacement the site reads the same: terminated, revoked |
| 8 | 1 | [standing](../../provider-kit/test/standing.test.mjs): case 8: a reconnection needs a new signature |
| 9 |  | [standing](../../provider-kit/test/standing.test.mjs): case 9: a site that does not accept standing replies is offered none, also when it stops accepting |
| 10 |  | [standing](../../provider-kit/test/standing.test.mjs): case 10: a run never leads to a tools/call |
| 11 | 2 | [standing](../../provider-kit/test/standing.test.mjs): cases 3, 4 and 11: no run, a run past its limit, after exp, or a message from before the run<br>[standing](../../provider-kit/test/standing.test.mjs): cases 11 and 4: a change of the site's keys ends the run, and holds for 24 hours in a new one<br>[standing](../../provider-kit/test/standing.test.mjs): cases 5, 13 and 16: each signal that code finds holds the message, whatever the classifier and the external system would say |
| 12 | 8 | [standing](../../provider-kit/test/standing.test.mjs): case 12: each boolean, topic none and a topic without an answer hold at step 5 |
| 13 | 1 | [standing](../../provider-kit/test/standing.test.mjs): cases 5, 13 and 16: each signal that code finds holds the message, whatever the classifier and the external system would say |
| 14 | 4 | [standing](../../provider-kit/test/standing.test.mjs): case 14: a classifier that fails, is late or breaks its schema holds the message |
| 15 | 5 | [standing](../../provider-kit/test/standing.test.mjs): case 15: the external system can only say no |
| 16 | 1 | [standing](../../provider-kit/test/standing.test.mjs): cases 5, 13 and 16: each signal that code finds holds the message, whatever the classifier and the external system would say |
| 17 | 2 | [standing](../../provider-kit/test/standing.test.mjs): case 17: two workers make one reply, and the owner's reply or refusal wins |
| 18 |  | [standing](../../provider-kit/test/standing.test.mjs): case 18: two messages for the last unit of quota get one reply; the hour and the run count too |
| 19 |  | [standing](../../provider-kit/test/standing.test.mjs): case 19: a reply that no answer has returned yet is withdrawn by a revocation, and by removing the passkey<br>[standing](../../provider-kit/test/standing.test.mjs): case 19: a revocation that commits while a message is being decided wins |
| 20 | 3 | [standing](../../provider-kit/test/standing.test.mjs): case 20: a changed byte of the statement or a changed definition of a topic holds at step 1 |
| 21 | 5 | [standing](../../provider-kit/test/standing.test.mjs): case 21: only a verified passkey over exactly this statement creates a permission |
| 22 | 5 | [standing](../../provider-kit/test/standing.test.mjs): case 22: a signature works once, within 300 seconds, for the pending statement of that session |
| 23 | 27 | [standing](../../provider-kit/test/standing.test.mjs): case 23: a statement outside the limits is refused |
| 24 | 4 | [standing](../../provider-kit/test/standing.test.mjs): case 24: answers with personal data, money or a commitment are refused; a fact about a business is not |
| 25 |  | [standing](../../provider-kit/test/standing.test.mjs): case 25: only the owner's own screen creates a permission or starts a run |
| 26 | 3 | [site-reference](../../conformance/test/site-reference.test.mjs): 0002, 26: the notice that a permission ended is refused with a wrong aud, a wrong key or a used jti, and stored once otherwise |

<a id="cases-0003"></a>

## 0003: revocation with acknowledgement

The cases are those of [section 11 of the proposal](../../proposals/0003-revocation-acknowledgement.md). Vectors: [revocation-cases](vectors/revocation-cases.json), with 11 more that belong to a section and not to a case.

| Case | Vectors | Tests |
|---|---|---|
| 1 | 6 | [drafts](../../provider-kit/test/drafts.test.mjs): 0003: the site ends the connection it is told about, and the owner sees what had run |
| 2 | 3 | [drafts](../../provider-kit/test/drafts.test.mjs): 0003: an action between two steps stops; one that is past the point of no return is received, and then already executed |
| 3 | 1 | [drafts](../../provider-kit/test/drafts.test.mjs): 0003: what waits for a confirmation at the site can no longer be confirmed |
| 4 | 20 | [drafts](../../provider-kit/test/drafts.test.mjs): 0003: a notice that is forged, altered, stale, used or for somebody else ends nothing |
| 5 | 20 | [drafts](../../provider-kit/test/drafts.test.mjs): 0003: only a signed, fresh and complete acknowledgement of this notice counts |
| 6 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0003: a site out of reach: the end holds at once, the notice is repeated for a day, and the owner is told that nobody confirmed |
| 7 | 1 | [drafts](../../provider-kit/test/drafts.test.mjs): 0003: a late notice about an earlier connection leaves the new one alone, and a site that disconnects is not told |
| 8 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0003: a stop between writing the notice and the end, an erased person, and a provider without actions |
| 9 |  | [drafts](../../provider-kit/test/drafts.test.mjs): a provider with every draft on works with a site that knows none of them<br>[drafts](../../provider-kit/test/drafts.test.mjs): 0002, 0003 and 0009 share one address: each kind goes there only if the site lists it, and the address 0003 had before still works |

<a id="cases-0004"></a>

## 0004: execution receipts

The cases are those of [section 9 of the proposal](../../proposals/0004-execution-receipts.md). Vectors: [receipt-cases](vectors/receipt-cases.json), with 1 more that is the good one that those of the cases change.

| Case | Vectors | Tests |
|---|---|---|
| 1 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0004: asked, approved, executed and recipient under one approval_id, signed by the site, also after a lost answer |
| 2 | 3 | [drafts](../../provider-kit/test/drafts.test.mjs): 0004: a receipt that is forged, altered, of another call or of another party does not hold, and says nothing about the call |
| 3 | 1 | [drafts](../../provider-kit/test/drafts.test.mjs): 0004: a receipt that is forged, altered, of another call or of another party does not hold, and says nothing about the call |
| 4 | 6 | [drafts](../../provider-kit/test/drafts.test.mjs): 0004: a receipt that is forged, altered, of another call or of another party does not hold, and says nothing about the call |
| 5 | 3 | [drafts](../../provider-kit/test/drafts.test.mjs): 0004: another recipient, other values, or a receipt that contradicts the answer is shown to the owner |
| 6 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0004: a key that is not published yet, or a site out of reach, leaves the receipt unchecked and it is looked at again |
| 7 |  | [drafts](../../provider-kit/test/drafts.test.mjs): 0004: a receipt that is forged, altered, of another call or of another party does not hold, and says nothing about the call |
| 8 |  | [drafts](../../provider-kit/test/drafts.test.mjs): off by default: the metadata, the ID token, the call and the screens are those of v0.1<br>[module-cases](../../site-kit/test/module-cases.test.mjs): a site that gives receipts sends none to a provider that does not ask (0004, 8) |
| 9 |  | [robust](../../site-kit/test/robust.test.mjs): an answer that is too long with its receipt loses its text, never the receipt, and is not taken for no answer (8.4; 0004, 5) |
| 10 |  | [claim](../../site-kit/test/claim.test.mjs): dates that cannot be right are told, and a key that no longer signs counts only for the time when it did (0004, 6.1) |
| 11 |  | [claim](../../site-kit/test/claim.test.mjs): dates that cannot be right are told, and a key that no longer signs counts only for the time when it did (0004, 6.1) |

<a id="cases-0005"></a>

## 0005: proposals started by an agent

The cases are those of [section 11 of the proposal](../../proposals/0005-agent-started-proposals.md). Vectors: [start-cases](vectors/start-cases.json), with 15 more that belong to a section and not to a case.

| Case | Vectors | Tests |
|---|---|---|
| 1 |  | [starts](../../provider-kit/test/starts.test.mjs): 1 and A11: without a permission, after turning it off and after the end, nothing is open and what waits is cancelled |
| 2 |  | [starts](../../provider-kit/test/starts.test.mjs): 2: only the passkey of the owner turns it on, for that agent, that connection and that choice |
| 3 |  | [starts](../../provider-kit/test/starts.test.mjs): 3 and A9: an agent that reads what sites write can never ask, and one that may ask does not get to read it |
| 4 | 14 | [starts](../../provider-kit/test/starts.test.mjs): 4 and A6: a repeated request gives the same proposal, also twenty at once, and one identifier is one request<br>[starts](../../provider-kit/test/starts.test.mjs): 4 and A1: only closed values, never corrected or completed, and nothing of them comes back |
| 5 |  | [starts](../../provider-kit/test/starts.test.mjs): 5: what a site writes reaches the agent nowhere: catalogue, answers, states, events (A1, A10) |
| 6 |  | [starts](../../provider-kit/test/starts.test.mjs): A4: a forwarded link signs nothing: nobody, another person and another session get no approval<br>[starts](../../provider-kit/test/starts.test.mjs): A3: the confirmation of one request is not one for another, and a confirmation works once (8.2 rules 2 and 5) |
| 7 |  | [starts](../../provider-kit/test/starts.test.mjs): an agent asks, the owner approves the exact call with the passkey, and the agent learns a closed state (8.2; 0005, 6 and 7)<br>[starts](../../provider-kit/test/starts.test.mjs): B: a helper asks for a part of what its agent may, and the owner sees who it was |
| 8 |  | [starts](../../provider-kit/test/starts.test.mjs): 8 and A2: when the site changes the action, the entry is gone and what waits is cancelled; one that needs more never appears<br>[starts](../../provider-kit/test/starts.test.mjs): A2: a change between the approval and the call stops the call |
| 9 |  | [starts](../../provider-kit/test/starts.test.mjs): 9 and A7: three wait for a site, five for a person, ten in a day, also with many at once<br>[starts](../../provider-kit/test/starts.test.mjs): 9: after three in a row that were not approved it is paused, and only the passkey resumes it; the same one waits a day<br>[starts](../../provider-kit/test/starts.test.mjs): 9: an undecided one expires within a day, a refused request has a limit of its own, and one notice leaves in an hour<br>[starts](../../provider-kit/test/starts.test.mjs): 9: what an agent asked for never keeps the owner from asking (8.2 rule 8) |
| 10 |  | [starts-standing](../../provider-kit/test/starts-standing.test.mjs): with a standing permission that answers on its own, what an agent asks for still waits for the owner |
| 11 | 5 | [starts](../../provider-kit/test/starts.test.mjs): 11 and 12: a signed request names who signs and who answers, works once, and is nothing else |
| 12 | 2 | [starts](../../provider-kit/test/starts.test.mjs): 11 and 12: a signed request names who signs and who answers, works once, and is nothing else<br>[module-cases](../../site-kit/test/module-cases.test.mjs): a request of an agent is no call token at a site, whatever else it says (0005, 12) |
| 13 |  | [starts](../../provider-kit/test/starts.test.mjs): A4: a forwarded link signs nothing: nobody, another person and another session get no approval<br>[starts](../../provider-kit/test/starts.test.mjs): A3: the confirmation of one request is not one for another, and a confirmation works once (8.2 rules 2 and 5) |
| 14 |  | [starts](../../provider-kit/test/starts.test.mjs): A5: an answer that is lost is `unknown`, and nobody can have it done twice by asking again (E9)<br>[starts](../../provider-kit/test/starts.test.mjs): A5: also when it was the owner who asked first and the answer was lost<br>[starts-review](../../provider-kit/test/starts-review.test.mjs): an outcome that nobody knows stays unknown when a later attempt did nothing, and ends when one was done |
| 15 |  | [starts](../../provider-kit/test/starts.test.mjs): B1 and B7: it cannot have more than its agent: actions, time or number, nor exist if the owner did not allow it<br>[starts](../../provider-kit/test/starts.test.mjs): B2: its quota is taken from that of its agent, and making another one does not start the count again<br>[starts](../../provider-kit/test/starts.test.mjs): B3 and B4: a helper makes no helper, and its secret approves nothing on any address |
| 16 |  | [starts](../../provider-kit/test/starts.test.mjs): B5: whatever takes the agent down takes its helpers down at once, with what they wait for<br>[starts](../../provider-kit/test/starts.test.mjs): B5: its time ends with its own, never after that of its agent |

<a id="cases-0007"></a>

## 0007: the playbook of a site

The cases are those of [section 12 of the proposal](../../proposals/0007-site-playbook.md). Vectors: [playbook-cases](vectors/playbook-cases.json), with 10 more that belong to a section and not to a case.

| Case | Vectors | Tests |
|---|---|---|
| 1 | 2 | [playbook](../../site-kit/test/playbook.test.mjs): a site proposes, the owner sees who wrote it and approves with the passkey, and it runs once (case 1) |
| 2 |  | [playbook](../../site-kit/test/playbook.test.mjs): off by default, at the provider and on each connection; the passkey turns it on, one press turns it off (cases 2 and 3) |
| 3 |  | [playbook](../../site-kit/test/playbook.test.mjs): off by default, at the provider and on each connection; the passkey turns it on, one press turns it off (cases 2 and 3)<br>[playbook](../../site-kit/test/playbook.test.mjs): a new grant starts without it, and the end of the connection cancels what waits (case 3)<br>[playbook](../../site-kit/test/playbook.test.mjs): a failure half way leaves no old proposal that can still be approved, and an old job no backlog (cases 3 and 17) |
| 4 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): the site cannot tell what the owner decided, allowed or saw, and is not contacted because of a proposal (case 4)<br>[playbook](../../site-kit/test/playbook.test.mjs): no move makes the provider read the playbook, or anything else, from the site (case 4) |
| 5 |  | [playbook](../../site-kit/test/playbook.test.mjs): a provider without the option behaves as in v0.1, and the site knows before it sends (case 5)<br>[playbook](../../site-kit/test/playbook.test.mjs): switching the option off later cancels what waits, and nothing of it breaks (case 5) |
| 6 | 26 | [playbook](../../site-kit/test/playbook.test.mjs): a form that is wrong is refused before anything about the owner is looked at (case 6) |
| 7 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): only an action of the site's current list, with arguments that fit it; a changed action cancels (case 7)<br>[playbook](../../site-kit/test/playbook.test.mjs): if any option of a choice changed when the owner approves, nothing is sent (case 7) |
| 8 |  | [playbook](../../site-kit/test/playbook.test.mjs): text and values of the site stay inert, and none of them reaches an event, a list or your agents (case 8) |
| 9 |  | [playbook](../../site-kit/test/playbook.test.mjs): approval: the passkey, for this proposal, on this screen; a refusal or no answer sends nothing (case 9) |
| 10 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): a proposal ends after 14 days at most, or when the site says; an old one is not prepared (case 10) |
| 11 |  | [playbook](../../site-kit/test/playbook.test.mjs): repeats: the same messageId is one proposal, also at the same moment, and the same action comes once a day (case 11)<br>[playbook](../../site-kit/test/playbook.test.mjs): a store that fails half way leaves one proposal at most, and it is finished later (case 11) |
| 12 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): limits: three waiting, also when ten arrive at once; five a day (case 12) |
| 13 |  | [playbook](../../site-kit/test/playbook.test.mjs): three in a row refused or left alone turn it off, and an approval starts the count again (case 13) |
| 14 |  | [playbook](../../site-kit/test/playbook.test.mjs): the owner's own actions are never kept out by those of the site (case 14) |
| 15 |  | [playbook](../../site-kit/test/playbook.test.mjs): a standing permission never covers it, nor answers the message that carries it (case 15) |
| 16 |  | [playbook](../../site-kit/test/playbook.test.mjs): the owner chooses one of the options and only that one runs, and none sends nothing (case 16)<br>[playbook](../../site-kit/test/playbook.test.mjs): two options, or an approval and the end of it, at the same moment: one call at most, and none after the owner turned it off (cases 3 and 16) |
| 17 | 4 | [playbook](../../site-kit/test/playbook.test.mjs): a new revision or a newer proposal about the same thing replaces the old one, and an approval never carries over (case 17)<br>[playbook](../../site-kit/test/playbook.test.mjs): two revisions at the same moment leave one, whatever their order (case 17) |
| 18 | 4 | [playbook](../../site-kit/test/playbook.test.mjs): the site can always take back what it sent, with the switch on or off, and the answer is the same (case 18)<br>[playbook](../../site-kit/test/playbook.test.mjs): what the site took back before anything was ever turned on does not come afterwards (case 18) |
| 19 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): one switch for each move: what is off stays off, silently, and one can be turned off alone (case 19) |
| 20 | 10 | [playbook](../../site-kit/test/playbook.test.mjs): the owner lends a datum with the passkey: the site gets that value, until that time, in a place of its own (case 20)<br>[playbook](../../site-kit/test/playbook.test.mjs): a site keeps only what answers its own question, and never longer than it asked (case 20) |
| 21 | 22 | [playbook](../../site-kit/test/playbook.test.mjs): the owner can give less, or nothing, and a no is not asked again for 90 days, also over a new connection (case 21)<br>[playbook](../../site-kit/test/playbook.test.mjs): email, phone and yes or no: names with a dash, the value in its own JSON type, and nothing else (case 21)<br>[playbook](../../site-kit/test/playbook.test.mjs): a no also ends the same question that waits under another connection of that domain (case 21) |
| 22 |  | [playbook](../../site-kit/test/playbook.test.mjs): leaving is one step: what waits is cancelled, and the site deletes what was lent (case 22)<br>[playbook](../../site-kit/test/playbook.test.mjs): a provider that is out of reach does not keep lent data alive, and tick goes on (case 22) |
| 23 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): the playbook is public, fits its schema, and names only moves of the site; the template is ready to use (case 23)<br>[playbook](../../site-kit/test/playbook.test.mjs): the template from end to end: a table becomes free, the owner chooses, and lends the time (case 23) |
| 24 | 24 | [playbook](../../site-kit/test/playbook.test.mjs): a playbook that changes under a switch turns it off, and what waits is cancelled (case 24)<br>[playbook](../../site-kit/test/playbook.test.mjs): a playbook that is wrong, out of reach or gone gives the site nothing (case 24) |
| 25 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): moves that do not exist here, and greedy limits, change nothing (case 25) |
| 26 | 3 | [playbook](../../site-kit/test/playbook.test.mjs): under 0.1 a move creates nothing: right, wrong or of any kind, it is an ordinary message with the ordinary answer |
| 27 |  | [playbook](../../site-kit/test/playbook.test.mjs): under 0.1 the owner can turn nothing on: no page, no signature and no list, and the screen says what to do<br>[playbook](../../site-kit/test/playbook.test.mjs): a connection of 0.1 that already had switches and a proposal waiting, from before the versions were apart, loses both |
| 28 |  | [playbook](../../site-kit/test/playbook.test.mjs): connecting again changes the version, starts with everything off, and going back leaves nothing of 0.2 to read |
| 29 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): one option is answered yes or no: yes runs it once, and no or silence sends nothing and tells the site nothing (case 29) |
| 30 |  | [playbook](../../site-kit/test/playbook.test.mjs): the screen of one option asks in the kit's words, shows every value and gives no and yes the same weight (case 30) |
| 31 | 2 | [playbook](../../site-kit/test/playbook.test.mjs): one option goes only to a provider that says that it takes one, and nothing is sent to the others (case 31)<br>[versions](../../conformance/test/versions.test.mjs): one option at a provider that does not say that it takes one, and one refused at a provider that says so, fail (0007, 5) |

<a id="cases-0009"></a>

## 0009: the doorbell and one address for events

The cases are those of [section 7 of the proposal](../../proposals/0009-doorbell.md). Vectors: [bell-cases](vectors/bell-cases.json), with 15 more that belong to a section and not to a case.

| Case | Vectors | Tests |
|---|---|---|
| 1 | 2 | [playbook](../../site-kit/test/playbook.test.mjs): a reply the owner sends reaches the site at once, and only then<br>[playbook](../../site-kit/test/playbook.test.mjs): a given datum is at the site without any polling |
| 2 |  | [playbook](../../site-kit/test/playbook.test.mjs): declining a question rings nothing<br>[module-cases](../../site-kit/test/module-cases.test.mjs): nothing rings when the owner reads, ignores, refuses or declines, or when something expires; a reply does (0009, 2) |
| 3 |  | [playbook](../../site-kit/test/playbook.test.mjs): under 0.1 the bell is silent, whatever both sides turned on, and the reply arrives by asking (0009) |
| 4 | 1 | [playbook](../../site-kit/test/playbook.test.mjs): under 0.1 the bell is silent, whatever both sides turned on, and the reply arrives by asking (0009) |
| 5 | 16 | [playbook](../../site-kit/test/playbook.test.mjs): no other token opens the site's address for events, and what is refused never says why (0009, 6)<br>[playbook](../../site-kit/test/playbook.test.mjs): a reply the owner sends reaches the site at once, and only then |
| 6 | 1 | [drafts](../../provider-kit/test/drafts.test.mjs): 0002, 0003 and 0009 share one address: each kind goes there only if the site lists it, and the address 0003 had before still works |
| 7 | 1 | [drafts](../../provider-kit/test/drafts.test.mjs): 0002, 0003 and 0009 share one address: each kind goes there only if the site lists it, and the address 0003 had before still works<br>[robust](../../site-kit/test/robust.test.mjs): a list of accepted events that is not a list of texts, each once, takes nothing (0009, 3) |
| 8 | 1 | [drafts](../../provider-kit/test/drafts.test.mjs): 0002, 0003 and 0009 share one address: each kind goes there only if the site lists it, and the address 0003 had before still works |
| 9 | 1 | [drafts](../../provider-kit/test/drafts.test.mjs): 0002, 0003 and 0009 share one address: each kind goes there only if the site lists it, and the address 0003 had before still works |
| 10 | 12 | [drafts](../../provider-kit/test/drafts.test.mjs): 0002, 0003 and 0009 share one address: each kind goes there only if the site lists it, and the address 0003 had before still works<br>[robust](../../site-kit/test/robust.test.mjs): a description of a wrong shape is a mistake of the site, not a failure of the provider |
| 11 |  | [robust](../../site-kit/test/robust.test.mjs): what a site cannot check now is not the provider's mistake: 503 and when to come back, and the same ring counts later (v0.1, 2.3) |
| 12 |  | [robust](../../site-kit/test/robust.test.mjs): a provider that rings without end is told to wait, and one in a hurry learns nothing about other connections (0009, 5) |
| 13 |  | [robust](../../site-kit/test/robust.test.mjs): a ring without news does not call the site's code, and one with news does, once |
| 14 |  | [robust](../../site-kit/test/robust.test.mjs): the provider waits as long as the site says, up to an hour, and rings again |

<a id="cases-0010"></a>

## 0010: field rules, holds and appeals

The cases are those of [section 11 of the proposal](../../proposals/0010-field-rules-and-holds.md). Vectors: [hold-cases](vectors/hold-cases.json), [case-cases](vectors/case-cases.json), with 61 more that belong to a section and not to a case.

| Case | Vectors | Tests |
|---|---|---|
| 1 | 3 | [field](../../site-kit/test/field.test.mjs): held: reserving does not work, cancelling, writing, answering and leaving do<br>[field](../../site-kit/test/field.test.mjs): the owner is told before approving, and the hold ends as soon as a fresh list has no notice |
| 2 |  | [field](../../site-kit/test/field.test.mjs): a call sent all the same: 200, isError, the notice; a repeat gets the same and is no new fact |
| 3 |  | [field](../../site-kit/test/field.test.mjs): held: reserving does not work, cancelling, writing, answering and leaving do<br>[module-cases](../../site-kit/test/module-cases.test.mjs): during a hold the page for leaving works for a person without any agent (0010, 3) |
| 4 | 2 | [field](../../site-kit/test/field.test.mjs): a notice that breaks the field's own rules is said to do so, and stops nothing<br>[module-cases](../../site-kit/test/module-cases.test.mjs): during a hold a way out for something of somebody else is refused as always, and never as a hold (0010, 4)<br>[connected](../../conformance/test/connected.test.mjs): the holds that a list and an answer carry: those of the kit pass, and each fault is a FAIL |
| 5 | 1 | [field](../../site-kit/test/field.test.mjs): no list of providers: no rules file has one, and the kit has no such option |
| 6 |  | [field](../../site-kit/test/field.test.mjs): a hold ends by itself, and the same facts never start another one<br>[field](../../site-kit/test/field.test.mjs): the owner is told before approving, and the hold ends as soon as a fresh list has no notice |
| 7 |  | [field](../../site-kit/test/field.test.mjs): a hold is not made longer, nor made again for the same facts, by a site that tries<br>[holds-review](../../site-kit/test/holds-review.test.mjs): what a site counts is compared with what this provider sent<br>[holds-second](../../site-kit/test/holds-second.test.mjs): calls from before the connection were never made, however long ago the site says that it was |
| 8 | 3 | [field](../../site-kit/test/field.test.mjs): a notice that breaks the field's own rules is said to do so, and stops nothing |
| 9 | 1 | [field](../../site-kit/test/field.test.mjs): a notice that breaks the field's own rules is said to do so, and stops nothing |
| 10 | 4 | [field](../../site-kit/test/field.test.mjs): a notice that breaks the field's own rules is said to do so, and stops nothing<br>[field](../../site-kit/test/field.test.mjs): rules written after the fact: a version that was not there when somebody looked |
| 11 | 6 | [field](../../site-kit/test/field.test.mjs): a forged, foreign or unreadable notice gives no valid reason; rules out of reach leave it unchecked, and stop nothing |
| 12 | 8 | [field](../../site-kit/test/field.test.mjs): no list of providers: no rules file has one, and the kit has no such option<br>[field](../../conformance/test/field.test.mjs): each fault of a rules file has its name |
| 13 |  | [field](../../site-kit/test/field.test.mjs): without a connection a person can object, and hears back with a signed answer<br>[holds-review](../../site-kit/test/holds-review.test.mjs): a hold that ended by itself can be objected to for 30 days, and the answer never brings it back |
| 14 |  | [field](../../site-kit/test/field.test.mjs): without a connection a person can object, and hears back with a signed answer<br>[holds-review](../../site-kit/test/holds-review.test.mjs): a hold that ended by itself can be objected to for 30 days, and the answer never brings it back |
| 15 |  | [field](../../site-kit/test/field.test.mjs): an appeal that nobody answers in 72 hours ends the hold; an answer in time does not<br>[holds-review](../../site-kit/test/holds-review.test.mjs): neither who decided a longer hold nor who confirmed it answers the objection; alone, only if nobody confirmed |
| 16 |  | [field](../../site-kit/test/field.test.mjs): a hold goes with the person to a new connection of the same agent, and to nobody else<br>[module-cases](../../site-kit/test/module-cases.test.mjs): a hold of one person does not touch another person of the same provider, both connected (0010, 16) |
| 17 |  | [module-cases](../../site-kit/test/module-cases.test.mjs): a hold at one site does not follow the person to another, which is not told (0010, 17) |
| 18 | 1 | [field](../../conformance/test/field.test.mjs): the code of the provider kit gives what the vectors of 0010 say<br>[site-reference](../../conformance/test/site-reference.test.mjs): 0010, 18: without the button a site stops the new connections of a provider with a notice without sub, and those that exist go on<br>[connected](../../conformance/test/connected.test.mjs): a door, which leads to the button, and a rule that holds a whole provider do not go together |
| 19 |  | [field](../../site-kit/test/field.test.mjs): what the provider stops, it stops in silence: refused, left alone, held or looked at, the site sees the same<br>[playbook](../../site-kit/test/playbook.test.mjs): the site cannot tell what the owner decided, allowed or saw, and is not contacted because of a proposal (case 4)<br>[module-cases](../../site-kit/test/module-cases.test.mjs): a move that a rule of the site stops, one that the owner refused and one that is off get the same answers (0010, 19) |
| 20 |  | [field](../../site-kit/test/field.test.mjs): a call sent all the same: 200, isError, the notice; a repeat gets the same and is no new fact |
| 21 |  | [case-review](../../site-kit/test/case-review.test.mjs): 31 days after the hold the site has no signed call, also if somebody objected on the last day; until then its file has them<br>[case](../../site-kit/test/case.test.mjs): a case keeps the pieces that its notice names and no other, and 30 days after its end there is nothing on either side |
| 22 | 2 | [field](../../site-kit/test/field.test.mjs): a forged, foreign or unreadable notice gives no valid reason; rules out of reach leave it unchecked, and stop nothing |
| 23 | 6 | [field](../../site-kit/test/field.test.mjs): who signs and who answers can be different: another company signs, the site answers |
| 24 | 1 | [field](../../conformance/test/field.test.mjs): the code of the provider kit gives what the vectors of 0010 say |
| 25 | 7 | [case](../../site-kit/test/case.test.mjs): a decision that does not count changes nothing, on either side, and one answer says so for every reason |
| 26 | 1 | [field](../../conformance/test/field.test.mjs): the code of the provider kit gives what the vectors of 0010 say |
| 27 |  | [field](../../site-kit/test/field.test.mjs): a forged, foreign or unreadable notice gives no valid reason; rules out of reach leave it unchecked, and stop nothing |
| 28 |  | [field](../../site-kit/test/field.test.mjs): without a connection a person can object, and hears back with a signed answer |
| 29 |  | [holds-review](../../site-kit/test/holds-review.test.mjs): a list of actions that was asked for before a hold began does not end it |
| 30 |  | [field](../../site-kit/test/field.test.mjs): rules written after the fact: a version that was not there when somebody looked<br>[holds-review](../../site-kit/test/holds-review.test.mjs): a new version counts 7 days after this provider first saw it, whatever it says of itself<br>[holds-review](../../site-kit/test/holds-review.test.mjs): a version that the site no longer publishes holds nothing, also when no other file names it |
| 31 |  | [holds-review](../../site-kit/test/holds-review.test.mjs): the arbiter's decision counts, before or after the site's, and whichever comes first in the list |
| 32 |  | [case](../../site-kit/test/case.test.mjs): false complaint: calls that nobody made are only the word of the site, and an arbiter cannot uphold on them<br>[case](../../site-kit/test/case.test.mjs): what a side signs in its own favour is only its word, and what both sign is signed by both |
| 33 |  | [case](../../site-kit/test/case.test.mjs): a changed piece counts for nothing, a changed file is not read, and a real one from another time is an indication |
| 34 |  | [case](../../site-kit/test/case.test.mjs): a retired key: what it signed while it signed still counts, what it signed outside that time does not, and a stolen one is not listed |
| 35 |  | [case](../../site-kit/test/case.test.mjs): two opposed decisions of the same arbiter are both kept and both shown, in any order, and the one that lifts counts |
| 36 |  | [case](../../site-kit/test/case.test.mjs): a decision that does not count changes nothing, on either side, and one answer says so for every reason |
| 37 |  | [case](../../site-kit/test/case.test.mjs): a decision has an end, never makes a hold longer, and counts once however often it comes |
| 38 |  | [case](../../site-kit/test/case.test.mjs): a key of the arbiter that the site took out upholds nothing, and a site does not undo a decision by taking it out |
| 39 |  | [case](../../site-kit/test/case.test.mjs): the arbiter sees hashes and the data of the case, and nothing else: the form is closed<br>[case-review](../../site-kit/test/case-review.test.mjs): the form is closed inside too: a notice, a decision or a call with a member more is refused |
| 40 |  | [case](../../site-kit/test/case.test.mjs): only a person decides that a side gives something, and a site only if somebody objected |
| 41 |  | [case](../../site-kit/test/case.test.mjs): a case keeps the pieces that its notice names and no other, and 30 days after its end there is nothing on either side<br>[module-cases](../../site-kit/test/module-cases.test.mjs): 31 days after a hold ended the arbiter has nothing of its case (0010, 41) |
| 42 |  | [case-review](../../site-kit/test/case-review.test.mjs): the hash of a call does not tell what it said: a new random value for each approval, the same for its repeats, in no token and no file |
| 43 |  | [case-review](../../site-kit/test/case-review.test.mjs): a notice that names a piece twice, or has anything that is not of its form, holds nobody |
| 44 |  | [case-review](../../site-kit/test/case-review.test.mjs): the form is closed inside too: a notice, a decision or a call with a member more is refused<br>[case-review](../../site-kit/test/case-review.test.mjs): neither side gives a file that an arbiter would refuse |
| 45 |  | [case-review](../../site-kit/test/case-review.test.mjs): signatures of a site that are too large go as hashes, and the person's file is read<br>[case-review](../../site-kit/test/case-review.test.mjs): a file is cut until it fits, the largest signatures first, and what is left is the same |
| 46 |  | [case-review](../../site-kit/test/case-review.test.mjs): only calls that the notice names, close enough to each other, carry a count<br>[case-review](../../site-kit/test/case-review.test.mjs): what the provider found when the notice came is heard: a hold against the rules is not upheld |
| 47 |  | [case-review](../../site-kit/test/case-review.test.mjs): a side does not take back what it signed by signing it again with another time |
| 48 |  | [case-review](../../site-kit/test/case-review.test.mjs): a notice that the site made shorter since does not spoil its case, and two that say different things do |
| 49 |  | [case-review](../../site-kit/test/case-review.test.mjs): a site that changes its key and does not say so does not leave the person without an arbiter: the hold can be lifted, and not upheld<br>[case-review](../../site-kit/test/case-review.test.mjs): a notice that nobody can check opens nothing if it is not as the rules ask, if the rules name no arbiter, or under a key that the site publishes |
| 50 |  | [case-review](../../site-kit/test/case-review.test.mjs): facts from when the rules had stopped counting carry nothing, and an arbiter reads until when in the newest file |
| 51 |  | [case-review](../../site-kit/test/case-review.test.mjs): an arbiter with a key of the site, of a signer or of the provider is not one, on any side |
| 52 |  | [case-review](../../site-kit/test/case-review.test.mjs): an arbiter keeps what the first notice of a case said: another start neither ends the case nor gets another decision<br>[case-review](../../site-kit/test/case-review.test.mjs): an end that no rule allows keeps nothing for longer than 14 days and 30 more, at the arbiter and at the provider<br>[case-second](../../site-kit/test/case-second.test.mjs): a site that comes first with another notice of the case does not keep the person out: both are there, against the site |
| 53 |  | [case-review](../../site-kit/test/case-review.test.mjs): new holds never push out one that the person can still object to: the one too many stops nothing |
| 54 |  | [case-review](../../site-kit/test/case-review.test.mjs): a decision is looked at offline first, a strange number never reaches the store, and signing it again changes nothing |
| 55 |  | [case-review](../../site-kit/test/case-review.test.mjs): nobody makes a hold longer once the agent is gone |
| 56 |  | [case-review](../../site-kit/test/case-review.test.mjs): when a person asks to be erased, what is over goes, and of a hold in force only the hold stays, until it ends |
| 57 |  | [case-second](../../site-kit/test/case-second.test.mjs): a site that takes its key away and puts it back takes no case and no decision away, and gets no opposite one |
| 58 |  | [case-second](../../site-kit/test/case-second.test.mjs): a site that takes away its key and its rules, one by one or both, does not keep the person out while its newest file names the arbiter |
| 59 |  | [case-second](../../site-kit/test/case-second.test.mjs): a jti, a kid or any other member of what is signed inside has no place for words |
| 60 |  | [case-second](../../site-kit/test/case-second.test.mjs): a call that both sides give without its token counts for the time of a rule only if the provider found that the notice holds |
| 61 |  | [case-second](../../site-kit/test/case-second.test.mjs): a key written in another way is the same key<br>[case-second](../../site-kit/test/case-second.test.mjs): a key that the site signed with before is no arbiter at the provider either, also after the site takes it off its list |
| 62 |  | [case-third](../../site-kit/test/case-third.test.mjs): a site that puts another key under the same name does not take out the file of the person, nor get its hold upheld |
| 63 | 4 | [case-third](../../site-kit/test/case-third.test.mjs): another key under the same name does not keep the person out: with the word of the provider that it checked the notice, the hold can be lifted |
| 64 |  | [case-third](../../site-kit/test/case-third.test.mjs): a site that takes its key away and says that those rules had ended before does not keep the person out |
| 65 |  | [case-third](../../site-kit/test/case-third.test.mjs): a later notice of the site does not keep the case for longer than the one that the person has<br>[case-third](../../site-kit/test/case-third.test.mjs): a site does not make a case grow with one notice after another |
| 66 |  | [case-third](../../site-kit/test/case-third.test.mjs): a decision is not kept after its own end, and nobody gets an opposite one because of that |
| 67 |  | [case-third](../../site-kit/test/case-third.test.mjs): with a notice that nobody can check, whoever decides is told to ask the site first, and the site can still give its own afterwards |
| 68 |  | [case-second](../../site-kit/test/case-second.test.mjs): a notice that nobody can check, beside another one that the site signed, is set aside and told, in any order; it counts again when the key is back |
| 69 |  | [case-third](../../site-kit/test/case-third.test.mjs): a side may give the very file that is there again, also after the decision, and the case goes when it would have |
| 70 |  | [case-hand-in](../../site-kit/test/case-hand-in.test.mjs): an old copy of a file does not take the place of a newer one, in any order<br>[case-hand-in](../../site-kit/test/case-hand-in.test.mjs): an old file with a notice that the site signed takes the place of a newer one that nobody can check |
| 71 |  | [case-hand-in](../../site-kit/test/case-hand-in.test.mjs): the answer to a file is about the file and never about the case<br>[case-hand-in](../../site-kit/test/case-hand-in.test.mjs): the answer to a file does not say that somebody else was here before, also when the site changes its key<br>[case-hand-in](../../site-kit/test/case-hand-in.test.mjs): whatever the answer is, the file gets its place after it, whether there is a case or not<br>[case-hand-in](../../site-kit/test/case-hand-in.test.mjs): a network brings so many files and no more, and what can be checked is checked before anybody is asked<br>[case-hand-in](../../site-kit/test/case-hand-in.test.mjs): a test arbiter over HTTP: files_url takes both files, and it asks the site before anybody lifts what nobody can check |
| 72 |  | [case-hand-in](../../site-kit/test/case-hand-in.test.mjs): the arbiter asks the site for its file: only that arbiter, about a case that is there, and a person gives it |
| 73 |  | [case-hand-in](../../site-kit/test/case-hand-in.test.mjs): nobody upholds before the person was heard or had 72 hours, and silence makes nothing longer |
| 74 | 11 | [case-hand-in](../../site-kit/test/case-hand-in.test.mjs): the word of one side is not enough for any kind of rule<br>[case-hand-in](../../site-kit/test/case-hand-in.test.mjs): a hold that the provider cannot compare itself needs the signature that says when: leaving the token out hides nothing<br>[case-hand-in](../../site-kit/test/case-hand-in.test.mjs): the site signs the proof of its message itself, so that proof says when only if the provider brings it |
| 75 |  | [case-hand-in](../../site-kit/test/case-hand-in.test.mjs): a hold for how many are open counts the call that was refused |
| 76 |  | [case-hand-in](../../site-kit/test/case-hand-in.test.mjs): an arbiter of the house says so, the rules say where it takes files, and both are shown<br>[field](../../conformance/test/field.test.mjs): an arbiter of the house without a word of its interest is a warning, and an address for files elsewhere is a fault |
| 77 |  | [case-hand-in](../../site-kit/test/case-hand-in.test.mjs): the time that the arbiter gives the site for its file does not use up a short hold |

<a id="cases-0011"></a>

## 0011: signed site messages

The cases are those of [section 9 of the proposal](../../proposals/0011-signed-site-messages.md). Vectors: [message-proof-cases](vectors/message-proof-cases.json).

| Case | Vectors | Tests |
|---|---|---|
| 1 | 3 | [message-proof](../../site-kit/test/message-proof.test.mjs): a signed move is taken and kept with its proof; the owner sees who signed, and can take it away<br>[message-proof](../../site-kit/test/message-proof.test.mjs): a stolen access token cannot send a move, and the answer is the same whatever the owner allows |
| 2 |  | [message-proof](../../site-kit/test/message-proof.test.mjs): a stolen access token cannot send a move, and the answer is the same whatever the owner allows |
| 3 | 4 | [message-proof](../../site-kit/test/message-proof.test.mjs): a stolen access token cannot send a move, and the answer is the same whatever the owner allows |
| 4 | 4 | [message-proof](../../site-kit/test/message-proof.test.mjs): a stolen access token cannot send a move, and the answer is the same whatever the owner allows |
| 5 | 4 | [message-proof](../../site-kit/test/message-proof.test.mjs): a stolen access token cannot send a move, and the answer is the same whatever the owner allows |
| 6 | 3 | [message-proof](../../site-kit/test/message-proof.test.mjs): a stolen access token cannot send a move, and the answer is the same whatever the owner allows<br>[message-proof](../../site-kit/test/message-proof.test.mjs): a message proof is no call token and no client assertion |
| 7 | 2 | [message-proof](../../site-kit/test/message-proof.test.mjs): a stolen access token cannot send a move, and the answer is the same whatever the owner allows |
| 8 |  | [message-proof](../../site-kit/test/message-proof.test.mjs): a repeat is the same Task with an old or a new proof; another content under its id is refused |
| 9 |  | [message-proof](../../site-kit/test/message-proof.test.mjs): a repeat is the same Task with an old or a new proof; another content under its id is refused<br>[message-proof](../../site-kit/test/message-proof.test.mjs): under 0.1 a proof decides nothing: a wrong one is an ordinary message without proof |
| 10 | 4 | [message-proof](../../site-kit/test/message-proof.test.mjs): JSON that two readers could read differently is not signed; the canonical form is that of RFC 8785 |
| 11 | 6 | [message-proof](../../site-kit/test/message-proof.test.mjs): JSON that two readers could read differently is not signed; the canonical form is that of RFC 8785 |
| 12 |  | [message-proof](../../site-kit/test/message-proof.test.mjs): the site's keys out of reach: 503 and nothing kept, then it works |
| 13 |  | [message-proof](../../site-kit/test/message-proof.test.mjs): under 0.1 a proof decides nothing: a wrong one is an ordinary message without proof |
| 14 |  | [module-cases](../../site-kit/test/module-cases.test.mjs): a key withdrawn as stolen after a message: the message stays, and its proof is not usable in a case (0011, 14) |
| 15 |  | [message-proof](../../site-kit/test/message-proof.test.mjs): only when both say so: a site that does not list it goes on as before, and one that only signs loses nothing |
| 16 |  | [message-proof](../../site-kit/test/message-proof.test.mjs): under 0.1 a proof decides nothing: a wrong one is an ordinary message without proof |
| 17 | 1 | [message-proof](../../site-kit/test/message-proof.test.mjs): a key that is only among the retired ones signs nothing new |

<a id="cases-0012"></a>

## 0012: a door without a button

The cases are those of [section 7 of the proposal](../../proposals/0012-door-without-button.md). Vectors: [door-cases](vectors/door-cases.json).

| Case | Vectors | Tests |
|---|---|---|
| 1 | 2 | [door](../../site-kit/test/door.test.mjs): on: the file and the extension say the same, to anybody<br>[door](../../conformance/test/door.test.mjs): 1: the website kit gives the same bytes with and without a cookie |
| 2 | 1 | [door](../../site-kit/test/door.test.mjs): off by default: no file and no extension |
| 3 |  | [door](../../site-kit/test/door.test.mjs): every door leads to one address under the reserved prefix, and the kit sends the person on |
| 4 | 1 | [door](../../conformance/test/door.test.mjs): 1 to 9, 12 and 14: the program reads each answer of the vectors as they say<br>[door](../../conformance/test/door.test.mjs): 4 and 5: a file that names another host, or a client_id that is not under the path of this one, opens no door |
| 5 | 4 | [door](../../conformance/test/door.test.mjs): 1 to 9, 12 and 14: the program reads each answer of the vectors as they say<br>[door](../../conformance/test/door.test.mjs): 4 and 5: a file that names another host, or a client_id that is not under the path of this one, opens no door |
| 6 | 1 | [door](../../conformance/test/door.test.mjs): 1 to 9, 12 and 14: the program reads each answer of the vectors as they say<br>[door](../../conformance/test/door.test.mjs): 6: a redirect is no file, also to the same host, and nobody follows it |
| 7 | 1 | [door](../../conformance/test/door.test.mjs): 1 to 9, 12 and 14: the program reads each answer of the vectors as they say<br>[door](../../conformance/test/door.test.mjs): 7: where the home page answers for any address there is no file, and the PAP file may be read |
| 8 | 5 | [door](../../conformance/test/door.test.mjs): 1 to 9, 12 and 14: the program reads each answer of the vectors as they say<br>[door](../../conformance/test/door.test.mjs): 8: a file that is JSON and wrong is an error, also with a right PAP file and a right file at the other host |
| 9 | 1 | [door](../../conformance/test/door.test.mjs): 1 to 9, 12 and 14: the program reads each answer of the vectors as they say<br>[door](../../conformance/test/door.test.mjs): 9: what else the file says is ignored, and nothing of it is given back or shown |
| 10 |  | [door](../../conformance/test/door.test.mjs): 10: a host that resolves to a private address is refused before any request |
| 11 |  | [robust](../../site-kit/test/robust.test.mjs): opening a page asks no provider anything, and many looks at once are one (Appendix A)<br>[door](../../conformance/test/door.test.mjs): 11: through the door to the page, and the person does not press: no connection, and no provider hears of it |
| 12 | 1 | [door](../../conformance/test/door.test.mjs): 1 to 9, 12 and 14: the program reads each answer of the vectors as they say<br>[door](../../conformance/test/door.test.mjs): 12: no version in common: there is a door and the page opens, and the connection does not start |
| 13 |  | [door](../../conformance/test/door.test.mjs): 13: shop.example leads to www.shop.example, which has the file: its door, and that host is the one shown |
| 14 | 1 | [door](../../conformance/test/door.test.mjs): 1 to 9, 12 and 14: the program reads each answer of the vectors as they say<br>[door](../../conformance/test/door.test.mjs): 14: the same, and the file at www.shop.example names shop.example: no door |
| 15 |  | [door](../../conformance/test/door.test.mjs): 15: only the host that was said and the same with or without www. are asked |
| 16 |  | [door](../../site-kit/test/door.test.mjs): a page address that leaves the site or loops is refused at start |
