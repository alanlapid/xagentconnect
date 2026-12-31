# A public test site for version 0.3

The charger site of [`examples/mandates`](../mandates/), made to run on the internet, so that agents and their providers can try [mandates](../../proposals/0016-mandates.md) and [delegated approvers](../../proposals/0014-delegated-approvers.md), with [teams](../../proposals/0019-teams.md) of up to 12, against a site that is not on their own machine. It can also show [the data for one task](../../proposals/0008-data-for-one-task.md) and a [change of provider](../../proposals/0017-changing-provider.md). **It is a test site: nothing real is reserved.** The proposals are drafts, and nobody outside has reviewed them or this code.

| File | |
|---|---|
| `site.mjs` | The site: a random account for each browser, one page, the limits, and the actions of `examples/mandates/charger.mjs` with the same names, descriptions and schemas |
| `delivery.mjs` | The pretend delivery: what it asks for, its form, its pages and when it is deleted |
| `blob-store.mjs` | The [store of the kit](../../site-kit/README.md#5-give-it-a-store) on a private Vercel Blob store. Each write has a condition that the storage itself decides: only if nothing is there, or only if it is still the version that was read. Reads go to the storage and never to a cache |
| `budget.mjs` | The most storage operations in a day, all instances together. After that, the site is closed until the next one |
| `signing-key.mjs` | The site's signing key. The first start makes it inside the server and keeps it in the same private store, only if none is there: of many first starts at once, one key stays |
| `vercel-function.mjs`, `build.mjs`, `vercel.json` | The deployment: one function. Once an hour at most, a request that comes in also starts what `agents.start()` does on a server that keeps running, after its answer |

## Deploy it

It needs a private Blob store connected to the project. **There is no secret to make or to paste.** In the environment:

| Variable | |
|---|---|
| `LAB_ORIGIN` | in production, the https origin of the site. A preview uses its own address |
| `LAB_COMMIT` | only if this folder is deployed by itself: the commit of this repository whose kit and site are served |

These say what is on. A change counts from the next deployment. No connection ends because of one, and the [rules](../../proposals/0010-field-rules-and-holds.md) of the site stay byte for byte the same. Spaces, line ends and capitals do not count: `off`, with the line end that `echo` adds, is `off`. For the two that are on by themselves, anything but `on`, `true`, `1` or `yes` turns them off. The two that are off need the word `on`.

| Variable | Without it | |
|---|---|---|
| `LAB_DATA=on` | off | the pretend delivery, its form and `/privacy` (0008) |
| `LAB_PROVIDER_CHANGE=on` | off | takes the statement `change-1` of a person who moved to another provider (0017) |
| `LAB_MANDATES=off` | on | no mandates (0016). Those signed before stop working, and a provider that notices ends them for good: turned on again, they have to be signed again. The first page goes on listing them, says that they do not work, and can end them; “Disconnect” ends them all and “Delete my test account” deletes them. If the provider ends the connection meanwhile, or the person connects another agent, their records go by their own dates. While it is off, `reserve_charger` is served without its `_meta`: it has another hash, and a review of the definition below does not cover it, not for other approvers either. |
| `LAB_DELEGATES=off` | on | the same for other approvers (0014) |

Records and signing key of previews are kept apart from those of production, under another name in the same store. Whoever can read that store, or deploy to the project, can get at the key: it is as private as they are. If the key is deleted, the next start makes another one, and people have to connect their agents again: the cookies of the site are marked with that key too.

## The actions, for whoever reviews them

A provider offers an action for a mandate or to another person only after somebody there read its exact definition. These are the two that matter, as `tools/list` serves them, with the SHA-256 of their canonical form (RFC 8785) in hexadecimal and in base64url. A test compares them with the code. Any change of a definition changes its hash.

```json
{"name":"reserve_charger","description":"Reserves a charger, free of charge.","inputSchema":{"type":"object","properties":{"station":{"type":"string","enum":["MAD-014","MAD-022","BCN-001"]},"minutes":{"type":"integer","minimum":5,"maximum":120},"start":{"type":"string","maxLength":20}},"required":["station","minutes","start"],"additionalProperties":false},"_meta":{"com.xagentconnect/mandate":{"undo":"cancel_charger"}}}
```

`1f04afb8e63bffc72a62569b7bd8047b75d1771c2e66c2d3334273ee1a4e4cc6`, `HwSvuOY7_8cqYlabe9gEe3XRdxwuZsLTM0Jz7hpOTMY`

```json
{"name":"cancel_charger","description":"Cancels one of your reservations.","inputSchema":{"type":"object","properties":{"reservation":{"type":"string","pattern":"^R-[0-9]{1,6}$"}},"required":["reservation"],"additionalProperties":false}}
```

`e47aa301220786dd57ff9ebc2171c13500bfa4cf10f0938e63730297529a6a85`, `5HqjASIHht1X_568IXHBNQC_pM8Q8JOOY3MCl1KaaoU`

| | `reserve_charger` | `cancel_charger` |
|---|---|---|
| In a mandate (0016) | yes, undone with `cancel_charger` | no |
| By another approver (0014) | yes | yes |
| What it does | writes a pretend reservation in a random test account | deletes that record |
| Limits | 20 reservations at a time, 50 actions a day for each account | the same 50 |

`cancel_charger` is in the `exit_tools` of the rules, so no hold stops it. Neither has a price, sends anything or gives access. `list_reservations` shows what the account holds and `close_account` is for the account holder only: neither is meant to be delegated.

## The pretend delivery

With `LAB_DATA=on`, `/delivery` asks for the same things with the agent or with a form. If the person's provider does not know the request, or something needed was left out, they land on the form.

| Asked for | Name on the wire | | Kept |
|---|---|---|---|
| Name on the parcel | `parcel-name` | up to 40 characters | 1 hour |
| Postcode | `parcel-postcode` | up to 10 characters, or only its first part, up to 4 | 1 hour |
| Time of day | `delivery-time` | Morning, Afternoon or Evening | 1 hour |
| A word for the courier | `delivery-note` | optional, up to 60 characters | 1 hour |

- **No street, telephone or e-mail, and everything can be made up.** The form is filled in with made-up things. The names on the wire are not autofill tokens, so that a provider does not offer the real ones by itself.
- After the hour nobody is shown them. The record is erased by the next look at that page, or by the hourly work of the site, which needs a visit from anybody, however long after, and does this before anything else. It goes on when the site is closed for the day, with a small budget of its own; “Delete it now” does not, until the next day. “Delete it now” erases it at once.
- An answer of the agent that lacks something needed is not kept at all.
- Somebody who is connected already connects again for this, with one approval. That ends their mandates and other approvers here, and the page says so before.

## What it does not do

- **It is not a model for a shop.** Whoever has the cookie has the account, and nobody can recover one.
- **Its limits are small**, and strangers can use up those of a day. They are in `LIMITS`. Those of one network address in a minute are counted in memory, in each instance. What a limit refuses writes nothing, and once an instance knows of it, reads nothing. An account over its actions of a day is the exception: the answer to an approved call is signed and kept, and that counts as one of the calls of the day.
- **It closes when the day's budget is used up**: 30,000 storage operations a day (UTC) for all instances of an environment together, and then 503 until the next day, also for ending a connection here. With `LAB_DATA=on`, up to 2,000 more, which only erase deliveries whose hour is over. Whoever wants to can close it for the rest of a day; nobody can make its operations cost more. The exact margin is in `budget.mjs`. Requests themselves are not limited by it, and Vercel charges for them too.
- **A deletion leaves something for a while.** One record of the connection that ended stays for 50 hours, with the address of the agent, because its provider may still ask about it (0003). The identifiers of its mandates and approvers stay until 30 days after their date, without names.
- **It retries once an hour, and only if somebody visits,** what a server that keeps running would retry after a minute, such as telling a provider that a connection ended. Without visits, what is old is deleted later.

```sh
node --test examples/lab-charger/test/*.test.mjs
```

The tests use a bucket in memory with the same conditions. Before you trust another storage, run `checkStore` of the kit on it.
