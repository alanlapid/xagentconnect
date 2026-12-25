# Approval battery

What does your provider do when an approval is swapped, late, refused or repeated? This battery tries it, against a provider on your own machine, and writes the result as JSON.

It complements the [conformance checker](../README.md), which sees a provider from outside and lists these cases as not checked. **It is a set of tests, not a certification or a security audit.** A pass says that these cases held in this run, and nothing about cases that are not here.

```sh
npm run approvals                                                  # the starter kit
node conformance/approval/run.mjs --adapter ./my-adapter.mjs --report report.json     # yours
```

Node 20 or later, no dependencies. With the starter kit it takes a few seconds.

## What it tries

| Case | Checks |
|---|---|
| `control` | An ordinary approval of an action and of a reply works. If it does not, the rest is skipped, because a refusal would prove nothing |
| `substitution` | The owner's confirmation of one action or reply is sent with the other parts of another, one by one and together, also when all decisions go to one address; content is added to it; the site changes the action after the owner saw it |
| `expiry` | The approval never arrives, arrives 16 minutes or 7 days late, or is recorded just before the provider stops; the site does not answer for an hour |
| `revocation` | The approval arrives after the owner refused, after either side ended the connection, or after a new connection replaced it; the connection ends just before the call, or between repeats |
| `replay` | The same approval again, five times at once, and from two windows; lost answers; each final answer of section 8.5: a result, `isError`, `input_required`, a JSON-RPC error, 400, 401, 403, 404, 409 and another status; a restart |

**The site is the witness.** The battery runs a small site, and a check is decided by the signed calls and the replies that reach it, never by what the provider says. There is one exception: after a connection ends, the site can no longer read its messages, so for a reply approved after that the check reads what the provider shows as sent (`sent`). Calls that reach the site without a valid call token stop the check: run the conformance checker first.

## Only on this machine

Every request of the battery goes to `127.0.0.1`, for `http://localhost` or `http://127.0.0.1` addresses only, and follows no redirect. No option changes that. Use a test instance with test data: the battery approves actions, ends connections and moves the clock. The adapter is your code and runs with your rights, so the battery cannot limit what the adapter itself does.

## The adapter

The specification does not say how approval screens work inside, so a module of yours starts the provider and plays its owner. [approval-adapter.mjs](../../provider-kit/test/approval-adapter.mjs) of the starter kit is a complete example, with a software passkey.

It exports `start({ site })`, called once for each check. In your test configuration, the provider sends requests for `site.origin` (`https://site.test`) to `site.local`, an address on this machine. `start` answers an object with:

| Member | What it does |
|---|---|
| `issuer`, `handle`, `origin` | The https issuer, the owner's handle, and where the provider really is: `http://localhost:PORT` |
| `authorize(url)` | Opens the authorization address, approves as the owner, and answers the address that the browser is sent back to, without opening it |
| `propose({ tool, args, instruction })` | Prepares an action. Answers its id |
| `approval(id)` | The owner's approval, signed and **not sent**, or `null` if the screen offers none |
| `reply(messageId, text)` | The same for a reply |
| `refusal(id)`, `replyRefusal(messageId, text)` | The owner's refusal, not sent |
| `sent(messageId)` | The texts of the replies that the owner's screen shows as sent, oldest first |
| `disconnect()` | The owner ends the connection |
| `work()` | Does all the work that is due, and ends when it is done |
| `move(ms)` | Moves the provider's clock forward, and does no work |
| `interrupt()` | At the next approval, the provider stops after it recorded the approval and before it calls the site. The next `work()` is the provider after a restart |
| `stop()` | Ends the provider |

A decision that is not sent is `{ url, headers, fields, proof, json }`: the POST that the browser would make. `proof` names the fields that carry the owner's confirmation, such as `["assertion"]`; the battery combines them with the other parts of another decision. With `json: true` the fields are sent as JSON, otherwise as a form.

`issuer`, `handle`, `origin`, `authorize`, `work` and `stop` are required. Without one of the others, the checks that need it are skipped and the result is `incomplete`.

## The result

| Verdict | Exit status | Meaning |
|---|---|---|
| `pass` | 0 | every check ran and none failed. Read the warnings too |
| `fail` | 1 | at least one `FAIL` |
| `incomplete` | 3 | nothing failed, and a check was skipped or did not finish. An ordinary approval that does nothing also ends here: it is not misuse, and nothing can be tested with it |

2 is wrong usage. Each check is `PASS`; `FAIL`, which breaks a MUST; `WARN`, for a SHOULD or a case that the text does not settle; `SKIP`; or `ERROR`, when the check could not finish, which says nothing about the provider.

The report has no dates and no random values, so two runs of the same provider can be compared byte for byte. [report.schema.json](report.schema.json) describes it, and `notChecked` lists what stays with you. It is not signed: to rely on somebody else's result, run the battery yourself.

## What it found in the starter kit

Run on 25 December 2026, with the kit as it is in this repository: 29 passed, 1 failed, 2 warnings ([the report](../../evidence/approval/results.json)). The kit was not changed. The battery, the kit and the specification come from the same project, so this is not an independent review.

1. **`FAIL`, 8.2 rule 4: the first call can leave after the 15 minutes.** The kit looks at the limit before it reads the site's list of actions, and not again after it. If the provider was down for almost 15 minutes after an approval, and the site then takes some seconds to answer with its list, the call leaves late. In the check, by about 10 seconds. It needs that coincidence, and the action is still the one that the owner approved, run once.
2. **`WARN`, 7.2: "Do not send" does not cancel a confirmation that was already signed.** If the owner confirmed a reply, that request was held up, and the owner then chose not to send, the first request is still accepted when it arrives, within the five minutes that a confirmation lasts. A refused action does not have this problem. The specification does not mention the case.
3. **`WARN`, 8.2 rule 3: the action is not looked at again before a repeat.** After a `429`, which says that nothing was run, the kit repeats the call without reading the list of actions again. If the site changed the description meanwhile, the call runs under words that the owner did not see. The arguments are the approved ones. The specification asks for the comparison before an approved call is sent, and does not say whether a repeat needs it too.

The tests also run the battery against copies of the kit with one fault put in on purpose, against a form of the kit with a single address for every decision, and against copies whose ordinary approvals do nothing. It has to name each fault (`conformance/test/approval.test.mjs`).
