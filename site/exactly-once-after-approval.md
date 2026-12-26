# “Exactly once” after an approval: what a stable approval_id buys you

By Alan D. Lapid, 26 December 2026.

A person approves an action. The agent's provider calls the website. The website does it, and the response is lost. The provider cannot tell this apart from a request that never arrived. If it gives up, the person does not know what happened. If it sends again, the action may run twice.

No retry rule solves this on the sender's side alone. Both sides need a shared name for *the decision*, not for the HTTP request. The xAgentConnect v0.1 draft specification gives them one.

## Two identifiers

Every action call carries a signed token with two identifiers that do different jobs.

- `jti` is new for each HTTP request. A site refuses a `jti` it has already seen, so a captured request cannot be replayed.
- `approval_id` belongs to one approval and stays the same across all its retries.

So a retry is a new request (new `jti`, new signature) for an old decision (same `approval_id`). Two proposals with identical arguments, approved separately, are two decisions and get two `approval_id` values.

## The site's part

Before executing, the site MUST atomically create a record that is unique on (`iss`, `sub`, `approval_id`), holding the tool name and the arguments or a hash of them. It keeps that record, with the result, for at least 24 hours.

| A repeat arrives                               | The site answers              |
|------------------------------------------------|-------------------------------|
| Same tool and arguments, first run finished    | the stored result             |
| Same tool and arguments, first run still going | `409`, `approval_in_progress` |
| Different tool or arguments                    | `409`, `approval_conflict`    |

Two details matter. A disconnect must not discard the record. And if the site fails halfway and cannot tell whether the effect happened, it must not run the action again: the record stays in progress until someone or something at the site settles it.

## The provider's part

In the provider starter kit, the write that turns a proposal from `pending` into `approved` is a compare-and-swap, and the same write stores a random `approval_id`. A double submit finds the proposal already approved and sends nothing. Because the identifier is stored with the proposal, a restarted process with a persistent store repeats under the same one.

Retries follow [section 8.5](https://xagentconnect.com/spec/0.1/):

- Only unanswered or explicitly retryable requests are repeated: a timeout, a lost connection, a `5xx`, a `429`, or `approval_in_progress`.
- The waits start at one second or more, double up to 60 seconds with random shortening, and respect a longer `Retry-After`.
- Everything stops 15 minutes after the approval, when the grant ends, or at a final answer.
- Before each attempt the provider reads the tool list again. If it cannot, it does not send. If the tool the owner approved has changed, it sends no more.

## Saying "unknown"

If the provider stops without a final answer, it must tell the owner that the outcome is unknown, never that the action failed. The same holds when a later attempt is refused after an earlier one that may have reached the site: a `403` on the second try says nothing about the first. A `429` on the first try is different, because it means that request was not run.

## So is it exactly once?

The precise promise is this: at a site that follows [section 8.3](https://xagentconnect.com/spec/0.1/), one approval runs **at most once**, for as long as the site keeps its record. The 15-minute retry window of a conforming provider sits far inside the 24-hour minimum.

- Retries make it likely that the call arrives and that the provider learns the result. No sender can guarantee that over a network, so an approval can also end with the action never run, or with an outcome reported as unknown.
- The record lives at the site, so the guarantee rests on the site. A provider cannot enforce or verify it. A site whose effect goes to a third system still has to handle a crash between that effect and storing the result.

## What has been tested

[Tests of the kit](https://github.com/alanlapid/xagentconnect/blob/main/provider-kit/test/hardening.test.mjs) run the provider on a SQLite file against a small test site that records each `approval_id`:

- The site runs the action, the response is dropped, and the provider restarts. The repeat carries the same `approval_id` and the action runs once.
- Every response is dropped, with restarts in between. The repeats stop, the outcome is reported as unknown, and the action ran once.

A separate [approval battery](https://github.com/alanlapid/xagentconnect/tree/main/conformance/approval) covers double submits, five simultaneous submits, two windows and an interruption between approval and call, against the kit with an in-memory store. You can point it at your own provider.

These are local tests of specific cases, not a proof or a security audit. They do not cover several provider instances at once or a power cut in the middle of a write, and the test site keeps its record in memory, so it is not a production implementation of section 8.3.

## Where it stands

The specification is a v0.1 draft, open for review. The [provider starter kit](https://xagentconnect.com/developers/provider-kit) is a preview, not yet for production use. It covers the provider side; the self-hosted program built on it starts with the inbox only, and its owner turns actions on. If you build the site side, section 8.3 is the part to implement, and comments on the draft are welcome.
