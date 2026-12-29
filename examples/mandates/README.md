# A car with a mandate, and a family with one account

Two drafts for version 0.3, played between the two kits of this repository: [mandates](../../proposals/0016-mandates.md) and [delegated approvers](../../proposals/0014-delegated-approvers.md).

```sh
node examples/mandates/run.mjs
```

It starts a provider and a site that lends chargers, each on a port of this machine, and tells the story in numbered lines. **Each line is checked before it is printed.** It takes a few seconds, and needs nothing but Node 20.

1. Ana signs one mandate: two stations, 15 to 45 minutes, once in 24 hours. Her car reserves a charger, and nobody is asked.
2. Everything outside it is refused, by the provider and by the site, **each by itself**: another station, too many minutes, one use too many, another key, a changed byte, an old use, the same call again, a number used twice.
3. She ends one at the site and another at the provider. Nothing runs after either.
4. A mandate runs out by itself.
5. Bo may reserve and cancel on Ana's account, and Cleo may only read the reservations. Each approves with a passkey of their own.
6. Ana disconnects the site, and all of it ends.

| File | |
|---|---|
| `charger.mjs` | The site, on the [website kit](../../site-kit/): what `experimental.mandates` and `experimental.delegates` need, and the page of the account with its controls to end each one |
| `provider.mjs` | The provider, on the [starter kit](../../provider-kit/): the record of the reviewed action, and who may let whom do what |
| `world.mjs` | The people with their browsers, the car with the kit's `createHolder`, and somebody who took a key and signs what they like |
| `run.mjs` | The story |
| `start/` | A site, a provider and a device as short as they can be, for you to run and change: the files of [the guide](../../docs/mandates-guide.md) |
| `test/flow.test.mjs` | The story again in `npm test`, and what goes wrong between two servers: a site out of reach, a lost answer, an end that meets an action, a changed tool, two accounts, and a stop after each write of a use |

**What it does not show.** The keys are made in this process, and the passkeys are played by code: no real car, browser or secure element is here. Time is moved by hand. Both sides come from the same project and run on one machine with a store in memory. Nobody outside has reviewed the two proposals. **Not production-safe**: signing in is a link, and the site has two accounts.

If you copy from it, copy these: `run` of an action asks `context.stillConnected()` just before its effect and then calls `context.ran()` with what it did; the page lists each mandate, also one that was never used; and the site tells the person by a way of its own (`onMandate`).
