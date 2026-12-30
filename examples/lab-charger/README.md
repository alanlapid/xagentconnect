# A public test site for version 0.3

The charger site of [`examples/mandates`](../mandates/), made to run on the internet, so that agents and their providers can try [mandates](../../proposals/0016-mandates.md) and [delegated approvers](../../proposals/0014-delegated-approvers.md), with [teams](../../proposals/0019-teams.md) of up to 12, against a site that is not on their own machine. **It is a test site: nothing real is reserved.** The two proposals are drafts, and nobody outside has reviewed them or this code.

| File | |
|---|---|
| `site.mjs` | The site: a random account for each browser, one page, the limits, and the actions of `examples/mandates/charger.mjs` with the same names, descriptions and schemas |
| `blob-store.mjs` | The [store of the kit](../../site-kit/README.md#5-give-it-a-store) on a private Vercel Blob store. Each write has a condition that the storage itself decides: only if nothing is there, or only if it is still the version that was read. Reads go to the storage and never to a cache |
| `vercel-function.mjs`, `build.mjs`, `vercel.json` | The deployment: one function, and a cron job every hour that does what `agents.start()` does on a server that keeps running |

## Deploy it

It needs a private Blob store connected to the project, and in the environment:

| Variable | |
|---|---|
| `LAB_KEYS` | the content of the file that `node site-kit/bin/keys.mjs create` makes. Sensitive. A preview can do without: its build then makes keys that end with it |
| `CRON_SECRET` | a random text of 32 characters or more. Sensitive. The same goes for a preview |
| `LAB_ORIGIN` | in production, the https origin of the site. A preview uses its own address |
| `LAB_COMMIT` | only if this folder is deployed by itself: the commit of this repository whose kit is served |

Records of previews and of production are kept apart in the store.

## What it does not do

- **It is not a model for a shop.** Whoever has the cookie has the account, and nobody can recover one.
- **Its limits are small**, and a stranger can use up those of a day. They are in `LIMITS`. Those for one network address are counted in memory, in each instance.
- **It retries once an hour** what a server that keeps running would retry after a minute, such as telling a provider that a connection ended.

```sh
node --test examples/lab-charger/test/*.test.mjs
```

The tests use a bucket in memory with the same conditions. Before you trust another storage, run `checkStore` of the kit on it.
