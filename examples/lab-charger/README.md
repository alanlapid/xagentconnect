# A public test site for version 0.3

The charger site of [`examples/mandates`](../mandates/), made to run on the internet, so that agents and their providers can try [mandates](../../proposals/0016-mandates.md) and [delegated approvers](../../proposals/0014-delegated-approvers.md), with [teams](../../proposals/0019-teams.md) of up to 12, against a site that is not on their own machine. **It is a test site: nothing real is reserved.** The two proposals are drafts, and nobody outside has reviewed them or this code.

| File | |
|---|---|
| `site.mjs` | The site: a random account for each browser, one page, the limits, and the actions of `examples/mandates/charger.mjs` with the same names, descriptions and schemas |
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

Records and signing key of previews are kept apart from those of production, under another name in the same store. Whoever can read that store, or deploy to the project, can get at the key: it is as private as they are. If the key is deleted, the next start makes another one, and people have to connect their agents again: the cookies of the site are marked with that key too.

## What it does not do

- **It is not a model for a shop.** Whoever has the cookie has the account, and nobody can recover one.
- **Its limits are small**, and strangers can use up those of a day. They are in `LIMITS`. Those of one network address in a minute are counted in memory, in each instance. What a limit refuses writes nothing, and once an instance knows of it, reads nothing. An account over its actions of a day is the exception: the answer to an approved call is signed and kept, and that counts as one of the calls of the day.
- **It closes when the day's budget is used up**: 30,000 storage operations a day (UTC) for all instances of an environment together, and then 503 until the next day, also for ending a connection here. Whoever wants to can close it for the rest of a day; nobody can make its operations cost more. The exact margin is in `budget.mjs`. Requests themselves are not limited by it, and Vercel charges for them too.
- **It retries once an hour, and only if somebody visits,** what a server that keeps running would retry after a minute, such as telling a provider that a connection ended. Without visits, what is old is deleted later.

```sh
node --test examples/lab-charger/test/*.test.mjs
```

The tests use a bucket in memory with the same conditions. Before you trust another storage, run `checkStore` of the kit on it.
