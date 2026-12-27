# Receipt cases (proposal 0004)

`receipt-cases.json` holds cases 2 to 5 of section 9 of [the proposal](../../../proposals/0004-execution-receipts.md) as plain inputs and expected results, so another implementation can run them. A draft: the proposal text prevails.

For each case, check `receipt` (a compact JWS) with `site_keys` against `provider_knows`, as in section 5.

| Member | Meaning |
|---|---|
| `provider_knows.request_bodies` | the exact request bytes sent; `asked.body_sha256` is the base64url SHA-256 of one of them |
| `provider_knows.statement_b64url` | the statement sent. The bytes are opaque here; the passkey signature of 0001 is not part of these cases |
| `provider_knows.approved_at`, `now` | seconds |
| `provider_knows.call_answer` | `success`: the call was answered with `isError` false |
| `expected.failed_check` | the number of the check of section 5 that fails |
| `expected.holds` true | checks 1 to 5 pass; the other members are what the owner is shown |

Where the proposal is not exact yet, these cases read it this way:

- checks run in the order of section 5, and the first one that fails is reported;
- the 30 s skew of check 3 applies at both ends;
- the approved values are every text and number inside `arguments`, compared exactly.

The keys were made for this file. No private key is in it. Cases 1 and 6 to 8 are about behaviour over time and are not here.
